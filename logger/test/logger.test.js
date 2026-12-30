const test = require('node:test');
const assert = require('node:assert');
const { Writable } = require('stream');
const winston = require('winston');
const { createLoggerFactory, runWithContext, setContext } = require('..');

function setup(options = {}) {
  const lines = [];
  const stream = new Writable({
    write(chunk, encoding, done) {
      lines.push(chunk.toString().trimEnd());
      done();
    },
  });
  const createLogger = createLoggerFactory({
    transports: [new winston.transports.Stream({ stream })],
    ...options,
  });
  return { createLogger, logger: createLogger('/app/controllers/demo.js'), lines };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('text line has time, level, file name, message and data', () => {
  const { logger, lines } = setup();
  logger.info('User logged in', { userId: 42 });
  assert.match(lines[0], /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} \[info\] demo\.js: User logged in \{"userId":42\}$/);
});

test('respects the level', () => {
  const { logger, lines } = setup({ level: 'warn' });
  logger.info('hidden');
  logger.debug('hidden');
  logger.warn('shown');
  assert.strictEqual(lines.length, 1);
});

test('redacts nested keys without changing the original object', () => {
  const { logger, lines } = setup();
  const data = { Password: 'a', nested: [{ authToken: 'b', passwordHash: 'c' }] };
  logger.info('x', data);
  assert.ok(!/"[abc]"/.test(lines[0]));
  assert.strictEqual(data.Password, 'a');
});

test('handles circular objects and bigint', () => {
  const { logger, lines } = setup();
  const data = { big: 10n };
  data.self = data;
  logger.info('x', data);
  assert.match(lines[0], /"big":"10","self":"\[Circular\]"/);
});

test('a module key in the data does not replace the file name', () => {
  const { logger, lines } = setup();
  logger.info('x', { module: 'other' });
  assert.match(lines[0], /demo\.js: x/);
});

test('error without an Error prints where it was called', () => {
  const { logger, lines } = setup();
  logger.error('Payment failed', { orderId: 1 });
  assert.match(lines[0], /Payment failed \{"orderId":1\}\n\s+at .*logger\.test\.js/);
});

test('error with an Error prints its stack and only the passed message', () => {
  const { logger, lines } = setup();
  logger.error('Payment failed', new Error('boom'));
  logger.error('Payment failed', { orderId: 1 }, new Error('later'));
  logger.error(new Error('alone'));
  assert.match(lines[0], /demo\.js: Payment failed\nError: boom\n\s+at /);
  assert.match(lines[1], /Payment failed \{"orderId":1\}\nError: later\n/);
  assert.match(lines[2], /demo\.js: alone\nError: alone\n/);
});

test('JSON mode writes one line with flat context fields', () => {
  const { logger, lines } = setup({ json: true });
  runWithContext({ requestId: 'r1' }, () => {
    setContext({ tenantId: 7 });
    logger.error('failed', { otp: '1234' });
  });
  const entry = JSON.parse(lines[0]);
  assert.strictEqual(entry.requestId, 'r1');
  assert.strictEqual(entry.tenantId, 7);
  assert.strictEqual(entry.module, 'demo.js');
  assert.strictEqual(entry.message, 'failed');
  assert.strictEqual(entry.data, '[{"otp":"[REDACTED]"}]');
  assert.ok(entry.stack && entry['@timestamp']);
});

test('overlapping requests keep their own context', async () => {
  const { logger, lines } = setup({ json: true });
  const handle = async (ms) => {
    await sleep(ms);
    logger.info('done');
  };
  await Promise.all([
    runWithContext({ tenantId: 7 }, () => handle(20)),
    runWithContext({ tenantId: 9 }, () => handle(5)),
  ]);
  logger.info('outside');
  assert.deepStrictEqual(lines.map((l) => JSON.parse(l).tenantId), [9, 7, undefined]);
});

test('setLevel changes existing and new loggers', () => {
  const { createLogger, logger, lines } = setup();
  logger.debug('hidden');
  createLogger.setLevel('debug');
  logger.debug('existing');
  createLogger('/app/later.js').debug('new');
  createLogger.setLevel('error');
  logger.info('hidden');
  assert.strictEqual(lines.length, 2);
});

test('setLevel rejects an unknown level and keeps the current one', () => {
  const { createLogger, logger, lines } = setup();
  assert.throws(() => createLogger.setLevel('verbos'), /Unknown log level/);
  assert.throws(() => createLogger.setLevel('toString'), /Unknown log level/);
  logger.info('still logged');
  assert.strictEqual(lines.length, 1);
});
