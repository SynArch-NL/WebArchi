// The answers that the router and the HTTP parser give before any hook or route runs, in the error
// shape (development agreements §7, issue #373): a parameter of a path above the router's limit
// (414 PathParameterTooLong) and a malformed percent-encoding (400 InvalidRequest), to every
// caller and with the request's two lines in the log; and a request that the parser cannot read
// (400 InvalidRequest, 408 RequestTimeout, 431 RequestHeadersTooLarge), over a real connection,
// which closes after the answer, also when the parser read the request's headers and failed on its
// body. No message names a part of the request. Over HealthyData in memory, in the app with end
// users behind a trusted proxy, as an installation runs it, whose log takes the client and the host
// from what that proxy forwards and not from what another peer does; the stream of events, which an
// answer of the parser must not cut into, in the app with the owner of a model signed in.
//
// Three refusals that Node's server and Fastify gave themselves are the app-api's first hook, in
// the error shape with the request's method and path (#443): a request of HTTP 1.1 without `Host`
// (400 InvalidRequest), an `Expect` that Node does not know (417 ExpectationFailed), and a request
// on an open connection while the app-api closes (503 ShuttingDown), each over a real connection.
// With origins of another shell, such a refusal carries the CORS headers, the CORS hook answers
// every OPTIONS itself, and the router's refusal comes first; every answer to a request without
// `Host` closes its connection.

import { connect, type AddressInfo, type Socket } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { EARLY_REFUSALS, parserAnswer } from '../src/framework-answers.ts';
import { operationsApp, type OperationsApp } from './operations-app.ts';
import { rulesModel } from './rules-model.ts';

/** A line of the log, as the logger wrote it. */
interface LogLine {
  readonly level: number;
  readonly msg?: string;
  readonly reqId?: string;
  readonly req?: { readonly url?: string; readonly host?: string; readonly remoteAddress?: string };
  readonly res?: { readonly statusCode?: number };
  readonly responseTime?: number;
  readonly raw: string;
}

const WARN = 40;
/** A parameter of exactly the router's limit, and one code unit more. */
const AT_LIMIT = 'a'.repeat(400);
const ABOVE_LIMIT = 'b'.repeat(401);

let withUsers: OperationsApp;
/** The app over a model whose owner is signed in, for the stream of events. */
let withOwner: OperationsApp;
let port = 0;
let streamPort = 0;
const lines: LogLine[] = [];

beforeAll(async () => {
  withUsers = await operationsApp([], {
    log: {
      level: 'info',
      stream: {
        write: (raw: string) => {
          lines.push({ ...(JSON.parse(raw) as LogLine), raw });
        },
      },
    },
    access: {},
    // The web's proxy, from which the requests of the tests come, as every stack sets it.
    trustProxy: ['127.0.0.1'],
  });
  await withUsers.app.listen({ host: '127.0.0.1', port: 0 });
  port = (withUsers.app.server.address() as AddressInfo).port;
  withOwner = await operationsApp([['m1', rulesModel()]], {
    events: { heartbeatMs: 60_000, recheckMs: 60_000 },
  });
  await withOwner.app.listen({ host: '127.0.0.1', port: 0 });
  streamPort = (withOwner.app.server.address() as AddressInfo).port;
}, 60_000);

afterAll(async () => {
  for (const { app } of [withUsers, withOwner]) {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  }
});

beforeEach(() => {
  lines.length = 0;
});

/** The error shape of an answer, with the timestamp of any time. */
function shape(statusCode: number, code: string, message: string, method: string, path: string) {
  return { statusCode, code, message, method, path, timestamp: expect.any(String) as string };
}

/** The refusal of `refusal`, in the error shape, for a request of `method` to `path`. */
function refused(
  refusal: (typeof EARLY_REFUSALS)[keyof typeof EARLY_REFUSALS],
  method: string,
  path: string,
) {
  return shape(refusal.statusCode, refusal.code, refusal.message, method, path);
}

/** What a connection received, and whether the app closed it, from the bytes that it sent. */
interface Exchange {
  readonly received: string;
  readonly closed: boolean;
}

/**
 * Opens a connection, sends `text`, and reads until the app closes the connection; one still open
 * after two seconds is reported open. `then` sends more once the received text holds `after`.
 */
function exchange(
  to: number,
  text: string,
  then?: { readonly after: string; readonly send: string },
): Promise<Exchange> {
  return new Promise((resolve) => {
    const socket = connect(to, '127.0.0.1');
    let received = '';
    let sentMore = false;
    const timer = setTimeout(() => {
      resolve({ received, closed: false });
      socket.destroy();
    }, 2000);
    socket.on('data', (data: Buffer) => {
      received += data.toString('utf8');
      if (then !== undefined && !sentMore && received.includes(then.after)) {
        sentMore = true;
        socket.write(then.send);
      }
    });
    // ECONNRESET or EPIPE once the app has closed the connection.
    socket.on('error', () => undefined);
    socket.on('close', () => {
      clearTimeout(timer);
      resolve({ received, closed: true });
    });
    socket.write(text);
  });
}

/** The status and the body of the one answer that a connection received. */
function answerOf({ received }: Exchange): { status: number; body: unknown; head: string } {
  const end = received.indexOf('\r\n\r\n');
  const head = received.slice(0, end);
  return {
    status: Number(/^HTTP\/1\.1 (\d{3}) /.exec(head)?.[1]),
    body: JSON.parse(received.slice(end + 4)),
    head,
  };
}

describe("the router's refusal of a path", () => {
  const LONG = [
    ['GET', `/api/models/${ABOVE_LIMIT}`],
    ['DELETE', `/api/models/${ABOVE_LIMIT}`],
    ['GET', `/api/models/m1/concepts/${ABOVE_LIMIT}`],
    ['GET', `/api/models/m1/views/${ABOVE_LIMIT}/image?format=svg`],
    ['POST', `/api/models/${ABOVE_LIMIT}/operations`],
    ['GET', `/api/users/${ABOVE_LIMIT}`],
  ] as const;

  it('answers a parameter above 400 code units with 414 PathParameterTooLong in the error shape, before the session is asked for', async () => {
    for (const [method, url] of LONG) {
      const response = await withUsers.app.inject({ method, url });
      const what = `${method} ${url.slice(0, 40)}`;
      expect(response.statusCode, what).toBe(414);
      expect(response.headers['content-type'], what).toBe('application/json; charset=utf-8');
      expect(response.json(), what).toEqual(
        shape(414, 'PathParameterTooLong', 'A parameter in the path is too long', method, url),
      );
      // The path is in its field alone, as in every answer of the shape, not in the message.
      expect(response.body.split(ABOVE_LIMIT), what).toHaveLength(2);
      expect(response.headers['set-cookie'], what).toBeUndefined();
      expect(response.headers['www-authenticate'], what).toBeUndefined();
    }
  });

  it('passes a parameter of 400 code units on to the hooks, which ask for the session', async () => {
    for (const url of [`/api/models/${AT_LIMIT}`, `/api/models/m1/concepts/${AT_LIMIT}`]) {
      const response = await withUsers.app.inject({ method: 'GET', url });
      expect(response.statusCode, url).toBe(401);
      expect(response.json(), url).toMatchObject({ code: 'Unauthenticated' });
    }
  });

  it('answers a malformed percent-encoding with 400 InvalidRequest in the error shape, also on a path of no route', async () => {
    for (const [method, url] of [
      ['GET', '/api/models/%'],
      ['GET', '/api/models/m1/concepts/%zz'],
      ['PUT', '/api/models/m1/views/a%2'],
      ['POST', '/api/models/%E0%A4%A/operations'],
      ['GET', '/nothing/%'],
    ] as const) {
      const response = await withUsers.app.inject({ method, url });
      expect(response.statusCode, url).toBe(400);
      expect(response.json(), url).toEqual(
        shape(400, 'InvalidRequest', 'The path of the request is not a valid address', method, url),
      );
    }
  });

  it('closes the connection after the answer to a request that announced a body, which is not read', async () => {
    const announced = 64 * 1024 * 1024;
    const sent = await exchange(
      port,
      [
        `POST /api/models/${ABOVE_LIMIT}/operations HTTP/1.1`,
        'host: 127.0.0.1',
        'content-type: application/json',
        `content-length: ${String(announced)}`,
        '',
        '{"type":',
      ].join('\r\n'),
    );
    expect(sent.closed).toBe(true);
    const answer = answerOf(sent);
    expect(answer.status).toBe(414);
    expect(answer.head.toLowerCase()).toContain('connection: close');
    // A request without a body keeps its connection.
    const kept = await withUsers.app.inject({ method: 'GET', url: `/api/models/${ABOVE_LIMIT}` });
    expect(kept.headers.connection).not.toBe('close');
  });

  it('logs the request as it comes in, by its path without the query, and as it ends, and nothing more', async () => {
    const url = `/api/models/m1/concepts/${ABOVE_LIMIT}?secret=Text-of-the-query`;
    const before = performance.now();
    const response = await withUsers.app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(414);
    await vi.waitFor(() => {
      expect(lines.map((line) => line.msg)).toContain('request completed');
    });
    const elapsed = performance.now() - before;
    expect(lines.map((line) => line.msg)).toEqual(['incoming request', 'request completed']);
    const [incoming, completed] = lines;
    expect(incoming?.req?.url).toBe(`/api/models/m1/concepts/${ABOVE_LIMIT}`);
    expect(completed?.reqId).toBe(incoming?.reqId);
    expect(completed?.res?.statusCode).toBe(414);
    // The time of the answer, which Fastify's `reply.elapsedTime` has as 0 for such a request: a
    // part of the time that the test waited for it, not a reading of a clock.
    expect(completed?.responseTime).toBeGreaterThan(0);
    expect(completed?.responseTime).toBeLessThanOrEqual(elapsed);
    expect(lines.every((line) => line.level < WARN)).toBe(true);
    expect(lines.some((line) => line.raw.includes('Text-of-the-query'))).toBe(false);
  });

  /**
   * A routed request, which the hooks refuse, an unknown route, and the router's two refusals,
   * whose request Fastify builds without the trusted proxy.
   */
  const LOGGED = [
    '/api/models/m1',
    '/api/nothing',
    `/api/models/${ABOVE_LIMIT}`,
    '/api/models/%zz',
  ];
  /**
   * The headers that the proxy sends: the address that connected to it last, after one that this
   * client wrote itself, and the host that it was asked for last; `Host` names the app-api.
   */
  const FORWARDED = {
    host: 'app-api.example.org',
    'x-forwarded-for': '198.51.100.9, 203.0.113.7',
    'x-forwarded-host': 'other.example.org, web.example.org',
  };

  /** The request of the line `incoming request` of a request from `remoteAddress`. */
  async function incoming(url: string, remoteAddress: string) {
    lines.length = 0;
    await withUsers.app.inject({ method: 'GET', url, headers: FORWARDED, remoteAddress });
    await vi.waitFor(() => {
      expect(lines.map((line) => line.msg)).toContain('request completed');
    });
    return lines.find((line) => line.msg === 'incoming request')?.req;
  }

  it('logs the client and the host that the trusted proxy names, as for a routed request', async () => {
    // The last of each that the proxy forwards: the address that connected to it, which it does
    // not trust, and the host that it was asked for.
    for (const url of LOGGED) {
      expect(await incoming(url, '127.0.0.1'), url).toMatchObject({
        host: 'web.example.org',
        remoteAddress: '203.0.113.7',
      });
    }
  });

  it('logs the address and the host of the connection from a peer that it does not trust, whatever that one forwards', async () => {
    for (const url of LOGGED) {
      expect(await incoming(url, '192.0.2.1'), url).toMatchObject({
        host: 'app-api.example.org',
        remoteAddress: '192.0.2.1',
      });
    }
  });
});

describe("the HTTP parser's answer to a request that it cannot read", () => {
  const UNREADABLE = {
    'an unknown method': 'FETCHALL /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n',
    'a content-length that is no number':
      'POST /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: many\r\n\r\n',
    'two content-lengths':
      'POST /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: 1\r\ncontent-length: 2\r\n\r\nab',
    'a request line that is not HTTP': 'Text-of-the-request\r\n\r\n',
  };

  for (const [what, text] of Object.entries(UNREADABLE)) {
    it(`answers ${what} with 400 InvalidRequest in the error shape, and closes the connection`, async () => {
      const sent = await exchange(port, text);
      expect(sent.closed).toBe(true);
      const answer = answerOf(sent);
      expect(answer.status).toBe(400);
      expect(answer.head).toMatch(/^HTTP\/1\.1 400 Bad Request\r\n/);
      expect(answer.head.toLowerCase()).toContain('content-type: application/json; charset=utf-8');
      expect(answer.body).toEqual(
        shape(400, 'InvalidRequest', 'The request is not valid HTTP', '', ''),
      );
      expect(sent.received).not.toContain('FETCHALL');
      expect(sent.received).not.toContain('Text-of-the-request');
    });
  }

  it('answers headers beyond the limit, and an address beyond it, with 431 RequestHeadersTooLarge in the error shape', async () => {
    for (const text of [
      `GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\nx-large: ${'c'.repeat(17 * 1024)}\r\n\r\n`,
      `GET /api/models/${'d'.repeat(17 * 1024)} HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n`,
    ]) {
      const sent = await exchange(port, text);
      expect(sent.closed).toBe(true);
      const answer = answerOf(sent);
      expect(answer.status).toBe(431);
      expect(answer.body).toEqual(
        shape(431, 'RequestHeadersTooLarge', 'The headers of the request are too large', '', ''),
      );
      expect(sent.received).not.toContain('cccccccc');
      expect(sent.received).not.toContain('dddddddd');
    }
  });

  it('answers headers that do not arrive in time with 408 RequestTimeout in the error shape', async () => {
    // Node's server reports such a connection with this error, after its `headersTimeout` and at
    // its next check of the connections; the test reports it at once.
    const { server } = withUsers.app;
    const accepted = new Promise<Socket>((resolve) => {
      server.once('connection', resolve);
    });
    const waiting = exchange(port, 'GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\n');
    const timeout = Object.assign(new Error('Request timeout'), {
      code: 'ERR_HTTP_REQUEST_TIMEOUT',
    });
    server.emit('clientError', timeout, await accepted);
    const sent = await waiting;
    expect(sent.closed).toBe(true);
    const answer = answerOf(sent);
    expect(answer.status).toBe(408);
    expect(answer.body).toEqual(
      shape(408, 'RequestTimeout', 'The request did not arrive in time', '', ''),
    );
  });

  it('answers a body that it cannot read after the headers with 400 InvalidRequest, as nothing has been sent', async () => {
    // The request's line and headers are read, and a route has it; its chunked body is not HTTP.
    const sent = await exchange(
      port,
      [
        'POST /api/session HTTP/1.1',
        'host: 127.0.0.1',
        'content-type: application/json',
        'transfer-encoding: chunked',
        '',
        '5',
        '{"a":',
        'ZZZ',
        '',
      ].join('\r\n'),
    );
    expect(sent.closed).toBe(true);
    const answer = answerOf(sent);
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual(
      shape(400, 'InvalidRequest', 'The request is not valid HTTP', '', ''),
    );
  });

  it('logs nothing at the level of an installation', async () => {
    await exchange(port, UNREADABLE['an unknown method']);
    expect(lines).toEqual([]);
  });

  it('cuts into no response that is under way on the connection, which it closes', async () => {
    const sent = await exchange(
      streamPort,
      `GET /api/models/m1/events HTTP/1.1\r\nhost: 127.0.0.1\r\nauthorization: Bearer ${withOwner.ownerToken ?? ''}\r\n\r\n`,
      { after: 'event: hello', send: 'FETCHALL /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n' },
    );
    expect(sent.closed).toBe(true);
    expect(sent.received).toMatch(/^HTTP\/1\.1 200 OK\r\n/);
    expect(sent.received).toContain('event: hello');
    expect(sent.received).not.toContain('HTTP/1.1 400');
  });

  it('sends a body whose length the header names', () => {
    const answer = parserAnswer('HPE_INVALID_METHOD', new Date('2026-12-08T00:00:00.000Z'));
    const [head = '', body = ''] = answer.split('\r\n\r\n');
    expect(head.split('\r\n')).toEqual([
      'HTTP/1.1 400 Bad Request',
      'content-type: application/json; charset=utf-8',
      `content-length: ${String(Buffer.byteLength(body))}`,
      'connection: close',
    ]);
    expect(JSON.parse(body)).toEqual({
      statusCode: 400,
      code: 'InvalidRequest',
      message: 'The request is not valid HTTP',
      method: '',
      path: '',
      timestamp: '2026-12-08T00:00:00.000Z',
    });
  });
});

describe("the refusals that Node's server and Fastify gave before the hooks", () => {
  it('answers a request of HTTP 1.1 without Host with 400 InvalidRequest in the error shape, and closes the connection', async () => {
    for (const text of [
      'GET /api/models HTTP/1.1\r\n\r\n',
      // Also before the not-found answer, and with an `Expect` that Node does not know.
      'GET /nothing HTTP/1.1\r\nexpect: something\r\n\r\n',
    ]) {
      const sent = await exchange(port, text);
      expect(sent.closed, text).toBe(true);
      const answer = answerOf(sent);
      expect(answer.status, text).toBe(400);
      expect(answer.head.toLowerCase(), text).toContain(
        'content-type: application/json; charset=utf-8',
      );
      expect(answer.head.toLowerCase(), text).toContain('connection: close');
      expect(answer.body, text).toEqual(
        refused(EARLY_REFUSALS.noHost, 'GET', text.split(' ')[1] ?? ''),
      );
    }
    expect(lines.every((line) => line.level < WARN)).toBe(true);
  });

  it('passes a request of HTTP 1.0 without Host, and one with an empty Host, on to the hooks', async () => {
    for (const text of [
      'GET /api/models HTTP/1.0\r\n\r\n',
      'GET /api/models HTTP/1.1\r\nhost:\r\nconnection: close\r\n\r\n',
    ]) {
      const answer = answerOf(await exchange(port, text));
      expect(answer.body, text).toMatchObject({ statusCode: 401, code: 'Unauthenticated' });
    }
  });

  it('answers an Expect that Node does not know with 417 ExpectationFailed in the error shape, before the session is asked for', async () => {
    const sent = await exchange(
      port,
      'GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\nexpect: something\r\nconnection: close\r\n\r\n',
    );
    const answer = answerOf(sent);
    expect(answer.status).toBe(417);
    expect(answer.body).toEqual(refused(EARLY_REFUSALS.expectation, 'GET', '/api/models'));
    expect(answer.head.toLowerCase()).not.toContain('www-authenticate');
  });

  it('closes the connection after the 417 to a request that announced a body, which is not read', async () => {
    for (const to of [port, streamPort]) {
      const sent = await exchange(
        to,
        [
          'POST /api/models/m1/operations HTTP/1.1',
          'host: 127.0.0.1',
          'expect: something',
          'content-type: application/json',
          `content-length: ${String(64 * 1024 * 1024)}`,
          '',
          '{"type":',
        ].join('\r\n'),
      );
      expect(sent.closed, String(to)).toBe(true);
      const answer = answerOf(sent);
      expect(answer.status, String(to)).toBe(417);
      expect(answer.head.toLowerCase(), String(to)).toContain('connection: close');
      expect(answer.body, String(to)).toEqual(
        refused(EARLY_REFUSALS.expectation, 'POST', '/api/models/m1/operations'),
      );
    }
  });

  it('passes an Expect of 100-continue on to the hooks, after Node has sent 100 Continue', async () => {
    const sent = await exchange(
      port,
      'GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\nexpect: 100-continue\r\nconnection: close\r\n\r\n',
    );
    expect(sent.received).toMatch(/^HTTP\/1\.1 100 Continue\r\n\r\nHTTP\/1\.1 401 /);
  });

  it('answers a request on an open connection while the app-api closes with 503 ShuttingDown in the error shape, logged, and closes the connection', async () => {
    const closingLines: LogLine[] = [];
    const closing = await operationsApp([['m1', rulesModel()]], {
      log: {
        level: 'info',
        stream: {
          write: (raw: string) => {
            closingLines.push({ ...(JSON.parse(raw) as LogLine), raw });
          },
        },
      },
    });
    await closing.app.listen({ host: '127.0.0.1', port: 0 });
    const closingPort = (closing.app.server.address() as AddressInfo).port;
    const socket = connect(closingPort, '127.0.0.1');
    let received = '';
    socket.on('data', (data: Buffer) => {
      received += data.toString('utf8');
    });
    socket.on('error', () => undefined);
    const ended = new Promise<void>((resolve) => {
      socket.on('close', () => {
        resolve();
      });
    });
    // A request whose body has not all come keeps its connection open while the app-api closes.
    socket.write(
      [
        'POST /api/models/m1/operations HTTP/1.1',
        'host: 127.0.0.1',
        `authorization: Bearer ${closing.ownerToken ?? ''}`,
        'content-type: application/json',
        'content-length: 2',
        '',
        '{',
      ].join('\r\n'),
    );
    await vi.waitFor(() => {
      expect(closingLines.map((line) => line.msg)).toContain('incoming request');
    });
    const closed = closing.app.close();
    // The rest of the body, and a second request on the same connection.
    socket.write('}GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n');
    await ended;
    await closed;
    const second = received.slice(received.indexOf('HTTP/1.1', 1));
    const answer = answerOf({ received: second, closed: true });
    expect(answer.status).toBe(503);
    expect(answer.head.toLowerCase()).toContain('content-type: application/json; charset=utf-8');
    expect(answer.head.toLowerCase()).toContain('connection: close');
    expect(answer.body).toEqual(refused(EARLY_REFUSALS.closing, 'GET', '/api/models'));
    expect(
      closingLines
        .filter((line) => line.level >= WARN)
        .map((line) => JSON.parse(line.raw) as unknown),
    ).toEqual([
      expect.objectContaining({ msg: 'request failed', code: 'ShuttingDown', statusCode: 503 }),
    ]);
  });
});

describe('the answers before the refusals of the first hook, with origins of another shell', () => {
  const SHELL = 'https://shell.example';
  let withShell: OperationsApp;
  let shellPort = 0;

  beforeAll(async () => {
    withShell = await operationsApp([], { access: {}, corsOrigins: [SHELL] });
    await withShell.app.listen({ host: '127.0.0.1', port: 0 });
    shellPort = (withShell.app.server.address() as AddressInfo).port;
  }, 60_000);

  afterAll(async () => {
    const closing = withShell.app.close();
    withShell.app.server.closeAllConnections();
    await closing;
  });

  it('gives a refusal of the first hook the CORS headers of an allowed origin, as it runs after the CORS hook', async () => {
    for (const [text, refusal] of [
      [`GET /api/models HTTP/1.1\r\norigin: ${SHELL}\r\n\r\n`, EARLY_REFUSALS.noHost],
      [
        `GET /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\norigin: ${SHELL}\r\nexpect: something\r\nconnection: close\r\n\r\n`,
        EARLY_REFUSALS.expectation,
      ],
    ] as const) {
      const answer = answerOf(await exchange(shellPort, text));
      expect(answer.body, text).toEqual(refused(refusal, 'GET', '/api/models'));
      expect(answer.head.toLowerCase(), text).toContain(`access-control-allow-origin: ${SHELL}`);
    }
  });

  it('leaves every OPTIONS to the CORS hook, outside the error shape, and closes the connection of one without Host', async () => {
    // A preflight without Host: the CORS hook's 204, on a connection that closes.
    const preflight = await exchange(
      shellPort,
      `OPTIONS /api/models HTTP/1.1\r\norigin: ${SHELL}\r\naccess-control-request-method: POST\r\n\r\n`,
    );
    expect(preflight.received).toMatch(/^HTTP\/1\.1 204 /);
    expect(preflight.received.toLowerCase()).toContain(`access-control-allow-origin: ${SHELL}`);
    expect(preflight.received.toLowerCase()).toContain('connection: close');
    expect(preflight.closed).toBe(true);
    // Another OPTIONS, with an Expect that Node does not know: the CORS hook's 400 in plain text.
    const other = await exchange(
      shellPort,
      'OPTIONS /api/models HTTP/1.1\r\nhost: 127.0.0.1\r\nexpect: something\r\nconnection: close\r\n\r\n',
    );
    expect(other.received).toMatch(/^HTTP\/1\.1 400 /);
    expect(other.received.toLowerCase()).toContain('content-type: text/plain');
    expect(other.received.endsWith('Invalid Preflight Request')).toBe(true);
  });

  it("lets the router's refusal of a path come first for a request without Host, and closes its connection", async () => {
    const sent = await exchange(
      shellPort,
      `GET /api/models/${ABOVE_LIMIT} HTTP/1.1\r\norigin: ${SHELL}\r\n\r\n`,
    );
    expect(sent.closed).toBe(true);
    const answer = answerOf(sent);
    expect(answer.head.toLowerCase()).toContain('connection: close');
    expect(answer.body).toEqual(
      shape(
        414,
        'PathParameterTooLong',
        'A parameter in the path is too long',
        'GET',
        `/api/models/${ABOVE_LIMIT}`,
      ),
    );
  });
});
