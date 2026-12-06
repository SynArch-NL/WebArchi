// What the app-api's real logger writes of an error, for the tests that search the line for what it
// must not hold (#308, #384).

import { fastify } from 'fastify';

/** The fields that the logger writes of its own on every line, whatever is logged. */
const LOGGER_FIELDS = new Set(['time', 'pid', 'hostname']);

/**
 * A line of a stack in the form in which the runtime writes a frame, a place in the code and not a
 * part of the error: `    at <function> (<path>:<line>:<column>)` or `    at <path>:<line>:<column>`.
 * Any other line that begins with `at`, such as a server's answer written into a stack in that
 * form, is no frame and stays.
 */
const FRAME = /^\s+at (?:\S.* \([^()\s]+:\d+:\d+\)|[^()\s]+:\d+:\d+)$/;

/**
 * The line that the real logger writes of an error, as the routes log it, without what the logger
 * adds of its own: the time, the process, the host, and the frames of each stack. Their digits and
 * names are no part of the error, and a test that searches the line for a status code or a code of
 * a mail would find it in them, as it did in a timestamp (#384). Every other line of a stack stays:
 * the first, which repeats the error's message, and any line that only looks like a frame.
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
