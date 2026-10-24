// WebArchi's clients of HealthyData and their secrets per stack (ADR-0015, decisions 6.1 and 6.3):
// the client IDs with their scopes, HealthyData's `AUTH_CLIENTS` with the SHA-256 hashes of the
// secrets, the fixed secrets of the smoke stack, and the preview's secrets, generated once into
// .cache/preview-healthydata-clients.json and rotated by `pnpm stack:preview:rotate-client <id>`.
// Nothing here is ever written to the repository: the preview's file lives in .cache/, which Git
// ignores, and no function puts a secret into an error message.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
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
 * The secrets of the smoke stack: fixed and not secret, documented in docs/testing.md. The
 * compose file holds their hashes in `AUTH_CLIENTS` and the secrets of the app-api and the
 * installer; a unit test keeps the three in step.
 */
export const SMOKE_CLIENT_SECRETS = Object.freeze({
  [APP_API_CLIENT_ID]: 'webarchi-smoke-app-api-secret-not-secret',
  [INSTALLER_CLIENT_ID]: 'webarchi-smoke-installer-secret-not-secret',
  [SCRIPTS_CLIENT_ID]: 'webarchi-smoke-scripts-secret-not-secret',
});

/** HealthyData accepts one to four hashes per client, for rotation without downtime. */
export const MAX_SECRETS = 4;

/** A secret as WebArchi generates one, and as HealthyData's script does: 32 bytes, base64url. */
const GENERATED_SECRET = /^[A-Za-z0-9_-]{43}$/;

/** HealthyData's hash of a secret: lowercase hex SHA-256 of its UTF-8 bytes. */
export function hashSecret(secret) {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** A new secret: 32 random bytes in base64url without padding (43 characters). */
export function generateSecret() {
  return randomBytes(32).toString('base64url');
}

/**
 * The secret a service of the stack gets: the newest of its client's secrets. The stack hands it
 * on in the same update that gives HealthyData its hash, so the two never disagree.
 */
export function currentSecret(secrets) {
  const secret = secrets.at(-1);
  if (secret === undefined) {
    throw new Error('A client has no secret');
  }
  return secret;
}

/**
 * The secret the scripts on the host send to the preview: the oldest of the client's secrets.
 * During a rotation the newest is still pending, as HealthyData accepts its hash only once the
 * update has recreated it, which may fail; the oldest it accepts at every step, since a secret is
 * removed from the file only after HealthyData was given the newest one (`rotate-client`).
 */
export function acceptedSecret(secrets) {
  const secret = secrets[0];
  if (secret === undefined) {
    throw new Error('A client has no secret');
  }
  return secret;
}

/**
 * HealthyData's `AUTH_CLIENTS` for the given secrets per client ID: every client of
 * {@link CLIENTS} with its scopes, the hashes of all its secrets (the old one of a rotation
 * included), and the CN of its client certificate, which is its ID (`certificateSubject`, plan W5;
 * the client's sidecar issues the certificate). The secrets stay until HealthyData requires
 * certificates (W5, `TLS_CLIENT_CERT=required`); a HealthyData without its phase 1b.2 reads
 * `certificateSubject` and ignores it.
 * @param {Readonly<Record<string, readonly string[]>>} secretsById
 */
export function authClients(secretsById) {
  return JSON.stringify(
    CLIENTS.map(({ id, scopes }) => {
      const secrets = secretsById[id] ?? [];
      if (secrets.length < 1 || secrets.length > MAX_SECRETS) {
        throw new Error(`Client ${id} needs 1 to ${MAX_SECRETS} secrets, has ${secrets.length}`);
      }
      return {
        id,
        scopes: [...scopes],
        secretHashes: secrets.map(hashSecret),
        certificateSubject: id,
      };
    }),
  );
}

/** The preview's secrets per client, generated by scripts/stack.mjs. */
export function previewClientsFile(cacheDir) {
  return join(cacheDir, 'preview-healthydata-clients.json');
}

function damaged(file, reason) {
  return new Error(
    `${file} is damaged (${reason}). Restore it from a copy; or remove it, after which the next ` +
      'pnpm stack:preview:update generates new secrets for every client and hands them on.',
  );
}

/** Reads the preview's file, or `undefined` before its first start. Checks it, never echoing it. */
function readPreviewFile(cacheDir) {
  const file = previewClientsFile(cacheDir);
  if (!existsSync(file)) {
    return undefined;
  }
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw damaged(file, 'not JSON');
  }
  const clients = state?.clients;
  if (typeof clients !== 'object' || clients === null || Array.isArray(clients)) {
    throw damaged(file, 'no "clients" object');
  }
  for (const [id, secrets] of Object.entries(clients)) {
    if (
      !Array.isArray(secrets) ||
      secrets.length < 1 ||
      secrets.length > MAX_SECRETS ||
      !secrets.every((secret) => typeof secret === 'string' && GENERATED_SECRET.test(secret))
    ) {
      throw damaged(file, `the secrets of client ${id} are not 1 to ${MAX_SECRETS} generated ones`);
    }
  }
  return { clients: { ...clients } };
}

function writePreviewFile(cacheDir, clients) {
  mkdirSync(cacheDir, { recursive: true });
  const file = previewClientsFile(cacheDir);
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ clients }, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
}

/**
 * The preview's secrets per client ID. With `create`, a missing file or client gets a new secret,
 * written to .cache/preview-healthydata-clients.json (mode 0600); without it, a missing file
 * answers `undefined`, so that a script on the host never makes up a secret that HealthyData
 * does not know.
 * @returns {Record<string, string[]> | undefined}
 */
export function previewClientSecrets(cacheDir, { create = false } = {}) {
  const state = readPreviewFile(cacheDir);
  if (!create) {
    return state?.clients;
  }
  const clients = state?.clients ?? {};
  let changed = state === undefined;
  for (const id of CLIENT_IDS) {
    if (clients[id] === undefined) {
      clients[id] = [generateSecret()];
      changed = true;
    }
  }
  if (changed) {
    writePreviewFile(cacheDir, clients);
  }
  return clients;
}

function requireClient(clientId) {
  if (!CLIENT_IDS.includes(clientId)) {
    throw new Error(
      `Unknown client "${clientId}"; WebArchi's clients are ${CLIENT_IDS.join(', ')}`,
    );
  }
}

/**
 * The first step of a rotation: a new secret for a client of the preview, next to its current
 * one. HealthyData then accepts both, and the caller gets the new one.
 */
export function addPreviewSecret(cacheDir, clientId) {
  requireClient(clientId);
  const clients = previewClientSecrets(cacheDir, { create: true });
  const secrets = clients[clientId];
  if (secrets.length >= MAX_SECRETS) {
    throw new Error(
      `Client ${clientId} has ${secrets.length} secrets already, the most HealthyData accepts; ` +
        'finish the earlier rotation first (pnpm stack:preview:rotate-client retires the old ones at its end)',
    );
  }
  clients[clientId] = [...secrets, generateSecret()];
  writePreviewFile(cacheDir, clients);
}

/** The last step of a rotation: only the newest secret of the client stays. */
export function retireOldPreviewSecrets(cacheDir, clientId) {
  requireClient(clientId);
  const clients = previewClientSecrets(cacheDir, { create: true });
  clients[clientId] = [currentSecret(clients[clientId])];
  writePreviewFile(cacheDir, clients);
}
