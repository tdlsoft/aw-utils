import { format } from 'winston';
import type { Format } from 'logform';
import sanitize from './sanitize';
import type { LoggerFormatOptions } from './types';

// Key under which winston keeps the arguments passed after the message
const SPLAT = Symbol.for('splat');

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
const localTime = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;

function buildFormat({ json, redact }: LoggerFormatOptions): Format {
  const keys = new Set(redact.map((key) => key.toLowerCase()));

  return format.combine(
    format.errors({ stack: true }),
    format.printf((info) => {
      const typedInfo = info as typeof info & {
        loggerModule?: string;
        calledAt: Date;
        context?: Record<string, unknown>;
        callStack?: string;
      };
      const { level, loggerModule: module, calledAt } = typedInfo;
      const context = sanitize(typedInfo.context || {}, keys) as Record<string, unknown>;
      const splat = ((info as typeof info & Record<symbol, unknown>)[SPLAT] || []) as unknown[];

      // winston appends meta.message to the message; keep only what was passed
      let { message } = info;
      const appended = splat[0] && (splat[0] as { message?: unknown }).message;
      if (appended && String(message).endsWith(` ${appended}`)) {
        message = String(message).slice(0, -(String(appended).length + 1));
      }
      if (typeof message !== 'string') message = JSON.stringify(sanitize(message, keys)) ?? 'undefined';

      const data = splat.filter((item) => !(item instanceof Error)).map((item) => sanitize(item, keys));
      const error = splat.find((item) => item instanceof Error);
      // A real Error's stack wins; logger.error without one gets the call site
      const stack = ((error as Error | undefined)?.stack) || typedInfo.stack || typedInfo.callStack;

      // Only named fields are written, so merged metadata cannot bypass redaction
      if (json) {
        return JSON.stringify({
          ...context, // flat fields, searchable in Kibana
          '@timestamp': calledAt.toISOString(), // after context, so it cannot be overwritten
          level,
          module,
          message,
          // one string, avoids Elasticsearch mapping conflicts
          data: data.length ? JSON.stringify(data) : undefined,
          stack,
        });
      }

      const tags = Object.entries(context).map(([key, value]) => `${key}=${value}`).join(' ');
      const head = `${localTime(calledAt)} [${level}] ${module}: ${tags ? `[${tags}] ` : ''}${message}`;
      const line = [head, ...data.map((item) => JSON.stringify(item))].join(' ');
      return stack ? `${line}\n${stack}` : line;
    }),
  );
}

export default buildFormat;