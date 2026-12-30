# gap-logger: design

## Context
`utils/logger.js` in the backend creates a new winston logger, with its own console and two rotating file transports, for every file that calls it. This library replaces that design with one shared logger, and adds request context so that logs can be correlated by request, user or tenant in an ELK stack.

**Scope:** the library only, in `lib/logger/`. The existing backend is not changed, and it still uses `utils/logger.js`.

## Design

| Decision | Reason |
|---|---|
| `createLoggerFactory()` is called once and returns `createLogger(filename)` | keeps the `createLogger(__filename)` usage, with one set of transports |
| Each file gets `base.child()` | cheap wrapper that adds the file name |
| The file name is stored as `loggerModule` | a `module` key in logged data cannot replace it |
| `createLogger.setLevel()` changes the shared logger | level can be raised for troubleshooting without a restart |
| Options only, no environment variables | the application decides where configuration comes from |
| Request context uses `AsyncLocalStorage` | no need to pass IDs through every function |
| `base.write` is wrapped to record time, context and call site | formatting can run later, under another request's context |
| Only named fields are written | merged metadata cannot bypass redaction |
| `data` is one string in JSON mode | avoids Elasticsearch mapping conflicts |

## Files

| File | Contains |
|---|---|
| `src/index.js` | exports: `createLoggerFactory`, `runWithContext`, `setContext` |
| `src/logger.js` | factory and `write` wrapper |
| `src/transports.js` | console and rotating files |
| `src/format.js` | text and JSON output |
| `src/sanitize.js` | safe copy and redaction |
| `src/context.js` | request context |
| `src/callSite.js` | stack of the calling code |
| `src/index.d.ts` | types |
| `test/logger.test.js` | tests (`npm test`) |

## Adopting it in the backend (not done)
1. Replace the body of `utils/logger.js` with the quick start code in `README.md`. Existing imports stay as they are.
2. Add the request context middleware in `index.js`, after `express.json()`.
3. Call `setContext` in `middlewares/auth.middleware.js`, after `req.user = userInfo`.
4. Add `LOG_DIR` and `LOG_FORMAT` to `.env.example`.

Note that log lines will change: they gain milliseconds and context, and every `error` line gets a stack trace.

## Later, only if needed
- Publishing: remove `"private": true`, choose a scoped name and a private registry.
- ESM export, other transports.
