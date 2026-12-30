import { AsyncLocalStorage } from 'node:async_hooks';

export type LogContext = Record<string, unknown>;

const storage = new AsyncLocalStorage<LogContext>();

// Runs fn with its own context, which follows every await and callback started inside it
export const runWithContext = <T>(context: LogContext, fn: () => T): T => storage.run({ ...context }, fn);

// Adds fields to the current context. Does nothing outside runWithContext
export const setContext = (fields: LogContext): void => {
  const store = storage.getStore();
  if (store) Object.assign(store, fields);
};

// A copy, so a later setContext cannot change an entry that is already logged
export const getContext = (): LogContext => ({ ...(storage.getStore() ?? {}) });