// The grants as triples (ADR-0016; docs/end-user-authentication-plan.md, section 2.3): a grant
// `<base>access/grant/<uuid>` names the model, the user, the role, who gave it, and when; it lives
// outside the model's scope, so the mapping, the export, and the versions never see it. Pure
// functions, shared by the grant store, the access store (a deleted user's grants and the admin's
// takeover), and the batches that create a model or a template with its owner's grant.

import { ACC_TERMS, ROLE_IRIS, grantIri, roleOf, type Role } from '@webarchi/core';
import { XSD_DATE_TIME, iri, literal, type RdfTriple } from '@webarchi/model-rdf';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

export interface Grant {
  readonly id: string;
  readonly iri: string;
  /** The model's IRI (a template's model included). */
  readonly model: string;
  /** The user's IRI. */
  readonly user: string;
  readonly role: Role;
  /** The actor that gave the grant: a user, or the system actor for the adoption at start. */
  readonly grantedBy: string;
  readonly grantedAt: string;
}

/** `owner` includes `editor`, which includes `reader`. */
export const ROLE_RANK: Readonly<Record<Role, number>> = { reader: 1, editor: 2, owner: 3 };

export function hasRole(role: Role | undefined, required: Role): boolean {
  return role !== undefined && ROLE_RANK[role] >= ROLE_RANK[required];
}

/** The grant ID of a grant IRI under the base, or `undefined` for any other IRI. */
export function grantIdOf(baseIri: string, subject: string): string | undefined {
  const prefix = `${baseIri}access/grant/`;
  return subject.startsWith(prefix) ? subject.slice(prefix.length) : undefined;
}

/**
 * The grant that stored triples of one subject form, or `undefined` when they form none (another
 * class, or a grant missing one of its ends, which the shapes refuse to store).
 */
export function grantFrom(
  baseIri: string,
  subject: string,
  triples: readonly { readonly predicate: string; readonly object: string }[],
): Grant | undefined {
  const value = (predicate: string) =>
    triples.find((triple) => triple.predicate === predicate)?.object;
  const id = grantIdOf(baseIri, subject);
  const roleIri = value(ACC_TERMS.role);
  const role = roleIri === undefined ? undefined : roleOf(roleIri);
  const model = value(ACC_TERMS.model);
  const user = value(ACC_TERMS.user);
  const grantedBy = value(ACC_TERMS.grantedBy);
  const grantedAt = value(ACC_TERMS.grantedAt);
  if (
    id === undefined ||
    role === undefined ||
    model === undefined ||
    user === undefined ||
    grantedBy === undefined ||
    grantedAt === undefined ||
    !triples.some(
      (triple) => triple.predicate === RDF_TYPE && triple.object === ACC_TERMS.grantClass,
    )
  ) {
    return undefined;
  }
  return {
    id,
    iri: subject,
    model,
    user,
    role,
    grantedBy,
    grantedAt: new Date(grantedAt).toISOString(),
  };
}

/** The triples of a grant as the stores write them. */
export function grantTriples(grant: Grant): RdfTriple[] {
  return [
    { subject: grant.iri, predicate: RDF_TYPE, object: iri(ACC_TERMS.grantClass) },
    { subject: grant.iri, predicate: ACC_TERMS.model, object: iri(grant.model) },
    { subject: grant.iri, predicate: ACC_TERMS.user, object: iri(grant.user) },
    { subject: grant.iri, predicate: ACC_TERMS.role, object: iri(ROLE_IRIS[grant.role]) },
    { subject: grant.iri, predicate: ACC_TERMS.grantedBy, object: iri(grant.grantedBy) },
    {
      subject: grant.iri,
      predicate: ACC_TERMS.grantedAt,
      object: literal(grant.grantedAt, XSD_DATE_TIME),
    },
  ];
}

/** A new grant, with its IRI from the base and a new ID. */
export function newGrant(input: {
  readonly baseIri: string;
  readonly id: string;
  readonly model: string;
  readonly user: string;
  readonly role: Role;
  readonly grantedBy: string;
  readonly at: string;
}): Grant {
  return {
    id: input.id,
    iri: grantIri(input.baseIri, input.id),
    model: input.model,
    user: input.user,
    role: input.role,
    grantedBy: input.grantedBy,
    grantedAt: input.at,
  };
}
