// The mail through Microsoft Graph (ADR-0017, decision 9.8): the client credentials grant at
// Entra, the token kept until shortly before it expires and bought again after Graph refuses it,
// the plain-text message sent as the sender's mailbox without a copy in Sent Items, the secret
// read at every token request, and the refusals told by their codes without a token or secret.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fastify } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GraphMailConfig } from '../src/config.ts';
import { GraphMailError, createGraphMailer } from '../src/mail/graph.ts';
import { MailTransportError } from '../src/mail/mailer.ts';

const TENANT = '72f988bf-86f1-41af-91ab-2d7cd011db47';
const CLIENT = '0b2b1d6e-3c4f-4a5b-9c8d-7e6f5a4b3c2d';
const message = {
  to: 'kim@example.org',
  subject: 'Uw aangevraagde WebArchi inlogcode.',
  text: 'Uw code is 123456.',
};

interface Call {
  readonly url: string;
  readonly headers: Headers;
  readonly body: string;
}

/** Entra and Graph as the tests need them: each answer in turn, every call recorded. */
function fakeMicrosoft(answers: { token?: Response[]; send?: Response[] }) {
  const calls: Call[] = [];
  const tokens = [...(answers.token ?? [])];
  const sends = [...(answers.send ?? [])];
  // The mailer calls with a URL and a string or URLSearchParams body only.
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const body = init?.body;
    calls.push({
      url,
      headers: new Headers(init?.headers),
      body:
        typeof body === 'string' ? body : body instanceof URLSearchParams ? body.toString() : '',
    });
    const answer = url.includes('/oauth2/v2.0/token') ? tokens.shift() : sends.shift();
    return Promise.resolve(answer ?? new Response('unexpected call', { status: 500 }));
  };
  return { calls, fetch };
}

const token = (value: string, expiresIn = 3600) =>
  Response.json({ token_type: 'Bearer', expires_in: expiresIn, access_token: value });
const accepted = () => new Response(null, { status: 202 });

describe('the mail through Microsoft Graph (decision 9.8)', () => {
  let dir: string;
  let config: GraphMailConfig;
  let clock: number;
  const now = () => clock;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-graph-'));
    writeFileSync(join(dir, 'secret'), 'the client secret\n');
    config = {
      transport: 'graph',
      tenantId: TENANT,
      clientId: CLIENT,
      clientSecretFile: join(dir, 'secret'),
      from: 'webarchi@example.org',
      publicWebUrl: new URL('https://web.example:5273'),
    };
    clock = 1_800_000_000;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("buys a token with the client credentials and sends the message as the sender's mailbox", async () => {
    const microsoft = fakeMicrosoft({ token: [token('token-one')], send: [accepted()] });
    const mailer = createGraphMailer(config, { fetch: microsoft.fetch, now });
    expect(mailer.available).toBe(true);
    expect(mailer.publicWebUrl?.href).toBe('https://web.example:5273/');
    await mailer.send(message);

    const [grant, send] = microsoft.calls;
    expect(grant?.url).toBe(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`);
    expect(grant?.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(new URLSearchParams(grant?.body))).toEqual({
      client_id: CLIENT,
      client_secret: 'the client secret',
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    });
    expect(send?.url).toBe(
      'https://graph.microsoft.com/v1.0/users/webarchi%40example.org/sendMail',
    );
    expect(send?.headers.get('authorization')).toBe('Bearer token-one');
    expect(JSON.parse(send?.body ?? '{}')).toEqual({
      message: {
        subject: 'Uw aangevraagde WebArchi inlogcode.',
        body: { contentType: 'Text', content: 'Uw code is 123456.' },
        toRecipients: [{ emailAddress: { address: 'kim@example.org' } }],
      },
      saveToSentItems: false,
    });
  });

  it('keeps the token until shortly before it expires, and reads a rotated secret for the next', async () => {
    const microsoft = fakeMicrosoft({
      token: [token('token-one', 3600), token('token-two', 3600)],
      send: [accepted(), accepted(), accepted()],
    });
    const mailer = createGraphMailer(config, { fetch: microsoft.fetch, now });
    await mailer.send(message);
    clock += 3000;
    await mailer.send(message);
    writeFileSync(join(dir, 'secret'), 'the rotated secret\n');
    // Within two minutes of the expiry: a new token, with the secret of the file now.
    clock += 500;
    await mailer.send(message);
    const grants = microsoft.calls.filter((call) => call.url.includes('/token'));
    expect(grants).toHaveLength(2);
    expect(new URLSearchParams(grants[1]?.body).get('client_secret')).toBe('the rotated secret');
    const sends = microsoft.calls.filter((call) => call.url.endsWith('/sendMail'));
    expect(sends.map((call) => call.headers.get('authorization'))).toEqual([
      'Bearer token-one',
      'Bearer token-one',
      'Bearer token-two',
    ]);
  });

  it('lets concurrent sends share one token request', async () => {
    const microsoft = fakeMicrosoft({
      token: [token('shared'), token('unexpected')],
      send: [accepted(), accepted(), accepted()],
    });
    const mailer = createGraphMailer(config, { fetch: microsoft.fetch, now });
    await Promise.all([mailer.send(message), mailer.send(message), mailer.send(message)]);
    expect(microsoft.calls.filter((call) => call.url.includes('/token'))).toHaveLength(1);
    expect(
      microsoft.calls
        .filter((call) => call.url.endsWith('/sendMail'))
        .map((call) => call.headers.get('authorization')),
    ).toEqual(['Bearer shared', 'Bearer shared', 'Bearer shared']);
  });

  it('buys another token once when Graph refuses one, and then gives up', async () => {
    const refused = () =>
      Response.json({ error: { code: 'InvalidAuthenticationToken' } }, { status: 401 });
    const microsoft = fakeMicrosoft({
      token: [token('stale'), token('fresh'), token('third')],
      send: [refused(), accepted(), refused(), refused()],
    });
    const mailer = createGraphMailer(config, { fetch: microsoft.fetch, now });
    await mailer.send(message);
    expect(
      microsoft.calls
        .filter((call) => call.url.endsWith('/sendMail'))
        .map((call) => call.headers.get('authorization')),
    ).toEqual(['Bearer stale', 'Bearer fresh']);
    await expect(mailer.send(message)).rejects.toMatchObject({
      status: 401,
      code: 'InvalidAuthenticationToken',
    });
  });

  it('tells the refusals of Entra and Graph by their codes, never with the secret or the token', async () => {
    const entra = fakeMicrosoft({
      token: [
        Response.json(
          { error: 'invalid_client', error_description: 'AADSTS7000215' },
          { status: 401 },
        ),
      ],
    });
    const refusedToken = createGraphMailer(config, { fetch: entra.fetch, now }).send(message);
    await expect(refusedToken).rejects.toBeInstanceOf(GraphMailError);
    await expect(refusedToken).rejects.toThrow(/HTTP 401 invalid_client/);
    await expect(refusedToken).rejects.not.toThrow(/the client secret/);

    const graph = fakeMicrosoft({
      token: [token('a-token')],
      send: [Response.json({ error: { code: 'ErrorAccessDenied' } }, { status: 403 })],
    });
    const refusedMail = createGraphMailer(config, { fetch: graph.fetch, now }).send(message);
    await expect(refusedMail).rejects.toMatchObject({ status: 403, code: 'ErrorAccessDenied' });
    await expect(refusedMail).rejects.not.toThrow(/a-token/);
  });

  /** What the real logger writes of an error, as the routes log it. */
  function logged(error: unknown): string {
    const lines: string[] = [];
    const app = fastify({
      logger: { level: 'info', stream: { write: (raw: string) => lines.push(raw) } },
    });
    app.log.error({ err: error }, 'the code could not be mailed');
    return lines.join('').toLowerCase();
  }
  const NEVER_LOGGED = ['kim', 'bücher', 'xn--bcher', '123456', 'a-token', 'the client secret'];

  it('logs of a refusal the status and the code, not what Graph or Entra said (#308)', async () => {
    // Graph's error names the recipient in the form it got, and a code that is none is dropped.
    const said = 'The mailbox kim@xn--bcher-kva.example of Bearer a-token got no 123456';
    for (const [answer, expected] of [
      [{ error: { code: 'ErrorInvalidRecipients', message: said } }, 'ErrorInvalidRecipients'],
      [{ error: { code: said, message: said } }, undefined],
      [{ error: said, error_description: said }, undefined],
    ] as const) {
      const microsoft = fakeMicrosoft({
        token: [token('a-token')],
        send: [Response.json(answer, { status: 400 })],
      });

      const failed = await createGraphMailer(config, { fetch: microsoft.fetch, now })
        .send({ ...message, to: 'kim@bücher.example' })
        .then(
          () => undefined,
          (error: unknown) => error,
        );

      expect(failed).toBeInstanceOf(GraphMailError);
      expect(failed).toMatchObject({
        status: 400,
        code: expected,
        message: `Microsoft Graph refused the mail: HTTP 400${expected === undefined ? '' : ` ${expected}`}`,
      });
      const line = logged(failed);
      expect(line).toContain('http 400');
      for (const part of NEVER_LOGGED) {
        expect(line).not.toContain(part);
      }
    }
  });

  it("keeps the recipient's address out of the error of a send that fails otherwise (#308)", async () => {
    // A failure that is no refusal of Graph or Entra, such as the network's, is whatever the
    // platform throws: the error is built from its class and code, so that no caller logs an
    // address, in whatever form, or a token with it.
    const microsoft = fakeMicrosoft({ token: [token('a-token')] });
    const fetch: typeof globalThis.fetch = (input, init) =>
      (input instanceof Request ? input.url : input.toString()).endsWith('/sendMail')
        ? Promise.reject(
            Object.assign(
              new TypeError('fetch failed for kim@xn--bcher-kva.example with Bearer a-token', {
                cause: Object.assign(
                  new Error('connect ECONNREFUSED 198.51.100.7:443 for kim, code 123456'),
                  { code: 'ECONNREFUSED' },
                ),
              }),
              { recipients: ['kim@xn--bcher-kva.example'] },
            ),
          )
        : microsoft.fetch(input, init);

    const failed = await createGraphMailer(config, { fetch, now })
      .send({ ...message, to: 'Kim@bücher.example' })
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(failed).toBeInstanceOf(MailTransportError);
    const error = failed as MailTransportError;
    expect(error.message).toBe('The mail could not be sent (TypeError)');
    expect(error.cause).toMatchObject({
      name: 'MailTransportError',
      message: 'The connection to the mail server failed (Error ECONNREFUSED)',
      code: 'ECONNREFUSED',
    });
    expect(Object.keys(error).sort()).toEqual(['name']);
    const line = logged(failed);
    expect(line).toContain('econnrefused');
    for (const part of [...NEVER_LOGGED, '198.51.100.7']) {
      expect(line).not.toContain(part);
    }
  });

  it('names a send that takes too long by its kind', async () => {
    const microsoft = fakeMicrosoft({ token: [token('a-token')] });
    const fetch: typeof globalThis.fetch = (input, init) =>
      (input instanceof Request ? input.url : input.toString()).endsWith('/sendMail')
        ? Promise.reject(new DOMException('The operation timed out', 'TimeoutError'))
        : microsoft.fetch(input, init);

    await expect(createGraphMailer(config, { fetch, now }).send(message)).rejects.toMatchObject({
      name: 'MailTransportError',
      message: 'The mail server did not answer in time (TimeoutError)',
    });
  });

  it('refuses a token answer without its value or expiry', async () => {
    const microsoft = fakeMicrosoft({ token: [Response.json({ token_type: 'Bearer' })] });
    await expect(
      createGraphMailer(config, { fetch: microsoft.fetch, now }).send(message),
    ).rejects.toThrow(/without its value or expiry/);
  });
});
