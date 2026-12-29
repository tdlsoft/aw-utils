import 'reflect-metadata';
import { Sequelize } from 'sequelize-typescript';
import { env } from '../config/env';
import { AuditApiKeyModel, AuditTrailModel } from '../models';

export const sequelize = new Sequelize(env.databaseUrl, {
  dialect: 'postgres',
  models: [AuditTrailModel, AuditApiKeyModel],
  logging: false,
  pool: {
    max: 20,
    min: 0,
    idle: 30000,
    acquire: 5000,
  },
});
