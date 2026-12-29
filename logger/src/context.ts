import { AsyncLocalStorage } from 'node:async_hooks';
import { LogContext } from './types';

const als = new AsyncLocalStorage<LogContext>();

/**
 * Runs `fn` inside an isolated AsyncLocalStorage log context.
 * Only store small primitive identifiers (correlationId, tenantId, userId, deptId, action)
 * to prevent retaining large request/response objects on the V8 heap.
 */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  const existing = als.getStore();
  const merged: LogContext = existing ? { ...existing, ...context } : { ...context };
  return als.run(merged, fn);
}

/**
 * Returns the active request-scoped log context, or undefined if called outside `runWithLogContext`.
 */
export function getLogContext(): LogContext | undefined {
  return als.getStore();
}
