# `@aw-utils/logger`

Lightweight, domain-agnostic structured logger for Node.js/TypeScript with zero database dependencies, automatic PII/secret redaction, `AsyncLocalStorage` request context, and daily + size-based rotating log files.

## Installation

```bash
npm install @aw-utils/logger
```
*(For local development: `"@aw-utils/logger": "file:../logger"` in `package.json`)*

## Quick Start (Pass Only the Params Your Project Needs)

```ts
import {
  initLogger,
  createExpressLogMiddleware,
  getOutboundCorrelationHeaders,
  setGlobalLevel,
} from '@aw-utils/logger';

export const logger = initLogger({
  serviceName: 'core-api',
  minLevel: 'info',
  transports: {
    console: { enabled: true, colorize: process.env.NODE_ENV !== 'production' },
    file: {
      enabled: true,
      directory: './logs',
      filenamePattern: 'app-%DATE%.log',
      errorFilenamePattern: 'error-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      errorMaxFiles: '30d',
      maxFileSizeMb: 50,
      compressArchived: true,
    },
  },
});

// Express / NestJS middleware
app.use(createExpressLogMiddleware({ logger, logHttpRequests: true }));

// Log anywhere without passing req/userId/correlationId
logger.info('Order created', { orderId: 'ORD-101', panNumber: 'ABCDE1234F' });

// Propagate x-correlation-id to downstream services
fetch('http://worker/run', { headers: { ...getOutboundCorrelationHeaders() } });

// Runtime level change with auto-revert
logger.setLevel('debug', { ttlSeconds: 900 });
setGlobalLevel('warn', { ttlSeconds: 300 });
```

## Scripts

```bash
npm run build      # Compile TypeScript to dist/
npm run typecheck  # Strict type check
npm test           # Run Vitest unit & integration tests
npm run simulate   # Run interactive LoggerSimulation demo
```

## Testing & Simulation

### 1. Automated Unit & Integration Tests (Vitest)
Run the full test suite (`test/*.test.ts`):
```bash
npm test
```
Covers PII redaction, `AsyncLocalStorage` request isolation, runtime `setLevel` + TTL auto-revert, rotating file + gzip + retention cleanup, and primary/ECS formatters.

### 2. Interactive Simulation Test (`demo/loggerSimulation.ts`)
To visually demonstrate or manually test all logger features without setting up another project:
1. *(Optional)* Edit `demo/loggerSimulation.ts` to customize test inputs (`password`, `panNumber`, `aadhaar`, `token`, `redactFields`, `ttlSeconds`, etc.).
2. Run the simulation:
   ```bash
   npm run simulate
   ```
3. Verify the terminal output and the generated log files under `logs/simulation/`:
   - `app-YYYY-MM-DD.log` (all logs)
   - `error-YYYY-MM-DD.log` (errors with stack traces)
