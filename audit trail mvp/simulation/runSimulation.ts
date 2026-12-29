import { AuditTrailSimulator } from './AuditTrailSimulator';

// Change these values anytime to test different services, tenants, or keys
const simulator = new AuditTrailSimulator({
  baseUrl: process.env.AUDIT_SERVICE_URL || 'http://localhost:4010',
  writeKey: process.env.AUDIT_WRITE_KEY || 'aw_write_dev_core_api_key',
  readKey: process.env.AUDIT_READ_KEY || 'aw_read_dev_admin_key',
  serviceName: process.env.AUDIT_SERVICE_NAME || 'core-api',
  tenantId: Number(process.env.AUDIT_TENANT_ID || 1),
});

simulator.runAll().catch((err) => {
  console.error('\nSimulation failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
