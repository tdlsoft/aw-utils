import { DEFAULT_REDACT_FIELDS } from './types';

export const REDACTED_VALUE = '[REDACTED]';

export function buildRedactKeySet(customFields?: string[]): Set<string> {
  const keys = new Set<string>();
  for (const field of DEFAULT_REDACT_FIELDS) {
    keys.add(field.toLowerCase());
  }
  if (customFields) {
    for (const field of customFields) {
      if (typeof field === 'string' && field.trim().length > 0) {
        keys.add(field.trim().toLowerCase());
      }
    }
  }
  return keys;
}

/**
 * Deeply clones and redacts sensitive fields from any value.
 * Safe against circular references, Error instances, Dates, and nested arrays/objects.
 */
export function redactValue<T>(
  value: T,
  redactKeys: Set<string> = buildRedactKeySet(),
  seen: WeakSet<object> = new WeakSet(),
): T {
  if (value === null || value === undefined) {
    return value;
  }

  const valueType = typeof value;
  if (valueType !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }

  if (value instanceof Error) {
    if (seen.has(value)) {
      return '[Circular]' as unknown as T;
    }
    seen.add(value);
    const serialized: Record<string, unknown> = {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
    const errRecord = value as unknown as Record<string, unknown>;
    for (const key of Object.keys(errRecord)) {
      if (redactKeys.has(key.toLowerCase())) {
        serialized[key] = REDACTED_VALUE;
      } else {
        serialized[key] = redactValue(errRecord[key], redactKeys, seen);
      }
    }
    return serialized as unknown as T;
  }

  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return '[Circular]' as unknown as T;
  }
  seen.add(obj);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, redactKeys, seen)) as unknown as T;
  }

  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(input)) {
    if (redactKeys.has(key.toLowerCase())) {
      output[key] = REDACTED_VALUE;
    } else {
      output[key] = redactValue(input[key], redactKeys, seen);
    }
  }

  return output as T;
}

const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const BEARER_PATTERN = /(Bearer\s+)([A-Za-z0-9._~+/-]+=*)/gi;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redacts secrets/PII interpolated directly into a raw log message string
 * (e.g. stringified JSON, key=value, key: value, Bearer tokens, and JWTs).
 */
export function redactMessageString(
  message: string,
  redactKeys: Set<string> = buildRedactKeySet(),
): string {
  if (!message) {
    return message;
  }

  let output = message.replace(BEARER_PATTERN, `$1${REDACTED_VALUE}`);
  output = output.replace(JWT_PATTERN, REDACTED_VALUE);

  if (redactKeys.size === 0) {
    return output;
  }

  const escapedKeys = Array.from(redactKeys).map(escapeRegex).join('|');
  // Matches JSON-like "key": "value" / 'key': 'value'
  const jsonPairPattern = new RegExp(
    `(["'](?:${escapedKeys})["']\\s*:\\s*)(["'])(?:\\\\.|(?!\\2).)*\\2`,
    'gi',
  );
  output = output.replace(jsonPairPattern, `$1$2${REDACTED_VALUE}$2`);

  // Matches unquoted key=value or key: value tokens
  const kvPattern = new RegExp(
    `\\b((?:${escapedKeys})\\s*[:=]\\s*)([^\\s,;"'\\}\\]]+)`,
    'gi',
  );
  output = output.replace(kvPattern, (_, prefix: string, val: string) => {
    if (val === REDACTED_VALUE || val.startsWith('"') || val.startsWith("'")) {
      return `${prefix}${val}`;
    }
    return `${prefix}${REDACTED_VALUE}`;
  });

  return output;
}
