import { LogContext, LogEntry, LogFormat } from './types';

function pad2(num: number): string {
  return num < 10 ? `0${num}` : `${num}`;
}

function pad3(num: number): string {
  if (num < 10) return `00${num}`;
  if (num < 100) return `0${num}`;
  return `${num}`;
}

/**
 * Formats a Date as `YYYY-MM-DD HH:mm:ss.SSS`.
 */
export function formatTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  const ms = pad3(date.getMilliseconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}.${ms}`;
}

function formatContextHeader(serviceName: string, context: LogContext): string {
  const parts: string[] = [String(context.serviceName || serviceName)];

  if (context.correlationId) {
    parts.push(String(context.correlationId));
  }

  for (const [key, value] of Object.entries(context)) {
    if (key === 'serviceName' || key === 'correlationId' || key === 'timestamp' || key === 'module') {
      continue;
    }
    if (value !== undefined && value !== null && value !== '') {
      parts.push(`${key}:${String(value)}`);
    }
  }

  if (context.timestamp) {
    parts.push(String(context.timestamp));
  }

  return parts.join(' | ');
}

/**
 * Primary human-readable + structured JSON format:
 * `<YYYY-MM-DD HH:mm:ss.SSS> [<level>] (<service | correlationId | user | dept | action>): <message> {json}`
 */
export function formatPrimaryLog(entry: LogEntry): string {
  const ts = formatTimestamp(entry.timestamp);
  const ctxHeader = formatContextHeader(entry.serviceName, entry.context);

  const moduleName =
    (typeof entry.data?.module === 'string' && entry.data.module.trim()) ||
    (typeof entry.context?.module === 'string' && entry.context.module.trim()) ||
    '';

  const payload: Record<string, unknown> = {};
  if (entry.data) {
    Object.assign(payload, entry.data);
    if (moduleName) {
      delete payload.module;
    }
  }
  if (entry.http) {
    payload.http = entry.http;
  }
  if (entry.error) {
    payload.error = {
      name: entry.error.name,
      message: entry.error.message,
      ...(entry.error.code !== undefined ? { code: entry.error.code } : {}),
    };
  }

  const hasPayload = Object.keys(payload).length > 0;
  const jsonPart = hasPayload ? ` ${JSON.stringify(payload)}` : '';
  const stackPart = entry.error?.stack ? `\n${entry.error.stack}` : '';
  const modulePart = moduleName ? `${moduleName}: ` : '';

  return `${ts} [${entry.level}] (${ctxHeader}): ${modulePart}${entry.message}${jsonPart}${stackPart}`;
}

/**
 * Elastic Common Schema (ECS) JSON format for ELK stack integration.
 */
export function formatEcsJsonLog(entry: LogEntry): string {
  const ecs: Record<string, unknown> = {
    '@timestamp': entry.timestamp.toISOString(),
    'log.level': entry.level.toUpperCase(),
    'service.name': entry.context.serviceName || entry.serviceName,
    'service.environment': entry.environment,
    message: entry.message,
  };

  if (entry.context.correlationId) {
    ecs['trace.id'] = entry.context.correlationId;
  }

  const extraContext: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry.context)) {
    if (key === 'serviceName' || key === 'correlationId' || key === 'timestamp' || key === 'module') {
      continue;
    }
    if (value !== undefined && value !== null && value !== '') {
      extraContext[key] = value;
    }
  }
  if (Object.keys(extraContext).length > 0) {
    ecs.context = extraContext;
  }

  if (entry.http) {
    ecs['http.request.method'] = entry.http.method;
    ecs['url.path'] = entry.http.path;
    ecs['http.response.status_code'] = entry.http.statusCode;
    ecs['event.duration'] = entry.http.durationMs;
    if (entry.http.ipAddress) {
      ecs['client.ip'] = entry.http.ipAddress;
    }
  }

  if (entry.error) {
    if (entry.error.code !== undefined) {
      ecs['error.code'] = entry.error.code;
    }
    ecs['error.type'] = entry.error.name;
    ecs['error.message'] = entry.error.message;
    if (entry.error.stack) {
      ecs['error.stack_trace'] = entry.error.stack;
    }
  }

  if (entry.data && Object.keys(entry.data).length > 0) {
    ecs.metadata = entry.data;
  }

  return JSON.stringify(ecs);
}

export function formatLogEntry(entry: LogEntry, format: LogFormat = 'text'): string {
  return format === 'ecs' ? formatEcsJsonLog(entry) : formatPrimaryLog(entry);
}
