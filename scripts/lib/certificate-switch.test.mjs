import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CALLERS,
  chainProblem,
  judgeCaller,
  parseSidecarEvents,
  previousExpiry,
} from './certificate-switch.mjs';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-10-24T09:00:00Z');
const iso = (time) => new Date(time).toISOString().replace('.000Z', 'Z');
const caller = (client) => CALLERS.find((entry) => entry.client === client);

/** The log of a sidecar that issued at T0 and renewed at T0 + 16 h, as issue-and-renew.sh writes it. */
const LOG = [
  `${iso(T0)} pki[tls]: trusting the root of https://ca.webarchi-preview.test:9000 (ab)`,
  `${iso(T0)} pki[tls]: issued: X.509v3 TLS Certificate (ECDSA P-256) [Serial: 1234...]`,
  'some other line',
  `${iso(T0 + 16 * HOUR)} pki[tls]: renewed certificate for webarchi-app-api`,
].join('\n');
/** The current certificate, from the renewal: 24 hours. */
const CURRENT = { validFrom: T0 + 16 * HOUR - 60_000, validTo: T0 + 40 * HOUR - 60_000 };

describe('the events of a sidecar', () => {
  it('are its issues and renewals, oldest first', () => {
    expect(parseSidecarEvents(LOG)).toEqual([
      { kind: 'issued', time: T0 },
      { kind: 'renewed', time: T0 + 16 * HOUR },
    ]);
  });

  it('give the expiry of the certificate before the current one', () => {
    const events = parseSidecarEvents(LOG);
    // Issued at T0, it lives as long as the current one: until T0 + 24 h (less the backdating).
    expect(previousExpiry({ events, validity: CURRENT })).toEqual({
      renewed: true,
      previousExpiry: T0 + 24 * HOUR,
    });
    // One issue only: the earlier ones came before it.
    expect(previousExpiry({ events: events.slice(0, 1), validity: CURRENT })).toEqual({
      renewed: false,
      previousExpiry: T0 + 24 * HOUR,
    });
    expect(previousExpiry({ events: [], validity: CURRENT })).toEqual({
      renewed: false,
      previousExpiry: undefined,
    });
  });
});

const request = (client, credential, time) => ({
  event: 'request',
  client,
  credential,
  time,
  method: 'POST',
  route: '/triples/transaction',
  status: 200,
});

describe('the verdict per caller', () => {
  const events = parseSidecarEvents(LOG);
  const after = T0 + 25 * HOUR;

  it('waits for the expiry of the certificate before the renewal', () => {
    const verdict = judgeCaller({
      caller: caller('webarchi-app-api'),
      now: T0 + 20 * HOUR,
      events,
      validity: CURRENT,
      audit: [request('webarchi-app-api', 'certificate', T0 + 19 * HOUR)],
    });
    expect(verdict.ready).toBe(false);
    expect(verdict.problems).toContain(
      'the certificate before the current one is valid until 2026-10-25T09:00:00.000Z',
    );
  });

  it("needs the app-api's writes after it, all with the certificate, nothing ignored", () => {
    const base = {
      caller: caller('webarchi-app-api'),
      now: T0 + 26 * HOUR,
      events,
      validity: CURRENT,
    };
    expect(judgeCaller({ ...base, audit: [] }).problems).toEqual([
      'no audited write since then: make an edit (the GUI) and check again',
    ]);
    // Lines before the expiry do not count either way.
    const ready = judgeCaller({
      ...base,
      audit: [
        request('webarchi-app-api', 'bearer', T0 + 2 * HOUR),
        request('webarchi-app-api', 'certificate', after),
      ],
    });
    expect(ready.ready).toBe(true);
    expect(ready.details).toContain('1 audited requests since, all with its certificate');
    const ignored = judgeCaller({
      ...base,
      audit: [
        request('webarchi-app-api', 'bearer', after),
        {
          event: 'certificate-ignored',
          reason: 'certificate-not-verified',
          client: 'webarchi-app-api',
          time: after,
        },
      ],
    });
    expect(ignored.ready).toBe(false);
    expect(ignored.problems).toEqual([
      '1 certificate-ignored warnings (certificate-not-verified)',
      '1 of 1 audited requests with bearer',
    ]);
  });

  it("needs the installer's last run to have succeeded, with nothing ignored since it began", () => {
    const base = {
      caller: caller('webarchi-installer'),
      now: T0 + 26 * HOUR,
      events,
      validity: CURRENT,
      audit: [],
    };
    expect(judgeCaller({ ...base }).problems).toEqual(['the installer has not run']);
    expect(
      judgeCaller({ ...base, run: { startedAt: after, exitCode: 1, running: false } }).problems,
    ).toEqual(["the installer's run of 2026-10-25T10:00:00.000Z exited with 1"]);
    // A one-shot process reads its files anew: a run before the expiry counts.
    const run = { startedAt: T0 + 2 * HOUR, exitCode: 0, running: false };
    expect(judgeCaller({ ...base, run }).ready).toBe(true);
    expect(
      judgeCaller({
        ...base,
        run,
        audit: [
          {
            event: 'certificate-ignored',
            reason: 'certificate-not-verified',
            client: 'webarchi-installer',
            time: T0 + 2 * HOUR + 1000,
          },
        ],
      }).problems,
    ).toEqual(['1 certificate-ignored warnings (certificate-not-verified)']);
  });

  it('names a certificate that does not chain to the root', () => {
    const verdict = judgeCaller({
      caller: caller('webarchi-smoke'),
      now: T0 + 26 * HOUR,
      events,
      validity: CURRENT,
      chain: "its certificate does not chain to the stack's root",
      audit: [],
      probe: { status: 200 },
    });
    expect(verdict.problems).toEqual(["its certificate does not chain to the stack's root"]);
  });

  it('needs a read of the scripts with their certificate alone, and a renewal at all', () => {
    const base = {
      caller: caller('webarchi-smoke'),
      now: T0 + 26 * HOUR,
      events,
      validity: CURRENT,
      audit: [],
    };
    expect(judgeCaller({ ...base, probe: { status: 200 } }).ready).toBe(true);
    expect(judgeCaller({ ...base, probe: { status: 401 } }).problems).toEqual([
      'a read with the certificate alone answered HTTP 401',
    ]);
    expect(
      judgeCaller({ ...base, events: events.slice(0, 1), probe: { status: 200 } }).problems,
    ).toEqual(['its sidecar has not renewed a certificate yet (1 issues logged)']);
    expect(
      judgeCaller({
        ...base,
        probe: { status: 200 },
        audit: [
          {
            event: 'refused',
            reason: 'certificate-expired',
            certificate: { subject: 'webarchi-smoke' },
            time: after,
          },
        ],
      }).problems,
    ).toEqual(['1 refusals of its certificate (certificate-expired)']);
  });
});

describe('the chain of a sidecar certificate', () => {
  let dir;
  const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
  const read = (name) => readFileSync(join(dir, name), 'utf8');

  /** A root, an intermediate, and a leaf for `webarchi-smoke`, as step-ca issues them. */
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-chain-'));
    const key = (name) => [
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-keyout',
      `${name}.key`,
    ];
    for (const name of ['root', 'other']) {
      openssl(
        'req',
        '-x509',
        ...key(name),
        '-out',
        `${name}.crt`,
        '-days',
        '2',
        '-subj',
        `/CN=${name}`,
        '-addext',
        'basicConstraints=critical,CA:TRUE',
        '-addext',
        'keyUsage=critical,keyCertSign',
      );
    }
    const sign = (name, subject, issuer, extensions) => {
      openssl('req', '-new', ...key(name), '-out', `${name}.csr`, '-subj', `/CN=${subject}`);
      writeFileSync(join(dir, `${name}.ext`), extensions);
      openssl(
        'x509',
        '-req',
        '-in',
        `${name}.csr`,
        '-CA',
        `${issuer}.crt`,
        '-CAkey',
        `${issuer}.key`,
        '-CAcreateserial',
        '-out',
        `${name}.crt`,
        '-days',
        '1',
        '-extfile',
        `${name}.ext`,
      );
    };
    sign(
      'intermediate',
      'intermediate',
      'root',
      'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n',
    );
    sign(
      'leaf',
      'webarchi-smoke',
      'intermediate',
      'basicConstraints=CA:FALSE\nextendedKeyUsage=clientAuth\n',
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("passes the leaf and intermediate of the stack's root for the client", () => {
    const pem = read('leaf.crt') + read('intermediate.crt');
    expect(chainProblem({ pem, rootPem: read('root.crt'), subject: 'webarchi-smoke' })).toBe(
      undefined,
    );
  });

  it('names another root, another client, a missing intermediate, and a time outside it', () => {
    const pem = read('leaf.crt') + read('intermediate.crt');
    expect(chainProblem({ pem, rootPem: read('other.crt'), subject: 'webarchi-smoke' })).toBe(
      "its certificate does not chain to the stack's root",
    );
    expect(chainProblem({ pem, rootPem: read('root.crt'), subject: 'webarchi-app-api' })).toBe(
      'its certificate has the subject CN=webarchi-smoke',
    );
    expect(
      chainProblem({ pem: read('leaf.crt'), rootPem: read('root.crt'), subject: 'webarchi-smoke' }),
    ).toBe("its certificate does not chain to the stack's root");
    expect(
      chainProblem({ pem, rootPem: read('root.crt'), subject: 'webarchi-smoke', now: 0 }),
    ).toMatch(/^its certificate is not valid now/);
  });
});
