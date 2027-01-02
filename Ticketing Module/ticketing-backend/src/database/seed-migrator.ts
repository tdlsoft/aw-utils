import * as fs from 'fs';
import * as path from 'path';
import { Sequelize } from 'sequelize-typescript';
import { SequelizeStorage, Umzug } from 'umzug';
import { seedTemplateLibrary } from '../../seeds/seed-template-library';

const SEED_LOCK_KEY = 982451654;

/**
 * One migration per .xlsx or .csv file in seeds/data/, named after the file.
 * Files starting with "~" (Excel's lock files) are ignored.
 */
function listSeedMigrations() {
  return fs
    .readdirSync(path.resolve(process.cwd(), 'seeds/data'))
    .filter((file) => /^[^~].*\.(csv|xlsx)$/i.test(file))
    .sort()
    .map((file) => ({
      name: file,
      up: async () => {
        await seedTemplateLibrary(file);
      }
    }));
}

/**
 * Runs pending seed migrations, each one once per database, under a PostgreSQL advisory lock.
 * Call after initTicketing.
 */
export async function runSeedMigrations(sequelize: Sequelize): Promise<void> {
  // The transaction pins the lock to one connection and releases it on commit or rollback.
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(`SELECT pg_advisory_xact_lock(${SEED_LOCK_KEY})`, { transaction });
    await new Umzug({
      migrations: listSeedMigrations(),
      storage: new SequelizeStorage({
        sequelize,
        // A model name of its own: with the default, Umzug reuses the engine's migration model and table.
        modelName: 'TicketingSeedMigration',
        schema: 'ticketing',
        tableName: 'ticketing_seed_migrations'
      }),
      logger: console
    }).up();
  });
}
