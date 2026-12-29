import { assertValidLogLevel } from './errors';
import { LevelStatus, LogLevel, LoggerInstance, SetLevelOptions } from './types';

const registry = new Map<string, LoggerInstance>();

export function registerLogger(instance: LoggerInstance): void {
  registry.set(instance.serviceName, instance);
}

export function unregisterLogger(serviceName: string): void {
  registry.delete(serviceName);
}

export function getLogger(serviceName: string): LoggerInstance | undefined {
  return registry.get(serviceName);
}

export function getRegisteredLoggers(): LoggerInstance[] {
  return Array.from(registry.values());
}

/**
 * Updates `minLevel` on all registered logger instances in the current Node.js process.
 */
export function setGlobalLevel(level: LogLevel, options?: SetLevelOptions): LevelStatus[] {
  assertValidLogLevel(level, 'level');
  const results: LevelStatus[] = [];
  for (const logger of registry.values()) {
    results.push(logger.setLevel(level, options));
  }
  return results;
}

export async function flushAllLoggers(): Promise<void> {
  await Promise.all(Array.from(registry.values()).map((logger) => logger.flush()));
}

export async function closeAllLoggers(): Promise<void> {
  const loggers = Array.from(registry.values());
  registry.clear();
  await Promise.all(loggers.map((logger) => logger.close()));
}
