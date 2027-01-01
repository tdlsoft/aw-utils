import { AuditTrailSimulator } from './AuditTrailSimulator';

// Reads AUDIT_API_KEY from the .env of the folder the command runs in
try {
  process.loadEnvFile();
} catch {
  // No .env file: use the environment as it is
}

// Change these values anytime to test different services or tenants
const simulator = new AuditTrailSimulator({
  baseUrl: process.env.AUDIT_SERVICE_URL || 'http://localhost:4010',
  apiKey: process.env.AUDIT_API_KEY || '',
  serviceName: process.env.AUDIT_SERVICE_NAME || 'core-api',
  tenantId: Number(process.env.AUDIT_TENANT_ID || 1),
});

simulator.runAll().catch((err) => {
  console.error('\nSimulation failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
