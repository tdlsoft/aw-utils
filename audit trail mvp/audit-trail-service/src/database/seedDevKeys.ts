import { createLogger } from '../common/logger';
import { sequelize } from './sequelize';

const logger = createLogger(__filename);

const DEV_KEYS = [
  {
    name: 'core-api-dev',
    keyHash: '8ce48bf91c6ad560ef0387cc9fd2b75981f8b64fdd5b7dd252c32c402b11e7dc',
    scopes: ['write'],
  },
  {
    name: 'admin-ui-dev',
    keyHash: 'a032c1ebeb6eed1031d863b42c8c417c72347b71730f628153e643abbc18bfad',
    scopes: ['read'],
  },
  {
    name: 'diy-gap-backend',
    keyHash: '77575a1c89385f5796083ea84adf5702d15849e2427dac3521186ee486b0b313',
    scopes: ['write'],
  },
];

async function seedDevKeys(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed dev API keys when NODE_ENV=production.');
  }

  for (const key of DEV_KEYS) {
    await sequelize.query(
      `
      INSERT INTO audit_api_keys (name, key_hash, scopes)
      VALUES ($1, $2, $3)
      ON CONFLICT (key_hash) DO UPDATE
      SET scopes = EXCLUDED.scopes
      `,
      { bind: [key.name, key.keyHash, key.scopes] }
    );
  }
  logger.info(`Seeded ${DEV_KEYS.length} dev API keys`);
}

seedDevKeys()
  .catch((err) => {
    logger.error('Failed to seed dev API keys', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close();
  });
