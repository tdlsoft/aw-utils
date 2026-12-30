/**
 * Log Format Showcase Simulation for @aw-utils/logger
 *
 * Demonstrates both supported log formats with real live output:
 *   1. Primary Format (`format: 'text'`) — human-readable header + callerFile + trailing JSON
 *   2. ECS JSON Format (`format: 'ecs'`) — structured JSON for ELK / Kibana
 *
 * Also demonstrates:
 *   - AsyncLocalStorage context header (`(...)`)
 *   - Separate event `data` payload (`{...}`)
 *   - Message-string secret redaction (JSON, Bearer, JWT, key=value)
 *   - HTTP request log (`httpRequest`)
 *   - Error log with stack trace
 *
 * Run:
 *   npm run simulate:formats
 */

import { initLogger, runWithLogContext } from '../src';

async function runFormatSimulation(): Promise<void> {
  console.log('\n================================================================');
  console.log(' 1. PRIMARY FORMAT (format: "text") — Default Console & File');
  console.log('================================================================');
  console.log('Template: <YYYY-MM-DD HH:mm:ss.SSS> [<level>] (<context>): <callerFile> <message> {json}\n');

  const textLogger = initLogger({
    serviceName: 'core-api',
    environment: 'development',
    minLevel: 'debug',
    transports: {
      console: { enabled: true, colorize: false, format: 'text' },
      file: { enabled: false },
    },
  });

  runWithLogContext(
    {
      correlationId: 'req-DEMO-01',
      tenantId: 1,
      userId: 12,
      deptId: 'DIRECT_TAX',
      action: 'CREATE_TICKET',
    },
    () => {
      // Info with event data
      textLogger.info('Tickets created from template', {
        templateCode: 'S01',
        engagementId: 'ENG-502',
        count: 38,
      });

      // Secret interpolated directly inside raw message string (automatically masked)
      textLogger.warn(
        `Sync warning {"clientId":"C-104","panNumber":"ABCDE1234F","token":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig123456"} Bearer myRawToken password=secret123`,
      );

      // HTTP request/response log
      textLogger.httpRequest({
        method: 'POST',
        path: '/api/v1/tickets/130/transition',
        statusCode: 200,
        durationMs: 42,
        ipAddress: '10.20.1.44',
      });

      // Error with stack trace + redacted data
      const err = new Error('NAS connection refused (192.168.10.25:445)');
      textLogger.error('Failed to link Form 16 attachment', err, {
        fileId: 'DOC-77',
        apiKey: 'aw_secret_key_999',
      });
    },
  );

  await textLogger.flush();
  await textLogger.close();

  console.log('\n================================================================');
  console.log(' 2. ECS JSON FORMAT (format: "ecs") — Planned ELK / Kibana');
  console.log('================================================================\n');

  const ecsLogger = initLogger({
    serviceName: 'core-api',
    environment: 'production',
    minLevel: 'info',
    transports: {
      console: { enabled: true, colorize: false, format: 'ecs' },
      file: { enabled: false },
    },
  });

  runWithLogContext(
    {
      correlationId: 'req-DEMO-02',
      tenantId: 1,
      userId: 42,
      deptId: 'AUDIT',
      action: 'UPLOAD_DOCUMENT',
    },
    () => {
      ecsLogger.info('Document uploaded successfully', {
        fileName: 'Form16_FY26.pdf',
        sizeKb: 420,
      });

      ecsLogger.httpRequest({
        method: 'POST',
        path: '/api/v1/documents',
        statusCode: 201,
        durationMs: 65,
        ipAddress: '10.20.1.50',
      });

      ecsLogger.error('Database write failed', new Error('Connection timeout'), {
        table: 'documents',
        password: 'should-be-redacted',
      });
    },
  );

  await ecsLogger.flush();
  await ecsLogger.close();
  console.log('\nFormat simulation completed!\n');
}

runFormatSimulation().catch((err) => {
  console.error('Format simulation failed:', err);
  process.exit(1);
});
