import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Sequelize } from 'sequelize-typescript';
import { initTicketing, runTicketingMigrations, seedTemplateLibrary } from '../engine';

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
    // Pass the host Sequelize connection into @aw-utils/ticketing
    initTicketing({ sequelize: this.sequelize, schema: 'ticketing' });
    if (process.env.RUN_MIGRATIONS === 'true') {
      await runTicketingMigrations(this.sequelize, 'ticketing');
    }
    if (process.env.RUN_SEED === 'true') {
      await seedTemplateLibrary(1);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.sequelize.close();
  }
}
