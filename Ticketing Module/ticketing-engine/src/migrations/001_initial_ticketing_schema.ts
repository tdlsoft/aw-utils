import { QueryInterface } from 'sequelize';

/**
 * Creates the full 11-table ticketing schema, constraints, partial unique indexes, and reporting views.
 */
export async function upInitialTicketingSchema(queryInterface: QueryInterface, schema = 'ticketing'): Promise<void> {
  const s = `"${schema}"`;
  await queryInterface.sequelize.query(`
    CREATE SCHEMA IF NOT EXISTS ${s};

    CREATE TABLE IF NOT EXISTS ${s}.template_library (
      id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      code       text NOT NULL UNIQUE,
      name       text NOT NULL,
      is_active  boolean NOT NULL DEFAULT true,
      created_by bigint NOT NULL,
      updated_by bigint NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS ${s}.template_library_items (
      id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      template_library_id bigint NOT NULL REFERENCES ${s}.template_library(id),
      parent_id           bigint NULL REFERENCES ${s}.template_library_items(id),
      key                 text NOT NULL,
      title               text NOT NULL,
      sequence            integer NOT NULL DEFAULT 0,
      requires_approval   boolean NOT NULL DEFAULT false,
      approver_role       text NULL,
      created_by          bigint NOT NULL,
      updated_by          bigint NULL,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (template_library_id, key),
      CHECK (parent_id IS NULL OR parent_id <> id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.template_library_dependency (
      item_id       bigint NOT NULL REFERENCES ${s}.template_library_items(id),
      depends_on_id bigint NOT NULL REFERENCES ${s}.template_library_items(id),
      PRIMARY KEY (item_id, depends_on_id),
      CHECK (item_id <> depends_on_id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.tenant_task_templates (
      id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id           bigint NOT NULL,
      template_library_id bigint NULL REFERENCES ${s}.template_library(id),
      code                text NOT NULL,
      name                text NOT NULL,
      created_by          bigint NOT NULL,
      updated_by          bigint NULL,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_at          timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_id, code)
    );

    CREATE TABLE IF NOT EXISTS ${s}.tenant_task_template_items (
      id                       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_task_template_id  bigint NOT NULL REFERENCES ${s}.tenant_task_templates(id),
      template_library_item_id bigint NULL REFERENCES ${s}.template_library_items(id),
      parent_id                bigint NULL REFERENCES ${s}.tenant_task_template_items(id),
      key                      text NOT NULL,
      title                    text NOT NULL,
      sequence                 integer NOT NULL DEFAULT 0,
      requires_approval        boolean NOT NULL DEFAULT false,
      approver_role            text NULL,
      created_by               bigint NOT NULL,
      updated_by               bigint NULL,
      created_at               timestamptz NOT NULL DEFAULT now(),
      updated_at               timestamptz NOT NULL DEFAULT now(),
      UNIQUE (tenant_task_template_id, key),
      CHECK (parent_id IS NULL OR parent_id <> id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.task_template_dependency (
      item_id       bigint NOT NULL REFERENCES ${s}.tenant_task_template_items(id),
      depends_on_id bigint NOT NULL REFERENCES ${s}.tenant_task_template_items(id),
      PRIMARY KEY (item_id, depends_on_id),
      CHECK (item_id <> depends_on_id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.task (
      id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id               bigint NOT NULL,
      tenant_task_template_id bigint NULL REFERENCES ${s}.tenant_task_templates(id),
      subject_type            text NOT NULL,
      subject_id              text NOT NULL,
      created_by              bigint NOT NULL,
      updated_by              bigint NULL,
      created_at              timestamptz NOT NULL DEFAULT now(),
      updated_at              timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS ${s}.ticket (
      id                           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id                    bigint NOT NULL,
      task_id                      bigint NOT NULL REFERENCES ${s}.task(id),
      tenant_task_template_item_id bigint NULL REFERENCES ${s}.tenant_task_template_items(id),
      parent_id                    bigint NULL REFERENCES ${s}.ticket(id),
      title                        text NOT NULL,
      sequence                     integer NOT NULL DEFAULT 0,
      status                       text NOT NULL DEFAULT 'new'
                                   CHECK (status IN ('new','in_progress','pending_approval','on_hold','completed')),
      requires_approval            boolean NOT NULL DEFAULT false,
      approver_role                text NULL,
      assignee_id                  bigint NULL,
      due_at                       timestamptz NULL,
      metadata                     jsonb NOT NULL DEFAULT '{}'::jsonb,
      status_before_hold           text NULL
                                   CHECK (status_before_hold IS NULL OR status_before_hold IN ('new','in_progress','pending_approval')),
      hold_source_id               bigint NULL REFERENCES ${s}.ticket(id),
      auto_complete                boolean NOT NULL DEFAULT true,
      started_at                   timestamptz NULL,
      finished_at                  timestamptz NULL,
      created_by                   bigint NOT NULL,
      updated_by                   bigint NULL,
      created_at                   timestamptz NOT NULL DEFAULT now(),
      updated_at                   timestamptz NOT NULL DEFAULT now(),
      CHECK (parent_id IS NULL OR parent_id <> id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.ticket_dependency (
      item_id       bigint NOT NULL REFERENCES ${s}.ticket(id),
      depends_on_id bigint NOT NULL REFERENCES ${s}.ticket(id),
      PRIMARY KEY (item_id, depends_on_id),
      CHECK (item_id <> depends_on_id)
    );

    CREATE TABLE IF NOT EXISTS ${s}.ticket_approval (
      id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      item_id      bigint NOT NULL REFERENCES ${s}.ticket(id),
      state        text NOT NULL DEFAULT 'pending'
                   CHECK (state IN ('pending','approved','rejected','overridden','cancelled')),
      requested_by bigint NOT NULL,
      requested_at timestamptz NOT NULL DEFAULT now(),
      decided_by   bigint NULL,
      decided_at   timestamptz NULL,
      updated_by   bigint NULL,
      updated_at   timestamptz NOT NULL DEFAULT now(),
      comment      text NULL
    );

    CREATE TABLE IF NOT EXISTS ${s}.ticket_activity (
      id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      tenant_id  bigint NOT NULL,
      task_id    bigint NOT NULL REFERENCES ${s}.task(id),
      ticket_id  bigint NOT NULL REFERENCES ${s}.ticket(id),
      type       text NOT NULL
                 CHECK (type IN ('created','status_changed','field_changed','approval_decided','comment')),
      changes    jsonb NULL,
      comment    text NULL,
      cause      text NOT NULL DEFAULT 'direct'
                 CHECK (cause IN ('direct','cascade','rollup')),
      action_id  uuid NOT NULL,
      actor_id   bigint NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK (type <> 'comment' OR comment IS NOT NULL)
    );

    -- Main Indexes & Partial Unique Constraints
    CREATE INDEX IF NOT EXISTS idx_task_subject ON ${s}.task (tenant_id, subject_type, subject_id);
    CREATE INDEX IF NOT EXISTS idx_ticket_tree ON ${s}.ticket (task_id, sequence, id);
    CREATE INDEX IF NOT EXISTS idx_ticket_parent ON ${s}.ticket (parent_id);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_root_per_task ON ${s}.ticket (task_id) WHERE parent_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_ticket_assignee ON ${s}.ticket (tenant_id, assignee_id, status);
    CREATE INDEX IF NOT EXISTS idx_ticket_overdue ON ${s}.ticket (tenant_id, due_at) WHERE status <> 'completed';
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_pending_approval ON ${s}.ticket_approval (item_id) WHERE state = 'pending';
    CREATE INDEX IF NOT EXISTS idx_ticket_activity_ticket ON ${s}.ticket_activity (ticket_id, id);
    CREATE INDEX IF NOT EXISTS idx_ticket_activity_task ON ${s}.ticket_activity (task_id, id);
  `);
}
