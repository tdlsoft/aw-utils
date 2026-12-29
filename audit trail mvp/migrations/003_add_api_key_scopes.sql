-- Migration 003: Add API key scoping and tenant/service isolation columns
-- Enables write-only connector keys, read-only compliance keys, and tenant/service allow-lists.

BEGIN;

ALTER TABLE audit_api_keys
    ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT ARRAY['write']::text[],
    ADD COLUMN IF NOT EXISTS allowed_service_names text[] NULL,
    ADD COLUMN IF NOT EXISTS allowed_tenant_ids bigint[] NULL;

COMMIT;
