// How the scripts on this machine reach a stack's HealthyData (ADR-0015, plans W3 and W5d): its
// URL, the trust in the stack's root CA (exported by scripts/stack.mjs to
// .cache/pki/<smoke|preview>/), and the test scripts' client certificate (`webarchi-smoke`), their
// only credential since HealthyData requires certificates: the copy of the one that the stack's
// sidecar `smoke-cert` issues, taken again when due (scripts/lib/scripts-certificate.mjs). And the
// checks of what a HealthyData enforces, which the smoke suite runs once `/health` reports them:
// the refusal of every call without a verified certificate, and the limits of the app-api's scopes,
// checked from inside the app-api's own host group with its own certificate.

import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import tls from 'node:tls';

import { ClientCertificate } from '../../packages/healthydata-client/src/index.ts';
import { APP_API_CLIENT_ID, SCRIPTS_CLIENT_ID } from './healthydata-clients.mjs';
import { CACHE_DIR, serviceContainer } from './healthydata.mjs';
import { clientCertificateFiles, pemCertificates, pkiDir } from './pki.mjs';
import { ScriptsCertificate, refreshScriptsCertificate } from './scripts-certificate.mjs';

/** The published HealthyData port of each stack (docs/testing.md). */
const DEFAULT_URLS = { test: 'https://localhost:3011', preview: 'https://localhost:3010' };

/** A certificate of a stack lives 24 hours (W0); a few minutes more for the CA's backdating. */
export const CERTIFICATE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const SHACL = 'http://www.w3.org/ns/shacl#';

/**
 * The value of an `Authorization` header of a bearer credential. No caller of WebArchi sends one
 * since W5d; the checks send made-up ones to show that HealthyData takes none.
 */
export function bearer(clientId, secret) {
  return `Bearer ${clientId}.${secret}`;
}

/**
 * How the scripts reach the HealthyData of a stack. The smoke stack (`test`): the URL from
 * `WEBARCHI_SMOKE_HEALTHYDATA_URL`, the root from `WEBARCHI_SMOKE_CA_FILE`. The preview: port 3010
 * and its exported root. The client certificate: the smoke stack's from
 * `WEBARCHI_SMOKE_CLIENT_CERT_FILE` and `WEBARCHI_SMOKE_CLIENT_KEY_FILE` (both or neither, kept
 * current by whoever gives them), else the copy of `webarchi-smoke`'s in
 * .cache/pki/<smoke|preview>/, which is taken again from the stack's sidecar first when it is
 * missing or past the sidecar's renewal point (`refresh`, {@link refreshScriptsCertificate}); none
 * when there is no copy and the sidecar cannot be read, which `problem` explains.
 * `openCertificate()` gives the `ClientCertificate` that presents it, which for the copy keeps
 * taking it again while the script runs (`ScriptsCertificate`).
 * @param {{ refresh?: typeof refreshScriptsCertificate }} [options]
 * @returns {{ url: string, caFile: string,
 *   clientCertificate: { certFile: string, keyFile: string, caFile: string } | undefined,
 *   exported: boolean, problem: string | undefined,
 *   openCertificate: () => ClientCertificate | undefined }}
 */
export function healthyDataAccess(
  stackName = 'test',
  env = process.env,
  cacheDir = CACHE_DIR,
  { refresh = refreshScriptsCertificate } = {},
) {
  const { url, caFile } = healthyDataEndpoint(stackName, env, cacheDir);
  const certFile =
    stackName === 'preview' ? '' : (env.WEBARCHI_SMOKE_CLIENT_CERT_FILE?.trim() ?? '');
  const keyFile = stackName === 'preview' ? '' : (env.WEBARCHI_SMOKE_CLIENT_KEY_FILE?.trim() ?? '');
  if ((certFile === '') !== (keyFile === '')) {
    throw new Error(
      'WEBARCHI_SMOKE_CLIENT_CERT_FILE and WEBARCHI_SMOKE_CLIENT_KEY_FILE must be set together, or neither',
    );
  }
  if (certFile !== '') {
    const clientCertificate = { certFile, keyFile, caFile };
    return {
      url,
      caFile,
      clientCertificate,
      exported: false,
      problem: undefined,
      openCertificate: () => new ClientCertificate(clientCertificate),
    };
  }
  const result = refresh({ cacheDir, stackName });
  const exported = clientCertificateFiles(cacheDir, stackName);
  const clientCertificate =
    existsSync(exported.certFile) && existsSync(exported.keyFile)
      ? { certFile: exported.certFile, keyFile: exported.keyFile, caFile }
      : undefined;
  return {
    url,
    caFile,
    clientCertificate,
    exported: true,
    problem: result.problem,
    openCertificate: () =>
      clientCertificate === undefined
        ? undefined
        : new ScriptsCertificate(clientCertificate, { cacheDir, stackName, refresh }),
  };
}

/**
 * Where a stack's HealthyData is and the root it is verified against, without a credential: for
 * what is public, such as the OpenAPI document. The variables as for {@link healthyDataAccess}.
 * @returns {{ url: string, caFile: string }}
 */
export function healthyDataEndpoint(stackName = 'test', env = process.env, cacheDir = CACHE_DIR) {
  // The production stack and the demo publish no HealthyData port and have no client for the
  // scripts on their host (issues #137 and #286): no script reaches their HealthyData from outside.
  if (stackName !== 'preview' && stackName !== 'test') {
    throw new Error(
      `The scripts on the host do not reach HealthyData of the ${stackName} stack: it publishes ` +
        'no port and has no client for them. Use preview or test.',
    );
  }
  const caDefault = join(pkiDir(cacheDir, stackName), 'root_ca.crt');
  if (stackName === 'preview') {
    return { url: DEFAULT_URLS.preview, caFile: caDefault };
  }
  return {
    url: (env.WEBARCHI_SMOKE_HEALTHYDATA_URL?.trim() || DEFAULT_URLS.test).replace(
      /(?<!\/)\/+$/,
      '',
    ),
    caFile: env.WEBARCHI_SMOKE_CA_FILE?.trim() || caDefault,
  };
}

/**
 * Adds a stack's root to the certificates this process trusts, `fetch` included, as
 * `NODE_EXTRA_CA_CERTS` does at start (which a running process cannot set any more). Over `https`
 * the root is required; over `http` it is added when it exists, for the certificate check.
 * @returns {boolean} whether the root was added
 */
export function trustStackRoot({ url, caFile }) {
  const required = new URL(url).protocol === 'https:';
  if (!existsSync(caFile)) {
    if (required) {
      throw new Error(
        `${caFile} does not exist; it is the root that ${url} is verified against. ` +
          'pnpm stack:test:up exports it (or set WEBARCHI_SMOKE_CA_FILE).',
      );
    }
    return false;
  }
  const roots = pemCertificates(readFileSync(caFile, 'utf8'));
  if (roots.length === 0) {
    throw new Error(`${caFile} holds no certificate`);
  }
  // Node 24.5 on, which WebArchi requires (package.json `engines`, .nvmrc); an older Node can
  // still reach a stack over http, where the root is optional.
  if (typeof tls.setDefaultCACertificates !== 'function') {
    if (required) {
      throw new Error(
        `Node ${process.version} cannot trust ${caFile} at run time: tls.setDefaultCACertificates ` +
          'needs Node 24.5 or later, which WebArchi requires (package.json engines, .nvmrc); update Node',
      );
    }
    console.warn(
      `Node ${process.version} lacks tls.setDefaultCACertificates (Node 24.5 on); ` +
        `${caFile} is not trusted, which ${url} does not need`,
    );
    return false;
  }
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...roots]);
  return true;
}

/**
 * What a HealthyData reports in its public `/health`: `authentication.mode` (`enforced` or
 * `disabled`), `tls.mode` (`required` or `off`) and `tls.clientCertificates` (`off`, `optional`
 * or `required`; always `off` before its phase 1b.2) from its phase 1 on, and `database.ssl`
 * (`{ mode, serverCertificateNotAfter, clientCertificateNotAfter }`) from its phase 1b.1;
 * `undefined` before.
 */
export async function healthyDataEnforcement(url, { fetch: doFetch }) {
  const response = await doFetch(`${url}/health`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`GET /health answered HTTP ${response.status}`);
  }
  const health = await response.json();
  return {
    authentication: health?.authentication?.mode,
    tls: health?.tls?.mode,
    clientCertificates: health?.tls?.clientCertificates,
    notAfter: health?.tls?.notAfter,
    // How HealthyData reaches PostgreSQL, from its phase 1b.1 (scripts/lib/healthydata-database.mjs).
    database: health?.database?.ssl,
  };
}

/**
 * What a HealthyData must enforce, by what WebArchi already relies on: client credentials once the
 * contract snapshot of the generated client has a bearer security scheme (W4 regenerates it from
 * HealthyData's phase 1), and TLS once the URL is `https`. Before, the checks have nothing to check;
 * after, a `/health` that does not report the mode is a failure, not a reason to skip.
 * @param {{ snapshot: { components?: { securitySchemes?: Record<string, unknown> } }, url: string }} options
 */
export function expectedEnforcement({ snapshot, url }) {
  const schemes = Object.values(snapshot?.components?.securitySchemes ?? {});
  return {
    credentials: schemes.some(
      (scheme) =>
        typeof scheme === 'object' &&
        scheme !== null &&
        String(scheme.type).toLowerCase() === 'http' &&
        String(scheme.scheme).toLowerCase() === 'bearer',
    ),
    tls: new URL(url).protocol === 'https:',
  };
}

/**
 * Whether a check applies: `true` when HealthyData reports the mode it checks, a reason to skip
 * when it reports nothing and nothing is expected yet; a failure when it is expected and not
 * reported, or reported otherwise.
 * @returns {true | string} `true`, or the reason to skip
 */
export function checkApplies({ reported, enforcedValue, expected, what }) {
  if (reported === enforcedValue) {
    return true;
  }
  if (expected) {
    throw new Error(
      `HealthyData must enforce ${what} here, but its /health reports ${reported === undefined ? 'no mode' : `"${reported}"`}`,
    );
  }
  return `${what}: ${reported === undefined ? 'not reported' : `"${reported}"`} by HealthyData, not expected yet`;
}

/**
 * One call of the checks to HealthyData: JSON in and out, the credential when given, and the
 * `dispatcher` that presents a client certificate when given (`ClientCertificate`).
 * @returns {Promise<{ status: number, headers: Headers, json: any }>}
 */
export async function callHealthyData(
  doFetch,
  url,
  { method = 'GET', authorization, dispatcher, body } = {},
) {
  const response = await doFetch(url, {
    method,
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(authorization === undefined ? {} : { authorization }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(dispatcher === undefined ? {} : { dispatcher }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let json;
  try {
    json = text === '' ? undefined : JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, json };
}

/** Fails unless the call answered the status, or one of the statuses, expected. */
export function expectStatus(result, status, what) {
  const expected = [status].flat();
  if (!expected.includes(result.status)) {
    throw new Error(`${what} answered HTTP ${result.status}, expected ${expected.join(' or ')}`);
  }
}

/**
 * A caller of HealthyData for the checks: `(path, { method, body, authorization }) => { status,
 * headers, json }`, from this machine with the given `dispatcher` (a client certificate), or as the
 * caller whose `fetch` is given.
 * @param {string} url
 * @param {{ dispatcher?: unknown, fetch: (url: string, init?: RequestInit) => Promise<Response> }} options
 */
export function hostCaller(url, { dispatcher, fetch: doFetch }) {
  return (path, options = {}) =>
    callHealthyData(doFetch, `${url}${path}`, {
      ...options,
      ...(dispatcher === undefined ? {} : { dispatcher }),
    });
}

/**
 * The script that {@link containerCaller} runs with `node -e` inside a caller's container: one
 * call to HealthyData with the container's own configuration, as the caller makes it (the URL of
 * `HEALTHYDATA_API_BASE_URL`, the client certificate of `<prefix>_CERT_FILE` and `_KEY_FILE`, the
 * root of `NODE_EXTRA_CA_CERTS`). It reads the call from its standard input and writes the answer
 * as JSON; the key never leaves the container.
 */
const CONTAINER_CALL = `
const fs = require('node:fs');
const https = require('node:https');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const base = new URL(process.env.HEALTHYDATA_API_BASE_URL);
const file = (name) => fs.readFileSync(process.env[name]);
const body = input.body === undefined ? undefined : JSON.stringify(input.body);
const request = https.request(
  {
    host: base.hostname,
    port: Number(base.port || 443),
    path: input.path,
    method: input.method,
    cert: file(input.prefix + '_CERT_FILE'),
    key: file(input.prefix + '_KEY_FILE'),
    ca: file('NODE_EXTRA_CA_CERTS'),
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    timeout: 30000,
  },
  (response) => {
    let text = '';
    response.setEncoding('utf8');
    response.on('data', (chunk) => (text += chunk));
    response.on('end', () =>
      process.stdout.write(JSON.stringify({ status: response.statusCode, body: text })),
    );
  },
);
request.on('timeout', () => request.destroy(new Error('no answer within 30 s')));
request.on('error', (error) => {
  process.stderr.write(error.message);
  process.exit(1);
});
request.end(body);
`;

/**
 * A caller of HealthyData from inside a service of a stack, with that service's own client
 * certificate (`docker exec … node`): for the checks of what another client may do, such as the
 * app-api's scopes, which the scripts on this machine cannot make with their own certificate. The
 * certificate variables are the app-api's (`HEALTHYDATA_CLIENT`) or the installer's
 * (`HEALTHYDATA_INSTALL_CLIENT`).
 */
export function containerCaller(
  stackName,
  service,
  { prefix = 'HEALTHYDATA_CLIENT', exec = execFileSync, findContainer = serviceContainer } = {},
) {
  return async (path, { method = 'GET', body } = {}) => {
    const container = findContainer(stackName, service);
    if (container === null) {
      throw new Error(`the stack runs no ${service}`);
    }
    const output = exec('docker', ['exec', '-i', container, 'node', '-e', CONTAINER_CALL], {
      input: JSON.stringify({ path, method, body, prefix }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 60_000,
    });
    const { status, body: text } = JSON.parse(output);
    let json;
    try {
      json = text === '' ? undefined : JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status, headers: new Headers(), json };
  };
}

/**
 * HealthyData under `TLS_CLIENT_CERT=required` takes nothing but a client certificate of the
 * stack's CA: without anything, with a bearer credential alone, and with a certificate of another
 * CA (`foreign`, a stand-in for a stolen name; alone and with a bearer credential) a read answers
 * the same `401` (`WWW-Authenticate: Bearer`), while the scripts' own certificate answers `200`.
 * The bearer credentials are made up: since W5d HealthyData holds no secret to check them against,
 * and must not get as far as trying.
 * @param {{ url: string, dispatcher: unknown, foreign?: unknown, fetch: typeof fetch }} options
 */
export async function checkCertificateRequired({ url, dispatcher, foreign, fetch: doFetch }) {
  const read = `${url}/triples?limit=1`;
  const without = await callHealthyData(doFetch, read);
  expectStatus(without, 401, 'GET /triples without a certificate');
  const challenge = without.headers.get('www-authenticate') ?? '';
  if (!/^Bearer\b/i.test(challenge)) {
    throw new Error(`the 401 has WWW-Authenticate "${challenge}", expected Bearer`);
  }
  // The same answer for every refusal, so that a caller cannot tell why; the error shape's
  // timestamp and path may differ.
  const essence = (result) =>
    JSON.stringify([result.json?.statusCode, result.json?.code, result.json?.message]);
  const refused = [
    [
      'with a bearer credential alone',
      { authorization: bearer(SCRIPTS_CLIENT_ID, 'no-secret-is-accepted-any-more') },
    ],
    ...(foreign === undefined
      ? []
      : [
          ['with a certificate of another CA (CN webarchi-smoke)', { dispatcher: foreign }],
          [
            'with a certificate of another CA and a bearer credential',
            {
              dispatcher: foreign,
              authorization: bearer(SCRIPTS_CLIENT_ID, 'no-secret-is-accepted-any-more'),
            },
          ],
        ]),
  ];
  for (const [what, options] of refused) {
    const result = await callHealthyData(doFetch, read, options);
    expectStatus(result, 401, `GET /triples ${what}`);
    if (essence(result) !== essence(without)) {
      throw new Error(`the 401 ${what} differs from the one without a certificate`);
    }
  }
  expectStatus(
    await callHealthyData(doFetch, read, { dispatcher }),
    200,
    "GET /triples with the scripts' certificate",
  );
  return (
    `GET /triples: 401 without a certificate, ${refused.map(([what]) => what).join(', ')}; ` +
    "200 with the scripts' certificate"
  );
}

/** The subject of the shape that the app-api's client must not be able to write. */
export const FORBIDDEN_SHAPE = 'https://synarch.nl/ns/smoke#ForbiddenShape';

/**
 * The app-api's client cannot change the shapes or audit the dataset (decision 6.1): a shape
 * insert and `POST /validation/dataset` answer `403` naming the scope, and nothing is written; a
 * read and the capabilities answer `200`. `appApi` calls as the app-api (from its container, with
 * its certificate: {@link containerCaller}), `scripts` as the test scripts, which look whether the
 * shape was written. For a HealthyData that enforces client authentication.
 * @param {{ appApi: ReturnType<typeof hostCaller>, scripts: ReturnType<typeof hostCaller> }} callers
 */
export async function checkAppApiScopes({ appApi, scripts }) {
  const capabilities = await appApi('/validation/capabilities');
  expectStatus(capabilities, 200, `GET /validation/capabilities as ${APP_API_CLIENT_ID}`);

  const shape = {
    subject: { termType: 'iri', value: FORBIDDEN_SHAPE },
    predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
    object: { termType: 'iri', value: `${SHACL}NodeShape` },
  };
  const insert = await appApi('/triples/batch', {
    method: 'POST',
    body: { mode: 'all-or-nothing', includeItems: false, items: [shape] },
  });
  expectStatus(insert, 403, `a shape insert as ${APP_API_CLIENT_ID}`);
  if (!String(insert.json?.message ?? '').includes('shapes:write')) {
    throw new Error(
      `the 403 of the shape insert does not name shapes:write: ${insert.json?.message}`,
    );
  }
  const stored = await scripts(
    `/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: FORBIDDEN_SHAPE, limit: '10' })}`,
  );
  expectStatus(stored, 200, 'GET /triples of the refused shape');
  if ((stored.json?.items ?? []).length !== 0) {
    throw new Error(`the refused shape was written: ${stored.json.items.length} triples`);
  }

  const audit = await appApi('/validation/dataset', { method: 'POST' });
  expectStatus(audit, 403, `POST /validation/dataset as ${APP_API_CLIENT_ID}`);
  if (!String(audit.json?.message ?? '').includes('validation:audit')) {
    throw new Error(`the 403 of the audit does not name validation:audit: ${audit.json?.message}`);
  }
  return `${APP_API_CLIENT_ID} with its certificate: 403 shapes:write on a shape insert (nothing written), 403 validation:audit on the audit, 200 on the capabilities`;
}

/**
 * The certificate that a HealthyData over `https` serves: it chains to the given root and names
 * the host, and it lives at most 24 hours, as the stack's sidecar issues it (W0), so a certificate
 * made by hand or by another CA fails.
 * @returns {Promise<{ subject: string, issuer: string, validTo: string, hoursLeft: number }>}
 */
export function checkServerCertificate({ url, caFile, now = Date.now() }) {
  const { hostname, port, protocol } = new URL(url);
  if (protocol !== 'https:') {
    return Promise.reject(new Error(`${url} is not https`));
  }
  const ca = pemCertificates(readFileSync(caFile, 'utf8'));
  const host = hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port: Number(port || 443),
        ca,
        ...(isIP(host) === 0 ? { servername: host } : {}),
        rejectUnauthorized: false,
      },
      () => {
        const peer = socket.getPeerCertificate();
        const authorized = socket.authorized;
        const reason = socket.authorizationError;
        socket.end();
        if (!authorized) {
          reject(
            new Error(`the certificate of ${url} is not trusted by ${caFile}: ${String(reason)}`),
          );
          return;
        }
        const certificate = new X509Certificate(peer.raw);
        const validFrom = Date.parse(certificate.validFrom);
        const validTo = Date.parse(certificate.validTo);
        if (validTo - validFrom > CERTIFICATE_LIFETIME_MS + CLOCK_SKEW_MS) {
          reject(
            new Error(
              `the certificate of ${url} lives ${Math.round((validTo - validFrom) / 3_600_000)} hours, ` +
                'more than the 24 of a sidecar certificate',
            ),
          );
          return;
        }
        resolve({
          subject: certificate.subject,
          issuer: certificate.issuer,
          validTo: new Date(validTo).toISOString(),
          hoursLeft: Math.round(((validTo - now) / 3_600_000) * 10) / 10,
        });
      },
    );
    socket.setTimeout(10_000, () => {
      socket.destroy(new Error(`no TLS handshake with ${url} within 10 s`));
    });
    socket.once('error', reject);
  });
}
