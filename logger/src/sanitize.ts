// Copy of value that is safe to JSON.stringify, with the values of secret keys masked
function sanitize(value: unknown, redact: Set<string>, seen = new WeakSet<object>()): unknown {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'bigint') return String(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';

  seen.add(value);
  let out: unknown;
  if ('toJSON' in value && typeof value.toJSON === 'function') {
    out = sanitize(value.toJSON(), redact, seen); // Date, Buffer, Sequelize models
  } else if (Array.isArray(value)) {
    out = value.map((item) => sanitize(item, redact, seen));
  } else {
    out = Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      redact.has(key.toLowerCase()) ? '[REDACTED]' : sanitize(item, redact, seen),
    ]));
  }
  seen.delete(value);
  return out;
}

export default sanitize;