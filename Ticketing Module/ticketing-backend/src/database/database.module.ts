import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Sequelize } from 'sequelize-typescript';
import { initTicketing } from '@aw-utils/ticketing-engine';
import { runSeedMigrations } from './seed-migrator';

@Global()
@Module({
  providers: [
    {
      provide: Sequelize,
      useFactory: () => {
        const databaseUrl = process.env.DATABASE_URL;
        if (!databaseUrl) {
          throw new Error('DATABASE_URL is required.');
        }
        return new Sequelize(databaseUrl, {
          dialect: 'postgres',
          logging: false
        });
      }
    }
  ],
  exports: [Sequelize]
})
export class DatabaseModule implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly sequelize: Sequelize) {}

  async onModuleInit(): Promise<void> {
    // Pass the host Sequelize connection into @aw-utils/ticketing-engine.
    // The engine applies its schema migrations, then the seed migrations load the template library.
    await initTicketing({ sequelize: this.sequelize, schema: 'ticketing' });
    await runSeedMigrations(this.sequelize);
  }

  async onModuleDestroy(): Promise<void> {
    await this.sequelize.close();
  }
}
