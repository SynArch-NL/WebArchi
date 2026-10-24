import { describe, expect, it } from 'vitest';

import {
  checkAuditCredentials,
  checkCaPolicyRefusals,
  checkClientCertificates,
  isDeliberateRefusal,
  parseAuditLines,
} from './healthydata-certificates.mjs';
import { bearer } from './healthydata-access.mjs';
import {
  APP_API_CLIENT_ID,
  INSTALLER_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
  SMOKE_CLIENT_SECRETS,
} from './healthydata-clients.mjs';

const SCRIPTS = bearer(SCRIPTS_CLIENT_ID, SMOKE_CLIENT_SECRETS[SCRIPTS_CLIENT_ID]);
const APP_API = bearer(APP_API_CLIENT_ID, SMOKE_CLIENT_SECRETS[APP_API_CLIENT_ID]);
const DISPATCHER = { presents: SCRIPTS_CLIENT_ID };
const CERTIFICATE = {
  dispatcher: () => DISPATCHER,
  subject: SCRIPTS_CLIENT_ID,
  validTo: new Date(Date.now() + 3_600_000).toISOString(),
};

/**
 * A HealthyData under TLS_CLIENT_CERT=optional, as its phase 1b.2 answers: the certificate
 * authenticates its client, a credential beside it must name the same client, and without one the
 * credential decides.
 */
function fakeHealthyData({ certificates = true } = {}) {
  const calls = [];
  const fetch = (url, init) => {
    const authorization = init.headers.authorization;
    const certificate = certificates && init.dispatcher === DISPATCHER;
    calls.push({ url, method: init.method, authorization, certificate, body: init.body });
    const client = authorization?.slice('Bearer '.length).split('.')[0];
    let status;
    if (certificate) {
      status = authorization === undefined || client === SCRIPTS_CLIENT_ID ? 200 : 401;
    } else {
      status = authorization === SCRIPTS ? 200 : 401;
    }
    return Promise.resolve(new Response('{}', { status }));
  };
  return { fetch, calls };
}

describe('the check of the client certificates', () => {
  it('passes against a HealthyData that authenticates the scripts by their certificate', async () => {
    const healthyData = fakeHealthyData();

    const summary = await checkClientCertificates({
      url: 'https://hd.test',
      certificate: CERTIFICATE,
      authorization: SCRIPTS,
      otherAuthorization: APP_API,
      fetch: healthyData.fetch,
    });

    expect(summary).toMatch(/webarchi-smoke alone: 200 on a read and 200 on a dry run/);
    const dryRun = healthyData.calls.at(-1);
    expect(dryRun).toMatchObject({
      url: 'https://hd.test/triples/transaction',
      method: 'POST',
      authorization: undefined,
      certificate: true,
    });
    expect(JSON.parse(dryRun?.body ?? '{}')).toMatchObject({ dryRun: true, deleteTripleIds: [] });
  });

  it('fails against a HealthyData that asks for no certificate, naming an expired one', async () => {
    await expect(
      checkClientCertificates({
        url: 'https://hd.test',
        certificate: CERTIFICATE,
        authorization: SCRIPTS,
        otherAuthorization: APP_API,
        fetch: fakeHealthyData({ certificates: false }).fetch,
      }),
    ).rejects.toThrow('GET /triples with the certificate alone answered HTTP 401, expected 200');
    await expect(
      checkClientCertificates({
        url: 'https://hd.test',
        certificate: { ...CERTIFICATE, validTo: '2026-10-01T00:00:00.000Z' },
        authorization: SCRIPTS,
        otherAuthorization: APP_API,
        fetch: fakeHealthyData({ certificates: false }).fetch,
      }),
    ).rejects.toThrow(/the certificate expired at 2026-10-01T00:00:00.000Z; pnpm stack:test:up/);
  });
});

/** An audit line as HealthyData's Nest logger writes it, with its colours. */
function auditLine(entry) {
  return (
    '\u001b[32m[Nest] 1  - \u001b[39m10/24/2026, 9:00:00 AM \u001b[32m    LOG\u001b[39m ' +
    `\u001b[33m[Audit] \u001b[39m\u001b[32m${JSON.stringify({ event: 'request', ...entry })}\u001b[39m`
  );
}

const WRITE = { method: 'POST', route: '/triples/transaction', status: 200 };

describe("HealthyData's audit log", () => {
  it('yields the audited requests, and nothing of other lines', () => {
    const log = [
      '[Nest] 1  - 10/24/2026, 9:00:00 AM     LOG [Bootstrap] HTTP server listening',
      auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE }),
      '[Nest] 1  - 10/24/2026, 9:00:01 AM    WARN [Audit] {"event":"refused","status":401}',
      `[Nest] 1  - LOG [Other] {"event":"request","client":"x"}`,
      '[Nest] 1  - LOG [Audit] {"event":"request","client":',
    ].join('\n');

    expect(parseAuditLines(log)).toEqual([
      { event: 'request', client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE },
    ]);
  });

  it('shows every caller with its certificate, the deliberate refusal aside', () => {
    const entries = parseAuditLines(
      [
        auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE }),
        auditLine({
          client: APP_API_CLIENT_ID,
          credential: 'bearer',
          method: 'POST',
          route: '/triples/batch',
          status: 403,
        }),
        auditLine({ client: INSTALLER_CLIENT_ID, credential: 'certificate', ...WRITE }),
        auditLine({ client: SCRIPTS_CLIENT_ID, credential: 'certificate', ...WRITE }),
      ].join('\n'),
    );

    expect(entries.filter(isDeliberateRefusal)).toHaveLength(1);
    expect(checkAuditCredentials({ entries })).toBe(
      'webarchi-app-api: 1 with its certificate; webarchi-installer: 1 with its certificate; ' +
        'webarchi-smoke: 1 with its certificate',
    );
  });

  it("counts the app-api's and the scripts' lines from the suite's start, the installer's all", () => {
    const log = [
      `2026-10-24T09:00:00.123456789Z ${auditLine({ client: APP_API_CLIENT_ID, credential: 'bearer', ...WRITE })}`,
      `2026-10-24T09:00:01.000000000Z ${auditLine({ client: INSTALLER_CLIENT_ID, credential: 'certificate', ...WRITE })}`,
      `2026-10-24T10:00:00.500000000Z ${auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE })}`,
      `2026-10-24T10:00:01.000000000Z ${auditLine({ client: SCRIPTS_CLIENT_ID, credential: 'certificate', ...WRITE })}`,
    ].join('\n');
    const entries = parseAuditLines(log);

    expect(entries.map((entry) => entry.time)).toEqual([
      Date.parse('2026-10-24T09:00:00.123Z'),
      Date.parse('2026-10-24T09:00:01.000Z'),
      Date.parse('2026-10-24T10:00:00.500Z'),
      Date.parse('2026-10-24T10:00:01.000Z'),
    ]);
    // The write of an app-api with its secret alone before the suite, as `pnpm dev` makes one.
    expect(checkAuditCredentials({ entries, since: Date.parse('2026-10-24T09:30:00Z') })).toBe(
      'webarchi-app-api: 1 with its certificate; webarchi-installer: 1 with its certificate; ' +
        'webarchi-smoke: 1 with its certificate',
    );
    expect(() => checkAuditCredentials({ entries })).toThrow(/webarchi-app-api used bearer/);
    expect(() =>
      checkAuditCredentials({ entries, since: Date.parse('2026-10-24T11:00:00Z') }),
    ).toThrow('HealthyData audited no request of webarchi-app-api during the suite');
  });

  it('fails on a write with the secret, and without a write of the app-api or the scripts', () => {
    const certificate = (client) => ({ client, credential: 'certificate', ...WRITE });
    expect(() =>
      checkAuditCredentials({
        entries: [
          certificate(APP_API_CLIENT_ID),
          { client: APP_API_CLIENT_ID, credential: 'bearer', ...WRITE },
          certificate(SCRIPTS_CLIENT_ID),
        ],
      }),
    ).toThrow(
      '1 of 2 audited requests of webarchi-app-api used bearer, not its certificate ' +
        '(the first: POST /triples/transaction 200)',
    );
    expect(() => checkAuditCredentials({ entries: [certificate(APP_API_CLIENT_ID)] })).toThrow(
      'HealthyData audited no request of webarchi-smoke',
    );
    expect(
      checkAuditCredentials({
        entries: [certificate(APP_API_CLIENT_ID), certificate(SCRIPTS_CLIENT_ID)],
      }),
    ).toMatch(/webarchi-installer: no write since HealthyData started/);
  });
});

describe("the check of the CA's policy", () => {
  /** A CA with the stack's policy, as step-ca refuses: the CN list first, then the DNS list. */
  const policyCa = (_stack, { subject, sans }) => {
    const names = sans.length > 0 ? sans : [subject];
    if (!['webarchi-smoke', 'webarchi-app-api'].includes(subject)) {
      return { issued: false, output: `forbidden: cn name "${subject}" not allowed` };
    }
    const outside = names.find((name) => !name.endsWith('.webarchi-smoke.test'));
    return outside === undefined
      ? { issued: true, output: '' }
      : { issued: false, output: `forbidden: dns name "${outside}" not allowed` };
  };

  it('asks for a CN outside the list with an allowed SAN, and for a bare SAN with an allowed CN', () => {
    const requests = [];
    const summary = checkCaPolicyRefusals('test', (stack, probe) => {
      requests.push(probe);
      return policyCa(stack, probe);
    });

    expect(requests).toEqual([
      { subject: 'webarchi-intruder', sans: ['webarchi-smoke.webarchi-smoke.test'] },
      { subject: SCRIPTS_CLIENT_ID, sans: [] },
    ]);
    expect(summary).toBe(
      'webarchi-intruder (SAN webarchi-smoke.webarchi-smoke.test): cn name "webarchi-intruder" not allowed; ' +
        'webarchi-smoke (no SAN): dns name "webarchi-smoke" not allowed',
    );
  });

  it('fails when a list does not refuse its probe, or the CA refuses for another reason', () => {
    // A CA without the CN list refuses the first probe for its SAN only, or not at all.
    expect(() =>
      checkCaPolicyRefusals('test', (stack, probe) =>
        probe.subject === 'webarchi-intruder'
          ? { issued: true, output: '' }
          : policyCa(stack, probe),
      ),
    ).toThrow('the CA issued a certificate for webarchi-intruder');
    expect(() =>
      checkCaPolicyRefusals('test', () => ({
        issued: false,
        output: 'dns name "webarchi-intruder.webarchi-smoke.test" not allowed',
      })),
    ).toThrow(/not with \/cn name "webarchi-intruder" not allowed\/i/);
    expect(() =>
      checkCaPolicyRefusals('test', () => ({ issued: false, output: 'connection refused' })),
    ).toThrow(/connection refused/);
  });
});
