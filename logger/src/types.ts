import type TransportStream from 'winston-transport';

export type LogLevel = 'error' | 'warn' | 'info' | 'http' | 'verbose' | 'debug' | 'silly';

export interface RotationOptions {
  datePattern?: string;
  maxSize?: string | number;
  zippedArchive?: boolean;
  appFileName?: string;
  appMaxFiles?: string | number;
  errorFileName?: string;
  errorMaxFiles?: string | number;
}

export interface LoggerOptions {
  level?: LogLevel;
  logDir?: string;
  json?: boolean;
  redact?: string[];
  rotation?: RotationOptions;
  transports?: TransportStream[];
}

export interface LoggerFormatOptions {
  json: boolean;
  redact: string[];
}

export interface CreateLogger {
  (filename: string): import('winston').Logger;
  setLevel(level: LogLevel): void;
}