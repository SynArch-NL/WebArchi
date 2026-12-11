/**
 * The repair of a stored object whose ID no new object may have (issue #372): the operation
 * `changeId` gives it a new ID in place (ADR-0007, "Which IDs an object may have"; ADR-0014). A
 * model imported or edited before the rule of issue #326 can hold an object with white space in
 * its ID, `.`, `..`, or more than 200 characters: its export cannot be imported again, and an
 * object with a long ID is named by no route.
 *
 * The ID is in the IRI of the object and of every object without an ID that it owns, and every
 * reference to it is a triple with that IRI, so the change renames those IRIs and the literal of
 * the ID in the stored triples (`idChangeOf` of `model-rdf`), and leaves every other triple as it
 * is: the positions of the model, and what refers to other objects. It reads the model's triples
 * whole, as an import into a model does, since a reference to the object can be anywhere in it.
 * Nothing else of the model changes, so Archi's model checker and the depth of the objects are not
 * asked again: the new ID is asked the rule of an ID before anything is read, as the build of every
 * operation asks it again on the `mdl:archiId` that it adds, and that no object has it. An inverse,
 * which says that it restores, gives the object back the ID that it had, whatever that was, also
 * one with white space that a file cannot hold (U+000B, U+000C).
 */

import {
  ARCHI_ID_PROBLEM_TEXT,
  MAX_ARCHI_ID_LENGTH,
  RDF_FEATURES,
  RDF_TERMS,
  archiIdProblem,
  shownArchiId,
} from '@webarchi/core';
import { idChangeOf, tripleChange, type RdfTriple } from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple, TripleChange } from '../healthydata/client.ts';
import { changedObjects } from './model-replacement.ts';
import { toTripleInput } from './model-store.ts';
import type {
  ChangeIdOperation,
  Conflict,
  Operation,
  OperationResult,
} from './operations-contract.ts';
import type { LastChange } from './read-contract.ts';
import { objectVersion, storedRdf } from './versions.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

/** The predicate of the Archi ID. */
const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

export type IdChangeErrorCode =
  | 'ModelNotFound'
  | 'ObjectNotFound'
  | 'ObjectExists'
  | 'NotApplicable'
  | 'InvalidObject'
  | 'InvalidText'
  | 'ConflictingChange';

/** What the operation needs of the editor: its reads, the last change, and its errors. */
export interface IdChangeDeps {
  readonly client: HealthyDataClient;
  /** The actor of the request that runs, asked when the change is built (ADR-0016). */
  readonly actor: () => string;
  read<T>(task: () => Promise<T>): Promise<T>;
  /** Whether the model's own triples are those of a stored model. */
  isModel(own: readonly StoredTriple[]): boolean;
  lastChange(
    model: string,
    modelOwn: readonly StoredTriple[],
    change: LastChange,
  ): { readonly deleteIds: string[]; readonly insert: RdfTriple[] };
  /** Makes the editor's error with a code, a message, and the conflicts of a changed version. */
  error(code: IdChangeErrorCode, message: string, conflicts?: readonly Conflict[]): Error;
}

export interface IdChangeBuilt {
  readonly change: TripleChange | undefined;
  readonly versions: OperationResult['versions'];
  readonly inverse: Operation;
  /** The objects stay where they are, so the depth of none changes (issue #360). */
  readonly nestingChecked: true;
}

/** Whether an ID has more characters (code points) than a target of the contract takes. */
function isBeyondTargets(id: string): boolean {
  return id.length > MAX_ARCHI_ID_LENGTH && Array.from(id).length > MAX_ARCHI_ID_LENGTH;
}

/**
 * The white space that no .archimate file can hold (U+000B and U+000C): an ID stored before the rule
 * of issue #326 can have it, so the inverse of its repair gives it back (issue #372).
 */
const NON_XML_WHITE_SPACE = /[\v\f]/g;

export function idChanges(deps: IdChangeDeps) {
  /** Refuses what the request asks before anything is read. */
  function assertAsked(operation: ChangeIdOperation): void {
    const { target, id } = operation;
    const restores = operation.restore === true;
    const character = firstNonXmlCharacter(restores ? id.replace(NON_XML_WHITE_SPACE, '') : id);
    if (character !== undefined) {
      throw deps.error(
        'InvalidText',
        `The ID holds the character ${character}, which an .archimate file cannot hold`,
      );
    }
    // The rule of a new ID, which the build of every operation asks of the `mdl:archiId` that it
    // adds, asked here too, so that an ID that it refuses is refused before the model is read.
    const problem = restores ? undefined : archiIdProblem(id);
    if (problem !== undefined) {
      throw deps.error(
        'InvalidObject',
        `The ID '${shownArchiId(id)}' ${ARCHI_ID_PROBLEM_TEXT[problem]}`,
      );
    }
    // Only an object that needs it gets a new ID: what refers to an ID from outside the model,
    // such as another copy of it that an import updates, would find the object no more.
    if (!restores && archiIdProblem(target.id) === undefined) {
      throw deps.error(
        'NotApplicable',
        `The ${target.kind} ${shownArchiId(target.id)} has an ID that an object may have; only an ` +
          'ID that no new object may have is changed',
      );
    }
  }

  async function buildChangeId(
    model: string,
    modelId: string,
    operation: ChangeIdOperation,
    at: string,
  ): Promise<IdChangeBuilt> {
    assertAsked(operation);
    const { target, id: to } = operation;
    const [modelOwn, graphs] = await Promise.all([
      deps.read(() => deps.client.triplesOfSubject(model)),
      deps.read(() => deps.client.subjectGraphsWith(RDF_TERMS.model, model)),
    ]);
    if (!deps.isModel(modelOwn)) {
      throw deps.error('ModelNotFound', `No model ${modelId} is stored`);
    }
    const stored = storedRdf([...modelOwn, ...graphs.flatMap((graph) => graph.triples)]);
    const triples = stored.map(({ triple }) => triple);
    const change = idChangeOf(model, { kind: target.kind, from: target.id, to });
    if (
      !triples.some(({ subject, predicate }) => subject === change.from && predicate === ARCHI_ID)
    ) {
      throw deps.error('ObjectNotFound', `No ${target.kind} ${shownArchiId(target.id)} exists`);
    }
    // An ID is unique in its model, the model's own Archi ID included, whatever the kind.
    if (triples.some(({ predicate, object }) => predicate === ARCHI_ID && object.value === to)) {
      throw deps.error('ObjectExists', `An object with the ID ${shownArchiId(to)} exists`);
    }
    const version = objectVersion(change.from, triples);
    if (version !== operation.expected) {
      throw deps.error('ConflictingChange', 'The object has changed since it was read', [
        { target, expected: operation.expected, version },
      ]);
    }
    const next = triples.map(change.triple);
    const difference = tripleChange(stored, next);
    const last = deps.lastChange(model, modelOwn, {
      by: deps.actor(),
      at,
      operation: operation.type,
    });
    const renamed = { kind: target.kind, id: to };
    const after = objectVersion(change.to, next);
    return {
      change: {
        deleteTripleIds: [...difference.deleteIds, ...last.deleteIds],
        insert: [...difference.insert, ...last.insert].map(toTripleInput),
      },
      // The objects that refer to it, with the versions they had; the object under its new ID is
      // a new target to the client, as a created object is. An object with an ID longer than a
      // target of the contract takes is named by no other route or operation, so it is left out:
      // the inverse carries the version that a changeId of it expects.
      versions: [
        ...changedObjects(model, stored, next, difference),
        { target: renamed, version: after },
      ].filter(({ target: each }) => each.kind === 'model' || !isBeyondTargets(each.id)),
      inverse: {
        type: 'changeId',
        target: renamed,
        id: target.id,
        expected: after,
        restore: true,
      },
      nestingChecked: true,
    };
  }

  return { buildChangeId };
}
