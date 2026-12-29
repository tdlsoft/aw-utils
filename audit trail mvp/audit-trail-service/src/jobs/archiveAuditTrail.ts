import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { QueryTypes } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';

export interface ArchiveOptions {
  retentionMonths?: number;
  archiveDir?: string;
  dryRun?: boolean;
}

export interface ArchiveResult {
  dryRun: boolean;
  cutoffYm: string;
  archived: Array<{ partition: string; rowCount: number; filePath: string; dropped: boolean }>;
}

const PARTITION_RE = /^audit_trail_(\d{4})_(\d{2})$/;

function getCutoffYearMonth(retentionMonths: number, now: Date = new Date()): string {
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - retentionMonths, 1));
  const y = cutoff.getUTCFullYear();
  const m = cutoff.getUTCMonth() + 1;
  return `${y}_${m < 10 ? `0${m}` : m}`;
}

export function findExpiredPartitionNames(partitionNames: string[], cutoffYm: string): string[] {
  return partitionNames
    .filter((name) => {
      const match = name.match(PARTITION_RE);
      if (!match) return false;
      const ym = `${match[1]}_${match[2]}`;
      return ym < cutoffYm;
    })
    .sort();
}

async function writeGzippedJsonl(filePath: string, rows: Record<string, unknown>[]): Promise<void> {
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  const content = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length > 0 ? '\n' : '');
  const compressed = zlib.gzipSync(Buffer.from(content, 'utf8'));
  await fs.promises.writeFile(filePath, compressed);
}

/**
 * Exports monthly partitions older than `retentionMonths` into `<archiveDir>/<partition>.jsonl.gz`.
 * Drops expired partitions only when `dryRun` is false.
 */
export async function archiveExpiredPartitions(
  db: Sequelize,
  options: ArchiveOptions = {}
): Promise<ArchiveResult> {
  const retentionMonths = options.retentionMonths ?? Number(process.env.RETENTION_MONTHS ?? 96);
  const archiveDir = path.resolve(options.archiveDir ?? process.env.ARCHIVE_DIR ?? './archives');
  const dryRun = options.dryRun ?? (process.env.ARCHIVE_DRY_RUN !== 'false');
  const cutoffYm = getCutoffYearMonth(retentionMonths);

  const tables = await db.query<{ relname: string }>(
    `
    SELECT c.relname
    FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    JOIN pg_class p ON p.oid = i.inhparent
    WHERE p.relname = 'audit_trail'
    ORDER BY c.relname ASC
    `,
    { type: QueryTypes.SELECT }
  );

  const expired = findExpiredPartitionNames(
    tables.map((t) => t.relname),
    cutoffYm
  );

  const archived: ArchiveResult['archived'] = [];
  for (const partition of expired) {
    if (!PARTITION_RE.test(partition)) continue;
    const rows = await db.query<Record<string, unknown>>(`SELECT * FROM ${partition} ORDER BY occurred_at ASC`, {
      type: QueryTypes.SELECT,
    });
    const filePath = path.join(archiveDir, `${partition}.jsonl.gz`);

    if (!dryRun) {
      await writeGzippedJsonl(filePath, rows);
      await db.query(`DROP TABLE ${partition}`);
    }

    archived.push({
      partition,
      rowCount: rows.length,
      filePath,
      dropped: !dryRun,
    });
  }

  return { dryRun, cutoffYm, archived };
}
