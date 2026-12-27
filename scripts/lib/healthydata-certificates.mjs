// HealthyData's phase 1b.2 seen from a stack (plan W5): its callers authenticate with the client
// certificates of their sidecars, and the stack's CA issues no name outside its certificate
// policy. The smoke suite checks it from three ends: calls with and without the test scripts'
// certificate, the `Audit` lines that HealthyData writes (`credential: certificate` for every
// write of each caller, no `certificate-ignored` warning and no refusal of a caller's own
// certificate), and requests to the CA for names that its policy does not list.

import { X509Certificate } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bearer, callHealthyData, expectStatus } from './healthydata-access.mjs';
import {
  APP_API_CLIENT_ID,
  CLIENT_IDS,
  INSTALLER_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
} from './healthydata-clients.mjs';
import { BOOTSTRAP_ROLE, DATABASE_ROLE } from './healthydata-database.mjs';
import { STACKS, serviceContainer } from './healthydata.mjs';

/** What the stacks set as HealthyData's `TLS_CLIENT_CERT` since W5d (`optional` in W5c). */
export const CLIENT_CERTIFICATE_MODE = 'required';

/** The CA's provisioner in WebArchi's stacks. */
const CA_PROVISIONER = 'webarchi';

/** A subject that HealthyData's dry run validates and nothing stores (a dry run writes nothing). */
const PROBE = 'https://synarch.nl/ns/smoke#ClientCertificateProbe';

/**
 * HealthyData authenticates the test scripts by their client certificate alone, on a read and on a
 * dry run (which it audits as a write), and refuses the certificate next to a bearer credential
 * that names another client (`401`, its `conflicting-credentials`; the made-up secret is not even
 * looked at).
 * @param {{ url: string, certificate: { dispatcher: () => unknown,
 *   subject?: string | undefined, validTo?: string | undefined }, fetch: typeof fetch }} options
 */
export async function checkClientCertificates({ url, certificate, fetch: doFetch }) {
  const read = `${url}/triples?limit=1`;
  const dispatcher = certificate.dispatcher();
  const expired =
    certificate.validTo !== undefined && Date.parse(certificate.validTo) <= Date.now()
      ? ` (the certificate expired at ${certificate.validTo}; pnpm stack:test:certificate takes the current one)`
      : '';
  expectStatus(
    await callHealthyData(doFetch, read, { dispatcher }),
    200,
    `GET /triples with the certificate alone${expired}`,
  );
  expectStatus(
    await callHealthyData(doFetch, read, {
      dispatcher,
      authorization: bearer(APP_API_CLIENT_ID, 'not-a-secret'),
    }),
    401,
    "GET /triples with the certificate and another client's bearer credential",
  );
  // A write route, so that HealthyData writes an Audit line with the certificate as the credential.
  const dryRun = await callHealthyData(doFetch, `${url}/triples/transaction`, {
    method: 'POST',
    dispatcher,
    body: {
      dryRun: true,
      deleteTripleIds: [],
      insert: [
        {
          subject: { termType: 'iri', value: PROBE },
          predicate: { termType: 'iri', value: 'http://www.w3.org/2000/01/rdf-schema#label' },
          object: { termType: 'literal', value: 'client certificate probe' },
        },
      ],
    },
  });
  expectStatus(dryRun, [200, 201], 'a dry run with the certificate alone');
  return (
    `${certificate.subject ?? 'the certificate'} alone: 200 on a read and ${dryRun.status} on a dry run; ` +
    "with another client's bearer credential beside it: 401"
  );
}

/**
 * A client certificate that no CA of the stack issued: self-signed by `openssl`, with the CN of a
 * real client and a client-authentication key usage, as a stolen name would come. HealthyData must
 * not take it (`certificate-not-verified`). The files live in a temporary folder, which `remove`
 * deletes; `fingerprint` (SHA-256, lowercase hex without colons, as HealthyData logs it) lets the
 * audit check recognise its refusals as deliberate.
 * @returns {{ certFile: string, keyFile: string, fingerprint: string, remove: () => void }}
 */
export function makeForeignCertificate(subject = SCRIPTS_CLIENT_ID, exec = execFileSync) {
  const dir = mkdtempSync(join(tmpdir(), 'webarchi-foreign-certificate-'));
  const certFile = join(dir, 'foreign.crt');
  const keyFile = join(dir, 'foreign.key');
  try {
    exec(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-nodes',
        '-keyout',
        keyFile,
        '-out',
        certFile,
        '-days',
        '1',
        '-subj',
        `/CN=${subject}`,
        '-addext',
        'extendedKeyUsage=clientAuth',
        '-addext',
        `subjectAltName=DNS:${subject}.foreign.test`,
      ],
      { stdio: 'ignore' },
    );
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  const fingerprint = new X509Certificate(readFileSync(certFile)).fingerprint256
    .replaceAll(':', '')
    .toLowerCase();
  return {
    certFile,
    keyFile,
    fingerprint,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** The output of `docker logs --timestamps` of a stack's HealthyData (its stdout and stderr). */
export function readHealthyDataLog(stackName) {
  // Each line after Docker's time, for checkAuditCredentials' `since`.
  const container = serviceContainer(stackName, 'healthydata-api');
  if (container === null) {
    throw new Error(`${STACKS[stackName].project} runs no healthydata-api`);
  }
  const result = spawnSync('docker', ['logs', '--timestamps', container], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(`docker logs ${container} failed: ${result.stderr.trim()}`);
  }
  return `${result.stdout}\n${result.stderr}`;
}

/** Docker's time at the start of a line of `docker logs --timestamps` (RFC 3339, nanoseconds). */
const DOCKER_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?Z /;

/** The events of HealthyData's `Audit` lines that the checks read. */
const AUDIT_EVENTS = ['request', 'refused', 'certificate-ignored'];

/**
 * HealthyData's `Audit` lines in its log, after Nest's prefix and colours, with `time`
 * (milliseconds) when the line starts with Docker's time: one JSON object per audited request
 * (`{"event":"request","client":…,"credential":…,"route":…,"status":…}`), per refusal
 * (`{"event":"refused","status":401,"reason":…,"certificate":{"subject":…,"fingerprint":…}}`) and,
 * under `optional`, per connection whose certificate the bearer credential stood in for
 * (`{"event":"certificate-ignored","reason":…,"client":…,"certificate":…}`, HealthyData #44).
 * @returns {Array<{ event: string, client?: string, credential?: string, method?: string,
 *   route?: string, status?: number, reason?: string, onBehalfOf?: string,
 *   certificate?: { subject?: string, fingerprint?: string, error?: string }, time?: number }>}
 */
export function parseAuditLines(log) {
  const entries = [];
  // eslint-disable-next-line no-control-regex -- the colours of Nest's console logger
  const plain = String(log).replace(/\u001b\[[0-9;]*m/g, '');
  for (const line of plain.split('\n')) {
    if (!line.includes('[Audit]')) {
      continue;
    }
    const start = line.indexOf('{"event":');
    if (start < 0) {
      continue;
    }
    let entry;
    try {
      entry = JSON.parse(line.slice(start));
    } catch {
      // A line that is cut off is no audit line.
      continue;
    }
    if (!AUDIT_EVENTS.includes(entry?.event)) {
      continue;
    }
    const time = DOCKER_TIME.exec(line);
    entries.push(
      time === null
        ? entry
        : { ...entry, time: Date.parse(`${time[1]}${(time[2] ?? '').slice(0, 4)}Z`) },
    );
  }
  return entries;
}

/**
 * A SHA-256 fingerprint without colons, in lowercase: the form HealthyData logs since its pull
 * request #47 (2026-10-28), the form `step certificate fingerprint` prints. Before, HealthyData
 * logged it as Node shows it (`AB:CD:…`); {@link makeForeignCertificate} gives it bare. Both forms
 * compare equal after this.
 */
function normalizeFingerprint(value) {
  return String(value).replaceAll(':', '').toLowerCase();
}

/** The refusals that make HealthyData refuse a certificate that verified, or did not. */
const CERTIFICATE_REFUSALS = ['certificate-not-verified', 'certificate-expired'];

/**
 * Every request that WebArchi's callers made, as HealthyData audited it, was authenticated by
 * their client certificates: every audited request of theirs shows `credential: certificate`, no
 * `certificate-ignored` warning names one of them (a certificate that the bearer credential stood
 * in for under `optional`), and HealthyData refused no certificate with one of their names (an
 * expired or unverified one under `required`), but for the `deliberate` fingerprints, the suite's
 * own certificate of another CA. The app-api and the test scripts have at least one request.
 *
 * The app-api's and the scripts' lines count from `since` (the start of the smoke suite, which has
 * just written through both), so that an earlier one, such as by an app-api of `pnpm dev`, is not
 * held against the stack. The installer writes at the stack's start, and only when an installation
 * changes something, which on a new stack it does: its lines count over the whole log, and when it
 * has none, the summary says so.
 * @param {{ entries: ReturnType<typeof parseAuditLines>, since?: number,
 *   deliberate?: readonly string[] }} options
 */
export function checkAuditCredentials({ entries, since, deliberate = [] }) {
  const counted = (client) => (entry) =>
    client === INSTALLER_CLIENT_ID ||
    since === undefined ||
    entry.time === undefined ||
    entry.time >= since;
  const parts = [];
  for (const client of CLIENT_IDS) {
    const mine = entries.filter(counted(client));
    const lines = mine.filter((entry) => entry.event === 'request' && entry.client === client);
    const other = lines.filter((entry) => entry.credential !== 'certificate');
    if (other.length > 0) {
      const credentials = [...new Set(other.map((entry) => entry.credential))].join(', ');
      throw new Error(
        `${other.length} of ${lines.length} audited requests of ${client} used ${credentials}, ` +
          `not its certificate (the first: ${other[0].method} ${other[0].route} ${other[0].status})`,
      );
    }
    const ignored = mine.filter(
      (entry) => entry.event === 'certificate-ignored' && entry.client === client,
    );
    if (ignored.length > 0) {
      throw new Error(
        `HealthyData ignored the certificate of ${client} ${ignored.length} times and took its ` +
          `bearer credential (${ignored[0].reason}: ${ignored[0].certificate?.error ?? 'no error given'})`,
      );
    }
    const refused = mine.filter(
      (entry) =>
        entry.event === 'refused' &&
        CERTIFICATE_REFUSALS.includes(entry.reason) &&
        entry.certificate?.subject === client &&
        !deliberate
          .map(normalizeFingerprint)
          .includes(normalizeFingerprint(entry.certificate?.fingerprint ?? '')),
    );
    if (refused.length > 0) {
      throw new Error(
        `HealthyData refused the certificate of ${client} ${refused.length} times ` +
          `(${refused[0].reason}: ${refused[0].certificate?.error ?? 'no error given'})`,
      );
    }
    if (lines.length === 0 && client !== INSTALLER_CLIENT_ID) {
      throw new Error(
        `HealthyData audited no request of ${client}${since === undefined ? '' : ' during the suite'}`,
      );
    }
    parts.push(
      lines.length === 0
        ? `${client}: no write since HealthyData started (an unchanged installation writes nothing)`
        : `${client}: ${lines.length} with its certificate`,
    );
  }
  return `${parts.join('; ')}; no certificate ignored or refused`;
}

/** The domain of a stack's names: `webarchi-smoke.test` or `webarchi-preview.test`. */
function stackDomain(stackName) {
  return `webarchi-${stackName === 'test' ? 'smoke' : stackName}.test`;
}

/**
 * Asks the stack's CA, from inside the test scripts' host group (`smoke-cert`, which holds the
 * provisioner password like every sidecar), for a certificate, with the CA's URL and the root of
 * that host group given explicitly rather than taken from the sidecar's own step configuration.
 * The probe's files stay in the sidecar's /tmp and are removed.
 * @returns {{ issued: boolean, output: string }}
 */
export function requestCertificate(stackName, { subject, sans = [] }) {
  const container = serviceContainer(stackName, 'smoke-cert');
  if (container === null) {
    throw new Error(`${STACKS[stackName].project} runs no smoke-cert`);
  }
  const result = spawnSync(
    'docker',
    [
      'exec',
      container,
      'step',
      'ca',
      'certificate',
      subject,
      '/tmp/policy-probe.crt',
      '/tmp/policy-probe.key',
      '--ca-url',
      `https://ca.${stackDomain(stackName)}:9000`,
      '--root',
      '/certs/root_ca.crt',
      '--provisioner',
      CA_PROVISIONER,
      '--provisioner-password-file',
      '/run/secrets/ca_provisioner_password',
      '--force',
      ...sans.flatMap((san) => ['--san', san]),
    ],
    { encoding: 'utf8' },
  );
  execFileSync('docker', [
    'exec',
    container,
    'rm',
    '-f',
    '/tmp/policy-probe.crt',
    '/tmp/policy-probe.key',
  ]);
  return { issued: result.status === 0, output: `${result.stdout}${result.stderr}`.trim() };
}

/**
 * The stack's CA refuses what its policy does not list, each list on its own: a CN that names no
 * caller of the stack, with a SAN the DNS list allows (so only `CA_POLICY_ALLOW_CN` can refuse it),
 * and the test scripts' own ID as a bare DNS name, with its allowed CN (so only
 * `CA_POLICY_ALLOW_DNS` can refuse it; the stack gives no certificate a bare client ID). Since W6
 * also the CN of PostgreSQL's bootstrap superuser, with the SAN of HealthyData's database
 * certificate: no certificate of the stack names the superuser any more.
 */
export function checkCaPolicyRefusals(stackName, request = requestCertificate) {
  const probes = [
    {
      subject: 'webarchi-intruder',
      sans: [`${SCRIPTS_CLIENT_ID}.${stackDomain(stackName)}`],
      refusal: /cn name "webarchi-intruder" not allowed/i,
    },
    { subject: SCRIPTS_CLIENT_ID, sans: [], refusal: /dns name "webarchi-smoke" not allowed/i },
    {
      subject: BOOTSTRAP_ROLE,
      sans: [`${DATABASE_ROLE.replace(/_/g, '-')}.${stackDomain(stackName)}`],
      refusal: new RegExp(`cn name "${BOOTSTRAP_ROLE}" not allowed`, 'i'),
    },
  ];
  const refusals = probes.map(({ subject, sans, refusal }) => {
    const { issued, output } = request(stackName, { subject, sans });
    const name = `${subject}${sans.length > 0 ? ` (SAN ${sans.join(', ')})` : ' (no SAN)'}`;
    if (issued) {
      throw new Error(`the CA issued a certificate for ${name}, which its policy does not list`);
    }
    const reason = refusal.exec(output)?.[0];
    if (reason === undefined) {
      throw new Error(
        `the CA did not issue ${name}, but not with ${String(refusal)}: ${output.slice(0, 300)}`,
      );
    }
    return `${name}: ${reason}`;
  });
  return refusals.join('; ');
}
