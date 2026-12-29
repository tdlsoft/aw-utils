import { initLogger } from '@aw-utils/logger';
import { env } from '../config/env';

export const logger = initLogger({
  serviceName: 'audit-trail-service',
  minLevel: env.logLevel,
  transports: {
    console: {
      enabled: true,
      colorize: env.nodeEnv !== 'production' && env.nodeEnv !== 'test',
    },
  },
});
