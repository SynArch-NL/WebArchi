// The access store (ADR-0016; docs/end-user-authentication-plan.md, section 2.3): users with their
// local credentials, and the registry, as triples in OneDB under the vocabulary `acc:`
// (packages/semantic-install/assets/access.ttl), read and written through the HealthyData client.
// Every transactional write reads the registry's triples by ID in the same build as its uniqueness
// read and deletes them, so that a competing write meets HealthyData's 409 and is built again
// (ADR-0014's pattern for the model's last change); that is what keeps the e-mail addresses unique
// (ADR-0017), which no shape can. The grants join in workset 6a.

import { randomUUID } from 'node:crypto';

import {
  ACC_TERMS,
  credentialIri,
  externalIdentityIri,
  identityIndexOf,
  type Level,
  LEVEL_IRIS,
  levelOf,
  RDF_TERMS,
  userIdOf,
  userIri,
} from '@webarchi/core';
import {
  XSD_BOOLEAN,
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  literal,
  type RdfTriple,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple, TripleChange } from '../healthydata/client.ts';
import { toTripleInput, type ModelStore } from '../models/model-store.ts';
import { AccessError, accessFailureOf } from './access-error.ts';
import { DISPLAY_NAME_PROBLEM, oneLineName } from './display-name.ts';
import { grantFrom, grantTriples, newGrant } from './grant-triples.ts';
import { createRegistry, mergeChanges, type WriteQueue } from './registry.ts';

export { AccessError, type AccessErrorCode } from './access-error.ts';

/** OneDB stores `xsd:integer`; model-rdf names only the datatypes of the mapping. */
export const XSD_INTEGER = 'http://www.w3.org/2001/XMLSchema#integer';

/**
 * A display name as it is stored: on one line (display-name.ts). One without a visible character
 * is refused, so that every user has a name to be shown and addressed by.
 */
function storedDisplayName(raw: string): string {
  const name = oneLineName(raw);
  if (name === undefined) {
    throw new AccessError('ValidationFailed', DISPLAY_NAME_PROBLEM);
  }
  return name;
}

export interface User {
  readonly id: string;
  readonly iri: string;
  /** The login until iteration 20c; kept as data, no longer asked or used (ADR-0017). */
  readonly username?: string;
  readonly displayName: string;
  /** The login since iteration 20c (ADR-0017), in lower case; absent for a user of before. */
  readonly email?: string;
  /** When a code sent to the address was entered; absent while the address is unverified. */
  readonly emailVerifiedAt?: string;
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

/**
 * An identity at an OpenID Connect provider linked to a user (iteration 20b): the issuer and the
 * subject of the ID token, unique among the users that are not deleted, numbered per user.
 */
export interface ExternalIdentity {
  readonly iri: string;
  readonly index: number;
  readonly issuer: string;
  readonly subject: string;
  readonly linkedAt: string;
  /**
   * The actor that linked it: an admin, or the app-api's system actor for a provisioned user;
   * absent when the stored identity names none, which the shape allows.
   */
  readonly linkedBy?: string;
  readonly userIri: string;
}

export interface NewIdentity {
  readonly issuer: string;
  readonly subject: string;
}

export interface NewUser {
  /** The address the user signs in with (ADR-0017); stored in lower case. */
  readonly email: string;
  /** Whether the address counts as verified at once: the first admin's, by configuration. */
  readonly emailVerified?: boolean;
  readonly displayName: string;
  readonly level: Level;
  /** The stored hash of the password (password.ts); none for a user who signs in externally. */
  readonly passwordHash?: string;
  readonly mustChangePassword: boolean;
  /**
   * An external identity written with the user in the same change (a user provisioned by a
   * sign-in through the provider): `IdentityTaken` when a user that is not deleted holds it.
   */
  readonly identity?: NewIdentity;
  /**
   * Whether the user may sign in; true by default. False writes the user disabled in the same
   * change, for a user provisioned under `disabled`: no moment at which it could sign in.
   */
  readonly enabled?: boolean;
}

/** The changes an admin makes to a user (`PATCH /api/users/:userId`). */
export interface UserChanges {
  readonly displayName?: string;
  /** A new address, unverified until a code sent to it is entered (ADR-0017). */
  readonly email?: string;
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
  /**
   * The app-api's queue of transactional writes of users and grants (registry.ts), shared with the
   * grant store (`createAccessData`); a queue of its own when none is given, as in tests of one store.
   */
  readonly writeQueue?: WriteQueue | undefined;
}

export interface AccessStore {
  /** The user by ID, deleted or not; `undefined` when none is stored. */
  userById(id: string): Promise<User | undefined>;
  /** The user that is not deleted with the username (any case); `undefined` when none. */
  userByUsername(username: string): Promise<User | undefined>;
  /**
   * The user that is not deleted with the e-mail address (any case); `undefined` when none, or
   * when users of before iteration 20c share it.
   */
  userByEmail(email: string): Promise<User | undefined>;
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
  /** Stores a user with its credential; `EmailTaken` when a user that is not deleted has the address. */
  createUser(user: NewUser, actor: string): Promise<User>;
  /**
   * Marks the user's address verified now (a code sent to it was entered); unchanged when it is.
   * Like every write of a user but the deletion, `UserNotFound` for no user or a tombstone (#385).
   */
  markEmailVerified(userId: string, actor: string): Promise<User>;
  /**
   * Gives a user that is not deleted an address that counts as verified (the first admin's, by
   * configuration); `EmailTaken` when another user that is not deleted has it.
   */
  setVerifiedEmail(userId: string, email: string, actor: string): Promise<User>;
  /**
   * Replaces the password of a user that is not deleted, which raises the credential version
   * (every session ends); a tombstone's credential went with the deletion and stays gone (#385).
   */
  setPassword(
    userId: string,
    passwordHash: string,
    mustChangePassword: boolean,
    actor: string,
  ): Promise<User>;
  /**
   * Raises the credential version, which ends every session of a user that is not deleted; a
   * tombstone's ended with the deletion, and the store answers `UserNotFound` (#385).
   */
  endSessions(userId: string, actor: string): Promise<User>;
  /**
   * Changes the display name, the e-mail, the level, or the state of a user that is not deleted.
   * A new address is unverified and must be free (`EmailTaken`). Disabling raises the credential
   * version, so every session ends. Demoting or disabling the
   * last enabled admin is refused (`LastAdmin`), checked under the registry's lock.
   */
  updateUser(userId: string, changes: UserChanges, actor: string): Promise<User>;
  /**
   * Deletes a user as a tombstone (decision 5.12): the credential goes; the user stays marked
   * deleted with its names, disabled, with its credential version raised, and without its address,
   * which is free again (ADR-0017). A tombstone deleted again is answered unchanged. Deleting the last enabled admin is
   * refused (`LastAdmin`). The user's grants go in the same transaction, and the deleting actor
   * takes an owner grant on every model the user owned alone (decision 5.12b).
   */
  deleteUser(userId: string, actor: string): Promise<User>;
  /**
   * Enables or disables a user that is not deleted; disabling ends every session, and is refused
   * for the last enabled admin (`LastAdmin`), as `updateUser` refuses it (#327). A tombstone is
   * answered `UserNotFound` either way, as `linkIdentity` answers it, and nothing is written:
   * enabled, it would be a deleted user that the last-admin guard must not count (#385).
   */
  setEnabled(userId: string, enabled: boolean, actor: string): Promise<User>;
  /** The external identities of a user, by index; `UserNotFound` for no user. */
  identitiesOf(userId: string): Promise<ExternalIdentity[]>;
  /** The user that is not deleted with the identity, with the identity; `undefined` when none. */
  userByIdentity(
    issuer: string,
    subject: string,
  ): Promise<{ user: User; identity: ExternalIdentity } | undefined>;
  /**
   * Links an identity to a user that is not deleted: `IdentityTaken` when a user that is not
   * deleted holds it already, `UserNotFound` for no user or a tombstone.
   */
  linkIdentity(userId: string, identity: NewIdentity, actor: string): Promise<ExternalIdentity>;
  /**
   * Takes an identity away from a user: `IdentityNotFound` when the user has none with the index.
   * The same change raises the credential version, so every session of the user ends, the ones
   * that began through the identity with them (#327); the user as it then is, is answered.
   */
  unlinkIdentity(userId: string, index: number, actor: string): Promise<User>;
}

function value(triples: readonly StoredTriple[], predicate: string): string | undefined {
  return triples.find((triple) => triple.predicate === predicate)?.object;
}

function values(triples: readonly StoredTriple[], predicate: string): string[] {
  return triples.filter((triple) => triple.predicate === predicate).map((triple) => triple.object);
}

/** The user without its address and its verification: a tombstone keeps neither (ADR-0017). */
function withoutAddress(user: User): User {
  const rest: { -readonly [K in keyof User]?: User[K] } = { ...user };
  delete rest.email;
  delete rest.emailVerifiedAt;
  return rest as User;
}

export function createAccessStore(options: AccessStoreOptions): AccessStore {
  const { client, store, baseIri } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? randomUUID;
  const registry = createRegistry({ client, store, baseIri, now, queue: options.writeQueue });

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
      !values(triples, RDF_TERMS.type).includes(ACC_TERMS.userClass)
    ) {
      throw new AccessError(
        'StoredUserInvalid',
        `The stored triples of ${subject} do not form a user`,
      );
    }
    const username = value(triples, ACC_TERMS.username);
    const email = value(triples, ACC_TERMS.email);
    const emailVerifiedAt = value(triples, ACC_TERMS.emailVerifiedAt);
    const deletedAt = value(triples, ACC_TERMS.deletedAt);
    return {
      id,
      iri: subject,
      ...(username === undefined ? {} : { username }),
      displayName,
      ...(email === undefined ? {} : { email }),
      ...(emailVerifiedAt === undefined
        ? {}
        : { emailVerifiedAt: new Date(emailVerifiedAt).toISOString() }),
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
      { subject: user.iri, predicate: RDF_TERMS.type, object: iri(ACC_TERMS.userClass) },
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
    if (user.emailVerifiedAt !== undefined) {
      triples.push({
        subject: user.iri,
        predicate: ACC_TERMS.emailVerifiedAt,
        object: literal(user.emailVerifiedAt, XSD_DATE_TIME),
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
      { subject, predicate: RDF_TERMS.type, object: iri(ACC_TERMS.localCredentialClass) },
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

  function identityTriples(identity: ExternalIdentity): RdfTriple[] {
    const subject = identity.iri;
    return [
      { subject, predicate: RDF_TERMS.type, object: iri(ACC_TERMS.externalIdentityClass) },
      { subject, predicate: ACC_TERMS.user, object: iri(identity.userIri) },
      { subject, predicate: ACC_TERMS.issuer, object: literal(identity.issuer, XSD_STRING) },
      { subject, predicate: ACC_TERMS.subject, object: literal(identity.subject, XSD_STRING) },
      {
        subject,
        predicate: ACC_TERMS.linkedAt,
        object: literal(identity.linkedAt, XSD_DATE_TIME),
      },
      ...(identity.linkedBy === undefined
        ? []
        : [{ subject, predicate: ACC_TERMS.linkedBy, object: iri(identity.linkedBy) }]),
    ];
  }

  /** The identity of a user from its triples; `undefined` for a subject outside the user's. */
  function identityFrom(
    userIriValue: string,
    subject: string,
    triples: readonly StoredTriple[],
  ): ExternalIdentity | undefined {
    const index = identityIndexOf(userIriValue, subject);
    if (index === undefined) {
      return undefined;
    }
    const issuer = value(triples, ACC_TERMS.issuer);
    const subjectClaim = value(triples, ACC_TERMS.subject);
    const linkedAt = value(triples, ACC_TERMS.linkedAt);
    const linkedBy = value(triples, ACC_TERMS.linkedBy);
    if (issuer === undefined || subjectClaim === undefined || linkedAt === undefined) {
      throw new AccessError('StoredUserInvalid', `The identity ${subject} is incomplete`);
    }
    return {
      iri: subject,
      index,
      issuer,
      subject: subjectClaim,
      linkedAt: new Date(linkedAt).toISOString(),
      ...(linkedBy === undefined ? {} : { linkedBy }),
      userIri: userIriValue,
    };
  }

  /** The identities of a user with their triples, by index. */
  async function readIdentities(
    user: User,
  ): Promise<{ identity: ExternalIdentity; triples: StoredTriple[] }[]> {
    const graphs = await client.subjectGraphsMatching([
      {
        predicate: RDF_TERMS.type,
        objects: [{ termType: 'iri', value: ACC_TERMS.externalIdentityClass }],
      },
      { predicate: ACC_TERMS.user, objects: [{ termType: 'iri', value: user.iri }] },
    ]);
    return graphs
      .flatMap((graph) => {
        const identity = identityFrom(user.iri, graph.subject, graph.triples);
        return identity === undefined ? [] : [{ identity, triples: [...graph.triples] }];
      })
      .sort((a, b) => a.identity.index - b.identity.index);
  }

  /** The user that is not deleted with the identity, read for a sign-in and for the uniqueness. */
  async function readUserByIdentity(
    issuer: string,
    subject: string,
  ): Promise<{ user: User; identity: ExternalIdentity } | undefined> {
    const graphs = await client.subjectGraphsMatching([
      {
        predicate: RDF_TERMS.type,
        objects: [{ termType: 'iri', value: ACC_TERMS.externalIdentityClass }],
      },
      {
        predicate: ACC_TERMS.issuer,
        objects: [{ termType: 'literal', value: issuer, datatype: 'xsd:string' }],
      },
      {
        predicate: ACC_TERMS.subject,
        objects: [{ termType: 'literal', value: subject, datatype: 'xsd:string' }],
      },
    ]);
    for (const graph of graphs) {
      const owner = value(graph.triples, ACC_TERMS.user);
      if (owner === undefined) {
        continue;
      }
      const stored = await readUser(owner);
      if (stored === undefined || stored.user.deletedAt !== undefined) {
        continue;
      }
      const identity = identityFrom(owner, graph.subject, graph.triples);
      if (identity !== undefined) {
        return { user: stored.user, identity };
      }
    }
    return undefined;
  }

  /** The deletion of a user's identities: a tombstone keeps none (iteration 20b). */
  async function identitiesRemoval(user: User): Promise<TripleChange> {
    const identities = await readIdentities(user);
    return {
      deleteTripleIds: identities.flatMap((each) => each.triples.map((triple) => triple.id)),
      insert: [],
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

  /**
   * The users that are not deleted with the address. One at most since iteration 20c, which keeps
   * the addresses unique; before it they were neither unique nor in lower case.
   */
  async function readUsersByEmail(email: string): Promise<User[]> {
    const graphs = await client.subjectGraphsMatching([
      {
        predicate: ACC_TERMS.email,
        objects: [
          { termType: 'literal', value: email.trim().toLowerCase(), datatype: 'xsd:string' },
        ],
      },
    ]);
    return graphs
      .map((graph) => userFrom(graph.subject, graph.triples))
      .filter((user) => user.deletedAt === undefined);
  }

  /** Refuses an address that another user that is not deleted has; read under the registry's lock. */
  async function guardEmailFree(email: string, userId: string | undefined): Promise<void> {
    const holders = await readUsersByEmail(email);
    if (holders.some((holder) => holder.id !== userId)) {
      throw new AccessError('EmailTaken', `A user with the address ${email} exists`);
    }
  }

  /**
   * A deleted user's grants go with the user (decision 5.12); for every model where the user was
   * the last owner, the deleting actor gets an owner grant, given by and to themselves (5.12b).
   * Read and written under the registry's lock, in the user's own transaction.
   */
  async function grantsTakeover(user: User, actor: string): Promise<TripleChange> {
    const graphs = await client.subjectGraphsMatching([
      { predicate: RDF_TERMS.type, objects: [{ termType: 'iri', value: ACC_TERMS.grantClass }] },
      { predicate: ACC_TERMS.user, objects: [{ termType: 'iri', value: user.iri }] },
    ]);
    const deleteTripleIds: string[] = [];
    const insert: RdfTriple[] = [];
    const at = now().toISOString();
    for (const graph of graphs) {
      const grant = grantFrom(baseIri, graph.subject, graph.triples);
      if (grant === undefined) {
        continue;
      }
      deleteTripleIds.push(...graph.triples.map((triple) => triple.id));
      if (grant.role !== 'owner' || actor === user.iri) {
        continue;
      }
      const others = await client.subjectGraphsMatching([
        { predicate: RDF_TERMS.type, objects: [{ termType: 'iri', value: ACC_TERMS.grantClass }] },
        { predicate: ACC_TERMS.model, objects: [{ termType: 'iri', value: grant.model }] },
      ]);
      const otherGrants = others.flatMap((other) => {
        const otherGrant = grantFrom(baseIri, other.subject, other.triples);
        return otherGrant === undefined ? [] : [{ grant: otherGrant, triples: other.triples }];
      });
      const anotherOwner = otherGrants.some(
        ({ grant: otherGrant }) => otherGrant.role === 'owner' && otherGrant.user !== user.iri,
      );
      if (!anotherOwner) {
        // One grant per user and model: a reader or editor grant the actor holds already becomes
        // the owner grant, under its own ID.
        const own = otherGrants.find(({ grant: otherGrant }) => otherGrant.user === actor);
        if (own !== undefined) {
          deleteTripleIds.push(...own.triples.map((triple) => triple.id));
        }
        insert.push(
          ...grantTriples(
            newGrant({
              baseIri,
              id: own?.grant.id ?? newId(),
              model: grant.model,
              user: actor,
              role: 'owner',
              grantedBy: actor,
              at,
            }),
          ),
        );
      }
    }
    return { deleteTripleIds, insert: insert.map(toTripleInput) };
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
        `${user.email ?? user.username ?? user.id} is the last enabled admin and stays one`,
      );
    }
  }

  /**
   * Replaces the user's own triples, bumping nothing but what `next` changed, under the registry;
   * `guard` runs first, under the same lock. `next` answers `undefined` for a change that is
   * already the case, which writes nothing. A tombstone is refused with `UserNotFound` before the
   * guard and `next` see it (#385), as `linkIdentity` refuses it: no write but the deletion
   * reaches a deleted user, which answers it unchanged (`tombstone: 'unchanged'`).
   */
  function changeUser(
    userId: string,
    what: string,
    next: (
      user: User,
    ) => { user: User; credential?: Credential; deleteCredential?: boolean } | undefined,
    actor: string,
    options: {
      readonly guard?: (user: User) => Promise<void>;
      readonly related?: (user: User) => Promise<TripleChange>;
      readonly tombstone?: 'refused' | 'unchanged';
    } = {},
  ): Promise<User> {
    const { guard, related, tombstone = 'refused' } = options;
    const subject = userIri(baseIri, userId);
    let result: User | undefined;
    return registry
      .change(async () => {
        // The registry before the user and the guard's reads (the last admin), so that a
        // competitor who commits meanwhile is met by the dry run's 409 and the reads are repeated.
        const lock = await registry.lock(actor);
        const stored = await readUser(subject);
        if (stored === undefined) {
          throw new AccessError('UserNotFound', `No user ${userId} is stored`);
        }
        if (stored.user.deletedAt !== undefined) {
          // Read under the lock, so a deletion that commits meanwhile is met here at the retry.
          if (tombstone === 'refused') {
            throw new AccessError('UserNotFound', `User ${userId} is deleted`);
          }
          result = stored.user;
          return undefined;
        }
        if (guard !== undefined) {
          await guard(stored.user);
        }
        const change = next(stored.user);
        if (change === undefined) {
          result = stored.user;
          return undefined;
        }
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
        const extra = related === undefined ? undefined : await related(stored.user);
        return mergeChanges(
          lock,
          { deleteTripleIds: deleteIds, insert: inserts.map(toTripleInput) },
          ...(extra === undefined ? [] : [extra]),
        );
      })
      .then(() => {
        if (result === undefined) {
          throw new AccessError('StorageUnavailable', `${what} wrote nothing`);
        }
        return result;
      })
      .catch((error: unknown) => {
        throw accessFailureOf(error, what, 'the user');
      });
  }

  return {
    async userById(id) {
      try {
        return (await readUser(userIri(baseIri, id)))?.user;
      } catch (error: unknown) {
        throw accessFailureOf(error, `user ${id}`);
      }
    },

    async userByUsername(username) {
      try {
        return (await readUserByUsername(username))?.user;
      } catch (error: unknown) {
        throw accessFailureOf(error, `user ${username}`);
      }
    },

    async userByEmail(email) {
      try {
        // An address that two users of before iteration 20c share names neither: no sign-in or
        // code goes to one of them by chance, until an admin gives one of them another address.
        const holders = await readUsersByEmail(email);
        return holders.length === 1 ? holders[0] : undefined;
      } catch (error: unknown) {
        // Without the address: the message of a failure of the storage goes to the log (#308),
        // which names a user by the ID and holds no text that a sign-in sent.
        throw accessFailureOf(error, 'the user of an address');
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
        throw accessFailureOf(error, `the credential of ${user.id}`);
      }
    },

    async listUsers(listOptions = {}) {
      try {
        const graphs = await client.subjectGraphsOfType(ACC_TERMS.userClass);
        return graphs
          .map((graph) => userFrom(graph.subject, graph.triples))
          .filter((user) => listOptions.includeDeleted === true || user.deletedAt === undefined)
          .sort((a, b) =>
            (a.email ?? a.username ?? a.displayName).localeCompare(
              b.email ?? b.username ?? b.displayName,
            ),
          );
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the users');
      }
    },

    async hasUsers() {
      try {
        const graphs = await client.subjectGraphsMatching(
          [
            {
              predicate: RDF_TERMS.type,
              objects: [{ termType: 'iri', value: ACC_TERMS.userClass }],
            },
          ],
          { firstPage: 1 },
        );
        return graphs.length > 0;
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the users');
      }
    },

    async ensureRegistry(actor) {
      try {
        await registry.ensure(actor);
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the access registry');
      }
    },

    async createUser(input, actor) {
      const email = input.email.trim().toLowerCase();
      const displayName = storedDisplayName(input.displayName);
      const id = newId();
      const subject = userIri(baseIri, id);
      let created: User | undefined;
      try {
        await registry.change(async () => {
          // The registry first: a competitor that commits after this read replaces the registry,
          // so the dry run meets a 409 and the change is built again, and the uniqueness read
          // then sees what the competitor stored. Read after the lock, nothing is missed.
          const lock = await registry.lock(actor);
          await guardEmailFree(email, undefined);
          if (
            input.identity !== undefined &&
            (await readUserByIdentity(input.identity.issuer, input.identity.subject)) !== undefined
          ) {
            throw new AccessError(
              'IdentityTaken',
              `Another user holds the identity ${input.identity.subject} at ${input.identity.issuer}`,
            );
          }
          const at = now().toISOString();
          const user: User = {
            id,
            iri: subject,
            displayName,
            email,
            ...(input.emailVerified === true ? { emailVerifiedAt: at } : {}),
            level: input.level,
            enabled: input.enabled ?? true,
            credentialVersion: 0,
            createdAt: at,
            createdBy: actor,
          };
          created = user;
          const inserts = userTriples(user);
          if (input.identity !== undefined) {
            inserts.push(
              ...identityTriples({
                iri: externalIdentityIri(subject, 0),
                index: 0,
                issuer: input.identity.issuer,
                subject: input.identity.subject,
                linkedAt: at,
                linkedBy: actor,
                userIri: subject,
              }),
            );
          }
          if (input.passwordHash !== undefined) {
            inserts.push(
              ...credentialTriples(user, {
                passwordHash: input.passwordHash,
                mustChangePassword: input.mustChangePassword,
                passwordChangedAt: at,
              }),
            );
          }
          return mergeChanges(lock, { deleteTripleIds: [], insert: inserts.map(toTripleInput) });
        });
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the new user', 'the users');
      }
      if (created === undefined) {
        throw new AccessError('StorageUnavailable', 'the new user was not written');
      }
      return created;
    },

    markEmailVerified(userId, actor) {
      return changeUser(
        userId,
        `the address of ${userId}`,
        (user) =>
          user.emailVerifiedAt !== undefined || user.email === undefined
            ? undefined
            : { user: { ...user, emailVerifiedAt: now().toISOString() } },
        actor,
      );
    },

    setVerifiedEmail(userId, email, actor) {
      const address = email.trim().toLowerCase();
      return changeUser(
        userId,
        `the address of ${userId}`,
        (user) =>
          user.email === address && user.emailVerifiedAt !== undefined
            ? undefined
            : { user: { ...user, email: address, emailVerifiedAt: now().toISOString() } },
        actor,
        { guard: () => guardEmailFree(address, userId) },
      );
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
        enabled ? {} : { guard: guardLastAdmin },
      );
    },

    async updateUser(userId, changes, actor) {
      const takesAdminAway =
        (changes.level !== undefined && changes.level !== 'admin') || changes.enabled === false;
      const address = changes.email?.trim().toLowerCase();
      // Refused before anything is read, as at a create.
      const displayName =
        changes.displayName === undefined ? undefined : storedDisplayName(changes.displayName);
      return await changeUser(
        userId,
        `user ${userId}`,
        (user) => {
          const email = address ?? user.email;
          // The same address keeps its verification; a new one is unverified (ADR-0017).
          const verifiedAt = email === user.email ? user.emailVerifiedAt : undefined;
          const enabled = changes.enabled ?? user.enabled;
          const disabled = user.enabled && !enabled;
          return {
            user: {
              id: user.id,
              iri: user.iri,
              ...(user.username === undefined ? {} : { username: user.username }),
              displayName: displayName ?? user.displayName,
              ...(email === undefined ? {} : { email }),
              ...(verifiedAt === undefined ? {} : { emailVerifiedAt: verifiedAt }),
              level: changes.level ?? user.level,
              enabled,
              credentialVersion: disabled ? user.credentialVersion + 1 : user.credentialVersion,
              createdAt: user.createdAt,
              createdBy: user.createdBy,
            },
          };
        },
        actor,
        {
          guard: async (user) => {
            if (takesAdminAway) {
              await guardLastAdmin(user);
            }
            if (address !== undefined && address !== user.email) {
              await guardEmailFree(address, user.id);
            }
          },
        },
      );
    },

    deleteUser(userId, actor) {
      return changeUser(
        userId,
        `the deletion of ${userId}`,
        (user) => ({
          user: {
            ...withoutAddress(user),
            enabled: false,
            credentialVersion: user.credentialVersion + 1,
            deletedAt: now().toISOString(),
          },
          deleteCredential: true,
        }),
        actor,
        {
          guard: guardLastAdmin,
          related: async (user) =>
            mergeChanges(await grantsTakeover(user, actor), await identitiesRemoval(user)),
          // A tombstone deleted again is answered unchanged.
          tombstone: 'unchanged',
        },
      );
    },

    async identitiesOf(userId) {
      try {
        const stored = await readUser(userIri(baseIri, userId));
        if (stored === undefined) {
          throw new AccessError('UserNotFound', `No user ${userId} is stored`);
        }
        return (await readIdentities(stored.user)).map((each) => each.identity);
      } catch (error: unknown) {
        throw accessFailureOf(error, `the identities of ${userId}`);
      }
    },

    async userByIdentity(issuer, subject) {
      try {
        return await readUserByIdentity(issuer, subject);
      } catch (error: unknown) {
        throw accessFailureOf(error, `the user of the identity ${subject} at ${issuer}`);
      }
    },

    async linkIdentity(userId, input, actor) {
      const subjectIri = userIri(baseIri, userId);
      let linked: ExternalIdentity | undefined;
      try {
        await registry.change(async () => {
          // The registry first, as for an address: a competitor's commit meets the dry run's
          // 409 and the reads are repeated, so the identity stays unique.
          const lock = await registry.lock(actor);
          const stored = await readUser(subjectIri);
          if (stored === undefined || stored.user.deletedAt !== undefined) {
            throw new AccessError('UserNotFound', `No user ${userId} is stored`);
          }
          const holder = await readUserByIdentity(input.issuer, input.subject);
          if (holder !== undefined) {
            throw new AccessError(
              'IdentityTaken',
              holder.user.id === userId
                ? `User ${userId} holds the identity ${input.subject} at ${input.issuer} already`
                : `Another user holds the identity ${input.subject} at ${input.issuer}`,
            );
          }
          const existing = await readIdentities(stored.user);
          const index = existing.reduce((max, each) => Math.max(max, each.identity.index), -1) + 1;
          const identity: ExternalIdentity = {
            iri: externalIdentityIri(stored.user.iri, index),
            index,
            issuer: input.issuer,
            subject: input.subject,
            linkedAt: now().toISOString(),
            linkedBy: actor,
            userIri: stored.user.iri,
          };
          linked = identity;
          return mergeChanges(lock, {
            deleteTripleIds: [],
            insert: identityTriples(identity).map(toTripleInput),
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(error, `the identity of ${userId}`, 'the user');
      }
      if (linked === undefined) {
        throw new AccessError('StorageUnavailable', `the identity of ${userId} was not written`);
      }
      return linked;
    },

    async unlinkIdentity(userId, index, actor) {
      const subjectIri = userIri(baseIri, userId);
      let unlinked: User | undefined;
      try {
        await registry.change(async () => {
          const lock = await registry.lock(actor);
          const stored = await readUser(subjectIri);
          if (stored === undefined) {
            throw new AccessError('UserNotFound', `No user ${userId} is stored`);
          }
          const found = (await readIdentities(stored.user)).find(
            (each) => each.identity.index === index,
          );
          if (found === undefined) {
            throw new AccessError(
              'IdentityNotFound',
              `User ${userId} has no identity ${String(index)}`,
            );
          }
          // A session that began through the identity names the user and the credential version
          // only, so the version is raised with the unlinking, in one change: no token of the
          // user outlives the identity it came from (#327).
          const user: User = {
            ...stored.user,
            credentialVersion: stored.user.credentialVersion + 1,
          };
          unlinked = user;
          return mergeChanges(lock, {
            deleteTripleIds: [
              ...found.triples.map((triple) => triple.id),
              ...stored.triples.map((triple) => triple.id),
            ],
            insert: userTriples(user).map(toTripleInput),
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(error, `the identity ${String(index)} of ${userId}`, 'the user');
      }
      if (unlinked === undefined) {
        throw new AccessError(
          'StorageUnavailable',
          `the identity ${String(index)} of ${userId} was not unlinked`,
        );
      }
      return unlinked;
    },
  };
}
