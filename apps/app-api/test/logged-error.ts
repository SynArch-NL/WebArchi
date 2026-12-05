// What the app-api's real logger writes of an error, for the tests that search the line for what it
// must not hold (#308, #384).

import { fastify } from 'fastify';

/** The fields that the logger writes of its own on every line, whatever is logged. */
const LOGGER_FIELDS = new Set(['time', 'pid', 'hostname']);

/** A line of a stack that names a frame: a place in the code, not a part of the error. */
const FRAME = /^\s+at /;

/**
 * The line that the real logger writes of an error, as the routes log it, without what the logger
 * adds of its own: the time, the process, the host, and the frames of each stack. Their digits and
 * names are no part of the error, and a test that searches the line for a status code or a code of
 * a mail would find it in them, as it did in a timestamp (#384). The first line of a stack, which
 * repeats the error's message, stays.
 */
export function loggedError(error: unknown): string {
  const lines: string[] = [];
  const app = fastify({
    logger: { level: 'info', stream: { write: (raw: string) => lines.push(raw) } },
  });
  app.log.error({ err: error }, 'the code could not be mailed');
  const written = JSON.parse(lines.join('')) as Record<string, unknown>;
  return JSON.stringify(
    Object.fromEntries(Object.entries(written).filter(([key]) => !LOGGER_FIELDS.has(key))),
    (key, value: unknown) =>
      key === 'stack' && typeof value === 'string'
        ? value
            .split('\n')
            .filter((line) => !FRAME.test(line))
            .join('\n')
        : value,
  );
}
