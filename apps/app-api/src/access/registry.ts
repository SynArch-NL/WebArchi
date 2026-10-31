// The access registry (ADR-0016; docs/end-user-authentication-plan.md, section 2.3): one resource
// `<base>access/registry` whose triples every transactional write of users or grants reads by ID,
// deletes, and inserts anew in the same build as its uniqueness read. A competitor that committed
// in between has replaced them, HealthyData answers 409, and the write is built again from a new
// read, which then sees the competitor's result. That is what keeps a username and a grant per
// user and model unique, which no shape can. Created at start, so no write ever meets it empty.

import { ACC_TERMS, registryIri } from '@webarchi/core';
import { XSD_DATE_TIME, iri, literal, type RdfTriple } from '@webarchi/model-rdf';

import type { HealthyDataClient, TripleChange } from '../healthydata/client.ts';
import { toTripleInput, type ModelStore } from '../models/model-store.ts';
import { AccessError } from './access-error.ts';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

export interface Registry {
  readonly iri: string;
  /** The change that replaces the registry's stored triples: the lock of a transactional write. */
  lock(actor: string): Promise<TripleChange>;
  /** Creates the registry when it is missing. */
  ensure(store: Pick<ModelStore, 'change'>, actor: string): Promise<void>;
}

export function registryTriples(registry: string, actor: string, at: string): RdfTriple[] {
  return [
    { subject: registry, predicate: RDF_TYPE, object: iri(ACC_TERMS.registryClass) },
    { subject: registry, predicate: ACC_TERMS.lastChangedAt, object: literal(at, XSD_DATE_TIME) },
    { subject: registry, predicate: ACC_TERMS.lastChangedBy, object: iri(actor) },
  ];
}

export function createRegistry(options: {
  readonly client: Pick<HealthyDataClient, 'triplesOfSubject'>;
  readonly baseIri: string;
  readonly now: () => Date;
}): Registry {
  const registry = registryIri(options.baseIri);
  return {
    iri: registry,
    async lock(actor) {
      const stored = await options.client.triplesOfSubject(registry);
      if (stored.length === 0) {
        throw new AccessError(
          'StorageUnavailable',
          'The access registry is missing; the app-api creates it at start',
        );
      }
      return {
        deleteTripleIds: stored.map((triple) => triple.id),
        insert: registryTriples(registry, actor, options.now().toISOString()).map(toTripleInput),
      };
    },
    async ensure(store, actor) {
      await store.change(async () => {
        const stored = await options.client.triplesOfSubject(registry);
        if (stored.length > 0) {
          return undefined;
        }
        return {
          deleteTripleIds: [],
          insert: registryTriples(registry, actor, options.now().toISOString()).map(toTripleInput),
        };
      });
    },
  };
}

/** One change from several, for a write under the registry's lock. */
export function mergeChanges(...changes: readonly TripleChange[]): TripleChange {
  return {
    deleteTripleIds: changes.flatMap((change) => change.deleteTripleIds),
    insert: changes.flatMap((change) => change.insert),
  };
}
