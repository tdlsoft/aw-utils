import * as path from 'path';
import { Sequelize } from 'sequelize-typescript';
import { createLibraryTemplates, initTicketing } from '@aw-utils/ticketing-engine';
import { loadEnvConfig } from '../src/config/env.config';
import { readCatalogue } from '../src/database/catalogue-reader';

/**
 * Loads an .xlsx or .csv task catalogue into the template library, skipping codes that already exist.
 * A relative file name is looked up in the seeds/data/ folder. The ticketing engine must be initialized.
 */
export async function seedTemplateLibrary(fileName: string): Promise<string[]> {
  const file = path.resolve(process.cwd(), 'seeds/data', fileName);
  return createLibraryTemplates(await readCatalogue(file), 1);
}

async function main(): Promise<void> {
  const fileName = process.argv[2];
  if (!fileName) {
    throw new Error('Usage: npm run seed -- "<catalogue file in seeds/data/>"');
  }
  const sequelize = new Sequelize(loadEnvConfig().databaseUrl, { dialect: 'postgres', logging: false });
  try {
    await initTicketing({ sequelize });
    const created = await seedTemplateLibrary(fileName);
    console.log(`Created ${created.length} template(s): ${created.join(', ') || 'none, all codes already exist'}`);
  } finally {
    await sequelize.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
