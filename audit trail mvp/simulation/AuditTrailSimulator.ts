import crypto from 'crypto';
import {
  AuditTrailClient,
  createAuditTrailClient,
} from '../audit-trail-client/src/index';

export interface SimulatorConfig {
  baseUrl: string;
  writeKey: string;
  readKey: string;
  serviceName: string;
  tenantId: number;
}

/**
 * Standalone Host App Simulator for live demos and ad-hoc scenario testing.
 * Exercises @aw-utils/audit-trail-client against a running audit-trail-service.
 */
export class AuditTrailSimulator {
  private readonly writeClient: AuditTrailClient;
  private readonly readClient: AuditTrailClient;

  constructor(private readonly config: SimulatorConfig) {
    this.writeClient = createAuditTrailClient({
      baseUrl: config.baseUrl,
      apiKey: config.writeKey,
      serviceName: config.serviceName,
      timeoutMs: 3000,
    });

    this.readClient = createAuditTrailClient({
      baseUrl: config.baseUrl,
      apiKey: config.readKey,
      serviceName: 'admin-ui',
      timeoutMs: 3000,
    });
  }

  private logStep(step: string, title: string, data: unknown): void {
    console.log(`\n=== ${step}: ${title} ===`);
    console.log(JSON.stringify(data, null, 2));
  }

  async checkHealth(): Promise<void> {
    const res = await fetch(`${this.config.baseUrl}/health/ready`);
    const body = await res.json();
    this.logStep('1/8', 'Service Health Check (GET /health/ready)', {
      status: res.status,
      body,
    });
    if (!res.ok) {
      throw new Error(
        `audit-trail-service is not ready at ${this.config.baseUrl}. Start Docker Postgres and 'npm run dev' first.`
      );
    }
  }

  async simulateSingleAndDuplicate(): Promise<{
    eventUuid: string;
    resourceId: string;
  }> {
    const eventUuid = crypto.randomUUID();
    const occurredAt = new Date().toISOString();
    const resourceId = `SIM-TKT-${eventUuid.slice(0, 6)}`;

    const payload = {
      eventUuid,
      occurredAt,
      tenantId: this.config.tenantId,
      sourceType: 'UI' as const,
      resourceType: 'TICKET',
      resourceId,
      actorId: 'sim-user-12',
      actorRole: 'TEAM_LEAD',
      action: 'TICKET_STATUS_CHANGED',
      oldValue: { status: 'IN_REVIEW' },
      newValue: {
        status: 'DONE',
        password: 'plain_text_secret_value',
        apiKey: 'secret_api_key_value',
      },
      metadata: { source: 'AuditTrailSimulator' },
    };

    const first = await this.writeClient.saveAuditTrail(payload);
    this.logStep('2/8', 'Single Event Save (saveAuditTrail)', first);

    const duplicate = await this.writeClient.saveAuditTrail(payload);
    this.logStep(
      '3/8',
      'Idempotency / Retry Check (Same eventUuid -> duplicate: true)',
      duplicate
    );

    return { eventUuid, resourceId };
  }

  async simulateBatchUpload(): Promise<void> {
    const batchResult = await this.writeClient.saveAuditTrailBatch([
      {
        tenantId: this.config.tenantId,
        sourceType: 'CONNECTOR',
        actorId: 'sim-scanner',
        actorRole: 'SYSTEM',
        action: 'FILE_UPLOADED',
        resourceType: 'DOCUMENT',
        resourceId: `SIM-DOC-${Date.now()}-1.pdf`,
        newValue: { fileName: 'Form16.pdf', storageProvider: 'NAS' },
      },
      {
        tenantId: this.config.tenantId,
        sourceType: 'CONNECTOR',
        actorId: 'sim-scanner',
        actorRole: 'SYSTEM',
        action: 'FILE_UPLOADED',
        resourceType: 'DOCUMENT',
        resourceId: `SIM-DOC-${Date.now()}-2.pdf`,
        newValue: { fileName: 'AIS.pdf', storageProvider: 'NAS' },
      },
    ]);

    this.logStep('4/8', 'Bulk Batch Upload (saveAuditTrailBatch)', batchResult);
  }

  async simulateQueryAndRedaction(resourceId: string): Promise<void> {
    const history = await this.readClient.queryAuditTrail({
      tenantId: this.config.tenantId,
      resourceType: 'TICKET',
      resourceId,
      pageNumber: 1,
      itemsPerPage: 10,
    });

    this.logStep(
      '5/8',
      'Query Audit Trail + Secret Redaction Check (queryAuditTrail)',
      history
    );
  }

  async simulateSecurityChecks(): Promise<void> {
    // Missing or invalid API key -> 401
    const missingKeyRes = await fetch(
      `${this.config.baseUrl}/api/v1/audit-trail-events?tenantId=${this.config.tenantId}`
    );
    const missingKeyBody = await missingKeyRes.json();

    const badKeyRes = await fetch(
      `${this.config.baseUrl}/api/v1/audit-trail-events?tenantId=${this.config.tenantId}`,
      { headers: { 'x-api-key': 'invalid_random_key_123' } }
    );
    const badKeyBody = await badKeyRes.json();

    this.logStep('6/7', 'API Key Authentication Checks (401 Unauthorized)', {
      missingKey: { status: missingKeyRes.status, body: missingKeyBody },
      invalidKey: { status: badKeyRes.status, body: badKeyBody },
    });
  }

  async simulateUnreachableFallback(): Promise<void> {
    const downClient = createAuditTrailClient({
      baseUrl: 'http://127.0.0.1:59999',
      apiKey: this.config.writeKey,
      serviceName: this.config.serviceName,
      timeoutMs: 500,
      logger: { error: () => {} },
    });

    const fallback = await downClient.saveAuditTrail({
      tenantId: this.config.tenantId,
      sourceType: 'API',
      resourceType: 'TICKET',
      resourceId: 'SIM-OFFLINE',
      action: 'OFFLINE_FALLBACK_TEST',
    });

    this.logStep(
      '7/7',
      'Non-Blocking Fallback When Service Is Unreachable',
      fallback
    );
  }

  async runAll(): Promise<void> {
    console.log('Starting Audit Trail Simulation...');
    await this.checkHealth();
    const { resourceId } = await this.simulateSingleAndDuplicate();
    await this.simulateBatchUpload();
    await this.simulateQueryAndRedaction(resourceId);
    await this.simulateSecurityChecks();
    await this.simulateUnreachableFallback();
    console.log('\nSimulation completed successfully!');
  }
}
