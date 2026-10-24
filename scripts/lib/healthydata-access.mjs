// How the scripts on this machine reach a stack's HealthyData (ADR-0015, plan W3): its URL, the
// trust in the stack's root CA (exported by scripts/stack.mjs to .cache/pki/<smoke|preview>/), and
// the client credential of the test scripts (`webarchi-smoke`) with, from W5, their client
// certificate (exported there too). And the checks of what a
// HealthyData enforces, which the smoke suite runs once `/health` reports them: the refusal without
// a credential, the limits of the app-api's scopes, and the certificate from the stack's CA.

import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import tls from 'node:tls';

import {
  CLIENT_ID_PATTERN,
  ClientCredential,
  credentialProblem,
} from '../../packages/healthydata-client/src/index.ts';
import {
  APP_API_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
  SMOKE_CLIENT_SECRETS,
  acceptedSecret,
  previewClientSecrets,
} from './healthydata-clients.mjs';
import { CACHE_DIR } from './healthydata.mjs';
import { clientCertificateFiles, pemCertificates, pkiDir } from './pki.mjs';

/** The published HealthyData port of each stack (docs/testing.md). */
const DEFAULT_URLS = { test: 'https://localhost:3011', preview: 'https://localhost:3010' };

/** A certificate of a stack lives 24 hours (W0); a few minutes more for the CA's backdating. */
export const CERTIFICATE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const SHACL = 'http://www.w3.org/ns/shacl#';

/** The value of the `Authorization` header of a client credential. */
export function bearer(clientId, secret) {
  return `Bearer ${clientId}.${secret}`;
}

/**
 * How the scripts reach the HealthyData of a stack. The smoke stack (`test`): the URL from
 * `WEBARCHI_SMOKE_HEALTHYDATA_URL`, the root from `WEBARCHI_SMOKE_CA_FILE`, and the credential
 * from `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID` and `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET`, by
 * default the stack's own and the fixed secret of `webarchi-smoke`. The preview: port 3010, its
 * exported root, and the secret of `webarchi-smoke` from .cache/preview-healthydata-clients.json
 * that HealthyData accepts during a rotation too (`acceptedSecret`); none before the preview
 * generated it, which a HealthyData without its phase 1 does not need.
 * The credential's secret never shows in a log of the result (`ClientCredential`).
 * The client certificate (plan W5): the smoke stack's from `WEBARCHI_SMOKE_CLIENT_CERT_FILE` and
 * `WEBARCHI_SMOKE_CLIENT_KEY_FILE` (both or neither), else the one `pnpm stack:*:up` exported to
 * .cache/pki/<smoke|preview>/webarchi-smoke.crt and .key, verified against the stack's root;
 * none when those files do not exist.
 * @returns {{ url: string, caFile: string, credential: ClientCredential | undefined,
 *   authorization: () => string | undefined,
 *   clientCertificate: { certFile: string, keyFile: string, caFile: string } | undefined }}
 */
export function healthyDataAccess(stackName = 'test', env = process.env, cacheDir = CACHE_DIR) {
  const { url, caFile } = healthyDataEndpoint(stackName, env, cacheDir);
  const clientCertificate = scriptsClientCertificate(stackName, env, cacheDir, caFile);

  let credential;
  if (stackName === 'preview') {
    const secrets = previewClientSecrets(cacheDir)?.[SCRIPTS_CLIENT_ID];
    credential =
      secrets === undefined
        ? undefined
        : new ClientCredential(SCRIPTS_CLIENT_ID, acceptedSecret(secrets));
  } else {
    const clientId = env.WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID?.trim() || SCRIPTS_CLIENT_ID;
    // An ID that fails HealthyData's rule may be the whole `<id>.<secret>` of the header: refuse it
    // before anything else, without showing it.
    if (!CLIENT_ID_PATTERN.test(clientId)) {
      throw new Error(
        `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID is unusable: ${credentialProblem(clientId, '')}`,
      );
    }
    const secret =
      env.WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET?.trim() ||
      (Object.hasOwn(SMOKE_CLIENT_SECRETS, clientId) ? SMOKE_CLIENT_SECRETS[clientId] : undefined);
    if (secret === undefined) {
      throw new Error(
        `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET must be set for client ${clientId}, which has no smoke secret`,
      );
    }
    credential = new ClientCredential(clientId, secret);
  }
  return {
    url,
    caFile,
    credential,
    authorization: () => credential?.authorization(),
    clientCertificate,
  };
}

/**
 * The test scripts' client certificate of a stack, as {@link healthyDataAccess} describes it. The
 * exported one is `webarchi-smoke`'s, so it goes with that client only: beside the credential of
 * another client (`WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID`), HealthyData would refuse both
 * (`conflicting-credentials`); such a client brings its own files or none.
 */
function scriptsClientCertificate(stackName, env, cacheDir, caFile) {
  const certFile =
    stackName === 'preview' ? '' : (env.WEBARCHI_SMOKE_CLIENT_CERT_FILE?.trim() ?? '');
  const keyFile = stackName === 'preview' ? '' : (env.WEBARCHI_SMOKE_CLIENT_KEY_FILE?.trim() ?? '');
  if ((certFile === '') !== (keyFile === '')) {
    throw new Error(
      'WEBARCHI_SMOKE_CLIENT_CERT_FILE and WEBARCHI_SMOKE_CLIENT_KEY_FILE must be set together, or neither',
    );
  }
  if (certFile !== '') {
    return { certFile, keyFile, caFile };
  }
  const clientId =
    stackName === 'preview'
      ? SCRIPTS_CLIENT_ID
      : env.WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID?.trim() || SCRIPTS_CLIENT_ID;
  if (clientId !== SCRIPTS_CLIENT_ID) {
    return undefined;
  }
  const exported = clientCertificateFiles(cacheDir, stackName);
  return existsSync(exported.certFile) && existsSync(exported.keyFile)
    ? { certFile: exported.certFile, keyFile: exported.keyFile, caFile }
    : undefined;
}

/**
 * Where a stack's HealthyData is and the root it is verified against, without a credential: for
 * what is public, such as the OpenAPI document. The variables as for {@link healthyDataAccess}.
 * @returns {{ url: string, caFile: string }}
 */
export function healthyDataEndpoint(stackName = 'test', env = process.env, cacheDir = CACHE_DIR) {
  const caDefault = join(pkiDir(cacheDir, stackName), 'root_ca.crt');
  if (stackName === 'preview') {
    return { url: DEFAULT_URLS.preview, caFile: caDefault };
  }
  return {
    url: (env.WEBARCHI_SMOKE_HEALTHYDATA_URL?.trim() || DEFAULT_URLS.test).replace(/\/+$/, ''),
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
export async function healthyDataEnforcement(url, { fetch: doFetch = fetch } = {}) {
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
 * HealthyData refuses a call without a credential and with a wrong one (`401`, `WWW-Authenticate:
 * Bearer`), and answers the test scripts' own. For a HealthyData that reports
 * `authentication.mode = enforced`.
 */
export async function checkCredentialsEnforced({ url, authorization, fetch: doFetch = fetch }) {
  const read = `${url}/triples?limit=1`;
  const without = await callHealthyData(doFetch, read);
  expectStatus(without, 401, 'GET /triples without a credential');
  const challenge = without.headers.get('www-authenticate') ?? '';
  if (!/^Bearer\b/i.test(challenge)) {
    throw new Error(`the 401 has WWW-Authenticate "${challenge}", expected Bearer`);
  }
  const wrong = await callHealthyData(doFetch, read, {
    authorization: bearer(SCRIPTS_CLIENT_ID, 'not-the-secret-of-this-client'),
  });
  expectStatus(wrong, 401, 'GET /triples with a wrong secret');
  // The same answer, so that a caller cannot tell an unknown client from a wrong secret; the
  // error shape's timestamp and path may differ.
  const essence = (result) =>
    JSON.stringify([result.json?.statusCode, result.json?.code, result.json?.message]);
  if (essence(wrong) !== essence(without)) {
    throw new Error('the 401 for a wrong secret differs from the one without a credential');
  }
  expectStatus(
    await callHealthyData(doFetch, read, { authorization }),
    200,
    'GET /triples with the scripts',
  );
  return 'GET /triples: 401 without a credential and with a wrong secret, 200 with the scripts';
}

/** The subject of the shape that the app-api's client must not be able to write. */
export const FORBIDDEN_SHAPE = 'https://synarch.nl/ns/smoke#ForbiddenShape';

/**
 * The app-api's client cannot change the shapes or audit the dataset (decision 6.1): a shape
 * insert and `POST /validation/dataset` answer `403` naming the scope, and nothing is written; a
 * read and the capabilities answer `200`. For a HealthyData that enforces credentials.
 */
export async function checkAppApiScopes({
  url,
  appApiAuthorization,
  authorization,
  fetch: doFetch = fetch,
}) {
  const capabilities = await callHealthyData(doFetch, `${url}/validation/capabilities`, {
    authorization: appApiAuthorization,
  });
  expectStatus(capabilities, 200, `GET /validation/capabilities as ${APP_API_CLIENT_ID}`);

  const shape = {
    subject: { termType: 'iri', value: FORBIDDEN_SHAPE },
    predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
    object: { termType: 'iri', value: `${SHACL}NodeShape` },
  };
  const insert = await callHealthyData(doFetch, `${url}/triples/batch`, {
    method: 'POST',
    authorization: appApiAuthorization,
    body: { mode: 'all-or-nothing', includeItems: false, items: [shape] },
  });
  expectStatus(insert, 403, `a shape insert as ${APP_API_CLIENT_ID}`);
  if (!String(insert.json?.message ?? '').includes('shapes:write')) {
    throw new Error(
      `the 403 of the shape insert does not name shapes:write: ${insert.json?.message}`,
    );
  }
  const stored = await callHealthyData(
    doFetch,
    `${url}/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: FORBIDDEN_SHAPE, limit: '10' })}`,
    { authorization },
  );
  expectStatus(stored, 200, 'GET /triples of the refused shape');
  if ((stored.json?.items ?? []).length !== 0) {
    throw new Error(`the refused shape was written: ${stored.json.items.length} triples`);
  }

  const audit = await callHealthyData(doFetch, `${url}/validation/dataset`, {
    method: 'POST',
    authorization: appApiAuthorization,
  });
  expectStatus(audit, 403, `POST /validation/dataset as ${APP_API_CLIENT_ID}`);
  if (!String(audit.json?.message ?? '').includes('validation:audit')) {
    throw new Error(`the 403 of the audit does not name validation:audit: ${audit.json?.message}`);
  }
  return `${APP_API_CLIENT_ID}: 403 shapes:write on a shape insert (nothing written), 403 validation:audit on the audit, 200 on the capabilities`;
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
