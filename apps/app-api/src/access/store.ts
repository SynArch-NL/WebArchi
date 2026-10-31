// The access store (ADR-0016; docs/end-user-authentication-plan.md, section 2.3): users with their
// local credentials, and the registry, as triples in OneDB under the vocabulary `acc:`
// (packages/semantic-install/assets/access.ttl), read and written through the HealthyData client.
// Every transactional write reads the registry's triples by ID in the same build as its uniqueness
// read and deletes them, so that a competing write meets HealthyData's 409 and is built again
// (ADR-0014's pattern for the model's last change); that is what keeps usernames unique, which no
// shape can. The grants join in workset 6a.

import { randomUUID } from 'node:crypto';

import {
  ACC_TERMS,
  LEVEL_IRIS,
  credentialIri,
  levelOf,
  registryIri,
  userIdOf,
  userIri,
  type Level,
} from '@webarchi/core';
import {
  XSD_BOOLEAN,
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  literal,
  type RdfTriple,
} from '@webarchi/model-rdf';

import {
  HealthyDataError,
  type HealthyDataClient,
  type StoredTriple,
  type TripleChange,
} from '../healthydata/client.ts';
import { ModelStoreError, toTripleInput, type ModelStore } from '../models/model-store.ts';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
/** OneDB stores `xsd:integer`; model-rdf names only the datatypes of the mapping. */
export const XSD_INTEGER = 'http://www.w3.org/2001/XMLSchema#integer';

export interface User {
  readonly id: string;
  readonly iri: string;
  /** Absent for a user with an external identity only (iteration 20b). */
  readonly username?: string;
  readonly displayName: string;
  readonly email?: string;
  readonly level: Level;
  readonly enabled: boolean;
  readonly credentialVersion: number;
  readonly createdAt: string;
  readonly createdBy: string;
  /** The tombstone of a deleted user. */
  readonly deletedAt?: string;
}

export interface Credential {
  readonly passwordHash: string;
  readonly mustChangePassword: boolean;
  readonly passwordChangedAt: string;
}

export interface NewUser {
  readonly username: string;
  readonly displayName: string;
  readonly email?: string;
  readonly level: Level;
  /** The stored hash of the password (password.ts); none for a user who signs in externally. */
  readonly passwordHash?: string;
  readonly mustChangePassword: boolean;
}

export type AccessErrorCode =
  /** Another user that is not deleted has the username. */
  | 'UsernameTaken'
  | 'UserNotFound'
  /** The change would demote, disable, or delete the last enabled admin. */
  | 'LastAdmin'
  /** The stored triples of a user do not form one (a defect, or a write by another client). */
  | 'StoredUserInvalid'
  /** The shapes refused the change. */
  | 'ValidationFailed'
  /** Every attempt met a competing write. */
  | 'ConflictingChange'
  | 'WritesDisabled'
  | 'StorageUnavailable';

export class AccessError extends Error {
  override readonly name = 'AccessError';
  readonly code: AccessErrorCode;

  constructor(code: AccessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** The changes an admin makes to a user (`PATCH /api/users/:userId`). */
export interface UserChanges {
  readonly displayName?: string;
  /** `null` removes the e-mail. */
  readonly email?: string | null;
  readonly level?: Level;
  readonly enabled?: boolean;
}

export interface AccessStoreOptions {
  readonly client: HealthyDataClient;
  /** The transactional writes of the model store: dry run, commit, and the retries on 409. */
  readonly store: Pick<ModelStore, 'change'>;
  readonly baseIri: string;
  readonly now?: () => Date;
  readonly newId?: () => string;
}

export interface AccessStore {
  /** The user by ID, deleted or not; `undefined` when none is stored. */
  userById(id: string): Promise<User | undefined>;
  /** The user that is not deleted with the username (any case); `undefined` when none. */
  userByUsername(username: string): Promise<User | undefined>;
  /** The local credential of a user, or `undefined` for one without. */
  credentialOf(user: User): Promise<Credential | undefined>;
  /** Every user, the tombstones included when asked, by username. */
  listUsers(options?: { readonly includeDeleted?: boolean }): Promise<User[]>;
  /** Whether any user is stored, deleted or not. */
  hasUsers(): Promise<boolean>;
  /**
   * Creates the registry when it is missing, so that no write of users ever meets it empty; the
   * actor of the change is the system actor or an admin.
   */
  ensureRegistry(actor: string): Promise<void>;
  /** Stores a user with its credential; `UsernameTaken` when a user that is not deleted has it. */
  createUser(user: NewUser, actor: string): Promise<User>;
  /** Replaces a user's password, which raises the credential version (every session ends). */
  setPassword(
    userId: string,
    passwordHash: string,
    mustChangePassword: boolean,
    actor: string,
  ): Promise<User>;
  /** Raises the credential version, which ends every session of the user. */
  endSessions(userId: string, actor: string): Promise<User>;
  /**
   * Changes the display name, the e-mail, the level, or the state of a user that is not deleted.
   * Disabling raises the credential version, so every session ends. Demoting or disabling the
   * last enabled admin is refused (`LastAdmin`), checked under the registry's lock.
   */
  updateUser(userId: string, changes: UserChanges, actor: string): Promise<User>;
  /**
   * Deletes a user as a tombstone (decision 5.12): the credential goes; the user stays marked
   * deleted with its names, disabled, with its credential version raised, and its username is free
   * again. A tombstone deleted again is answered unchanged. Deleting the last enabled admin is
   * refused (`LastAdmin`). The grants and the takeover of the models the user owned alone come with
   * the grants (workset 6a).
   */
  deleteUser(userId: string, actor: string): Promise<User>;
  /** Enables or disables a user; disabling ends every session. */
  setEnabled(userId: string, enabled: boolean, actor: string): Promise<User>;
}

function value(triples: readonly StoredTriple[], predicate: string): string | undefined {
  return triples.find((triple) => triple.predicate === predicate)?.object;
}

function values(triples: readonly StoredTriple[], predicate: string): string[] {
  return triples.filter((triple) => triple.predicate === predicate).map((triple) => triple.object);
}

function storeFailure(error: unknown, what: string): AccessError {
  if (error instanceof ModelStoreError) {
    switch (error.code) {
      case 'ValidationFailed':
        return new AccessError(
          'ValidationFailed',
          `The change of ${what} does not conform to the shapes`,
          {
            cause: error,
          },
        );
      case 'ConflictingChange':
        return new AccessError('ConflictingChange', `Another change of ${what} came in between`, {
          cause: error,
        });
      case 'WritesDisabled':
        return new AccessError('WritesDisabled', error.message, { cause: error });
      default:
        return new AccessError('StorageUnavailable', error.message, { cause: error });
    }
  }
  if (error instanceof HealthyDataError) {
    return new AccessError(
      'StorageUnavailable',
      `HealthyData could not read ${what}: ${error.message}`,
      {
        cause: error,
      },
    );
  }
  return error instanceof AccessError
    ? error
    : new AccessError('StorageUnavailable', `${what}: ${String(error)}`, { cause: error });
}

export function createAccessStore(options: AccessStoreOptions): AccessStore {
  const { client, store, baseIri } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? randomUUID;
  const registry = registryIri(baseIri);

  function userFrom(subject: string, triples: readonly StoredTriple[]): User {
    const id = userIdOf(baseIri, subject);
    const levelIri = value(triples, ACC_TERMS.level);
    const level = levelIri === undefined ? undefined : levelOf(levelIri);
    const displayName = value(triples, ACC_TERMS.displayName);
    const enabled = value(triples, ACC_TERMS.enabled);
    const version = Number(value(triples, ACC_TERMS.credentialVersion));
    const createdAt = value(triples, ACC_TERMS.createdAt);
    const createdBy = value(triples, ACC_TERMS.createdBy);
    if (
      id === undefined ||
      level === undefined ||
      displayName === undefined ||
      (enabled !== 'true' && enabled !== 'false') ||
      !Number.isInteger(version) ||
      createdAt === undefined ||
      createdBy === undefined ||
      !values(triples, RDF_TYPE).includes(ACC_TERMS.userClass)
    ) {
      throw new AccessError(
        'StoredUserInvalid',
        `The stored triples of ${subject} do not form a user`,
      );
    }
    const username = value(triples, ACC_TERMS.username);
    const email = value(triples, ACC_TERMS.email);
    const deletedAt = value(triples, ACC_TERMS.deletedAt);
    return {
      id,
      iri: subject,
      ...(username === undefined ? {} : { username }),
      displayName,
      ...(email === undefined ? {} : { email }),
      level,
      enabled: enabled === 'true',
      credentialVersion: version,
      createdAt: new Date(createdAt).toISOString(),
      createdBy,
      ...(deletedAt === undefined ? {} : { deletedAt: new Date(deletedAt).toISOString() }),
    };
  }

  /** The triples of a user as the store writes them. */
  function userTriples(user: User): RdfTriple[] {
    const triples: RdfTriple[] = [
      { subject: user.iri, predicate: RDF_TYPE, object: iri(ACC_TERMS.userClass) },
      {
        subject: user.iri,
        predicate: ACC_TERMS.displayName,
        object: literal(user.displayName, XSD_STRING),
      },
      { subject: user.iri, predicate: ACC_TERMS.level, object: iri(LEVEL_IRIS[user.level]) },
      {
        subject: user.iri,
        predicate: ACC_TERMS.enabled,
        object: literal(String(user.enabled), XSD_BOOLEAN),
      },
      {
        subject: user.iri,
        predicate: ACC_TERMS.credentialVersion,
        object: literal(String(user.credentialVersion), XSD_INTEGER),
      },
      {
        subject: user.iri,
        predicate: ACC_TERMS.createdAt,
        object: literal(user.createdAt, XSD_DATE_TIME),
      },
      { subject: user.iri, predicate: ACC_TERMS.createdBy, object: iri(user.createdBy) },
    ];
    if (user.username !== undefined) {
      triples.push({
        subject: user.iri,
        predicate: ACC_TERMS.username,
        object: literal(user.username, XSD_STRING),
      });
    }
    if (user.email !== undefined) {
      triples.push({
        subject: user.iri,
        predicate: ACC_TERMS.email,
        object: literal(user.email, XSD_STRING),
      });
    }
    if (user.deletedAt !== undefined) {
      triples.push({
        subject: user.iri,
        predicate: ACC_TERMS.deletedAt,
        object: literal(user.deletedAt, XSD_DATE_TIME),
      });
    }
    return triples;
  }

  function credentialTriples(user: User, credential: Credential): RdfTriple[] {
    const subject = credentialIri(user.iri);
    return [
      { subject, predicate: RDF_TYPE, object: iri(ACC_TERMS.localCredentialClass) },
      { subject, predicate: ACC_TERMS.user, object: iri(user.iri) },
      {
        subject,
        predicate: ACC_TERMS.passwordHash,
        object: literal(credential.passwordHash, XSD_STRING),
      },
      {
        subject,
        predicate: ACC_TERMS.mustChangePassword,
        object: literal(String(credential.mustChangePassword), XSD_BOOLEAN),
      },
      {
        subject,
        predicate: ACC_TERMS.passwordChangedAt,
        object: literal(credential.passwordChangedAt, XSD_DATE_TIME),
      },
    ];
  }

  function registryTriples(actor: string, at: string): RdfTriple[] {
    return [
      { subject: registry, predicate: RDF_TYPE, object: iri(ACC_TERMS.registryClass) },
      { subject: registry, predicate: ACC_TERMS.lastChangedAt, object: literal(at, XSD_DATE_TIME) },
      { subject: registry, predicate: ACC_TERMS.lastChangedBy, object: iri(actor) },
    ];
  }

  /**
   * The registry's stored triples, which every write deletes by ID and inserts anew: a competing
   * write that replaced them makes HealthyData answer 409, and the change is built again.
   */
  async function registryLock(actor: string): Promise<TripleChange> {
    const stored = await client.triplesOfSubject(registry);
    if (stored.length === 0) {
      throw new AccessError(
        'StorageUnavailable',
        'The access registry is missing; the app-api creates it at start',
      );
    }
    return {
      deleteTripleIds: stored.map((triple) => triple.id),
      insert: registryTriples(actor, now().toISOString()).map(toTripleInput),
    };
  }

  function merge(...changes: TripleChange[]): TripleChange {
    return {
      deleteTripleIds: changes.flatMap((change) => change.deleteTripleIds),
      insert: changes.flatMap((change) => change.insert),
    };
  }

  async function readUser(
    subject: string,
  ): Promise<{ user: User; triples: StoredTriple[] } | undefined> {
    const triples = await client.triplesOfSubject(subject);
    return triples.length === 0 ? undefined : { user: userFrom(subject, triples), triples };
  }

  async function readUserByUsername(
    username: string,
  ): Promise<{ user: User; triples: StoredTriple[] } | undefined> {
    const graphs = await client.subjectGraphsMatching([
      {
        predicate: ACC_TERMS.username,
        objects: [{ termType: 'literal', value: username.toLowerCase(), datatype: 'xsd:string' }],
      },
    ]);
    const candidates = graphs
      .map((graph) => ({
        user: userFrom(graph.subject, graph.triples),
        triples: [...graph.triples],
      }))
      .filter(({ user }) => user.deletedAt === undefined);
    return candidates[0];
  }

  /** Refuses to take the last enabled admin away; read under the registry's lock. */
  async function guardLastAdmin(user: User): Promise<void> {
    if (user.level !== 'admin' || !user.enabled || user.deletedAt !== undefined) {
      return;
    }
    const graphs = await client.subjectGraphsOfType(ACC_TERMS.userClass);
    const others = graphs
      .map((graph) => userFrom(graph.subject, graph.triples))
      .filter(
        (other) =>
          other.id !== user.id &&
          other.level === 'admin' &&
          other.enabled &&
          other.deletedAt === undefined,
      );
    if (others.length === 0) {
      throw new AccessError(
        'LastAdmin',
        `${user.username ?? user.id} is the last enabled admin and stays one`,
      );
    }
  }

  /**
   * Replaces the user's own triples, bumping nothing but what `next` changed, under the registry;
   * `guard` runs first, under the same lock. `next` answers `undefined` for a change that is
   * already the case, which writes nothing.
   */
  function changeUser(
    userId: string,
    what: string,
    next: (
      user: User,
    ) => { user: User; credential?: Credential; deleteCredential?: boolean } | undefined,
    actor: string,
    guard?: (user: User) => Promise<void>,
  ): Promise<User> {
    const subject = userIri(baseIri, userId);
    let result: User | undefined;
    return store
      .change(async () => {
        const stored = await readUser(subject);
        if (stored === undefined) {
          throw new AccessError('UserNotFound', `No user ${userId} is stored`);
        }
        if (guard !== undefined) {
          await guard(stored.user);
        }
        const change = next(stored.user);
        if (change === undefined) {
          result = stored.user;
          return undefined;
        }
        const lock = await registryLock(actor);
        const { user, credential, deleteCredential } = change;
        result = user;
        const deleteIds = stored.triples.map((triple) => triple.id);
        const inserts = userTriples(user);
        if (credential !== undefined || deleteCredential === true) {
          const storedCredential = await client.triplesOfSubject(credentialIri(subject));
          deleteIds.push(...storedCredential.map((triple) => triple.id));
        }
        if (credential !== undefined) {
          inserts.push(...credentialTriples(user, credential));
        }
        return merge(lock, { deleteTripleIds: deleteIds, insert: inserts.map(toTripleInput) });
      })
      .then(() => {
        if (result === undefined) {
          throw new AccessError('StorageUnavailable', `${what} wrote nothing`);
        }
        return result;
      })
      .catch((error: unknown) => {
        throw storeFailure(error, what);
      });
  }

  return {
    async userById(id) {
      try {
        return (await readUser(userIri(baseIri, id)))?.user;
      } catch (error: unknown) {
        throw storeFailure(error, `user ${id}`);
      }
    },

    async userByUsername(username) {
      try {
        return (await readUserByUsername(username))?.user;
      } catch (error: unknown) {
        throw storeFailure(error, `user ${username}`);
      }
    },

    async credentialOf(user) {
      try {
        const triples = await client.triplesOfSubject(credentialIri(user.iri));
        if (triples.length === 0) {
          return undefined;
        }
        const hash = value(triples, ACC_TERMS.passwordHash);
        const mustChange = value(triples, ACC_TERMS.mustChangePassword);
        const changedAt = value(triples, ACC_TERMS.passwordChangedAt);
        if (hash === undefined || mustChange === undefined || changedAt === undefined) {
          throw new AccessError('StoredUserInvalid', `The credential of ${user.id} is incomplete`);
        }
        return {
          passwordHash: hash,
          mustChangePassword: mustChange === 'true',
          passwordChangedAt: new Date(changedAt).toISOString(),
        };
      } catch (error: unknown) {
        throw storeFailure(error, `the credential of ${user.id}`);
      }
    },

    async listUsers(listOptions = {}) {
      try {
        const graphs = await client.subjectGraphsOfType(ACC_TERMS.userClass);
        return graphs
          .map((graph) => userFrom(graph.subject, graph.triples))
          .filter((user) => listOptions.includeDeleted === true || user.deletedAt === undefined)
          .sort((a, b) => (a.username ?? a.displayName).localeCompare(b.username ?? b.displayName));
      } catch (error: unknown) {
        throw storeFailure(error, 'the users');
      }
    },

    async hasUsers() {
      try {
        const graphs = await client.subjectGraphsMatching(
          [{ predicate: RDF_TYPE, objects: [{ termType: 'iri', value: ACC_TERMS.userClass }] }],
          { firstPage: 1 },
        );
        return graphs.length > 0;
      } catch (error: unknown) {
        throw storeFailure(error, 'the users');
      }
    },

    async ensureRegistry(actor) {
      try {
        await store.change(async () => {
          const stored = await client.triplesOfSubject(registry);
          if (stored.length > 0) {
            return undefined;
          }
          return {
            deleteTripleIds: [],
            insert: registryTriples(actor, now().toISOString()).map(toTripleInput),
          };
        });
      } catch (error: unknown) {
        throw storeFailure(error, 'the access registry');
      }
    },

    async createUser(input, actor) {
      const username = input.username.trim().toLowerCase();
      const id = newId();
      const subject = userIri(baseIri, id);
      let created: User | undefined;
      try {
        await store.change(async () => {
          const existing = await readUserByUsername(username);
          if (existing !== undefined) {
            throw new AccessError('UsernameTaken', `A user with the username ${username} exists`);
          }
          const lock = await registryLock(actor);
          const at = now().toISOString();
          const user: User = {
            id,
            iri: subject,
            username,
            displayName: input.displayName,
            ...(input.email === undefined ? {} : { email: input.email }),
            level: input.level,
            enabled: true,
            credentialVersion: 0,
            createdAt: at,
            createdBy: actor,
          };
          created = user;
          const inserts = userTriples(user);
          if (input.passwordHash !== undefined) {
            inserts.push(
              ...credentialTriples(user, {
                passwordHash: input.passwordHash,
                mustChangePassword: input.mustChangePassword,
                passwordChangedAt: at,
              }),
            );
          }
          return merge(lock, { deleteTripleIds: [], insert: inserts.map(toTripleInput) });
        });
      } catch (error: unknown) {
        throw storeFailure(error, `user ${username}`);
      }
      if (created === undefined) {
        throw new AccessError('StorageUnavailable', `user ${username} was not written`);
      }
      return created;
    },

    setPassword(userId, passwordHash, mustChangePassword, actor) {
      return changeUser(
        userId,
        `the password of ${userId}`,
        (user) => ({
          user: { ...user, credentialVersion: user.credentialVersion + 1 },
          credential: { passwordHash, mustChangePassword, passwordChangedAt: now().toISOString() },
        }),
        actor,
      );
    },

    endSessions(userId, actor) {
      return changeUser(
        userId,
        `the sessions of ${userId}`,
        (user) => ({ user: { ...user, credentialVersion: user.credentialVersion + 1 } }),
        actor,
      );
    },

    setEnabled(userId, enabled, actor) {
      return changeUser(
        userId,
        `the state of ${userId}`,
        (user) => ({
          user: {
            ...user,
            enabled,
            credentialVersion: enabled ? user.credentialVersion : user.credentialVersion + 1,
          },
        }),
        actor,
      );
    },

    updateUser(userId, changes, actor) {
      const takesAdminAway =
        (changes.level !== undefined && changes.level !== 'admin') || changes.enabled === false;
      return changeUser(
        userId,
        `user ${userId}`,
        (user) => {
          if (user.deletedAt !== undefined) {
            throw new AccessError('UserNotFound', `User ${userId} is deleted`);
          }
          const email = changes.email === null ? undefined : (changes.email ?? user.email);
          const enabled = changes.enabled ?? user.enabled;
          const disabled = user.enabled && !enabled;
          return {
            user: {
              id: user.id,
              iri: user.iri,
              ...(user.username === undefined ? {} : { username: user.username }),
              displayName: changes.displayName ?? user.displayName,
              ...(email === undefined ? {} : { email }),
              level: changes.level ?? user.level,
              enabled,
              credentialVersion: disabled ? user.credentialVersion + 1 : user.credentialVersion,
              createdAt: user.createdAt,
              createdBy: user.createdBy,
            },
          };
        },
        actor,
        takesAdminAway ? guardLastAdmin : undefined,
      );
    },

    deleteUser(userId, actor) {
      return changeUser(
        userId,
        `the deletion of ${userId}`,
        (user) =>
          user.deletedAt === undefined
            ? {
                user: {
                  ...user,
                  enabled: false,
                  credentialVersion: user.credentialVersion + 1,
                  deletedAt: now().toISOString(),
                },
                deleteCredential: true,
              }
            : undefined,
        actor,
        guardLastAdmin,
      );
    },
  };
}
