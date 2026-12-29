-- Migration 002: Create audit_api_keys table for centralized API key management
-- Stores only name, key_hash (SHA-256), and is_active for revocation.
-- Note: Development API keys are seeded separately via `npm run seed:dev-keys`.

BEGIN;

CREATE TABLE IF NOT EXISTS audit_api_keys (
    id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name               text NOT NULL,
    key_hash           text NOT NULL UNIQUE,
    is_active          boolean NOT NULL DEFAULT true,
    rate_limit_per_min int NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    revoked_at         timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_api_keys_active_hash
    ON audit_api_keys (key_hash)
    WHERE is_active = true;

-- Least privilege: audit_service_role can only read active keys
GRANT SELECT ON audit_api_keys TO audit_service_role;

COMMIT;
