export * from './types';
export * from './errors';
export { buildRedactKeySet, redactValue, redactMessageString, REDACTED_VALUE } from './redact';
export {
  formatTimestamp,
  formatPrimaryLog,
  formatEcsJsonLog,
  formatLogEntry,
} from './formatters';

export { runWithLogContext, getLogContext } from './context';
export {
  initLogger,
  createModuleLogger,
  setLevel,
  debug,
  info,
  warn,
  error,
  fatal,
  httpRequest,
  flush,
  close,
} from './logger';
export {
  registerLogger,
  unregisterLogger,
  getLogger,
  getRegisteredLoggers,
  setGlobalLevel,
  flushAllLoggers,
  closeAllLoggers,
} from './registry';
export { ConsoleTransport } from './transports/console';
export { RotatingFileTransport } from './transports/rotatingFile';
export {
  CORRELATION_ID_HEADER,
  createExpressLogMiddleware,
  getOutboundCorrelationHeaders,
  createLevelControlHandlers,
} from './middleware/expressContext';
export type {
  HttpRequestLike,
  HttpResponseLike,
  NextFunctionLike,
  ExpressLogMiddlewareOptions,
} from './middleware/expressContext';
export {
  AwLoggerService,
  createLogContextInterceptor,
  createAwLoggerModuleConfig,
} from './nestjs/nestjsAdapter';
export type {
  NestLoggerServiceLike,
  NestExecutionContextLike,
  NestCallHandlerLike,
  NestLogContextInterceptorOptions,
} from './nestjs/nestjsAdapter';
