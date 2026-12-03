// The access vocabulary `acc:` (ADR-0016): the terms of end users, their credentials and
// identities, their grants on models, and the registry, as packages/semantic-install/assets/access.ttl
// declares them, with the IRIs of their instances under the installation's base IRI and those of
// the actors. Isomorphic: the app-api stores and reads them, the web shows what the app-api answers.
// With packages/model-rdf/src/iris.ts, the one place that builds and reads these IRIs
// (development agreements §6).

import { VOCABULARY_BASE } from './namespaces.ts';

/** The access vocabulary: users, credentials, identities, grants, levels, roles. */
export const ACC_NAMESPACE = `${VOCABULARY_BASE}access#`;

/** The IRI of a term of the `acc:` vocabulary, for example `acc:User`. */
export function accIri(name: string): string {
  return ACC_NAMESPACE + name;
}

/** The levels of a user: what they administer, never a right on a model's content. */
export const LEVELS = ['admin', 'model-admin', 'user'] as const;
export type Level = (typeof LEVELS)[number];

/** The roles a grant gives on a model. */
export const ROLES = ['owner', 'editor', 'reader'] as const;
export type Role = (typeof ROLES)[number];

/**
 * The `acc:` IRI of each level: the concepts of the scheme `acc:Level`, which carry the scheme's
 * name so that none shares an IRI with a predicate (`acc:user` is the predicate); `skos:notation`
 * in the vocabulary names the level as the API does.
 */
export const LEVEL_IRIS: Readonly<Record<Level, string>> = {
  admin: accIri('Level-admin'),
  'model-admin': accIri('Level-modelAdmin'),
  user: accIri('Level-user'),
};

/** The `acc:` IRI of each role: the concepts of the scheme `acc:Role`. */
export const ROLE_IRIS: Readonly<Record<Role, string>> = {
  owner: accIri('Role-owner'),
  editor: accIri('Role-editor'),
  reader: accIri('Role-reader'),
};

/** The level of an `acc:` level IRI, or `undefined` for another IRI. */
export function levelOf(iri: string): Level | undefined {
  return LEVELS.find((level) => LEVEL_IRIS[level] === iri);
}

/** The role of an `acc:` role IRI, or `undefined` for another IRI. */
export function roleOf(iri: string): Role | undefined {
  return ROLES.find((role) => ROLE_IRIS[role] === iri);
}

/** The classes and predicates of the vocabulary, by their local names. */
export const ACC_TERMS = {
  userClass: accIri('User'),
  localCredentialClass: accIri('LocalCredential'),
  externalIdentityClass: accIri('ExternalIdentity'),
  grantClass: accIri('Grant'),
  registryClass: accIri('Registry'),
  username: accIri('username'),
  displayName: accIri('displayName'),
  email: accIri('email'),
  emailVerifiedAt: accIri('emailVerifiedAt'),
  level: accIri('level'),
  enabled: accIri('enabled'),
  credentialVersion: accIri('credentialVersion'),
  createdAt: accIri('createdAt'),
  createdBy: accIri('createdBy'),
  deletedAt: accIri('deletedAt'),
  user: accIri('user'),
  passwordHash: accIri('passwordHash'),
  mustChangePassword: accIri('mustChangePassword'),
  passwordChangedAt: accIri('passwordChangedAt'),
  issuer: accIri('issuer'),
  subject: accIri('subject'),
  linkedAt: accIri('linkedAt'),
  linkedBy: accIri('linkedBy'),
  model: accIri('model'),
  role: accIri('role'),
  grantedBy: accIri('grantedBy'),
  grantedAt: accIri('grantedAt'),
  lastChangedAt: accIri('lastChangedAt'),
  lastChangedBy: accIri('lastChangedBy'),
} as const;

/**
 * A user or grant ID: the UUID the app-api gives it, which is safe in an IRI and a route; the
 * pattern for a schema that takes one.
 */
export const ACCESS_ID_PATTERN = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const ID = new RegExp(ACCESS_ID_PATTERN);

export function isAccessId(value: string): boolean {
  return ID.test(value);
}

/** The IRI of a user: `<base>user/<id>`, the actor of the provenance and `x-on-behalf-of`. */
export function userIri(baseIri: string, userId: string): string {
  return `${baseIri}user/${userId}`;
}

/** The user ID of a user IRI under the base, or `undefined` for another IRI. */
export function userIdOf(baseIri: string, iri: string): string | undefined {
  const prefix = `${baseIri}user/`;
  if (!iri.startsWith(prefix)) {
    return undefined;
  }
  const id = iri.slice(prefix.length);
  return isAccessId(id) ? id : undefined;
}

/** The IRI of a user's local credential. */
export function credentialIri(userIri: string): string {
  return `${userIri}/credential`;
}

/** The IRI of a user's external identity, numbered from 0. */
export function externalIdentityIri(userIri: string, index: number): string {
  return `${userIri}/identity/${String(index)}`;
}

/** The number of an external identity in its user's IRI, without leading zeros. */
const IDENTITY_INDEX = /^(?:0|[1-9][0-9]*)$/;

/**
 * The number of one of the user's external identities, from its IRI
 * (`<user IRI>/identity/<index>`), or `undefined` for any other IRI.
 */
export function identityIndexOf(userIri: string, iri: string): number | undefined {
  const prefix = `${userIri}/identity/`;
  if (!iri.startsWith(prefix)) {
    return undefined;
  }
  const index = iri.slice(prefix.length);
  return IDENTITY_INDEX.test(index) ? Number(index) : undefined;
}

/** The IRI of a grant: `<base>access/grant/<id>`, outside every model's scope. */
export function grantIri(baseIri: string, grantId: string): string {
  return `${baseIri}access/grant/${grantId}`;
}

/** The grant ID of a grant IRI under the base, or `undefined` for any other IRI. */
export function grantIdOf(baseIri: string, iri: string): string | undefined {
  const prefix = `${baseIri}access/grant/`;
  return iri.startsWith(prefix) ? iri.slice(prefix.length) : undefined;
}

/** The IRI of the registry that every write of users and grants replaces. */
export function registryIri(baseIri: string): string {
  return `${baseIri}access/registry`;
}

/**
 * The actor of calls outside a request (the registry and the first admin at start, the metamodel
 * load, the health probes), in the provenance and in `x-on-behalf-of`.
 */
export function systemActorIri(baseIri: string): string {
  return `${baseIri}actor/system`;
}

/** The actor of the models that the semantic installation stores, such as the demo model. */
export function installationActorIri(baseIri: string): string {
  return `${baseIri}actor/installation`;
}
