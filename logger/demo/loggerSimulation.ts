import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  initLogger,
  LoggerInstance,
  runWithLogContext,
  setGlobalLevel,
} from '../src';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Interactive simulation class to demonstrate and manually test
 * all @aw-utils/logger features without needing an external project.
 *
 * Run with: npm run simulate
 */
export class LoggerSimulation {
  private readonly logger: LoggerInstance;
  private readonly logsDir: string;

  constructor(logsDir = path.resolve(process.cwd(), 'logs/simulation')) {
    this.logsDir = logsDir;

    this.logger = initLogger({
      serviceName: 'simulation-api',
      environment: 'development',
      minLevel: 'info',
      redactFields: ['gstin', 'secretKey'], // custom fields + default (password, token, authorization, panNumber, aadhaar)
      transports: {
        console: { enabled: true, colorize: true },
        file: {
          enabled: true,
          directory: this.logsDir,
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
  }

  /**
   * 1. Demonstrates PII & secret redaction (password, panNumber, aadhaar, token, custom fields).
   */
  public testRedaction(): void {
    console.log('\n=== 1. PII & Secret Redaction Simulation ===');
    this.logger.info('User KYC & Login Attempt', {
      userName: 'Ritesh',
      password: 'MySecretPassword@123',
      panNumber: 'ABCDE1234F',
      aadhaar: '1234-5678-9012',
      token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
      gstin: '27ABCDE1234F1Z5',
      nonSensitiveNote: 'This field stays visible',
    });
  }

  /**
   * 2. Demonstrates AsyncLocalStorage isolation across two concurrent requests.
   */
  public async testConcurrentRequests(): Promise<void> {
    console.log('\n=== 2. Concurrent Request Context Isolation Simulation ===');

    const requestA = runWithLogContext(
      { correlationId: 'req-A-101', tenantId: 1, userId: 12, deptId: 'DIRECT_TAX', action: 'POST /api/kyc' },
      async () => {
        this.logger.info('Request A started');
        await sleep(30);
        this.logger.info('Request A finished DB query');
      },
    );

    const requestB = runWithLogContext(
      { correlationId: 'req-B-202', tenantId: 2, userId: 42, deptId: 'AUDIT', action: 'GET /api/reports' },
      async () => {
        await sleep(10);
        this.logger.info('Request B started');
        await sleep(30);
        this.logger.info('Request B finished');
      },
    );

    await Promise.all([requestA, requestB]);
  }

  /**
   * 3. Demonstrates runtime log level change (debug ON -> auto-revert to info after TTL).
   */
  public async testRuntimeLevelAndTtl(): Promise<void> {
    console.log('\n=== 3. Runtime Level Change & Auto-Revert TTL Simulation ===');

    this.logger.debug('Debug log #1 (hidden because minLevel is info)');

    const status = this.logger.setLevel('debug', { ttlSeconds: 1 });
    console.log('Level changed:', status);

    this.logger.debug('Debug log #2 (visible now without restarting!)');

    await sleep(1100);
    console.log('Level after TTL expired:', this.logger.getLevel());
    this.logger.debug('Debug log #3 (hidden again after auto-revert)');

    // Global level check
    setGlobalLevel('warn');
    this.logger.info('Info log (hidden because global level is warn)');
    this.logger.warn('Warn log (visible at global level warn)');
    setGlobalLevel('info');
  }

  /**
   * 4. Demonstrates error logging (stack trace + error-*.log) and HTTP request logging.
   */
  public async testErrorsAndHttp(): Promise<void> {
    console.log('\n=== 4. Error Stack Trace & HTTP Request Simulation ===');

    runWithLogContext(
      { correlationId: 'req-ERR-500', userId: 99, deptId: 'GST', action: 'POST /api/upload' },
      () => {
        this.logger.httpRequest({
          method: 'POST',
          path: '/api/upload',
          statusCode: 500,
          durationMs: 87,
          ipAddress: '127.0.0.1',
        });

        const err = new Error('NAS connection refused') as Error & { token?: string };
        err.token = 'internal-nas-secret';
        this.logger.error('Document upload failed', err, { fileId: 'DOC-77', password: 'ignored' });
      },
    );
  }

  public async runAll(): Promise<void> {
    this.testRedaction();
    await this.testConcurrentRequests();
    await this.testRuntimeLevelAndTtl();
    await this.testErrorsAndHttp();

    await this.logger.flush();
    await this.logger.close();

    console.log('\n=== 5. Generated Log Files ===');
    if (fs.existsSync(this.logsDir)) {
      const files = fs.readdirSync(this.logsDir);
      for (const file of files) {
        console.log(`- ${path.join(this.logsDir, file)}`);
      }
    }
  }
}

const sim = new LoggerSimulation();
sim.runAll().catch((err) => {
  console.error('Simulation failed:', err);
  process.exit(1);
});
