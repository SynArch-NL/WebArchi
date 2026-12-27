// The event streams of the smoke suite (tests/integration/smoke/model-events.mjs, ADR-0019) over a
// small app without a stack: how a stream is read, what makes the steps pass, and that their streams
// end and their model goes whatever became of them.

import { describe, expect, it } from 'vitest';

import { createContext } from '../../tests/integration/smoke/context.mjs';
import { modelEventSteps, openEventStream } from '../../tests/integration/smoke/model-events.mjs';
import { createRunner } from './smoke-runner.mjs';

const WEB = 'https://web.test';
const EVENTS = '/api/models/of-the-events/events';
const encoder = new TextEncoder();

/**
 * An open stream of the app: who reads it, and what it is told.
 * @typedef {{ who: string, body: ReadableStreamDefaultController<Uint8Array>, closed: boolean }} Open
 */

/** @param {string} event @param {unknown} data */
const textOf = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * An app with one model, whose streams tell what the app-api's tell. A caller's token is its role.
 * @param {{ fails?: string }} [options] the calls that answer 500, by how `PUT /path` begins
 */
function eventsApp({ fails } = {}) {
  /** @type {string[]} */
  const calls = [];
  /** @type {Open[]} */
  const streams = [];
  const grants = new Set(['owner']);
  /** @param {Open} stream @param {string} event @param {unknown} data */
  const tell = ({ body, closed }, event, data = {}) => {
    if (!closed) {
      body.enqueue(encoder.encode(textOf(event, data)));
    }
  };
  /** @param {Open} stream */
  const end = (stream) => {
    if (!stream.closed) {
      stream.closed = true;
      stream.body.close();
    }
  };
  /** @param {string} who @param {AbortSignal | null | undefined} signal */
  const open = (who, signal) => {
    const body = new ReadableStream({
      start(controller) {
        const stream = { who, body: controller, closed: false };
        signal?.addEventListener('abort', () => {
          stream.closed = true;
          controller.error(signal.reason);
        });
        streams.push(stream);
        tell(stream, 'hello', { stream: who, lastChange: null });
      },
    });
    const headers = { 'content-type': 'text/event-stream; charset=utf-8' };
    return new Response(body, { status: 200, headers });
  };
  /** @type {typeof fetch} */
  const send = async (url, init) => {
    const { pathname } = new URL(String(url));
    const headers = new Headers(init?.headers);
    const who = headers.get('authorization')?.replace('Bearer ', '') ?? 'anonymous';
    const call = `${init?.method ?? 'GET'} ${pathname}`;
    calls.push(`${who}: ${call}`);
    if (fails !== undefined && call.startsWith(fails)) {
      return Response.json({ code: 'InternalError' }, { status: 500 });
    }
    if (call === `GET ${EVENTS}`) {
      const refusal = who === 'anonymous' ? 401 : 403;
      return grants.has(who) ? open(who, init?.signal) : Response.json({}, { status: refusal });
    }
    const user = /\/access\/id of the (\w+)$/.exec(decodeURIComponent(pathname))?.[1];
    const own = streams.filter((stream) => stream.who === user);
    if (user !== undefined && init?.method === 'PUT') {
      grants.add(user);
      own.forEach((stream) => tell(stream, 'access'));
    } else if (user !== undefined) {
      grants.delete(user);
      own.forEach((stream) => tell(stream, 'access'));
      own.forEach(end);
      return new Response(null, { status: 204 });
    } else if (pathname.endsWith('/operations')) {
      const from = headers.get('x-webarchi-stream');
      streams
        .filter((stream) => stream.who !== from)
        .forEach((stream) =>
          tell(stream, 'change', {
            lastChange: { by: `iri of the ${who}` },
            operations: ['rename'],
          }),
        );
    } else if (init?.method === 'DELETE') {
      streams.forEach((stream) => tell(stream, 'deleted'));
      streams.forEach(end);
      return new Response(null, { status: 204 });
    }
    return Response.json(
      { id: 'of-the-events', version: 'one' },
      { status: call === 'POST /api/models' ? 201 : 200 },
    );
  };
  return { send, calls, streams };
}

/** @param {Parameters<typeof eventsApp>[0]} [options] */
async function runSteps(options) {
  const app = eventsApp(options);
  const { step, results } = createRunner({ log: () => undefined, logError: () => undefined });
  const admin = async () => ({ token: 'admin' });
  const context = createContext({
    step,
    fetch: app.send,
    appApiUrl: 'http://app-api.test',
    webUrl: WEB,
    readBudgetMs: 1000,
    writeBudgetMs: 1000,
    caFile: 'no-certificate',
    adminSession: { current: admin, renew: admin },
    clientCertificatesApply: () => true,
  });
  for (const role of ['nobody', 'reader', 'editor', 'owner']) {
    const user = { id: `id of the ${role}`, iri: `iri of the ${role}` };
    context.roles.keep(role, { token: role, user });
  }
  await modelEventSteps(context);
  return { ...app, results, statuses: results.map(({ status }) => status) };
}

describe('an event stream of the smoke suite', () => {
  /** @param {ReadableStream<Uint8Array>} body */
  const over = (body) =>
    openEventStream({ fetch: async () => new Response(body, { status: 200 }) }, WEB);

  it('gives its messages in order, however their bytes arrive, and then its end', async () => {
    const text = `: a comment\n\n${textOf('hello', { stream: 'é' })}${textOf('change', {})}`;
    const bytes = encoder.encode(text);
    const stream = await over(
      new ReadableStream({
        start(controller) {
          bytes.forEach((_byte, index) => controller.enqueue(bytes.slice(index, index + 1)));
          controller.close();
        },
      }),
    );
    expect(await stream.next(1000)).toEqual({ event: 'hello', data: { stream: 'é' } });
    expect(await stream.quiet(10)).toBe(false);
    expect(await stream.next(1000)).toEqual({ event: 'change', data: {} });
    expect(await stream.next(1000)).toBe('end');
  });

  it('says that nothing came, and loses nothing that comes later', async () => {
    /** @type {ReadableStreamDefaultController<Uint8Array> | undefined} */
    let later;
    const stream = await over(
      new ReadableStream({
        start(controller) {
          later = controller;
        },
      }),
    );
    expect(await stream.quiet(10)).toBe(true);
    await expect(stream.next(10)).rejects.toThrow('no message within 10 ms');
    later?.enqueue(encoder.encode(textOf('access', {})));
    expect(await stream.next(1000)).toEqual({ event: 'access', data: {} });
  });
});

describe('the steps of the event streams', () => {
  it('pass over an app that tells each stream what is for it, and leave nothing behind', async () => {
    const { results, calls, streams } = await runSteps();
    expect(results.map(({ status, error }) => [status, error])).toEqual(
      Array.from({ length: 5 }, () => ['passed', undefined]),
    );
    expect(calls.filter((call) => call.includes('DELETE /api/models/of-the-events'))).toEqual([
      'owner: DELETE /api/models/of-the-events/access/id%20of%20the%20reader',
      'owner: DELETE /api/models/of-the-events',
    ]);
    expect(streams.map(({ who, closed }) => [who, closed])).toEqual([
      ['reader', true],
      ['editor', true],
    ]);
  });

  it('go on after an edit that fails, which one step reports', async () => {
    const fails = 'POST /api/models/of-the-events/operations';
    const { statuses, results } = await runSteps({ fails });
    expect(statuses).toEqual(['passed', 'passed', 'failed', 'passed', 'passed']);
    expect(results[2]?.error).toBe('the rename by editor answered HTTP 500');
  });

  it('end their streams, and have the owner delete the model again, when the deletes failed', async () => {
    // The reader keeps its grant and its stream too: only the clean-up ends either stream.
    const fails = 'DELETE /api/models/of-the-events';
    const { statuses, calls, streams } = await runSteps({ fails });
    expect(statuses).toEqual(['passed', 'passed', 'passed', 'failed', 'failed']);
    expect(calls.slice(-2)).toEqual([`owner: ${fails}`, `owner: ${fails}`]);
    expect(streams.map(({ who, closed }) => [who, closed])).toEqual([
      ['reader', true],
      ['editor', true],
    ]);
  });

  it('delete a model that could not be shared, and open no stream of one that was not made', async () => {
    const unshared = await runSteps({
      fails: 'PUT /api/models/of-the-events/access/id%20of%20the%20reader',
    });
    expect(unshared.statuses[0]).toBe('failed');
    expect(unshared.calls.at(-1)).toBe('owner: DELETE /api/models/of-the-events');
    expect(unshared.streams.every(({ closed }) => closed)).toBe(true);

    const unmade = await runSteps({ fails: 'POST /api/models' });
    expect(unmade.statuses).toEqual(['failed', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(unmade.calls).toEqual(['owner: POST /api/models']);
  });
});
