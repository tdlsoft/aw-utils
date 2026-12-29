import * as fs from 'fs';
import * as path from 'path';

export interface AppConfig {
  nodeEnv: 'development' | 'staging' | 'production';
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  logLevel: string;
  corsOrigins: string[];
  runMigrations: boolean;
}

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

/**
 * Validates and loads required runtime configuration (fail-fast on missing values).
 */
export function loadEnvConfig(): AppConfig {
  loadDotEnvIfPresent();
  const databaseUrl = process.env.DATABASE_URL;
  const jwtSecret = process.env.JWT_SECRET;

  if (!databaseUrl) {
    throw new Error('Missing required environment variable: DATABASE_URL');
  }
  if (!jwtSecret) {
    throw new Error('Missing required environment variable: JWT_SECRET');
  }

  const nodeEnv = (process.env.NODE_ENV ?? 'development') as AppConfig['nodeEnv'];
  const port = Number(process.env.PORT ?? 8000);
  if (Number.isNaN(port) || port <= 0) {
    throw new Error('Invalid PORT environment variable');
  }

  return {
    nodeEnv,
    port,
    databaseUrl,
    jwtSecret,
    logLevel: process.env.LOG_LEVEL ?? 'info',
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    runMigrations: process.env.RUN_MIGRATIONS === 'true'
  };
}
