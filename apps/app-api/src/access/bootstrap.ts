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

export interface BootstrapOptions {
  readonly store: Pick<
    AccessStore,
    | 'ensureRegistry'
    | 'hasUsers'
    | 'userByEmail'
    | 'listUsers'
    | 'createUser'
    | 'setPassword'
    | 'setEnabled'
    | 'markEmailVerified'
  >;
  /** The grants, for the adoption of the models without an owner (decision 5.10). */
  readonly grants?: Pick<GrantStore, 'adoptOwnerless'>;
  /** The system actor, which the registry and the first admin name. */
  readonly systemActor: string;
  readonly passwordFile: string | undefined;
  /**
   * The first admin's address (`WEBARCHI_BOOTSTRAP_ADMIN_EMAIL`, ADR-0017): required to create the
   * first admin, and verified by configuration for the admin who holds it.
   */
  readonly email?: string | undefined;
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

/** How long after a failed bootstrap the next one is tried: HealthyData may still be coming up. */
export const BOOTSTRAP_RETRY_MS = 30_000;

/**
 * Runs the bootstrap at start, and again every {@link BOOTSTRAP_RETRY_MS} while it fails for a
 * storage that is not ready, as the metamodel is loaded; until it has succeeded the login answers
 * 503. A configuration that can never succeed is not tried again: `onMisconfigured` is told, and the
 * server stops, instead of retrying forever.
 */
export async function bootstrapUntilDone(options: {
  readonly bootstrap: () => Promise<void>;
  readonly log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'fatal'>;
  readonly onMisconfigured: () => void;
}): Promise<void> {
  const { log } = options;
  try {
    await options.bootstrap();
    log.info('access data ready');
  } catch (error: unknown) {
    if (!shouldRetryBootstrap(error)) {
      log.fatal({ err: error }, 'the bootstrap of the access data is misconfigured; stopping');
      options.onMisconfigured();
      return;
    }
    log.warn({ err: error }, 'access data not ready; retrying');
    setTimeout(() => {
      void bootstrapUntilDone(options);
    }, BOOTSTRAP_RETRY_MS).unref();
  }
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
 * Who adopts the models without an owner: the bootstrap admin while it is an enabled admin, else
 * the first enabled admin; a demoted or disabled bootstrap admin gains no content rights by its
 * address.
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

/** The bootstrap admin: the user of the configured address. */
async function bootstrapAdmin(options: BootstrapOptions): Promise<User | undefined> {
  return options.email === undefined ? undefined : await options.store.userByEmail(options.email);
}

/**
 * Every model without an owner gets the bootstrap admin as its owner (decision 5.10: at the
 * rollout the demo model and every imported model; later a model whose owners were all deleted by
 * the installer's profile switch), or the first enabled admin when it is gone or no admin.
 * Idempotent; at every start.
 */
async function adoptModels(options: BootstrapOptions): Promise<void> {
  if (options.grants === undefined) {
    return;
  }
  const admin = await bootstrapAdmin(options);
  const owner = adoptingOwner(admin, await options.store.listUsers());
  if (owner === undefined) {
    return;
  }
  const adopted = await options.grants.adoptOwnerless(owner.iri, options.systemActor);
  if (adopted > 0) {
    options.log.info(
      { userId: owner.id, models: adopted },
      `"${owner.email ?? owner.id}" is made the owner of the models without one`,
    );
  }
}

async function prepareUsers(options: BootstrapOptions): Promise<void> {
  const { store, log } = options;
  await store.ensureRegistry(options.systemActor);
  if (await store.hasUsers()) {
    await verifyAdminAddress(options);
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
  if (options.email === undefined) {
    throw new BootstrapConfigurationError(
      'no user is stored, and WEBARCHI_BOOTSTRAP_ADMIN_EMAIL is not set: the first admin signs in ' +
        'with its address (ADR-0017)',
    );
  }
  const hash = await hashPassword(readPassword(options.passwordFile));
  const admin = await store.createUser(
    {
      email: options.email,
      emailVerified: true,
      displayName: 'Administrator',
      level: 'admin',
      passwordHash: hash,
      mustChangePassword: options.mustChangePassword,
    },
    options.systemActor,
  );
  log.info(
    { userId: admin.id, mustChangePassword: options.mustChangePassword },
    `the first admin ${options.email} is created from the bootstrap password file`,
  );
}

/**
 * The configured address at every start (ADR-0017, 9.9): an admin who holds it has it verified by
 * configuration; held by a user who is no admin, it is left as it is, with a warning.
 */
async function verifyAdminAddress(options: BootstrapOptions): Promise<void> {
  if (options.email === undefined) {
    return;
  }
  const holder = await options.store.userByEmail(options.email);
  if (holder !== undefined) {
    if (holder.level !== 'admin') {
      options.log.warn(
        { userId: holder.id },
        `${options.email} (WEBARCHI_BOOTSTRAP_ADMIN_EMAIL) belongs to a user who is not an admin: it is not verified by configuration, and the break-glass refuses it`,
      );
    } else if (holder.emailVerifiedAt === undefined) {
      await options.store.markEmailVerified(holder.id, options.systemActor);
      options.log.info(
        { userId: holder.id },
        `${options.email} is verified by configuration (WEBARCHI_BOOTSTRAP_ADMIN_EMAIL)`,
      );
    }
  }
}

async function resetAdmin(options: BootstrapOptions): Promise<void> {
  const { store, log } = options;
  if (options.passwordFile === undefined) {
    throw new BootstrapConfigurationError(
      'WEBARCHI_BOOTSTRAP_ADMIN_RESET is set, but WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE is not',
    );
  }
  const admin = await bootstrapAdmin(options);
  if (admin === undefined) {
    throw new BootstrapConfigurationError(
      'WEBARCHI_BOOTSTRAP_ADMIN_RESET is set, but no bootstrap admin is stored (the user of ' +
        'WEBARCHI_BOOTSTRAP_ADMIN_EMAIL)',
    );
  }
  // The break-glass resets an admin only: never a user who took the address over later.
  if (admin.level !== 'admin') {
    throw new BootstrapConfigurationError(
      `WEBARCHI_BOOTSTRAP_ADMIN_RESET is set, but the user of ${options.email ?? 'the address'} ` +
        'is not an admin; set WEBARCHI_BOOTSTRAP_ADMIN_EMAIL to the address of the admin to reset',
    );
  }
  const hash = await hashPassword(readPassword(options.passwordFile));
  // Never dependent on mail: the address of the reset admin counts as verified by the operator.
  if (admin.emailVerifiedAt === undefined) {
    await store.markEmailVerified(admin.id, options.systemActor);
  }
  await store.setPassword(admin.id, hash, true, options.systemActor);
  if (!admin.enabled) {
    await store.setEnabled(admin.id, true, options.systemActor);
  }
  log.warn(
    { userId: admin.id },
    `BREAK-GLASS: the password of ${admin.email ?? admin.id} is set from the bootstrap file, the account is enabled, and its sessions have ended; unset WEBARCHI_BOOTSTRAP_ADMIN_RESET`,
  );
}
