import { describe, expect, it } from 'vitest';
import { buildRedactKeySet, REDACTED_VALUE, redactMessageString, redactValue } from '../src/redact';

describe('redactValue', () => {
  it('redacts default PII and secret fields deeply', () => {
    const input = {
      clientId: 'C-104',
      panNumber: 'ABCDE1234F',
      aadhaar: '1234-5678-9012',
      auth: {
        password: 'super-secret-password',
        token: 'eyJhbGciOiJIUzI1NiJ9',
        authorization: 'Bearer xyz',
      },
      items: [{ token: 'nested-token', ok: true }],
    };

    const result = redactValue(input, buildRedactKeySet());

    expect(result.clientId).toBe('C-104');
    expect(result.panNumber).toBe(REDACTED_VALUE);
    expect(result.aadhaar).toBe(REDACTED_VALUE);
    expect(result.auth.password).toBe(REDACTED_VALUE);
    expect(result.auth.token).toBe(REDACTED_VALUE);
    expect(result.auth.authorization).toBe(REDACTED_VALUE);
    expect(result.items[0].token).toBe(REDACTED_VALUE);
    expect(result.items[0].ok).toBe(true);
    // Original object must not be mutated
    expect(input.panNumber).toBe('ABCDE1234F');
  });

  it('redacts custom fields case-insensitively', () => {
    const keys = buildRedactKeySet(['apiSecret', 'gstin']);
    const result = redactValue({ ApiSecret: '123', GSTIN: '27AAA', name: 'Appwizer' }, keys);

    expect(result.ApiSecret).toBe(REDACTED_VALUE);
    expect(result.GSTIN).toBe(REDACTED_VALUE);
    expect(result.name).toBe('Appwizer');
  });

  it('handles circular references safely without throwing', () => {
    const obj: Record<string, unknown> = { name: 'node', password: 'secret' };
    obj.self = obj;

    const result = redactValue(obj, buildRedactKeySet());
    expect(result.name).toBe('node');
    expect(result.password).toBe(REDACTED_VALUE);
    expect(result.self).toBe('[Circular]');
  });

  it('redacts sensitive properties attached to Error instances', () => {
    const err = new Error('Auth failed') as Error & { token?: string };
    err.token = 'secret-jwt';

    const result = redactValue(err, buildRedactKeySet()) as unknown as Record<string, unknown>;
    expect(result.name).toBe('Error');
    expect(result.message).toBe('Auth failed');
    expect(result.token).toBe(REDACTED_VALUE);
  });

  it('redacts secrets interpolated inside raw message strings', () => {
    const keys = buildRedactKeySet();
    const jsonMsg = `Client KYC sync started ${JSON.stringify({
      clientId: 'C-104',
      panNumber: 'ABCDE1234F',
      token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature123',
    })}`;
    const maskedJson = redactMessageString(jsonMsg, keys);
    expect(maskedJson).toContain('"clientId":"C-104"');
    expect(maskedJson).toContain(`"panNumber":"${REDACTED_VALUE}"`);
    expect(maskedJson).toContain(`"token":"${REDACTED_VALUE}"`);
    expect(maskedJson).not.toContain('ABCDE1234F');
    expect(maskedJson).not.toContain('signature123');

    const headerMsg = 'Authorization failed for Bearer abc.def.ghi password=mySecretValue';
    const maskedHeader = redactMessageString(headerMsg, keys);
    expect(maskedHeader).toContain(`Bearer ${REDACTED_VALUE}`);
    expect(maskedHeader).toContain(`password=${REDACTED_VALUE}`);
    expect(maskedHeader).not.toContain('abc.def.ghi');
    expect(maskedHeader).not.toContain('mySecretValue');
  });
});
