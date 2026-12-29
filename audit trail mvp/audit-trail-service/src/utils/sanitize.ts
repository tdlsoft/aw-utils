const SENSITIVE_KEY_PATTERN =
  /^(password|passwd|pwd|secret|token|jwt|access_?token|refresh_?token|api_?key|private_?key|client_?secret|authorization|cookie|pan_?number|pan|aadhaar|gstin)$/i;

const JWT_VALUE_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const BEARER_VALUE_PATTERN = /(Bearer\s+)([A-Za-z0-9._~+/-]+=*)/gi;

function sanitizeStringValue(value: string): string {
  return value
    .replace(BEARER_VALUE_PATTERN, '$1[REDACTED]')
    .replace(JWT_VALUE_PATTERN, '[REDACTED]');
}

/**
 * Defense-in-depth: redacts raw secrets and sensitive PII keys in JSONB payloads
 * (`oldValue`, `newValue`, and `metadata`) per Sections 3 & 6.2 of the Design Document.
 */
export function redactSensitiveFields(
  value: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }

  const sanitizeObject = (obj: unknown): unknown => {
    if (typeof obj === 'string') {
      return sanitizeStringValue(obj);
    }
    if (Array.isArray(obj)) {
      return obj.map(sanitizeObject);
    }
    if (obj !== null && typeof obj === 'object') {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (SENSITIVE_KEY_PATTERN.test(k)) {
          result[k] = '[REDACTED]';
        } else {
          result[k] = sanitizeObject(v);
        }
      }
      return result;
    }
    return obj;
  };

  return sanitizeObject(value) as Record<string, unknown>;
}
