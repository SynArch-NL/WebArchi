// WebArchi's clients of HealthyData per stack (ADR-0015, decision 6.1): the client IDs with their
// scopes, and HealthyData's `AUTH_CLIENTS`. Since W5d HealthyData authenticates every caller by its
// client certificate alone (`TLS_CLIENT_CERT=required`): the CN of the certificate that the
// caller's sidecar issues is its client ID (`certificateSubject`), and no client has a secret any
// more. `AUTH_CLIENTS` holds nothing secret, so both compose files carry it as a fixed value, which
// a unit test keeps equal to {@link authClients}.

import { join } from 'node:path';

/** HealthyData's scopes (its phase 1). */
export const ALL_SCOPES = Object.freeze([
  'triples:read',
  'triples:write',
  'triples:transaction',
  'shapes:write',
  'validation:read',
  'validation:audit',
]);

export const APP_API_CLIENT_ID = 'webarchi-app-api';
export const INSTALLER_CLIENT_ID = 'webarchi-installer';
/** The client of the test scripts on the host (smoke suite, read smoke, measurements). */
export const SCRIPTS_CLIENT_ID = 'webarchi-smoke';

/**
 * One client per caller with the least scopes (decision 6.1). The app-api has neither
 * `shapes:write` nor `validation:audit`; the installer writes and deletes shapes; the test scripts
 * audit the dataset and check the installation.
 */
export const CLIENTS = Object.freeze([
  Object.freeze({
    id: APP_API_CLIENT_ID,
    scopes: Object.freeze([
      'triples:read',
      'triples:write',
      'triples:transaction',
      'validation:read',
    ]),
  }),
  Object.freeze({ id: INSTALLER_CLIENT_ID, scopes: ALL_SCOPES }),
  Object.freeze({ id: SCRIPTS_CLIENT_ID, scopes: ALL_SCOPES }),
]);

export const CLIENT_IDS = Object.freeze(CLIENTS.map((client) => client.id));

/**
 * The clients of the production stack (issue #137) and the demo beside it (issue #286): the app-api
 * and the installer. No test script runs against either, so they have no client for the scripts on
 * their host, which would hold `shapes:write` and `validation:audit` in a key on the host's disk.
 */
export const PRODUCTION_CLIENT_IDS = Object.freeze([APP_API_CLIENT_ID, INSTALLER_CLIENT_ID]);

/**
 * HealthyData's `AUTH_CLIENTS` of a stack: the clients of {@link CLIENTS} with the given IDs (every
 * client for the smoke stack and the preview, {@link PRODUCTION_CLIENT_IDS} for production and the
 * demo), each with its scopes and the CN of its client certificate, which is its ID
 * (`certificateSubject`), and no `secretHashes` (W5d; under `required` HealthyData's startup log
 * would name them as unused).
 * @param {readonly string[]} [ids]
 */
export function authClients(ids = CLIENT_IDS) {
  return JSON.stringify(
    CLIENTS.filter(({ id }) => ids.includes(id)).map(({ id, scopes }) => ({
      id,
      scopes: [...scopes],
      certificateSubject: id,
    })),
  );
}

/**
 * The file in which WebArchi before W5d kept the preview's client secrets. Nothing reads or writes
 * it since; `scripts/stack.mjs` names it while it exists, as it serves only a way back to W5c
 * (`docs/commit-summaries/commit-summary-healthydata-auth-w5d.md`) and is removed by hand after.
 * @param {string} cacheDir
 */
export function formerPreviewSecretsFile(cacheDir) {
  return join(cacheDir, 'preview-healthydata-clients.json');
}
