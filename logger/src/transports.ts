import path from 'node:path';
import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import type TransportStream from 'winston-transport';
import type { RotationOptions } from './types';

// Defaults are set by destructuring, so an option left undefined keeps its default
function defaultTransports(logDir: string, {
  datePattern = 'YYYY-MM-DD', // 'YYYY-MM-DD-HH' rotates hourly
  maxSize, // e.g. '20m'; no size limit if unset
  zippedArchive = false, // gzip old files
  appFileName = 'app-%DATE%.log', // %DATE% is replaced using datePattern
  appMaxFiles = '14d', // '14d' = days, 14 = number of files
  errorFileName = 'error-%DATE%.log',
  errorMaxFiles = '30d',
}: RotationOptions = {}): TransportStream[] {
  const rotate = (fileName: string, maxFiles: string | number, level?: string) => new DailyRotateFile({
    filename: path.join(logDir, fileName),
    datePattern,
    maxSize,
    zippedArchive,
    maxFiles,
    level,
  });

  return [
    new winston.transports.Console(),
    rotate(errorFileName, errorMaxFiles, 'error'),
    rotate(appFileName, appMaxFiles),
  ];
}

export default defaultTransports;