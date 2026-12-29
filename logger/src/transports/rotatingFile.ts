import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { formatLogEntry } from '../formatters';
import { FileTransportConfig, LogEntry, LogTransport } from '../types';

interface StreamState {
  stream: fs.WriteStream;
  filePath: string;
  dateKey: string;
  bytesWritten: number;
  partIndex: number;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatDateWithPattern(date: Date, pattern: string): string {
  const yyyy = String(date.getFullYear());
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());

  return pattern
    .replace(/YYYY/g, yyyy)
    .replace(/MM/g, mm)
    .replace(/DD/g, dd)
    .replace(/HH/g, hh)
    .replace(/mm/g, min)
    .replace(/ss/g, ss);
}

function getDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function getFileTimestamp(date: Date): string {
  return `${getDateKey(date)}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
}

function parseRetentionDays(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d+)\s*d?$/i);
    if (match) {
      return Number(match[1]);
    }
  }
  return fallback;
}

function buildFilename(pattern: string, date: Date, datePattern: string, partIndex: number): string {
  const dateStr = formatDateWithPattern(date, datePattern);
  const tsStr = getFileTimestamp(date);
  let name = pattern
    .replace('%DATE%', dateStr)
    .replace('%TIMESTAMP%', tsStr);

  if (partIndex > 0) {
    const ext = path.extname(name);
    const base = ext ? name.slice(0, -ext.length) : name;
    name = `${base}.${partIndex}${ext}`;
  }
  return name;
}

export class RotatingFileTransport implements LogTransport {
  private readonly directory: string;
  private readonly appPattern: string;
  private readonly errorPattern: string;
  private readonly datePattern: string;
  private readonly maxBytes: number;
  private readonly appRetentionDays: number;
  private readonly errorRetentionDays: number;
  private readonly compressArchived: boolean;
  private readonly format: 'text' | 'ecs';

  private appState: StreamState | null = null;
  private errorState: StreamState | null = null;
  private closed = false;
  private readonly pendingArchives: Promise<void>[] = [];

  constructor(config: FileTransportConfig = {}) {
    this.directory = path.resolve(config.directory ?? './logs');
    this.appPattern = config.filenamePattern ?? 'app-%DATE%.log';
    this.errorPattern = config.errorFilenamePattern ?? 'error-%DATE%.log';
    this.datePattern = config.datePattern ?? 'YYYY-MM-DD_HH-mm-ss';
    this.maxBytes = (config.maxFileSizeMb ?? 50) * 1024 * 1024;
    this.appRetentionDays = parseRetentionDays(config.maxFiles ?? config.retentionDays, 1530);
    this.errorRetentionDays = parseRetentionDays(
      config.errorMaxFiles ?? config.errorRetentionDays,
      this.appRetentionDays,
    );
    this.compressArchived = config.compressArchived ?? true;
    this.format = config.format ?? 'text';

    fs.mkdirSync(this.directory, { recursive: true });
    this.cleanupOldLogs();
  }

  public write(formatted: string, entry: LogEntry): void {
    if (this.closed) {
      return;
    }

    const line = `${this.format === 'ecs' ? formatLogEntry(entry, 'ecs') : formatted}\n`;
    const byteLen = Buffer.byteLength(line, 'utf8');

    this.appState = this.ensureStream(this.appState, this.appPattern, entry.timestamp, byteLen);
    this.appState.stream.write(line);
    this.appState.bytesWritten += byteLen;

    if (entry.level === 'error' || entry.level === 'fatal') {
      this.errorState = this.ensureStream(this.errorState, this.errorPattern, entry.timestamp, byteLen);
      this.errorState.stream.write(line);
      this.errorState.bytesWritten += byteLen;
    }
  }

  private ensureStream(
    current: StreamState | null,
    pattern: string,
    now: Date,
    incomingBytes: number,
  ): StreamState {
    const todayKey = getDateKey(now);

    if (!current) {
      return this.openStream(pattern, now, todayKey, 0);
    }

    const dateChanged = current.dateKey !== todayKey;
    const sizeExceeded = current.bytesWritten + incomingBytes > this.maxBytes;

    if (!dateChanged && !sizeExceeded) {
      return current;
    }

    const oldPath = current.filePath;
    const oldStream = current.stream;

    if (this.compressArchived) {
      this.archiveFile(oldStream, oldPath);
    } else {
      oldStream.end();
    }
    this.cleanupOldLogs();

    const nextPart = dateChanged ? 0 : current.partIndex + 1;
    return this.openStream(pattern, now, todayKey, nextPart);
  }

  private openStream(pattern: string, now: Date, dateKey: string, partIndex: number): StreamState {
    const fileName = buildFilename(pattern, now, this.datePattern, partIndex);
    const filePath = path.join(this.directory, fileName);
    const existingSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    const stream = fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });

    return {
      stream,
      filePath,
      dateKey,
      bytesWritten: existingSize,
      partIndex,
    };
  }

  private archiveFile(oldStream: fs.WriteStream, filePath: string): void {
    const task = new Promise<void>((resolve) => {
      oldStream.end(() => {
        if (!fs.existsSync(filePath)) {
          resolve();
          return;
        }

        const gzPath = `${filePath}.gz`;
        const source = fs.createReadStream(filePath);
        const destination = fs.createWriteStream(gzPath);
        const gzip = zlib.createGzip();

        source
          .pipe(gzip)
          .pipe(destination)
          .on('finish', () => {
            fs.promises.unlink(filePath).catch(() => undefined).finally(resolve);
          })
          .on('error', () => {
            resolve();
          });
      });
    });

    this.pendingArchives.push(task);
  }

  public cleanupOldLogs(): void {
    if ((this.appRetentionDays <= 0 && this.errorRetentionDays <= 0) || !fs.existsSync(this.directory)) {
      return;
    }

    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    let files: string[];
    try {
      files = fs.readdirSync(this.directory);
    } catch {
      return;
    }

    for (const file of files) {
      if (!file.endsWith('.log') && !file.endsWith('.log.gz')) {
        continue;
      }
      const fullPath = path.join(this.directory, file);
      if (fullPath === this.appState?.filePath || fullPath === this.errorState?.filePath) {
        continue;
      }
      const isErrorFile = file.startsWith('error');
      const retention = isErrorFile ? this.errorRetentionDays : this.appRetentionDays;
      if (retention <= 0) {
        continue;
      }
      const cutoffMs = nowMs - retention * dayMs;
      try {
        const stats = fs.statSync(fullPath);
        if (stats.mtimeMs < cutoffMs) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore transient file access errors during cleanup
      }
    }
  }

  public async flush(): Promise<void> {
    await Promise.allSettled(this.pendingArchives);
    await Promise.all([
      this.flushStream(this.appState?.stream),
      this.flushStream(this.errorState?.stream),
    ]);
  }

  private flushStream(stream?: fs.WriteStream): Promise<void> {
    if (!stream || stream.writableEnded) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      stream.write('', () => resolve());
    });
  }

  public async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    await Promise.allSettled(this.pendingArchives);
    await Promise.all([
      this.closeStream(this.appState?.stream),
      this.closeStream(this.errorState?.stream),
    ]);
    this.appState = null;
    this.errorState = null;
  }

  private closeStream(stream?: fs.WriteStream): Promise<void> {
    if (!stream || stream.writableEnded) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      stream.end(() => resolve());
    });
  }
}
