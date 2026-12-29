import { Sequelize } from 'sequelize-typescript';
import { sequelize as defaultSequelize } from '../database/sequelize';

export interface PartitionEnsureResult {
  created: string[];
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function buildMonthlyPartitionSpec(date: Date): {
  tableName: string;
  fromIso: string;
  toIso: string;
} {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0-indexed
  const next = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0));
  const tableName = `audit_trail_${year}_${pad2(month + 1)}`;
  const fromIso = `${year}-${pad2(month + 1)}-01 00:00:00+00`;
  const toIso = `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-01 00:00:00+00`;
  return { tableName, fromIso, toIso };
}

/**
 * Ensures monthly range partitions exist for the current month and `monthsAhead` upcoming months.
 */
export async function ensureUpcomingPartitions(
  monthsAhead: number = Number(process.env.PARTITION_MONTHS_AHEAD ?? 3),
  db: Sequelize = defaultSequelize
): Promise<PartitionEnsureResult> {
  const count = Math.max(0, Math.min(24, Math.floor(monthsAhead)));
  const now = new Date();
  const created: string[] = [];

  for (let offset = 0; offset <= count; offset++) {
    const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const { tableName, fromIso, toIso } = buildMonthlyPartitionSpec(target);

    if (!/^audit_trail_\d{4}_\d{2}$/.test(tableName)) {
      throw new Error(`Unsafe partition name generated: ${tableName}`);
    }

    await db.query(
      `CREATE TABLE IF NOT EXISTS ${tableName} PARTITION OF audit_trail FOR VALUES FROM ('${fromIso}') TO ('${toIso}')`
    );
    created.push(tableName);
  }

  return { created };
}
