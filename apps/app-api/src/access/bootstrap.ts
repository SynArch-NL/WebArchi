// The access data at start (ADR-0016): the registry, which every write of users and grants replaces,
// is created when it is missing; the first admin is created from WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE
// when the dataset holds no user; and WEBARCHI_BOOTSTRAP_ADMIN_RESET=1 for one start sets the
// admin's password from the file again, enables it, and ends its sessions: the break-glass that
// needs the host and nothing else. Nothing of the password is ever logged.

import { readFileSync } from 'node:fs';

import type { FastifyBaseLogger } from 'fastify';

import type { GrantStore } from './grants.ts';
import { hashPassword } from './password.ts';
import type { AccessStore, User } from './store.ts';

/** The username of the first admin. */
export const BOOTSTRAP_ADMIN_USERNAME = 'admin';

export interface BootstrapOptions {
  readonly store: Pick<
    AccessStore,
    | 'ensureRegistry'
    | 'hasUsers'
    | 'userByUsername'
    | 'listUsers'
    | 'createUser'
    | 'setPassword'
    | 'setEnabled'
  >;
  /** The grants, for the adoption of the models without an owner (decision 5.10). */
  readonly grants?: Pick<GrantStore, 'adoptOwnerless'>;
  /** The system actor, which the registry and the first admin name. */
  readonly systemActor: string;
  readonly passwordFile: string | undefined;
  readonly reset: boolean;
  /** Whether the first admin must change the password at the first login (the preview: yes). */
  readonly mustChangePassword: boolean;
  readonly log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

/**
 * A bootstrap that cannot succeed as configured (the password file missing, empty, or unreadable;
 * a reset without a file or without the admin): the app-api says so and stops, instead of
 * retrying it as it retries a HealthyData that is still coming up.
 */
export class BootstrapConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BootstrapConfigurationError';
  }
}

/** Whether a failed bootstrap is worth another try: storage not ready, yes; a wrong configuration, no. */
export function shouldRetryBootstrap(error: unknown): boolean {
  return !(error instanceof BootstrapConfigurationError);
}

function readPassword(file: string): string {
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch (error: unknown) {
    throw new BootstrapConfigurationError(
      `${file} cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const password = content.replace(/\r?\n$/, '');
  if (password === '') {
    throw new BootstrapConfigurationError(`${file} is empty`);
  }
  return password;
}

/**
 * Who adopts the models without an owner: `admin` while it is an enabled admin, else the first
 * enabled admin; a demoted or disabled `admin` gains no content rights by its name.
 */
export function adoptingOwner(admin: User | undefined, users: readonly User[]): User | undefined {
  return admin !== undefined && admin.enabled && admin.level === 'admin'
    ? admin
    : users.find((user) => user.level === 'admin' && user.enabled);
}

/**
 * Prepares the access data. Throws when the registry cannot be written (HealthyData down, the
 * shapes missing): an app-api without the registry cannot store users, and says so at start.
 */
export async function bootstrapAccess(options: BootstrapOptions): Promise<void> {
  await prepareUsers(options);
  await adoptModels(options);
}

/**
 * Every model without an owner gets `admin` as its owner (decision 5.10: at the rollout the demo
 * model and every imported model; later a model whose owners were all deleted by the installer's
 * profile switch), or the first enabled admin when `admin` is gone. Idempotent; at every start.
 */
async function adoptModels(options: BootstrapOptions): Promise<void> {
  if (options.grants === undefined) {
    return;
  }
  const admin = await options.store.userByUsername(BOOTSTRAP_ADMIN_USERNAME);
  const owner = adoptingOwner(admin, await options.store.listUsers());
  if (owner === undefined) {
    return;
  }
  const adopted = await options.grants.adoptOwnerless(owner.iri, options.systemActor);
  if (adopted > 0) {
    options.log.info(
      { userId: owner.id, models: adopted },
      `"${owner.username ?? owner.id}" is made the owner of the models without one`,
    );
  }
}

async function prepareUsers(options: BootstrapOptions): Promise<void> {
  const { store, log } = options;
  await store.ensureRegistry(options.systemActor);
  if (await store.hasUsers()) {
    if (options.reset) {
      await resetAdmin(options);
    } else if (options.passwordFile !== undefined) {
      log.info(
        { file: options.passwordFile },
        'users exist; the bootstrap admin password file is ignored',
      );
    }
    return;
  }
  if (options.passwordFile === undefined) {
    log.warn(
      'no user is stored and WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE is not set: the login answers 503 NoUsers',
    );
    return;
  }
  const hash = await hashPassword(readPassword(options.passwordFile));
  const admin = await store.createUser(
    {
      username: BOOTSTRAP_ADMIN_USERNAME,
      displayName: 'Administrator',
      level: 'admin',
      passwordHash: hash,
      mustChangePassword: options.mustChangePassword,
    },
    options.systemActor,
  );
  log.info(
    { userId: admin.id, mustChangePassword: options.mustChangePassword },
    `the first admin "${BOOTSTRAP_ADMIN_USERNAME}" is created from the bootstrap password file`,
  );
}

async function resetAdmin(options: BootstrapOptions): Promise<void> {
  const { store, log } = options;
  if (options.passwordFile === undefined) {
    throw new BootstrapConfigurationError(
      'WEBARCHI_BOOTSTRAP_ADMIN_RESET is set, but WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE is not',
    );
  }
  const admin = await store.userByUsername(BOOTSTRAP_ADMIN_USERNAME);
  if (admin === undefined) {
    throw new BootstrapConfigurationError(
      `WEBARCHI_BOOTSTRAP_ADMIN_RESET is set, but no user "${BOOTSTRAP_ADMIN_USERNAME}" is stored`,
    );
  }
  const hash = await hashPassword(readPassword(options.passwordFile));
  await store.setPassword(admin.id, hash, true, options.systemActor);
  if (!admin.enabled) {
    await store.setEnabled(admin.id, true, options.systemActor);
  }
  log.warn(
    { userId: admin.id },
    `BREAK-GLASS: the password of "${BOOTSTRAP_ADMIN_USERNAME}" is set from the bootstrap file, the account is enabled, and its sessions have ended; unset WEBARCHI_BOOTSTRAP_ADMIN_RESET`,
  );
}
