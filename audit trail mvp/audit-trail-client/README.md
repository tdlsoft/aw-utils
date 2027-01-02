# `@aw-utils/audit-trail-client`

Lightweight, zero-dependency TypeScript/Node.js client package for publishing and querying events on the Appwizer **Audit Trail Service** (`audit-trail-service`).

- **Zero DB Coupling:** Never connects to PostgreSQL directly; communicates over HTTP REST (upgradable to a Message Queue in Phase 2 without changing caller code).
- **Non-Blocking by Default:** If `audit-trail-service` is unreachable or times out, `saveAuditTrail` and `saveAuditTrailBatch` log the error and return a fallback response instead of throwing or blocking the host application.

---

## Quick Start

To add the client to your project first, see [Integrating into Another Project](#integrating-into-another-project-step-by-step).

### 1. Initialize the Client (Once at Startup)
```ts
import { createAuditTrailClient } from '@aw-utils/audit-trail-client';

export const auditTrailClient = createAuditTrailClient({
  baseUrl: process.env.AUDIT_SERVICE_URL!, // e.g. http://localhost:4010
  apiKey: process.env.AUDIT_API_KEY!,      // Same key as the service
  serviceName: 'core-api',                 // Your application's name
  timeoutMs: 3000,                         // Optional (default: 3000 ms)
  // Optional: log failures through @aw-utils/logger
  // logger: createLogger(__filename),
  // Optional: the current request's ID, from wherever your application keeps it
  // getCorrelationId: () => requestStore.getStore()?.requestId,
});
```

### 2. Record a Single Event (`saveAuditTrail`)
Auto-generates `eventUuid` (UUID v4) and UTC `occurredAt`.
```ts
const result = await auditTrailClient.saveAuditTrail({
  tenantId: 1,
  sourceType: 'UI', // 'UI' | 'API' | 'CONNECTOR' | 'SYSTEM'
  resourceType: 'TICKET',
  resourceId: 'TKT-1004',
  actorId: '12',
  actorRole: 'TEAM_LEAD',
  action: 'TICKET_STATUS_CHANGED',
  oldValue: { customStatus: 'IN_REVIEW' },
  newValue: { customStatus: 'DONE', resolution: 'Approved by Partner' },
  metadata: { deptId: 'DIRECT_TAX', engagementId: 'ENG-501' },
});
// Success: { accepted: true, eventUuid: "...", duplicate: false }
// Unreachable fallback: { accepted: false, eventUuid: "...", errorCode: "AUDIT_SERVICE_UNREACHABLE" }
```

### 3. Record Bulk Events (`saveAuditTrailBatch`)
Ideal for high-volume connectors (NAS Scanner, Excel Reader). Supports up to **500 events** per call.
```ts
const batchResult = await auditTrailClient.saveAuditTrailBatch([
  {
    tenantId: 1,
    sourceType: 'CONNECTOR',
    actorId: '43',
    actorRole: 'ARTICLE',
    action: 'FILE_UPLOADED',
    resourceType: 'DOCUMENT',
    resourceId: 'ENG-502/Form16.pdf',
    newValue: { fileName: 'Form16.pdf', storageProvider: 'NAS' },
  },
]);
// { acceptedCount: 1, duplicateCount: 0 }
```

### 4. Query Audit History (`queryAuditTrail`)
```ts
const history = await auditTrailClient.queryAuditTrail({
  tenantId: 1,
  resourceType: 'TICKET',
  resourceId: 'TKT-1004',
  fromDate: '2026-12-01T00:00:00Z',
  toDate: '2026-12-31T23:59:59Z',
  pageNumber: 1,
  itemsPerPage: 20, // 1–100
});
```

---

## Integrating into Another Project (Step-by-Step)

1. **Get the API Key:** use the `AUDIT_API_KEY` value from `audit-trail-service/.env`. All projects share this one key.

2. **Install the Client in the Target Project:**

   The package is published to GitHub Packages as `@tdlsoft/audit-trail-client`.

   **a. Log in to GitHub Packages (once per machine).** Enter your GitHub username, and a GitHub token with `read:packages` as the password:

   ```bash
   npm login --scope=@tdlsoft --registry=https://npm.pkg.github.com --auth-type=legacy
   ```

   **b. Add an `.npmrc` file** next to your project's `package.json`, and commit it:

   ```ini
   @tdlsoft:registry=https://npm.pkg.github.com
   ```

   **c. Install.** If your `package.json` already lists `@aw-utils/audit-trail-client`, run `npm install`. To add the client to a project for the first time, run this once:

   ```bash
   npm install @aw-utils/audit-trail-client@npm:@tdlsoft/audit-trail-client
   ```

   In CI there is no saved login. With GitHub Actions, set `registry-url: 'https://npm.pkg.github.com'` on `actions/setup-node`, and pass `NODE_AUTH_TOKEN` to the install step. The token needs access to the package.

3. **Add Environment Variables to the Target Project (`.env`):**
   ```env
   AUDIT_SERVICE_URL=http://localhost:4010
   AUDIT_API_KEY=<same value as the service>
   ```

4. **Initialize Once & Call on Business Mutations:**
   - **Express / Node.js (CommonJS `.js`, e.g. `utils/auditClient.js`):**
     ```js
     const { createAuditTrailClient } = require('@aw-utils/audit-trail-client');

     const auditTrailClient = createAuditTrailClient({
       baseUrl: process.env.AUDIT_SERVICE_URL,
       apiKey: process.env.AUDIT_API_KEY,
       serviceName: '<project_name>',
       timeoutMs: 3000,
     });

     module.exports = { auditTrailClient };
     ```
     Then in any controller/service after DB commit:
     ```js
     const { auditTrailClient } = require('../utils/auditClient');
     await auditTrailClient.saveAuditTrail({ ... });
     ```

   - **NestJS (`src/audit/audit.module.ts`):**
     ```ts
     import { Global, Module } from '@nestjs/common';
     import { createAuditTrailClient } from '@aw-utils/audit-trail-client';
     import { createLogger } from '../utils/logger'; // your @aw-utils/logger factory

     export const AUDIT_TRAIL_CLIENT = 'AUDIT_TRAIL_CLIENT';

     @Global()
     @Module({
       providers: [
         {
           provide: AUDIT_TRAIL_CLIENT,
           useFactory: () =>
             createAuditTrailClient({
               baseUrl: process.env.AUDIT_SERVICE_URL!,
               apiKey: process.env.AUDIT_API_KEY!,
               serviceName: '<project_name>',
               timeoutMs: 3000,
               logger: createLogger(__filename),
             }),
         },
       ],
       exports: [AUDIT_TRAIL_CLIENT],
     })
     export class AuditModule {}
     ```
     Import `AuditModule` in `app.module.ts`, then inject `@Inject(AUDIT_TRAIL_CLIENT)` in your services and call `await this.auditClient.saveAuditTrail(...)` (or `saveAuditTrailBatch(...)` for bulk operations).

---

## Build from Source
To work on the client itself, log in as in step 2a above, then run in this folder:
```powershell
npm install
npm run build
```

---

## Correlation ID
The client sends `event.correlationId`, or else the value returned by `getCorrelationId`. It does not read it from `@aw-utils/logger`, which has no way to read its context, so keep the request ID where your application can read it (for example your own `AsyncLocalStorage`).

---

## Logger Context
To have the service tag its log lines with your request's context, pass `getLogContext`. The client calls it for each save and sends the result as `context` in the request body. It is used for logging only and is not stored. Queries (`GET`) do not send it.
```ts
getLogContext: () => ({ correlationId: requestStore.getStore()?.requestId, userId: requestStore.getStore()?.userId }),
```

---

## Event Conventions
- **`action`:** `UPPER_SNAKE_CASE` in `VERB_NOUN` form (e.g. `TICKET_STATUS_CHANGED`, `FILE_UPLOADED`).
- **`resourceType`:** Singular noun (e.g. `TICKET`, `DOCUMENT`, `INVOICE`).
- **`oldValue` / `newValue`:** Send diff-only changed fields, never full DB rows or raw secrets/passwords.
