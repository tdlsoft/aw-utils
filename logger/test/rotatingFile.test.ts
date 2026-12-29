import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initLogger } from '../src';

describe('RotatingFileTransport', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('writes app and error logs, rotates by size, and gzips archived files', async () => {
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-logger-test-'));
    tempDirs.push(logDir);

    const logger = initLogger({
      serviceName: 'file-test-svc',
      minLevel: 'info',
      transports: {
        console: { enabled: false },
        file: {
          enabled: true,
          directory: logDir,
          maxFileSizeMb: 0.0002, // ~200 bytes to force rotation quickly
          compressArchived: true,
          retentionDays: 7,
        },
      },
    });

    logger.info('First info message to trigger rotation', { payload: 'a'.repeat(180) });
    logger.info('Second info message in rotated file', { payload: 'b'.repeat(180) });
    logger.error('Sample error message', new Error('Disk check failed'));

    await logger.flush();
    await logger.close();

    const files = fs.readdirSync(logDir);
    const appLogs = files.filter((f) => f.startsWith('app-'));
    const errorLogs = files.filter((f) => f.startsWith('error-'));
    const gzFiles = files.filter((f) => f.endsWith('.log.gz'));

    expect(appLogs.length).toBeGreaterThanOrEqual(2);
    expect(errorLogs.length).toBeGreaterThanOrEqual(1);
    expect(gzFiles.length).toBeGreaterThanOrEqual(1);
  });

  it('deletes log files older than retentionDays on cleanup', async () => {
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-logger-ret-'));
    tempDirs.push(logDir);

    const oldFile = path.join(logDir, 'app-2020-01-01.log');
    const freshFile = path.join(logDir, 'app-recent.log');
    fs.writeFileSync(oldFile, 'old log line\n');
    fs.writeFileSync(freshFile, 'fresh log line\n');

    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    fs.utimesSync(oldFile, tenDaysAgo, tenDaysAgo);

    const logger = initLogger({
      serviceName: 'retention-test-svc',
      minLevel: 'info',
      transports: {
        console: { enabled: false },
        file: {
          enabled: true,
          directory: logDir,
          retentionDays: 3,
        },
      },
    });

    await logger.flush();
    await logger.close();

    expect(fs.existsSync(oldFile)).toBe(false);
    expect(fs.existsSync(freshFile)).toBe(true);
  });

  it('supports separate maxFiles (14d) and errorMaxFiles (30d) with datePattern', async () => {
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-logger-split-ret-'));
    tempDirs.push(logDir);

    const oldApp = path.join(logDir, 'app-old.log');
    const oldErr = path.join(logDir, 'error-old.log');
    fs.writeFileSync(oldApp, 'old app\n');
    fs.writeFileSync(oldErr, 'old err\n');

    const twentyDaysAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    fs.utimesSync(oldApp, twentyDaysAgo, twentyDaysAgo);
    fs.utimesSync(oldErr, twentyDaysAgo, twentyDaysAgo);

    const logger = initLogger({
      serviceName: 'split-ret-svc',
      minLevel: 'info',
      transports: {
        console: { enabled: false },
        file: {
          enabled: true,
          directory: logDir,
          filenamePattern: 'app-%DATE%.log',
          errorFilenamePattern: 'error-%DATE%.log',
          datePattern: 'YYYY-MM-DD',
          maxFiles: '14d',
          errorMaxFiles: '30d',
        },
      },
    });

    await logger.flush();
    await logger.close();

    // 20-day-old app log is deleted (>14d), while 20-day-old error log is kept (<30d)
    expect(fs.existsSync(oldApp)).toBe(false);
    expect(fs.existsSync(oldErr)).toBe(true);
  });
});
