// HealthyData's phase 1b.2 seen from a stack (plan W5): its callers authenticate with the client
// certificates of their sidecars, and the stack's CA issues no name outside its certificate
// policy. The smoke suite checks it from three ends: calls with and without the test scripts'
// certificate, the `Audit` lines that HealthyData writes for every write (`credential:
// certificate` for each caller), and requests to the CA for names that its policy does not list.

import { execFileSync, spawnSync } from 'node:child_process';

import { callHealthyData, expectStatus } from './healthydata-access.mjs';
import {
  APP_API_CLIENT_ID,
  INSTALLER_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
} from './healthydata-clients.mjs';
import { STACKS, serviceContainer } from './healthydata.mjs';

/** What the stacks set as HealthyData's `TLS_CLIENT_CERT` since W5c. */
export const CLIENT_CERTIFICATE_MODE = 'optional';

/** The CA's provisioner in WebArchi's stacks. */
const CA_PROVISIONER = 'webarchi';

/** A subject that HealthyData's dry run validates and nothing stores (a dry run writes nothing). */
const PROBE = 'https://synarch.nl/ns/smoke#ClientCertificateProbe';

/**
 * HealthyData under `TLS_CLIENT_CERT=optional` authenticates the test scripts by their client
 * certificate alone (a read, and a dry run, which it audits as a write), by their credential alone,
 * and by both; and refuses the certificate next to the credential of another client (`401`, its
 * `conflicting-credentials`).
 * @param {{ url: string, certificate: { dispatcher: () => unknown, subject?: string,
 *   validTo?: string }, authorization: string, otherAuthorization: string,
 *   fetch?: typeof fetch }} options
 */
export async function checkClientCertificates({
  url,
  certificate,
  authorization,
  otherAuthorization,
  fetch: doFetch = fetch,
}) {
  const read = `${url}/triples?limit=1`;
  const dispatcher = certificate.dispatcher();
  const expired =
    certificate.validTo !== undefined && Date.parse(certificate.validTo) <= Date.now()
      ? ` (the certificate expired at ${certificate.validTo}; pnpm stack:test:up exports a new one)`
      : '';
  expectStatus(
    await callHealthyData(doFetch, read, { dispatcher }),
    200,
    `GET /triples with the certificate alone${expired}`,
  );
  expectStatus(
    await callHealthyData(doFetch, read, { authorization }),
    200,
    'GET /triples with the secret',
  );
  expectStatus(
    await callHealthyData(doFetch, read, { dispatcher, authorization }),
    200,
    'GET /triples with the certificate and the secret',
  );
  expectStatus(
    await callHealthyData(doFetch, read, { dispatcher, authorization: otherAuthorization }),
    401,
    "GET /triples with the certificate and another client's credential",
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
    "the secret alone and both: 200; with another client's credential: 401"
  );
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

/**
 * HealthyData's `Audit` lines in its log: one JSON object per request it audited
 * (`{"event":"request","client":…,"credential":…,"route":…,"status":…}`), after Nest's prefix and
 * colours, with `time` (milliseconds) when the line starts with Docker's time.
 * @returns {Array<{ client: string, credential: string, method: string, route: string,
 *   status: number, time?: number }>}
 */
export function parseAuditLines(log) {
  const entries = [];
  // eslint-disable-next-line no-control-regex -- the colours of Nest's console logger
  const plain = String(log).replace(/\u001b\[[0-9;]*m/g, '');
  for (const line of plain.split('\n')) {
    const start = line.indexOf('{"event":"request"');
    if (start < 0 || !line.includes('[Audit]')) {
      continue;
    }
    let entry;
    try {
      entry = JSON.parse(line.slice(start));
    } catch {
      // A line that is cut off is no audit line of a request.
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
 * The smoke suite's own call with the app-api's secret from this machine, which HealthyData audits
 * with the bearer credential: the shape insert it must refuse (`checkAppApiScopes`). The app-api
 * itself never writes shapes.
 */
export function isDeliberateRefusal(entry) {
  return (
    entry.client === APP_API_CLIENT_ID &&
    entry.credential === 'bearer' &&
    entry.method === 'POST' &&
    entry.route === '/triples/batch' &&
    entry.status === 403
  );
}

/**
 * Every write that WebArchi's callers made, as HealthyData audited it, was authenticated by their
 * client certificates: no `Audit` line of theirs shows another credential, but for the suite's
 * deliberate refusal ({@link isDeliberateRefusal}), and the app-api and the test scripts have at
 * least one. The app-api's and the scripts' lines count from `since` (the start of the smoke
 * suite, which has just written through both), so that a write made earlier with a secret alone,
 * such as by an app-api of `pnpm dev` or a measurement, is not held against the stack. The
 * installer writes at the stack's start, and only when an installation changes something, which on
 * a new stack it does: its lines count over the whole log, and when it has none, the summary says
 * so.
 * @param {{ entries: ReturnType<typeof parseAuditLines>, since?: number }} options
 */
export function checkAuditCredentials({ entries, since }) {
  const parts = [];
  for (const client of [APP_API_CLIENT_ID, INSTALLER_CLIENT_ID, SCRIPTS_CLIENT_ID]) {
    const counted = (entry) =>
      client === INSTALLER_CLIENT_ID ||
      since === undefined ||
      entry.time === undefined ||
      entry.time >= since;
    const lines = entries.filter(
      (entry) => entry.client === client && !isDeliberateRefusal(entry) && counted(entry),
    );
    const other = lines.filter((entry) => entry.credential !== 'certificate');
    if (other.length > 0) {
      const credentials = [...new Set(other.map((entry) => entry.credential))].join(', ');
      throw new Error(
        `${other.length} of ${lines.length} audited requests of ${client} used ${credentials}, ` +
          `not its certificate (the first: ${other[0].method} ${other[0].route} ${other[0].status})`,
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
  return parts.join('; ');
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
 * `CA_POLICY_ALLOW_DNS` can refuse it; the stack gives no certificate a bare client ID).
 */
export function checkCaPolicyRefusals(stackName, request = requestCertificate) {
  const probes = [
    {
      subject: 'webarchi-intruder',
      sans: [`${SCRIPTS_CLIENT_ID}.${stackDomain(stackName)}`],
      refusal: /cn name "webarchi-intruder" not allowed/i,
    },
    { subject: SCRIPTS_CLIENT_ID, sans: [], refusal: /dns name "webarchi-smoke" not allowed/i },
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
