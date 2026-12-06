import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { ClientCertificate } from '../../packages/healthydata-client/src/index.ts';
import {
  CLIENT_CERTIFICATE_MODE,
  checkAuditCredentials,
  checkCaPolicyRefusals,
  checkClientCertificates,
  makeForeignCertificate,
  parseAuditLines,
} from './healthydata-certificates.mjs';
import {
  APP_API_CLIENT_ID,
  INSTALLER_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
} from './healthydata-clients.mjs';

const DISPATCHER = { presents: SCRIPTS_CLIENT_ID };
const CERTIFICATE = {
  dispatcher: () => DISPATCHER,
  subject: SCRIPTS_CLIENT_ID,
  validTo: new Date(Date.now() + 3_600_000).toISOString(),
};

/**
 * A HealthyData under TLS_CLIENT_CERT=required, as its phase 1b.2 answers: the certificate
 * authenticates its client, a bearer credential beside it must name the same client, and nothing
 * else authenticates.
 */
function fakeHealthyData({ certificates = true } = {}) {
  const calls = [];
  const fetch = (url, init) => {
    const authorization = init.headers.authorization;
    const certificate = certificates && init.dispatcher === DISPATCHER;
    calls.push({ url, method: init.method, authorization, certificate, body: init.body });
    const client = authorization?.slice('Bearer '.length).split('.')[0];
    const status =
      certificate && (authorization === undefined || client === SCRIPTS_CLIENT_ID) ? 200 : 401;
    return Promise.resolve(new Response('{}', { status }));
  };
  return { fetch, calls };
}

describe('the check of the client certificates', () => {
  it('is made against TLS_CLIENT_CERT=required since W5d', () => {
    expect(CLIENT_CERTIFICATE_MODE).toBe('required');
  });

  it('passes against a HealthyData that authenticates the scripts by their certificate alone', async () => {
    const healthyData = fakeHealthyData();

    const summary = await checkClientCertificates({
      url: 'https://hd.test',
      certificate: CERTIFICATE,
      fetch: healthyData.fetch,
    });

    expect(summary).toMatch(/webarchi-smoke alone: 200 on a read and 200 on a dry run/);
    // No call of the scripts carries a secret; the one bearer credential is a made-up one of
    // another client, which HealthyData must refuse beside the certificate.
    expect(healthyData.calls.map((call) => call.authorization)).toEqual([
      undefined,
      'Bearer webarchi-app-api.not-a-secret',
      undefined,
    ]);
    const dryRun = healthyData.calls.at(-1);
    expect(dryRun).toMatchObject({
      url: 'https://hd.test/triples/transaction',
      method: 'POST',
      certificate: true,
    });
    expect(JSON.parse(dryRun?.body ?? '{}')).toMatchObject({ dryRun: true, deleteTripleIds: [] });
  });

  it('fails against a HealthyData that takes no certificate, naming an expired one', async () => {
    await expect(
      checkClientCertificates({
        url: 'https://hd.test',
        certificate: CERTIFICATE,
        fetch: fakeHealthyData({ certificates: false }).fetch,
      }),
    ).rejects.toThrow('GET /triples with the certificate alone answered HTTP 401, expected 200');
    await expect(
      checkClientCertificates({
        url: 'https://hd.test',
        certificate: { ...CERTIFICATE, validTo: '2026-10-01T00:00:00.000Z' },
        fetch: fakeHealthyData({ certificates: false }).fetch,
      }),
    ).rejects.toThrow(
      /the certificate expired at 2026-10-01T00:00:00.000Z; pnpm stack:test:certificate/,
    );
  });

  it('names the expiry of the certificate that the smoke suite presents', async () => {
    // The class that healthyDataAccess opens (ScriptsCertificate extends it), not a plain object:
    // the hint reads its validTo once dispatcher() has loaded the files.
    const foreign = makeForeignCertificate();
    const certificate = new ClientCertificate({
      certFile: foreign.certFile,
      keyFile: foreign.keyFile,
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // The certificate lives one day; two days later it has expired.
      vi.setSystemTime(Date.now() + 2 * 86_400_000);
      await expect(
        checkClientCertificates({
          url: 'https://hd.test',
          certificate,
          fetch: fakeHealthyData({ certificates: false }).fetch,
        }),
      ).rejects.toThrow(
        /GET \/triples with the certificate alone \(the certificate expired at \d{4}-\d\d-\d\dT[^;]+; pnpm stack:test:certificate takes the current one\)/,
      );
    } finally {
      vi.useRealTimers();
      await certificate.close();
      foreign.remove();
    }
  });
});

describe('a certificate of another CA', () => {
  it("carries a client's name and client authentication, and is removed with its folder", () => {
    const foreign = makeForeignCertificate();
    try {
      const certificate = new X509Certificate(readFileSync(foreign.certFile));
      expect(certificate.subject).toBe(`CN=${SCRIPTS_CLIENT_ID}`);
      expect(certificate.issuer).toBe(certificate.subject);
      expect(certificate.keyUsage).toContain('1.3.6.1.5.5.7.3.2');
      expect(foreign.fingerprint).toBe(
        certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
      );
      expect(foreign.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      foreign.remove();
    }
    expect(existsSync(foreign.certFile)).toBe(false);
  });
});

/** An audit line as HealthyData's Nest logger writes it, with its colours. */
function auditLine(entry, level = 'LOG') {
  return (
    `\u001b[32m[Nest] 1  - \u001b[39m10/24/2026, 9:00:00 AM \u001b[32m    ${level}\u001b[39m ` +
    `\u001b[33m[Audit] \u001b[39m\u001b[32m${JSON.stringify({ event: 'request', ...entry })}\u001b[39m`
  );
}

const WRITE = { method: 'POST', route: '/triples/transaction', status: 200 };
const certificate = (client) => ({ event: 'request', client, credential: 'certificate', ...WRITE });

describe("HealthyData's audit log", () => {
  it('yields the audited requests, refusals and ignored certificates, and nothing of other lines', () => {
    const ignored = {
      event: 'certificate-ignored',
      reason: 'certificate-expired',
      client: APP_API_CLIENT_ID,
      credential: 'bearer',
      certificate: { subject: APP_API_CLIENT_ID, fingerprint: 'ab' },
    };
    const log = [
      '[Nest] 1  - 10/24/2026, 9:00:00 AM     LOG [Bootstrap] HTTP server listening',
      auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE }),
      '[Nest] 1  - 10/24/2026, 9:00:01 AM    WARN [Audit] {"event":"refused","status":401,"reason":"missing"}',
      auditLine(ignored, 'WARN'),
      '[Nest] 1  - WARN [Audit] {"event":"something-else"}',
      `[Nest] 1  - LOG [Other] {"event":"request","client":"x"}`,
      '[Nest] 1  - LOG [Audit] {"event":"request","client":',
    ].join('\n');

    expect(parseAuditLines(log)).toEqual([
      { event: 'request', client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE },
      { event: 'refused', status: 401, reason: 'missing' },
      ignored,
    ]);
  });

  it('shows every caller with its certificate, nothing ignored or refused', () => {
    const entries = parseAuditLines(
      [
        auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE }),
        // The app-api's refused shape insert of the scope check, made with its certificate.
        auditLine({
          client: APP_API_CLIENT_ID,
          credential: 'certificate',
          method: 'POST',
          route: '/triples/batch',
          status: 403,
        }),
        auditLine({ client: INSTALLER_CLIENT_ID, credential: 'certificate', ...WRITE }),
        auditLine({ client: SCRIPTS_CLIENT_ID, credential: 'certificate', ...WRITE }),
        // The suite's own refusals: without anything, and its certificate of another CA.
        '[Nest] 1  - WARN [Audit] {"event":"refused","status":401,"reason":"certificate-required"}',
        // The same refusal as HealthyData logs it since its #47 (lowercase, no colons) and before (as Node shows it).
        '[Nest] 1  - WARN [Audit] {"event":"refused","status":401,"reason":"certificate-not-verified","certificate":{"subject":"webarchi-smoke","fingerprint":"f00d"}}',
        '[Nest] 1  - WARN [Audit] {"event":"refused","status":401,"reason":"certificate-not-verified","certificate":{"subject":"webarchi-smoke","fingerprint":"F0:0D"}}',
      ].join('\n'),
    );

    // Both forms match the fingerprint of the suite's certificate of another CA.
    expect(checkAuditCredentials({ entries, deliberate: ['f00d'] })).toBe(
      'webarchi-app-api: 2 with its certificate; webarchi-installer: 1 with its certificate; ' +
        'webarchi-smoke: 1 with its certificate; no certificate ignored or refused',
    );
    expect(() => checkAuditCredentials({ entries })).toThrow(
      'HealthyData refused the certificate of webarchi-smoke 2 times (certificate-not-verified: no error given)',
    );
  });

  it('excludes only the deliberate certificate, whatever form either side has', () => {
    const entries = parseAuditLines(
      [
        auditLine({ client: APP_API_CLIENT_ID, credential: 'certificate', ...WRITE }),
        auditLine({ client: INSTALLER_CLIENT_ID, credential: 'certificate', ...WRITE }),
        auditLine({ client: SCRIPTS_CLIENT_ID, credential: 'certificate', ...WRITE }),
        '[Nest] 1  - WARN [Audit] {"event":"refused","status":401,"reason":"certificate-not-verified","certificate":{"subject":"webarchi-smoke","fingerprint":"f00d"}}',
        // A near miss: another certificate, whose refusal must still count.
        '[Nest] 1  - WARN [Audit] {"event":"refused","status":401,"reason":"certificate-not-verified","certificate":{"subject":"webarchi-smoke","fingerprint":"F0:0E"}}',
      ].join('\n'),
    );

    // The deliberate fingerprint given as Node shows it matches the logged lowercase form.
    expect(() => checkAuditCredentials({ entries, deliberate: ['F0:0D'] })).toThrow(
      'HealthyData refused the certificate of webarchi-smoke 1 times (certificate-not-verified: no error given)',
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
    // A write of an app-api with a secret before the suite, as one before W5d made it.
    expect(checkAuditCredentials({ entries, since: Date.parse('2026-10-24T09:30:00Z') })).toMatch(
      /^webarchi-app-api: 1 with its certificate; webarchi-installer: 1 with its certificate; /,
    );
    expect(() => checkAuditCredentials({ entries })).toThrow(/webarchi-app-api used bearer/);
    expect(() =>
      checkAuditCredentials({ entries, since: Date.parse('2026-10-24T11:00:00Z') }),
    ).toThrow('HealthyData audited no request of webarchi-app-api during the suite');
  });

  it('fails on a request with a secret, an ignored or refused certificate, and without a write', () => {
    expect(() =>
      checkAuditCredentials({
        entries: [
          certificate(APP_API_CLIENT_ID),
          { event: 'request', client: APP_API_CLIENT_ID, credential: 'bearer', ...WRITE },
          certificate(SCRIPTS_CLIENT_ID),
        ],
      }),
    ).toThrow(
      '1 of 2 audited requests of webarchi-app-api used bearer, not its certificate ' +
        '(the first: POST /triples/transaction 200)',
    );
    expect(() =>
      checkAuditCredentials({
        entries: [
          certificate(APP_API_CLIENT_ID),
          certificate(SCRIPTS_CLIENT_ID),
          {
            event: 'certificate-ignored',
            reason: 'certificate-not-verified',
            client: INSTALLER_CLIENT_ID,
            credential: 'bearer',
            certificate: { subject: INSTALLER_CLIENT_ID, error: 'certificate has expired' },
          },
        ],
      }),
    ).toThrow(
      'HealthyData ignored the certificate of webarchi-installer 1 times and took its bearer ' +
        'credential (certificate-not-verified: certificate has expired)',
    );
    expect(() =>
      checkAuditCredentials({
        entries: [
          certificate(APP_API_CLIENT_ID),
          certificate(SCRIPTS_CLIENT_ID),
          {
            event: 'refused',
            reason: 'certificate-expired',
            certificate: { subject: APP_API_CLIENT_ID, fingerprint: 'aa' },
          },
        ],
        deliberate: ['f0'],
      }),
    ).toThrow(
      'HealthyData refused the certificate of webarchi-app-api 1 times (certificate-expired',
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
      // PostgreSQL's bootstrap superuser, with the SAN of HealthyData's database certificate (W6).
      { subject: 'onedb', sans: ['onedb-api.webarchi-smoke.test'] },
    ]);
    expect(summary).toBe(
      'webarchi-intruder (SAN webarchi-smoke.webarchi-smoke.test): cn name "webarchi-intruder" not allowed; ' +
        'webarchi-smoke (no SAN): dns name "webarchi-smoke" not allowed; ' +
        'onedb (SAN onedb-api.webarchi-smoke.test): cn name "onedb" not allowed',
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
    // The policy of W5, which still names the bootstrap superuser.
    expect(() =>
      checkCaPolicyRefusals('test', (stack, probe) =>
        probe.subject === 'onedb' ? { issued: true, output: '' } : policyCa(stack, probe),
      ),
    ).toThrow('the CA issued a certificate for onedb (SAN onedb-api.webarchi-smoke.test)');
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
