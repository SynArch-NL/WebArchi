/**
 * What the parts of the editor share (ADR-0014, issue #315): the object that each part takes, with
 * the storage that it reads, what an operation reads of its target, and the last change that it
 * writes; and what a part answers.
 *
 * A part imports no other module that builds operations: not another part, not the editor
 * (`operations.ts`, which gives each operation to its part), and not `model-import.ts` or
 * `change-id.ts` (`.dependency-cruiser.cjs`). None needs one yet. A part that will, as a generated
 * view needs the restore, is handed it by the editor beside this context (ADR-0014, "The editor in
 * parts").
 */

import { RDF_TERMS, type RdfClassMapping, type RelationshipsMatrix } from '@webarchi/core';
import {
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  literal,
  metadataIri,
  resourceIri,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple, TripleChange } from '../../healthydata/client.ts';
import type { DeleteImpact } from '../deletion.ts';
import { ARCHI_ID, CLASS_BY_IRI } from '../mapping.ts';
import { modelQueries, type ModelQueries } from '../model-queries.ts';
import type { Operation, OperationResult, VersionedTarget } from '../operations-contract.ts';
import type { LastChange } from '../read-contract.ts';
import { belongsTo, objectVersion, storedRdf } from '../versions.ts';
import { describe, metamodelUnavailable, OperationError } from './errors.ts';

/** What an operation reads of its target. */
export interface Snapshot {
  readonly subject: string;
  /** The triples of the mapping of the target and what it owns, with their IDs. */
  readonly stored: readonly StoredRdfTriple[];
  /** The raw triples of the target's own resource. */
  readonly own: readonly StoredTriple[];
  /** The raw triples of the model resource, for its last change. */
  readonly modelOwn: readonly StoredTriple[];
  readonly version: string;
}

/** What an operation changes, and what it answers. */
export interface Built {
  /** The change to write; none when the operation changes nothing. */
  readonly change: TripleChange | undefined;
  readonly versions: OperationResult['versions'];
  readonly inverse: Operation;
  /** What a delete takes along. */
  readonly impact?: DeleteImpact;
  /** The other views whose connections a reconnect moves or deletes. */
  readonly affectedViews?: readonly string[];
  /** The top-level objects that a paste added. */
  readonly pasted?: readonly string[];
  /** The path of the image that addImage added or found. */
  readonly image?: string;
  /** importModel: Archi's status log. */
  readonly importLog?: OperationResult['importLog'];
  /**
   * The stored objects that the change moves to another container, each with its container
   * before: what they contain moves along, which the check of the depth reads (issue #360).
   */
  readonly moved?: ReadonlyMap<string, string>;
  /** Whether the builds of the steps of the operation have checked the depth of their changes. */
  readonly nestingChecked?: boolean;
  /** The reads of the build, each subject once, which the check of the depth shares. */
  readonly reads?: (subject: string) => Promise<readonly StoredTriple[]>;
}

/** What the editor gives every part of itself. */
export interface EditorContext {
  /** Trilibre, or the overlay of a compound, which holds what the operations before left. */
  readonly client: HealthyDataClient;
  /** The queries over that client. */
  readonly queries: ModelQueries;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** The actor of the request that runs, read at every use, as a client may serve many users. */
  readonly actor: () => string;
  /** The target with what it owns, of a model that is stored. */
  readonly snapshot: (model: string, modelId: string, target: VersionedTarget) => Promise<Snapshot>;
  /** The new last change of the model, replacing the stored one. */
  readonly lastChange: typeof lastChange;
  /** The relationship rules installed in OneDB (ADR-0003). */
  readonly rules: () => Promise<RelationshipsMatrix>;
  /** The IDs of the viewpoints installed in OneDB (ADR-0006). */
  readonly viewpoints: () => Promise<readonly string[]>;
}

const LAST_CHANGE = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
] as const;

/** The IRI of a target. */
export function subjectOf(model: string, target: VersionedTarget): string {
  return target.kind === 'model' ? model : resourceIri(model, target.kind, target.id);
}

function classesOf(triples: readonly StoredTriple[]): RdfClassMapping[] {
  return triples.flatMap((triple) => {
    const mapping =
      triple.predicate === RDF_TERMS.type ? CLASS_BY_IRI.get(triple.object)?.[1] : undefined;
    return mapping === undefined ? [] : [mapping];
  });
}

/** Whether a resource's own triples are those of a stored model. */
export function isModel(own: readonly StoredTriple[]): boolean {
  return classesOf(own).some((mapping) => mapping.iriKind === 'model');
}

/** Refuses an operation on a model that is not stored, by the triples at the model's IRI. */
export function assertModel(own: readonly StoredTriple[], modelId: string): void {
  if (!isModel(own)) {
    throw new OperationError('ModelNotFound', `No model ${modelId} is stored`);
  }
}

/** The new last change of the model, replacing the stored one. */
function lastChange(
  model: string,
  modelOwn: readonly StoredTriple[],
  change: LastChange,
): { readonly deleteIds: string[]; readonly insert: RdfTriple[] } {
  const stored = modelOwn.filter((triple) =>
    (LAST_CHANGE as readonly string[]).includes(triple.predicate),
  );
  // Every write replaces triples of the model that it read, so that a write built on an
  // earlier read meets a missing triple and is built again (ADR-0014). A model without a last
  // change yet, just imported or installed, offers none: the write then replaces its Archi
  // ID, unchanged. Not its class: every resource of the model refers to the model with
  // `sh:class mdl:Model` (shape:ModelResource-model), so a new class triple makes HealthyData
  // validate the whole model again, about 3 s for Archisurance at each dry run and commit
  // (iteration 10, workset 6). Only a model without an Archi ID replaces its class.
  const archiId = modelOwn.find((triple) => triple.predicate === ARCHI_ID);
  const classTriple = modelOwn.find(
    (triple) => triple.predicate === RDF_TERMS.type && triple.object === RDF_TERMS.modelClass,
  );
  const lock = stored.length > 0 ? undefined : (archiId ?? classTriple);
  return {
    deleteIds: [...stored, ...(lock === undefined ? [] : [lock])].map((triple) => triple.id),
    insert: [
      ...(lock === undefined
        ? []
        : lock === archiId
          ? [{ subject: model, predicate: ARCHI_ID, object: literal(lock.object, XSD_STRING) }]
          : [{ subject: model, predicate: RDF_TERMS.type, object: iri(RDF_TERMS.modelClass) }]),
      { subject: model, predicate: RDF_TERMS.lastChangedBy, object: iri(change.by) },
      {
        subject: model,
        predicate: RDF_TERMS.lastChangedAt,
        object: literal(change.at, XSD_DATE_TIME),
      },
      {
        subject: model,
        predicate: RDF_TERMS.lastOperation,
        object: literal(change.operation, XSD_STRING),
      },
    ],
  };
}

/**
 * The context of the parts over a client: Trilibre, or the overlay of a compound. `rules` and
 * `viewpoints` load what is installed from the metamodel; an edit that needs what they cannot load
 * fails with the editor's error.
 */
export function editorContext(
  client: HealthyDataClient,
  options: Pick<EditorContext, 'baseIri' | 'actor' | 'rules' | 'viewpoints'>,
): EditorContext {
  const queries = modelQueries(client);

  async function snapshot(
    model: string,
    modelId: string,
    target: VersionedTarget,
  ): Promise<Snapshot> {
    const subject = subjectOf(model, target);
    const [own, owned, modelTriples] = await Promise.all([
      client.triplesOfSubject(subject),
      queries.ownedBy([subject, metadataIri(subject)]),
      target.kind === 'model' ? Promise.resolve(undefined) : client.triplesOfSubject(model),
    ]);
    const modelOwn = modelTriples ?? own;
    assertModel(modelOwn, modelId);
    if (!classesOf(own).some((mapping) => mapping.iriKind === target.kind)) {
      throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
    }
    const stored = storedRdf([...own, ...owned.flatMap((graph) => graph.triples)]).filter(
      ({ triple }) => belongsTo(subject, triple.subject),
    );
    return {
      subject,
      stored,
      own,
      modelOwn,
      version: objectVersion(
        subject,
        stored.map(({ triple }) => triple),
      ),
    };
  }

  /** The IDs of the viewpoints installed in OneDB. */
  async function viewpoints(): Promise<readonly string[]> {
    try {
      return await options.viewpoints();
    } catch (error) {
      throw metamodelUnavailable(error);
    }
  }

  /** The relationship rules installed in OneDB. */
  async function rules(): Promise<RelationshipsMatrix> {
    try {
      return await options.rules();
    } catch (error) {
      throw metamodelUnavailable(error);
    }
  }

  const { baseIri, actor } = options;
  return { client, queries, baseIri, actor, snapshot, lastChange, rules, viewpoints };
}
