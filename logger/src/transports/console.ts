import { formatLogEntry } from '../formatters';
import { ConsoleTransportConfig, LogEntry, LogLevel, LogTransport } from '../types';

const ANSI_RESET = '\x1b[0m';
const LEVEL_COLORS: Record<LogLevel, string> = {
  debug: '\x1b[36m', // cyan
  info: '\x1b[32m',  // green
  warn: '\x1b[33m',  // yellow
  error: '\x1b[31m', // red
  fatal: '\x1b[35m', // magenta
};

export class ConsoleTransport implements LogTransport {
  private readonly colorize: boolean;
  private readonly format: 'text' | 'ecs';

  constructor(config: ConsoleTransportConfig = {}) {
    this.colorize = Boolean(config.colorize);
    this.format = config.format ?? 'text';
  }

  public write(formatted: string, entry: LogEntry): void {
    const output = this.format === 'ecs' ? formatLogEntry(entry, 'ecs') : formatted;
    const line = this.colorize ? `${LEVEL_COLORS[entry.level]}${output}${ANSI_RESET}` : output;

    if (entry.level === 'error' || entry.level === 'fatal') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }

  public async flush(): Promise<void> {
    // stdout/stderr writes are handled by Node streams
  }

  public async close(): Promise<void> {
    // No persistent handle to close
  }
}
