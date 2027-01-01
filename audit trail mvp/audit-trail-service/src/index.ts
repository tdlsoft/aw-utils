import { app } from './app';
import { createLogger } from './common/logger';
import { env } from './config/env';
import { sequelize } from './database/sequelize';

const logger = createLogger(__filename);

const server = app.listen(env.port, () => {
  logger.info('audit-trail-service started', {
    port: env.port,
    nodeEnv: env.nodeEnv,
    loadedApiKeys: env.apiKeys.length,
  });
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info('Graceful shutdown initiated', { signal });

  server.close(async (closeErr) => {
    if (closeErr) {
      logger.error('Error closing HTTP server', closeErr);
    }

    try {
      await sequelize.close();
      logger.info('PostgreSQL Sequelize pool closed cleanly');
      process.exit(closeErr ? 1 : 0);
    } catch (poolErr) {
      logger.error('Error closing Sequelize pool', poolErr);
      process.exit(1);
    }
  });

  // Force exit if in-flight requests hang beyond 10s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
