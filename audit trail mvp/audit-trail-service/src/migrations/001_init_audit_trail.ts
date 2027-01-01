import { Sequelize } from 'sequelize';

const sql = `
-- Migration 001: Independent Audit Trail Service (Appwizer Solutions)
-- Creates partitioned append-only audit_trail table, indexes, initial partitions, and least-privilege service role.

BEGIN;

-- 1. Main Partitioned Append-Only Table
CREATE TABLE IF NOT EXISTS audit_trail (
    id              bigint GENERATED ALWAYS AS IDENTITY,
    event_uuid      uuid NOT NULL,
    tenant_id       bigint NOT NULL,
    service_name    text NOT NULL,
    source_type     text NOT NULL CHECK (source_type IN ('UI', 'API', 'CONNECTOR', 'SYSTEM')),
    resource_type   text NOT NULL,
    resource_id     text NOT NULL,
    actor_id        text NULL,
    actor_role      text NULL,
    action          text NOT NULL,
    old_value       jsonb NULL,
    new_value       jsonb NULL,
    metadata        jsonb NOT NULL DEFAULT '{}'::jsonb,
    correlation_id  text NULL,
    occurred_at     timestamptz NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (id, occurred_at),
    UNIQUE (event_uuid, occurred_at)
) PARTITION BY RANGE (occurred_at);

-- 2. Query & Traceability Indexes
CREATE INDEX IF NOT EXISTS idx_audit_tenant_resource
    ON audit_trail (tenant_id, resource_type, resource_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_tenant_actor
    ON audit_trail (tenant_id, actor_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_correlation
    ON audit_trail (correlation_id)
    WHERE correlation_id IS NOT NULL;

-- 3. Monthly Partitions (2026-12 through 2027-06) + DEFAULT safety partition
CREATE TABLE IF NOT EXISTS audit_trail_2026_12 PARTITION OF audit_trail
    FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_01 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_02 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-02-01 00:00:00+00') TO ('2027-03-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_03 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-03-01 00:00:00+00') TO ('2027-04-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_04 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-04-01 00:00:00+00') TO ('2027-05-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_05 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-05-01 00:00:00+00') TO ('2027-06-01 00:00:00+00');

CREATE TABLE IF NOT EXISTS audit_trail_2027_06 PARTITION OF audit_trail
    FOR VALUES FROM ('2027-06-01 00:00:00+00') TO ('2027-07-01 00:00:00+00');

-- Safety partition so inserts never fail at month/year boundaries
CREATE TABLE IF NOT EXISTS audit_trail_default PARTITION OF audit_trail DEFAULT;

-- 4. Least-Privilege Immutability Role for audit-trail-service
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_service_role') THEN
        CREATE ROLE audit_service_role WITH LOGIN PASSWORD 'audit_service_pass';
    END IF;
END
$$;

GRANT CONNECT ON DATABASE audit_trail_db TO audit_service_role;
GRANT USAGE ON SCHEMA public TO audit_service_role;
GRANT INSERT, SELECT ON audit_trail TO audit_service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_trail FROM audit_service_role;

COMMIT;
`;

/**
 * Forward-only Umzug migration executing the partitioned audit_trail DDL.
 */
export async function up({ context: sequelize }: { context: Sequelize }): Promise<void> {
  await sequelize.query(sql);
}
