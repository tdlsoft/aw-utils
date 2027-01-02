# gap-logger

A logger for Node.js services, built on winston:

- One shared logger, with the file name on every line
- Request context (`requestId`, `userId`, `tenantId`) added automatically
- Secret keys masked
- Stack trace on every `error` line
- Daily rotating files, plus console output
- Text output for reading, or JSON for ELK

Requires Node.js 18 or later. It depends on `winston` and `winston-daily-rotate-file`.

## Quick start

### Installation

The package is published to GitHub Packages as `@tdlsoft/logger`.

**1. Log in to GitHub Packages (once per machine).** Enter your GitHub username, and a GitHub token with `read:packages` as the password:

```bash
npm login --scope=@tdlsoft --registry=https://npm.pkg.github.com --auth-type=legacy
```

npm saves the token in your user `.npmrc`. Log in again when the token expires. Never commit a token.

**2. Add an `.npmrc` file** next to your project's `package.json`, and commit it:

```ini
@tdlsoft:registry=https://npm.pkg.github.com
```

**3. Install.** If your `package.json` already lists `@aw-utils/logger`, run `npm install`. To add the logger to a project for the first time, run this once:

```bash
npm install @aw-utils/logger@npm:@tdlsoft/logger
```

In CI there is no saved login. With GitHub Actions, set `registry-url: 'https://npm.pkg.github.com'` on `actions/setup-node`, and pass `NODE_AUTH_TOKEN` to the install step. The token needs access to the package.

### Set up the logger

Create the logger **once** in your application, for example in `utils/logger.js`:

```js
const { createLoggerFactory, runWithContext, setContext } = require('@aw-utils/logger');

const createLogger = createLoggerFactory({
  level: process.env.LOG_LEVEL || undefined,
  logDir: process.env.LOG_DIR || undefined,
  json: process.env.LOG_FORMAT === 'json',
});

createLogger.runWithContext = runWithContext;
createLogger.setContext = setContext;

module.exports = createLogger;
```

Then use it in any file:

```js
const logger = require('../utils/logger')(__filename);

logger.info('User logged in', { userId: 42 });
logger.warn('Slow query', { ms: 1200 });
logger.debug('Cache state', { size: 10 });
logger.error('Payment failed', { orderId: 101 }, err);
```

Do not call `createLoggerFactory` in each file: every call creates its own console and file transports.

The library does not read environment variables. Your application passes the values in, so load them (for example with `dotenv`) before the logger is first required.

## Output

Each line has the time of the call, level, file name, context, message and data:

```
2026-12-30 10:15:02.114 [info] auth.controller.js: [requestId=9f1c userId=42] User logged in {"userId":42}
```

With `json: true`, each entry is a single JSON line:

```json
{"requestId":"9f1c","userId":42,"@timestamp":"2026-12-30T04:45:02.114Z","level":"info","module":"auth.controller.js","message":"User logged in","data":"[{\"userId\":42}]"}
```

Text mode uses the server's local time. JSON mode uses UTC.

### Errors

| Call | Stack printed |
|---|---|
| `logger.error('Failed', err)` | where `err` was thrown |
| `logger.error('Failed', { id }, err)` | where `err` was thrown, plus the data |
| `logger.error('Failed', { id })` | where `logger.error` was called |

Pass the `Error` object whenever you have one.

## Options

| Option | Default | Meaning |
|---|---|---|
| `level` | `'info'` | lowest level that is logged (`error`, `warn`, `info`, `debug`) |
| `logDir` | `./logs` | folder for log files |
| `json` | `false` | one JSON object per line |
| `redact` | `password`, `passwordHash`, `token`, `authToken`, `authorization`, `otp` | key names to mask |
| `rotation` | see below | file rotation and names |
| `transports` | console and two files | replaces all default transports |

### Rotation

| `rotation` option | Default | Meaning |
|---|---|---|
| `datePattern` | `'YYYY-MM-DD'` | how often a new file starts (`'YYYY-MM-DD-HH'` is hourly) |
| `maxSize` | none | start another file at this size, for example `'20m'` |
| `zippedArchive` | `false` | gzip old files |
| `appFileName` | `'app-%DATE%.log'` | file with all levels |
| `appMaxFiles` | `'14d'` | `'14d'` keeps 14 days, `14` keeps 14 files |
| `errorFileName` | `'error-%DATE%.log'` | file with errors only |
| `errorMaxFiles` | `'30d'` | as `appMaxFiles` |

```js
createLoggerFactory({
  rotation: { maxSize: '20m', zippedArchive: true, appFileName: 'portal-%DATE%.log' },
});
```

## Changing the level at runtime

```js
createLogger.setLevel('debug');   // and later: createLogger.setLevel('info');
```

It takes effect at once, in every file, without a restart. An unknown level throws an error.

- The error file still receives errors only.
- It changes only the running process. With several instances or PM2 cluster mode, each one has to be changed.
- A restart goes back to the `level` option.

If you call it from an HTTP endpoint, allow administrators only: `debug` output can contain sensitive data.

## Request context

Start a context for each request. In an Express app:

```js
const { randomUUID } = require('crypto');
const createLogger = require('./utils/logger');

app.use((req, res, next) => {
  const requestId = randomUUID();
  res.set('x-request-id', requestId);
  createLogger.runWithContext({ requestId }, next);
});
```

Add the user once you know who it is, for example at the end of your auth middleware:

```js
createLogger.setContext({ userId: req.user.userId, tenantId: req.user.tenantId });
```

Every line logged while handling that request now carries these fields, including lines from services and async code. Other requests are not affected.

- `setContext` does nothing outside `runWithContext`.
- Cron jobs and scripts have no request. Wrap them: `runWithContext({ job: 'digest' }, runDigest)`.
- The context stays in one process. To follow a request into another service or a queue, pass `requestId` along yourself.

## Redaction

Values are masked when the **whole key name** matches, ignoring case, at any depth. It applies to data and context, and your own objects are not changed.

It does **not** cover:

- text inside a message: `` logger.info(`OTP is ${otp}`) `` writes the OTP
- the message and stack of an `Error`
- similar names: `token` does not match `refreshToken`

Passing `redact` replaces the default list, so include the defaults you still want.

Put IDs in the context, not email addresses or other personal data.

## ELK

Set `json: true` and let Filebeat ship the files. The application then does not depend on Elasticsearch being up.

```yaml
filebeat.inputs:
  - type: filestream
    id: my-app
    paths: [/path/to/logs/app-*.log*]   # includes errors, and .log.1 files from maxSize
    prospector.scanner.exclude_files: ['\.gz$']
    parsers:
      - ndjson:
          target: ""
          overwrite_keys: true
          add_error_key: true
```

The path must match your `appFileName`. Do not ship the error file as well, or errors appear twice.

`data` is a JSON string on purpose, so that different shapes do not cause Elasticsearch mapping conflicts. Keep the type of each context field the same everywhere.

## Limitations

- `%s` style placeholders are not supported. Use template strings.
- The library attaches context by wrapping winston's internal `write` method. Run the tests after upgrading winston.

## Tests

```bash
npm test
```
