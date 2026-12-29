# **Technical Design Document**

**Generic Logger(@aw-utils/logger)**

**Version: 1.0**

***Prepared by***

**Appwizer Solutions**

#


**15 December 2026**

# 

# 

# 

# 

# 

# 

# **Document History**

 

| Version | Date | Description | Prepared By |
| :---- | :---- | :---- | :---- |
| 1.0 | 15-Dec-2026 | Initial Draft | Varad KAshwini L |

# 

# 

# 

# 

# 

# 

# 

# 

# 

# **Overview**

A lightweight, **domain-agnostic npm package** for technical and operational application logging. Any Node.js/TypeScript app or module installs @aw-utils/logger to write structured logs to **Console** and **Daily Rotating Files** (zero database dependency, so logs still work even if PostgreSQL is down).

---

## **1\. Architecture & Flow**

![][image1]    

[*Figure 1\. @aw-utils/logger Architecture Diagram*](https://drive.google.com/file/d/1x9a_C2SNPbfSxCc6U9dpZhUqLFfWetAC/view?usp=sharing)

## **2\. Setup & Configuration**

Command to install: 

```sh
npm install <repo_library>
```

You can also add the repo\_library dependency in the package.json.

**3\. Log format**   
Every log entry written to **Console** and **Rotating File** follows one consistent, human-readable \+ JSON-context format:

\<YYYY-MM-DD HH:mm:ss.SSS\> \[\<level\>\] (json\_context): file name \<message\> 

Example: 

```sh
2026-12-15 18:50:05.112 [info]  (ticketing-service-api | tenant: 100 | user:12 | DIRECT_TAX | CREATE_TICKET | 2026-12-15 18:49:05.11): Tickets created from template {"templateCode":"S01","engagementId":"ENG-502","count":38}
```

## 

## 

**4\. Exported Functions**

### 4.1 initLogger

This function will be called to Initialize the logger once when the app starts

```js
import { initcreateLogger } from '@aw-utils/logger';

export const logger = initcreateLogger({
  serviceName: 'ticketing-core-service',
  environment: process.env.NODE_ENV ?? 'production',
  minLevel: 'info', // 'debug' | 'info' | 'warn' | 'error' | 'fatal' -- optional: info
  redactFields: ['password', 'token', 'authorization', 'panNumber', 'aadhaar'], -- optional
  transports: {
    console: { enabled: true, colorize: process.env.NODE_ENV !== 'production' }, // Same format in dev & prod
    file: {
      enabled: true, -- optional
      directory: './logs', -- optional
      filenamePattern: 'app-%DATE%_%TIMESTAMP%.log',   // e.g. app-2026-12-15_00-00-00.log -- optional
      errorFilenamePattern: 'error-%DATE%_%TIMESTAMP%.log', // Dedicated file for error & fatal logs -- optional
      datePattern: 'YYYY-MM-DD_HH-mm-ss',              // Daily + size rotation with date & timestamp -- optional
      maxFileSizeMb: 50,   -- optional                          // Split if a single day exceeds 50 MB
      retentionDays: 1530,       -- optional                      // Customizable retention (e.g. 14, 30, 90, 365 days)
      compressArchived: true,                        // Gzip old rotated files
    },
  },
});
```

### 4.2 setLevel

Changes minLevel at runtime (e.g., temporarily switch to 'debug' without restarting the server)

```js
import { setLevel } from '@aw-utils/logger';
logger.setLevel(level)
```

### 4.3 debug, info, warn

These functions are used to log info at various security levels and used for different purposes like \-

* debug: Used during development or troubleshooting to trace internal decisions (e.g., workflow guard evaluation)  
* info: Records healthy, expected milestones  
* warn: Operation did not crash, but something abnormal happened that should be monitored.

```js
import { debug, info, warn } from '@aw-utils/logger';
logger.debug(message, context?)
logger.info(message, context?)
logger.warn(message, context?)
```

* message: message to log  
* context: Context is an identifier or descriptive information that developers can log as a prefix to log messages. It would be optional and would help developers correlate logs associated with a specific flow, request, or user. It is recommended that the user should pass the timestamp in the context to refer the actual timestamp when the source system actually logged the statement. Due to async nature of the log library, the the timestamp when source system logged the statement can differ from the timestamp when it was actually written into the log file.

The application can initialize the context at the beginning of a flow and store it in a shared context holder (such as a thread-local or request context). This context should be accessible from anywhere within the flow, regardless of the file or module, and can be passed to the logging function to automatically prefix log messages with the relevant context.

### 4.4 error, fatal

These functions are used to log error along with stack trace \-

* error: Something failed and returned an error to the caller or failed a background task.  
* fatal: Service cannot continue running.

```js
import { error, fatal } from '@aw-utils/logger';logger.error(message, error?, context?)
```

* message: message to log  
* error: error object from catch parameter that will be used to print a stack trace  
* context: same as mentioned under 3.2

### 4.5 httpRequest

This function will help to log structured inbound HTTP request/response log (method, path, statusCode, durationMs).

```js
import { httpRequest } from '@aw-utils/logger';

logger.httpRequest(meta)
```

* meta: Object containing inbound HTTP request/response details passed by middleware when a request finishes:

```
logger.httpRequest({
  method: 'POST',
  path: '/api/tickets/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d/transition',
  statusCode: 200,
  durationMs: 42,
  ipAddress: '10.20.1.44',
});
```

### 4.6 flush, close

This function will help to flush buffered files so as to write logs cleanly during graceful server shutdown.

```js
import { flush, close } from '@aw-utils/logger';

logger.flush()
logger.close()
```

## **5\. Automatic PII & Secret Redaction Example**

If a developer accidentally passes sensitive fields (password, token, panNumber, aadhaar) in context, @aw-utils/logger masks them before writing to **Console** or **File**:

**Input passed by code:**

```
logger.info('Client KYC sync started ${JSON.stringify({clientId: 'C-104',
  panNumber: 'ABCDE1234F',
  token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
})}', {
  serviceName: core-api,
  user: 42,
 });
```

**Stored output (File & Console):**

```
2026-12-15 16:20:00.000 [info]  (serviceName: core-api | user:42): Client KYC sync started { "clientId":"C-104","panNumber":"[REDACTED]","token":"[REDACTED]"}
```

## **6\. Automatic Request Context (Zero Parameter Passing & Concurrency-Safe)**

In a real NestJS / Express app, a single API request goes through **Middleware → Controller → Service → Package (@aw-utils/ticketing) → Repository**. You should **not** have to pass userId, deptId, action, or correlationId into every function just so it can log.

### 6.1 How It Works (AsyncLocalStorage in Node.js / contextvars in Python)

@aw-utils/logger uses Node.js's built-in **AsyncLocalStorage** (node:async\_hooks) to store the active request's context automatically across every await, Promise, and database call.

#### Step 1: Set Context Once When the Request Arrives (Middleware / NestJS Interceptor)

```
import { logger, runWithLogContext } from '@aw-utils/logger';

// NestJS / Express Middleware
app.use((req, res, next) => {
  runWithLogContext(
    {
      correlationId: req.headers['x-correlation-id'] ?? crypto.randomUUID(),
      tenantId: req.user?.tenantId,
      userId: req.user?.id,
      deptId: req.user?.deptId,
      action: `${req.method} ${req.route?.path ?? req.path}`, // e.g. "CREATE_TICKET"
    },
    () => next(),
  );
});
```

#### Step 2: Log Anywhere in Controller, Service, or Package — Zero Extra Arguments\!

```js
// Inside TicketService.ts (no req, no userId, no deptId passed as parameters!)
export async function createEngagementTickets(templateCode: string, engId: string) {
  logger.info('Starting ticket instantiation', { templateCode, engId });      // Log 1
  const result = await ticketing.createAllTicketsFromTemplate(...);
  logger.info('Tickets created successfully', { count: result.length });    // Log 2
  return result;
}
```

Every one of those logger statements **automatically** includes correlationId, tenantId, userId, deptId, and action.

### 

### 6.2 What Happens When 2 Users Call the Same API at the Exact Same Time?

Even though Node.js is **single-threaded**, **AsyncLocalStorage isolates context per async execution chain**:

* **Request A** (Priya, userId: 12, deptId: "DIRECT\_TAX", correlationId: "req-A") calls POST /api/tickets.  
* **Request B** (Amit, userId: 42, deptId: "AUDIT", correlationId: "req-B") calls POST /api/tickets at the **same millisecond**.  
* While Request A awaits PostgreSQL and Request B runs on the event loop, Node automatically switches the active AsyncLocalStorage store back and forth.  
* **Result:** Request A's 5 logs always carry userId: 12, deptId: "DIRECT\_TAX", correlationId: "req-A" and Request B's 5 logs always carry userId: 42, deptId: "AUDIT", correlationId: "req-B". **They never mix.**

*(In **Python**, the exact same isolation is achieved using Python's built-in contextvars.ContextVar, which is safe across both threads and asyncio coroutines.)*

### 6.3 Cross-Service Propagation (x-correlation-id)

When NestJS calls a Python service or enqueues a background job, pass x-correlation-id from the active log context in the outbound HTTP header (or job payload) so all logs across Node and Python share the same correlationId.

### 6.4 Performance, V8 Heap & Hot-Path Impact (AsyncLocalStorage)

Using AsyncLocalStorage avoids passing userId, deptId, action, and correlationId through every function, while keeping CPU and memory overhead minimal:

1. **Negligible Latency Impact (Pointer Swap, No Data Copying):**  
   * When a request enters middleware, runWithLogContext(context, next) calls als.run(context, next) to bind a single context object to that request's async execution chain.  
   * Whenever the request pauses on an await (e.g., waiting for PostgreSQL) and Node.js switches to another concurrent request on the event loop, it does not clone or copy data — it simply swaps an internal pointer.  
   * Inside logger.info(...), als.getStore() performs a fast, sub-microsecond pointer lookup to read the active request's context — negligible compared to millisecond database or network calls.  
2. **Minimal V8 Heap Usage (Tiny Flat Context Objects):**  
   * In Node.js, objects live on the V8 Heap. Each active request stores only a small flat object containing primitive fields (correlationId, tenantId, userId, deptId, action — roughly 200–300 bytes per request).  
   * Even with 1,000 concurrent requests running at the exact same millisecond, total heap usage is only \~200–300 KB.  
3. **Hot-Path Optimization (Zero Cost When Disabled):**  
   * In high-frequency code paths (hot paths), @aw-utils/logger checks minLevel first before calling als.getStore() or serializing JSON context.  
   * That means disabled logger.debug(...) calls in production return immediately with zero AsyncLocalStorage lookup, string formatting, or disk I/O overhead. Tight loops should still log a single summary entry after the loop rather than per iteration.  
4. **Preventing V8 Heap Leaks (Strict Rules):**  
   * Store only small IDs/strings: Never store full req/res objects, database connections, or large request/response payloads inside the log context, as they would stay pinned on the V8 heap until the request finishes.  
   * Always scope with als.run(context, next): Avoid unbounded enterWith() calls; als.run(...) guarantees the context goes out of scope and is freed by V8's garbage collector as soon as the request completes.

## **7\. Cross-Language Support: NestJS & Python**

Because @aw-utils/logger defines one **standard log format**, both Node/NestJS and Python apps produce **100% identical logs**:

| Stack | How It Connects | Context Propagation | Daily Rotation |
| :---- | :---- | :---- | :---- |
| **NestJS / Node.js** | Install @aw-utils/logger \+ LoggerModule (implements NestJS LoggerService \+ global LogContextInterceptor) | AsyncLocalStorage (node:async\_hooks) | Built-in (app-YYYY-MM-DD\_HH-mm-ss.log \+ error-\*.log, configurable retentionDays) |
| **Python (FastAPI / Scripts / Connectors)** | Use companion aw-utils\_logger Python helper (writes identical header \+ JSON context format to rotating files) | contextvars.ContextVar | Python TimedRotatingFileHandler(when="midnight", backupCount=retention\_days) |

## **8\. Standard Log Formats**

### Format 1: Primary Standard Format (Used Everywhere: Dev, Prod, Console & Rotating Files)

Human-readable header timestamp \[level\] (service \| correlationId \| user \| dept \| action): message followed by structured JSON context:

```
2026-12-15 18:50:05.112 [info]  (core-api | req-A | user:12 | DIRECT_TAX | CREATE_TICKET): Tickets created from template {"templateCode":"S01","engagementId":"ENG-502","count":38}
```

### Format 2: ELK / ECS JSON Format (For Planned ELK Stack Integration)

We will use **ELK (Elasticsearch, Logstash/Filebeat, Kibana)** later for centralized log search and dashboards. Either Filebeat/Logstash will parse Format 1 into these fields, or the logger will emit this ECS JSON format directly into ELK:

```
{
  "@timestamp": "2026-12-15T13:20:05.112Z",
  "log.level": "ERROR",
  "service.name": "core-api",
  "service.environment": "production",
  "trace.id": "req-A",
  "tenant.id": 1,
  "user.id": 12,
  "department.id": "DIRECT_TAX",
  "event.action": "CREATE_TICKET",
  "http.response.status_code": 500,
  "error.code": "NAS_UNREACHABLE",
  "message": "Failed to link Form 16 attachment from NAS",
  "error.stack_trace": "Error: ECONNREFUSED 192.168.10.25:445\n    at NasClient.stat (...)"
}
```

## **9\. Runtime log level change for a service / globally**	

Log levels can be changed at runtime in production **without restarting any service** — either for a single service or globally across all services.

### 9.1 In-Process Mechanism (@aw-utils/logger)

When initLogger({ serviceName, ... }) is called, @aw-utils/logger registers the logger instance in an internal in-memory registry (Map\<serviceName, LoggerInstance\>):

* **Per-Service (logger.setLevel):** Updates minLevel on that specific logger instance immediately in memory.

```
logger.setLevel('debug');
logger.setLevel('debug', { ttlSeconds: 900 }); // auto-reverts after 15 mins
```

* **Global In-Process (setGlobalLevel):** Iterates over all registered logger instances in the current Node.js process and calls .setLevel(level, options) on each.

```
import { setGlobalLevel } from '@aw-utils/logger';

setGlobalLevel('warn', { ttlSeconds: 900 });
```

### 9.2 Across Services (Control Endpoints)

Every running service (core-api, audit-trail-service, nas-scanner, background workers) exposes protected internal/admin endpoints:

* **POST /internal/logger/level** — Updates the active level in memory for that service by calling logger.setLevel(level, { ttlSeconds }).

```
// Request
{
  "level": "debug",
  "ttlSeconds": 900
}

// Response (200 OK)
{
  "serviceName": "core-api",
  "previousLevel": "info",
  "currentLevel": "debug",
  "revertsAt": "2026-12-21T09:05:00.000Z"
}
```

* **GET /internal/logger/level** — Returns the service's current minLevel, baseline defaultLevel, and revertsAt timestamp (if a TTL timer is active).

### 9.3 How Global Change Works Across All Services

Because every service already supports per-service setLevel via POST /internal/logger/level, a **global** log level change works by having the admin control action (or ops script) **fan out and call POST /internal/logger/level on all registered service endpoints** (calling each service's setLevel with the same level and optional ttlSeconds).

### 9.4 Precedence & Safety Rules

1. **Last Write Wins:** Setting a global level updates all services; calling POST /internal/logger/level on a specific service afterward overrides only that service without affecting others.  
2. **Auto-Revert Safety (ttlSeconds):** When enabling debug in production, pass ttlSeconds (e.g., 900 seconds). @aw-utils/logger starts a timer (clearing any previous timer) and automatically reverts minLevel back to the service's configured startup baseline (info) when the timer expires.  
3. **Zero Restart & Zero Downtime:** All updates happen in memory and take effect on the very next log call.

[image1]: <data:image/png;base64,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>