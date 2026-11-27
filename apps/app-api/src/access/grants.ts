// The grant store (ADR-0016; docs/end-user-authentication-plan.md, sections 2.2 and 2.3): the
// roles of users on models, as grants in OneDB, read and written through the HealthyData client.
// A transactional write (give, change, or take a grant; the cleanup; the adoption at start) runs
// under the registry's lock (registry.ts), which keeps one grant per user and model. A model never
// loses its last owner through these writes (`LastOwner`, decision 5.17). The owner's grant of a
// new model or template travels in the model's own batch (`ownerGrantTriples`), outside the lock:
// the model is new, so no uniqueness is at stake. Orphan grants, whose model or user is gone, are
// tolerated, ignored by the readers, and removed by the cleanup.

import { randomUUID } from 'node:crypto';

import { ACC_TERMS, RDF_TERMS, type Role } from '@webarchi/core';
import type { RdfTriple } from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple, SubjectGraph } from '../healthydata/client.ts';
import type { ModelChanges } from '../models/changes.ts';
import { toTripleInput, type ModelStore } from '../models/model-store.ts';
import { AccessError, accessFailureOf } from './access-error.ts';
import { grantFrom, grantTriples, newGrant, type Grant } from './grant-triples.ts';
import { createRegistry, mergeChanges, type WriteQueue } from './registry.ts';

export interface GrantStoreOptions {
  readonly client: HealthyDataClient;
  /** The model store, for its transactions (a dry run, the commit, the retry on a 409). */
  readonly store: Pick<ModelStore, 'change'>;
  readonly baseIri: string;
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Hears every grant given, changed, or taken away (ADR-0019), for the open models' streams. */
  readonly changes?: Pick<ModelChanges, 'publish'>;
  /**
   * The app-api's queue of transactional writes of users and grants (registry.ts), shared with the
   * access store; a queue of its own when none is given.
   */
  readonly writeQueue?: WriteQueue;
}

/** A stored grant with the IDs of its triples, for a write that replaces or deletes it. */
interface StoredGrant {
  readonly grant: Grant;
  readonly tripleIds: readonly string[];
}

export interface GrantStore {
  /** The grants on a model, orphans of a missing user included. */
  grantsOfModel(modelIri: string): Promise<Grant[]>;
  /** The grants of a user. */
  grantsOfUser(userIri: string): Promise<Grant[]>;
  /** The role of a user on a model, or `undefined` without a grant. */
  roleOf(userIri: string, modelIri: string): Promise<Role | undefined>;
  /** Every grant stored. */
  listAll(): Promise<Grant[]>;
  /** Whether a model (a template's model included) is stored under the IRI. */
  modelExists(modelIri: string): Promise<boolean>;
  /**
   * Gives a role, or changes the one the user has, under the registry's lock. Refuses to lower the
   * last owner of the model (`LastOwner`).
   */
  setGrant(
    input: { readonly model: string; readonly user: string; readonly role: Role },
    actor: string,
  ): Promise<Grant>;
  /**
   * Takes a user's grant on a model away, under the registry's lock; `false` when there was none.
   * Refuses to take the last owner's (`LastOwner`).
   */
  removeGrant(modelIri: string, userIri: string, actor: string): Promise<boolean>;
  /** The IDs of the triples of every grant on a model, for the transaction that deletes the model. */
  tripleIdsOfModel(modelIri: string): Promise<string[]>;
  /** The owner's grant of a new model or template, given by and to the creator, for its batch. */
  ownerGrantTriples(modelIri: string, userIri: string, at: string): RdfTriple[];
  /** Removes the grants whose model or user is gone; answers how many. */
  cleanupOrphans(actor: string): Promise<number>;
  /**
   * Gives the owner an `owner` grant on every model without one (decision 5.10: the first admin at
   * the rollout, the demo model included), given by the actor; answers how many.
   */
  adoptOwnerless(ownerIri: string, actor: string): Promise<number>;
}

function iriPattern(predicate: string, value: string) {
  return { predicate, objects: [{ termType: 'iri' as const, value }] };
}

export function createGrantStore(options: GrantStoreOptions): GrantStore {
  const { client, store, baseIri } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? randomUUID;
  const registry = createRegistry({
    client,
    store,
    baseIri,
    now,
    ...(options.writeQueue === undefined ? {} : { queue: options.writeQueue }),
  });

  function storedGrantsOf(graphs: readonly SubjectGraph[]): StoredGrant[] {
    return graphs.flatMap((graph) => {
      const grant = grantFrom(baseIri, graph.subject, graph.triples);
      return grant === undefined
        ? []
        : [{ grant, tripleIds: graph.triples.map((triple) => triple.id) }];
    });
  }

  async function readGrantsOfModel(modelIri: string): Promise<StoredGrant[]> {
    return storedGrantsOf(
      await client.subjectGraphsMatching([
        iriPattern(RDF_TERMS.type, ACC_TERMS.grantClass),
        iriPattern(ACC_TERMS.model, modelIri),
      ]),
    );
  }

  async function readGrantsOfUser(userIri: string): Promise<StoredGrant[]> {
    return storedGrantsOf(
      await client.subjectGraphsMatching([
        iriPattern(RDF_TERMS.type, ACC_TERMS.grantClass),
        iriPattern(ACC_TERMS.user, userIri),
      ]),
    );
  }

  async function readAllGrants(): Promise<StoredGrant[]> {
    return storedGrantsOf(await client.subjectGraphsOfType(ACC_TERMS.grantClass));
  }

  function isModel(triples: readonly StoredTriple[]): boolean {
    return triples.some(
      (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.modelClass,
    );
  }

  /** The IRIs of every stored model, templates included. */
  async function modelIris(): Promise<Set<string>> {
    const graphs = await client.subjectGraphsOfType(RDF_TERMS.modelClass);
    return new Set(graphs.map((graph) => graph.subject));
  }

  /** The IRIs of the users that are not deleted. */
  async function liveUserIris(): Promise<Set<string>> {
    const graphs = await client.subjectGraphsOfType(ACC_TERMS.userClass);
    return new Set(
      graphs
        .filter(
          (graph) => !graph.triples.some((triple) => triple.predicate === ACC_TERMS.deletedAt),
        )
        .map((graph) => graph.subject),
    );
  }

  function otherOwners(grants: readonly StoredGrant[], userIri: string): boolean {
    return grants.some(({ grant }) => grant.role === 'owner' && grant.user !== userIri);
  }

  return {
    async grantsOfModel(modelIri) {
      try {
        return (await readGrantsOfModel(modelIri)).map(({ grant }) => grant);
      } catch (error: unknown) {
        throw accessFailureOf(error, `the grants on ${modelIri}`);
      }
    },

    async grantsOfUser(userIri) {
      try {
        return (await readGrantsOfUser(userIri)).map(({ grant }) => grant);
      } catch (error: unknown) {
        throw accessFailureOf(error, `the grants of ${userIri}`);
      }
    },

    async roleOf(userIri, modelIri) {
      try {
        const graphs = await client.subjectGraphsMatching([
          iriPattern(RDF_TERMS.type, ACC_TERMS.grantClass),
          iriPattern(ACC_TERMS.model, modelIri),
          iriPattern(ACC_TERMS.user, userIri),
        ]);
        return storedGrantsOf(graphs)[0]?.grant.role;
      } catch (error: unknown) {
        throw accessFailureOf(error, `the role of ${userIri} on ${modelIri}`);
      }
    },

    async listAll() {
      try {
        return (await readAllGrants()).map(({ grant }) => grant);
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the grants');
      }
    },

    async modelExists(modelIri) {
      try {
        return isModel(await client.triplesOfSubject(modelIri));
      } catch (error: unknown) {
        throw accessFailureOf(error, `the model ${modelIri}`);
      }
    },

    async setGrant(input, actor) {
      let result: Grant | undefined;
      try {
        await registry.change(async () => {
          // The registry before the grants it protects: a competitor who commits after this read
          // is met by the dry run's 409, and the grants are read again.
          const lock = await registry.lock(actor);
          const grants = await readGrantsOfModel(input.model);
          const existing = grants.find(({ grant }) => grant.user === input.user);
          if (
            existing?.grant.role === 'owner' &&
            input.role !== 'owner' &&
            !otherOwners(grants, input.user)
          ) {
            throw new AccessError(
              'LastOwner',
              'The model keeps its last owner; give another user owner first',
            );
          }
          const grant = newGrant({
            baseIri,
            id: existing?.grant.id ?? newId(),
            model: input.model,
            user: input.user,
            role: input.role,
            grantedBy: actor,
            at: now().toISOString(),
          });
          result = grant;
          return mergeChanges(lock, {
            deleteTripleIds: [...(existing?.tripleIds ?? [])],
            insert: grantTriples(grant).map(toTripleInput),
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(
          error,
          `the grant of ${input.user} on ${input.model}`,
          'the access to the model',
        );
      }
      if (result === undefined) {
        throw new AccessError('StorageUnavailable', 'The grant was not written');
      }
      options.changes?.publish({ kind: 'access', model: input.model, user: input.user });
      return result;
    },

    async removeGrant(modelIri, userIri, actor) {
      let removed = false;
      try {
        await registry.change(async () => {
          const lock = await registry.lock(actor);
          const grants = await readGrantsOfModel(modelIri);
          const existing = grants.find(({ grant }) => grant.user === userIri);
          if (existing === undefined) {
            return undefined;
          }
          if (existing.grant.role === 'owner' && !otherOwners(grants, userIri)) {
            throw new AccessError(
              'LastOwner',
              'The model keeps its last owner; give another user owner first',
            );
          }
          removed = true;
          return mergeChanges(lock, {
            deleteTripleIds: [...existing.tripleIds],
            insert: [],
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(
          error,
          `the grant of ${userIri} on ${modelIri}`,
          'the access to the model',
        );
      }
      // Set in the transaction, which the linter does not follow.
      const changed = removed as boolean;
      if (changed) {
        options.changes?.publish({ kind: 'access', model: modelIri, user: userIri });
      }
      return changed;
    },

    async tripleIdsOfModel(modelIri) {
      try {
        return (await readGrantsOfModel(modelIri)).flatMap(({ tripleIds }) => [...tripleIds]);
      } catch (error: unknown) {
        throw accessFailureOf(error, `the grants on ${modelIri}`);
      }
    },

    ownerGrantTriples(modelIri, userIri, at) {
      return grantTriples(
        newGrant({
          baseIri,
          id: newId(),
          model: modelIri,
          user: userIri,
          role: 'owner',
          grantedBy: userIri,
          at,
        }),
      );
    },

    async cleanupOrphans(actor) {
      let removed = 0;
      try {
        await registry.change(async () => {
          const lock = await registry.lock(actor);
          const [grants, models, users] = await Promise.all([
            readAllGrants(),
            modelIris(),
            liveUserIris(),
          ]);
          const orphans = grants.filter(
            ({ grant }) => !models.has(grant.model) || !users.has(grant.user),
          );
          removed = orphans.length;
          if (orphans.length === 0) {
            return undefined;
          }
          return mergeChanges(lock, {
            deleteTripleIds: orphans.flatMap(({ tripleIds }) => [...tripleIds]),
            insert: [],
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the orphan grants', 'the access to the models');
      }
      return removed;
    },

    async adoptOwnerless(ownerIri, actor) {
      let adopted = 0;
      try {
        await registry.change(async () => {
          const lock = await registry.lock(actor);
          const [grants, models] = await Promise.all([readAllGrants(), modelIris()]);
          const owned = new Set(
            grants.filter(({ grant }) => grant.role === 'owner').map(({ grant }) => grant.model),
          );
          const ownerless = [...models].filter((model) => !owned.has(model));
          adopted = ownerless.length;
          if (ownerless.length === 0) {
            return undefined;
          }
          const at = now().toISOString();
          // One grant per user and model: a reader or editor grant the owner holds on the model
          // already becomes the owner grant, under its own ID.
          const own = ownerless.map((model) => ({
            model,
            existing: grants.find(({ grant }) => grant.model === model && grant.user === ownerIri),
          }));
          return mergeChanges(lock, {
            deleteTripleIds: own.flatMap(({ existing }) => [...(existing?.tripleIds ?? [])]),
            insert: own.flatMap(({ model, existing }) =>
              grantTriples(
                newGrant({
                  baseIri,
                  id: existing?.grant.id ?? newId(),
                  model,
                  user: ownerIri,
                  role: 'owner',
                  grantedBy: actor,
                  at,
                }),
              ).map(toTripleInput),
            ),
          });
        });
      } catch (error: unknown) {
        throw accessFailureOf(error, 'the models without an owner', 'the access to the models');
      }
      return adopted;
    },
  };
}
