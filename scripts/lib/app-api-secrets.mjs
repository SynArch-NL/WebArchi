// The two secrets of the app-api's end users (ADR-0016): the key that signs the session tokens and
// the first admin's password, passed to the stacks as Compose secrets from the variables
// WEBARCHI_SESSION_KEY and WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD, which scripts/stack.mjs sets. Fixed and
// documented for the disposable smoke stack (docs/testing.md), as its other non-secrets are; the
// key carries the marker `not-secret:`, which the app-api refuses outside the smoke stack
// (WEBARCHI_ALLOW_NOT_SECRET_KEYS). Generated once into .cache/ for the preview, the production
// stack (issue #137) and the demo (issue #286), each into files of its own, mode 0600, as the CA's
// provisioner password and PostgreSQL's bootstrap password are.

import { randomBytes } from 'node:crypto';

import { postgresDataVolume } from './healthydata-database.mjs';
import { generatedOnce, newSecretCommand, stackFile } from './secret-file.mjs';

/** The smoke stack's session key: marked, so that no other stack can take it by mistake. */
export const SMOKE_SESSION_KEY =
  'not-secret:' +
  Buffer.from('webarchi-smoke-session-key-not-secret-32', 'utf8').toString('base64url');

/** The smoke stack's first admin's password, without a forced change (the suites). */
export const SMOKE_ADMIN_PASSWORD = 'webarchi-smoke-admin-not-secret';
/** The smoke stack's first admin's address (ADR-0017), in its compose file; verified by configuration. */
export const SMOKE_ADMIN_EMAIL = 'admin@webarchi-smoke.test';
/** The domain of the suite's addresses; Mailpit takes every message to it. */
export const SMOKE_MAIL_DOMAIN = 'webarchi-smoke.test';

/**
 * The role users of the smoke suite (ADR-0016, the plan's section 2.8), created idempotently by the
 * suite with one fixed password: a user without a grant, a reader, an editor, and an owner of the
 * suite's matrix model, and a model admin.
 */
export const SMOKE_ROLE_USERS = [
  'smoke-nobody',
  'smoke-reader',
  'smoke-editor',
  'smoke-owner',
  'smoke-modeladmin',
];

/** The address of a role user of the suite (ADR-0017): Mailpit takes every message to the domain. */
export function smokeRoleEmail(name) {
  return `${name}@${SMOKE_MAIL_DOMAIN}`;
}
export const SMOKE_ROLE_PASSWORD = 'webarchi-smoke-role-not-secret';

/**
 * The smoke stack's mock OpenID Connect provider (iteration 20b, workset O3; decision 10.10): its
 * issuer, the host's loopback address at which the browser and the suites reach it, the client the
 * app-api is at it with its fixed secret (a Compose secret from WEBARCHI_OIDC_CLIENT_SECRET, which
 * scripts/stack.mjs sets for the smoke stack only), and the name the sign-in screen gives it, all
 * in its compose file and kept equal by the unit test. The preview's provider comes with its
 * credentials file (workset O5).
 */
export const SMOKE_OIDC_ISSUER = 'http://127.0.0.1:3012';
export const SMOKE_OIDC_CLIENT_ID = 'webarchi-smoke-sso';
export const SMOKE_OIDC_CLIENT_SECRET = 'webarchi-smoke-sso-not-secret';
export const SMOKE_OIDC_NAME = 'Mock provider';

/**
 * The generated files of the preview, the production stack and the demo
 * (`.cache/<stack>-session-key` and `.cache/<stack>-admin-password`), kept with the stack's volumes
 * and never committed; the demo's reset keeps the key and writes the password anew.
 */
export function sessionKeyFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'session-key');
}

export function adminPasswordFile(cacheDir, stackName = 'preview') {
  return stackFile(cacheDir, stackName, 'admin-password');
}

/**
 * The session key of a stack: fixed for the smoke stack; for the preview, the production stack and
 * the demo generated once (32 random bytes, base64url) into .cache/<stack>-session-key, at the
 * stack's first start, and read back on every later call. No volume holds the key; it signs the
 * sessions of the users in OneDB, so while OneDB's volume is there, a missing or empty file stops
 * every call (issue #321; `generate`, `renew` and `volumePresence` as in
 * scripts/lib/secret-file.mjs) instead of signing everyone out without a word. A new key is the
 * rotation (the plan, section 2.8), and is asked for: the file removed, and an update with
 * `--new-secret session-key`.
 */
export function sessionKey({ cacheDir, stackName, generate, renew, volumePresence, pending }) {
  if (stackName === 'test') {
    return SMOKE_SESSION_KEY;
  }
  return generatedOnce({
    cacheDir,
    stackName,
    name: 'session-key',
    volumeOf: postgresDataVolume,
    holds: 'the users whose sessions the key signs',
    wayOut:
      'Restore it from a copy (mode 0600); or, when it is lost, ' +
      `${newSecretCommand(stackName, 'session-key')} writes a new key, which signs every user out.`,
    make: () => randomBytes(32).toString('base64url'),
    generate,
    renew,
    volumePresence,
    pending,
  });
}

/**
 * The first admin's password of a stack: fixed for the smoke stack; for the preview, the production
 * stack and the demo generated once into .cache/<stack>-admin-password, the first password only,
 * which the admin changes at the first login. The same file serves WEBARCHI_BOOTSTRAP_ADMIN_RESET.
 * While OneDB's volume is there, a missing or empty file stops every call, as the session key's
 * does (issue #321); the demo's reset writes it anew for the first admin of its empty OneDB, once
 * it has removed that volume (issue #286).
 */
export function bootstrapAdminPassword({
  cacheDir,
  stackName,
  generate,
  renew,
  volumePresence,
  pending,
}) {
  if (stackName === 'test') {
    return SMOKE_ADMIN_PASSWORD;
  }
  return generatedOnce({
    cacheDir,
    stackName,
    name: 'admin-password',
    volumeOf: postgresDataVolume,
    holds: 'the users, the first admin among them',
    wayOut:
      'Restore it from a copy (mode 0600); or, when it is lost, ' +
      `${newSecretCommand(stackName, 'admin-password')} writes a new one, which only a stack ` +
      'without users and the break-glass (WEBARCHI_BOOTSTRAP_ADMIN_RESET) use.',
    make: () => randomBytes(18).toString('base64url'),
    generate,
    renew,
    volumePresence,
    pending,
  });
}
