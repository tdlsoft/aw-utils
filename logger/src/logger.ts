import path from 'node:path';
import winston from 'winston';
import buildFormat from './format';
import defaultTransports from './transports';
import callSite from './callSite';
import { getContext } from './context';
import type { LoggerOptions, CreateLogger } from './types';

const DEFAULT_REDACT = ['password', 'passwordHash', 'token', 'authToken', 'authorization', 'otp'];

// Call once per application. Returns createLogger(filename), with createLogger.setLevel(level)
function createLoggerFactory({
  level = 'info',
  logDir = path.join(process.cwd(), 'logs'),
  json = false,
  redact = DEFAULT_REDACT,
  rotation,
  transports,
}: LoggerOptions = {}): CreateLogger {
  const base = winston.createLogger({
    level,
    format: buildFormat({ json, redact }),
    transports: transports || defaultTransports(logDir, rotation),
    exitOnError: false,
  });

  // Capture time, context and call stack at the log call: formatting can run later.
  // Child loggers write through base.write, so this covers all of them.
  const write = base.write as (info: any, ...rest: any[]) => boolean;
  base.write = function (info: any, ...rest: any[]) {
    info.calledAt = new Date();
    info.context = getContext();
    if (info.level === 'error') info.callStack = callSite();
    return write.apply(this, [info, ...rest] as unknown as Parameters<typeof write>);
  };

  const createLogger = ((filename: string) => base.child({ loggerModule: path.basename(filename) })) as CreateLogger;

  // Applies at once to every logger from this factory, including ones already created.
  // Transports with their own level, such as the error file, keep it.
  createLogger.setLevel = (newLevel) => {
    if (!Object.hasOwn(base.levels, newLevel)) {
      // winston would accept an unknown level and then log nothing
      throw new Error(`Unknown log level "${newLevel}". Use one of: ${Object.keys(base.levels).join(', ')}`);
    }
    base.level = newLevel;
  };

  return createLogger;
}

export default createLoggerFactory;