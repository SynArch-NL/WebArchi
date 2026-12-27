/**
 * The specializations of a model, Archi's profiles, as operations of the editor (ADR-0014): one is
 * created, changed, and deleted, with the concepts that have it.
 *
 * Archi sources (Archi's own code, MIT): `ProfilesManagerDialog` with its `AddListMemberCommand`
 * and `ChangeProfileCommand`, and `DeleteProfileCommand`.
 */

import {
  canHaveProfileImage,
  createObject,
  isValidProfileName,
  PROFILE_CONCEPT_TYPES,
  RDF_CLASSES,
  RDF_TERMS,
  type ModelObject,
} from '@webarchi/core';
import {
  objectsToTriples,
  refOf,
  resourceIri,
  tripleChange,
  triplesToObjects,
  type RdfTriple,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, SubjectGraph } from '../../../healthydata/client.ts';
import { valueOf } from '../../../healthydata/stored-triples.ts';
import { classOf } from '../../deletion.ts';
import { predicateOf } from '../../mapping.ts';
import { inModel, iriObject, ofClasses } from '../../model-queries.ts';
import { toTripleInput } from '../../model-store.ts';
import type {
  Conflict,
  CreateProfileOperation,
  DeleteProfileOperation,
  Operation,
  ProfileTarget,
  SetProfileOperation,
  TargetVersion,
} from '../../operations-contract.ts';
import { belongsTo, objectVersion, storedRdf } from '../../versions.ts';
import { assertModel, type Built, type EditorContext, type Snapshot } from '../context.ts';
import { describe, OperationError } from '../errors.ts';
import { ownedByContainer } from '../owned-resources.ts';
import { assertXmlText } from '../request-checks.ts';
import { checkImage } from '../stored-checks.ts';

/** The reference from a concept to its specialization (Profiles.profiles). */
const PROFILE_REFERENCE = predicateOf('Profiles.profiles');
const NAME = predicateOf('Nameable.name');
const CONCEPT_TYPE = predicateOf('Profile.conceptType');

/** The specializations of a model with their stored triples. */
async function profilesOfModel(client: HealthyDataClient, model: string): Promise<SubjectGraph[]> {
  return client.subjectGraphsMatching([inModel(model), ofClasses([RDF_CLASSES.Profile.iri])]);
}

/** What the rules of specializations need of a stored one. */
function profileOf(graph: SubjectGraph) {
  const value = (predicate: string) => valueOf(graph.triples, predicate);
  return {
    subject: graph.subject,
    name: value(NAME) ?? '',
    conceptType: value(CONCEPT_TYPE) ?? '',
    position: Number(value(RDF_TERMS.position) ?? -1),
  };
}

/** The concepts of the model that have a specialization, with their own triples. */
function conceptsWithProfile(
  client: HealthyDataClient,
  model: string,
  profile: string,
): Promise<SubjectGraph[]> {
  return client.subjectGraphsMatching([
    inModel(model),
    { predicate: PROFILE_REFERENCE, objects: [iriObject(profile)] },
  ]);
}

/**
 * Concepts written again with a change, as the partial mapping writes them: their own triples
 * and what they own (properties, features), each checked against the version expected of it.
 */
async function rewriteConcepts(
  context: EditorContext,
  model: string,
  modelId: string,
  graphs: readonly SubjectGraph[],
  change: (concept: ModelObject) => ModelObject,
  expected: ReadonlyMap<string, string> = new Map(),
): Promise<{
  readonly deleteIds: string[];
  readonly insert: RdfTriple[];
  readonly versions: TargetVersion[];
}> {
  const subjects = graphs.map((graph) => graph.subject);
  const ownedBy = ownedByContainer(model, await context.queries.ownedBy(subjects));
  const deleteIds: string[] = [];
  const insert: RdfTriple[] = [];
  const versions: TargetVersion[] = [];
  const conflicts: Conflict[] = [];
  for (const graph of graphs) {
    const id = refOf(model, graph.subject)?.id ?? '';
    const mine = (ownedBy.get(graph.subject) ?? []).flatMap((each) => each.triples);
    const stored = storedRdf([...graph.triples, ...mine]).filter(({ triple }) =>
      belongsTo(graph.subject, triple.subject),
    );
    const version = objectVersion(
      graph.subject,
      stored.map(({ triple }) => triple),
    );
    const wanted = expected.get(id);
    if (wanted !== undefined && wanted !== version) {
      conflicts.push({ target: { kind: 'concept', id }, expected: wanted, version });
      continue;
    }
    const object = triplesToObjects(
      stored.map(({ triple }) => triple),
      model,
      [graph.subject],
    ).get(graph.subject);
    if (object === undefined) {
      throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
    }
    const container = valueOf(graph.triples, RDF_TERMS.container);
    const position = valueOf(graph.triples, RDF_TERMS.position);
    const next = objectsToTriples(
      [
        {
          object: change(object),
          ...(container === undefined ? {} : { container }),
          ...(position === undefined ? {} : { position: Number(position) }),
        },
      ],
      { baseIri: context.baseIri, modelId },
    );
    const set = tripleChange(stored, next);
    deleteIds.push(...set.deleteIds);
    insert.push(...set.insert);
    // A concept whose version the operation does not expect, as those of a deleted
    // specialization, is answered with the version it had (issue #365).
    versions.push({
      target: { kind: 'concept', id },
      version: objectVersion(graph.subject, next),
      ...(wanted === undefined ? { previous: version } : {}),
    });
  }
  if (conflicts.length > 0) {
    throw new OperationError('ConflictingChange', 'A concept has changed since it was read', {
      conflicts,
    });
  }
  return { deleteIds, insert, versions };
}

/** The specialization that a profile operation addresses, checked against its version. */
async function profileSnapshot(
  context: EditorContext,
  model: string,
  modelId: string,
  target: ProfileTarget,
  expected: string,
): Promise<{ readonly stored: Snapshot; readonly object: Readonly<Record<string, unknown>> }> {
  const stored = await context.snapshot(model, modelId, target);
  if (stored.version !== expected) {
    throw new OperationError(
      'ConflictingChange',
      `${describe(target)} has changed since it was read`,
      { conflicts: [{ target, expected, version: stored.version }] },
    );
  }
  const object = triplesToObjects(
    stored.stored.map(({ triple }) => triple),
    model,
    [stored.subject],
  ).get(stored.subject);
  if (object === undefined) {
    throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
  }
  return { stored, object: { ...object } };
}

function checkConceptType(conceptType: string): void {
  if (!PROFILE_CONCEPT_TYPES.includes(conceptType)) {
    throw new OperationError(
      'UnknownType',
      `${conceptType} is no element or relationship type that a specialization can restrict to`,
    );
  }
}

function checkProfileImage(conceptType: string): void {
  if (!canHaveProfileImage(conceptType)) {
    throw new OperationError(
      'NotApplicable',
      `A specialization of ${conceptType} has no image: only those of elements other than a Junction have one`,
    );
  }
}

function invalidName(conceptType: string): OperationError {
  return new OperationError(
    'InvalidName',
    `A specialization of ${conceptType} needs a name that is not blank and that no other one has`,
  );
}

/**
 * Creates a specialization (Archi: ProfilesManagerDialog, AddListMemberCommand) at the end of
 * the model's list or at its stored place, and gives it to concepts, as the inverse of a
 * delete does.
 */
async function buildCreateProfile(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: CreateProfileOperation,
  at: string,
): Promise<Built> {
  const { client, queries, lastChange } = context;
  const modelOwn = await client.triplesOfSubject(model);
  assertModel(modelOwn, modelId);
  // A restore puts back what was stored, which an imported model may hold although a new
  // specialization could not be (a blank or shared name, no concept type).
  const restore = operation.restore === true;
  if (!restore) {
    checkConceptType(operation.conceptType);
  }
  assertXmlText(operation.name, 'name');
  assertXmlText(operation.conceptType, 'concept type');
  for (const feature of operation.features ?? []) {
    assertXmlText(feature.name, 'feature name');
    assertXmlText(feature.value, 'feature value');
  }
  // Also of a restore, which asks no image that the model holds (issue #386).
  if (operation.imagePath !== undefined) {
    assertXmlText(operation.imagePath, 'image path');
  }
  const conceptIds = (operation.concepts ?? []).map((concept) => concept.id);
  const [taken, profiles, concepts] = await Promise.all([
    queries.byIds(model, [operation.id]),
    profilesOfModel(client, model),
    queries.byIds(model, conceptIds),
  ]);
  if (taken.size > 0) {
    throw new OperationError('ObjectExists', `The model has an object ${operation.id} already`);
  }
  const others = profiles.map(profileOf);
  if (!restore && !isValidProfileName(others, operation.name, operation.conceptType)) {
    throw invalidName(operation.conceptType);
  }
  // An image that the model does not hold, as an imported model may name (issue #386).
  if (operation.imagePath !== undefined && !restore) {
    checkProfileImage(operation.conceptType);
    await checkImage(client, model, operation.imagePath);
  }
  if (
    operation.position !== undefined &&
    others.some((profile) => profile.position === operation.position)
  ) {
    throw new OperationError(
      'InvalidIndex',
      `Another specialization has the place ${String(operation.position)}`,
    );
  }
  const position =
    operation.position ?? Math.max(-1, ...others.map((profile) => profile.position)) + 1;
  const profile = {
    ...createObject('Profile', {
      id: operation.id,
      name: operation.name,
      ...(operation.conceptType === '' ? {} : { conceptType: operation.conceptType }),
      specialization: operation.specialization ?? true,
      features: (operation.features ?? []).map((feature) =>
        createObject('Feature', { name: feature.name, value: feature.value }),
      ),
    }),
    ...(operation.imagePath === undefined ? {} : { imagePath: operation.imagePath }),
  } as ModelObject;
  const triples = objectsToTriples([{ object: profile, container: model, position }], {
    baseIri: context.baseIri,
    modelId,
  });
  const subject = resourceIri(model, 'profile', operation.id);
  // The concepts that take it back, each of its concept type.
  const graphs = conceptIds.map((id) => {
    const graph = concepts.get(id);
    if (graph === undefined) {
      throw new OperationError('ObjectNotFound', `The model has no concept ${id}`);
    }
    const [className] = classOf(graph.triples) ?? [];
    if (!restore && className !== operation.conceptType) {
      throw new OperationError(
        'NotApplicable',
        `The concept ${id} is a ${className ?? 'resource'}, not a ${operation.conceptType}`,
      );
    }
    return graph;
  });
  // Each concept takes it beside the specializations it has. A concept's specializations are
  // stored without an order (ADR-0007, `mdl:profile`); Archi gives a concept one.
  const given = await rewriteConcepts(
    context,
    model,
    modelId,
    graphs,
    (concept) => {
      const profiles = (concept as { readonly profiles?: readonly string[] }).profiles ?? [];
      return profiles.includes(operation.id)
        ? concept
        : ({ ...concept, profiles: [...profiles, operation.id] } as ModelObject);
    },
    new Map((operation.concepts ?? []).map((concept) => [concept.id, concept.expected])),
  );
  const version = objectVersion(subject, triples);
  const last = lastChange(model, modelOwn, { by: context.actor(), at, operation: operation.type });
  const target: ProfileTarget = { kind: 'profile', id: operation.id };
  return {
    change: {
      deleteTripleIds: [...given.deleteIds, ...last.deleteIds],
      insert: [...triples, ...given.insert, ...last.insert].map(toTripleInput),
    },
    versions: [{ target, version }, ...given.versions],
    inverse: { type: 'deleteProfile', target, expected: version },
  };
}

/**
 * Changes the name, concept type, or image of a specialization (Archi: ProfilesManagerDialog,
 * ChangeProfileCommand, which swaps the changed copy in; its ID and its concepts stay).
 */
async function buildSetProfile(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: SetProfileOperation,
  at: string,
): Promise<Built> {
  const { client, lastChange } = context;
  const { target } = operation;
  const { stored, object } = await profileSnapshot(
    context,
    model,
    modelId,
    target,
    operation.expected,
  );
  const text = (name: string) => {
    const value = object[name];
    return typeof value === 'string' ? value : '';
  };
  const current = {
    name: text('name'),
    conceptType: text('conceptType'),
    imagePath: text('imagePath') === '' ? undefined : text('imagePath'),
  };
  const next = {
    name: operation.name ?? current.name,
    conceptType: operation.conceptType ?? current.conceptType,
    imagePath:
      operation.imagePath === undefined ? current.imagePath : (operation.imagePath ?? undefined),
  };
  // A restore puts back what was stored, as the inverse of a change does (see createProfile).
  const restore = operation.restore === true;
  if (operation.name !== undefined) {
    assertXmlText(operation.name, 'name');
  }
  // Also of a restore, which asks no image that the model holds (issue #386).
  if (typeof operation.imagePath === 'string') {
    assertXmlText(operation.imagePath, 'image path');
  }
  if (next.conceptType !== current.conceptType) {
    if (!restore) {
      checkConceptType(next.conceptType);
    }
    assertXmlText(next.conceptType, 'concept type');
    const users = await conceptsWithProfile(client, model, stored.subject);
    if (users.length > 0) {
      throw new OperationError(
        'ProfileInUse',
        `${String(users.length)} concepts have ${describe(target)}, so its concept type stays`,
      );
    }
  }
  if (!restore && (next.name !== current.name || next.conceptType !== current.conceptType)) {
    const others = (await profilesOfModel(client, model))
      .map(profileOf)
      .filter((profile) => profile.subject !== stored.subject);
    if (!isValidProfileName(others, next.name, next.conceptType)) {
      throw invalidName(next.conceptType);
    }
  }
  // An image that the model does not hold, as an imported model may name (issue #386).
  if (next.imagePath !== undefined && !restore) {
    checkProfileImage(next.conceptType);
    if (next.imagePath !== current.imagePath) {
      await checkImage(client, model, next.imagePath);
    }
  }
  const changed: { name: string; conceptType?: string; imagePath?: string } = {
    ...object,
    name: next.name,
  };
  // A specialization without a concept type stays without one, rather than taking ''.
  if (next.conceptType === '') {
    delete changed.conceptType;
  } else {
    changed.conceptType = next.conceptType;
  }
  if (next.imagePath === undefined) {
    delete changed.imagePath;
  } else {
    changed.imagePath = next.imagePath;
  }
  const position = valueOf(stored.own, RDF_TERMS.position);
  const triples = objectsToTriples(
    [
      {
        object: changed as ModelObject,
        container: model,
        ...(position === undefined ? {} : { position: Number(position) }),
      },
    ],
    { baseIri: context.baseIri, modelId },
  );
  const version = objectVersion(stored.subject, triples);
  const set = tripleChange(stored.stored, triples);
  const inverse: Operation = {
    type: 'setProfile',
    target,
    ...(operation.name === undefined ? {} : { name: current.name }),
    ...(operation.conceptType === undefined ? {} : { conceptType: current.conceptType }),
    ...(operation.imagePath === undefined ? {} : { imagePath: current.imagePath ?? null }),
    expected: version,
    restore: true,
  };
  const versions = [{ target, version }];
  if (set.deleteIds.length === 0 && set.insert.length === 0) {
    return { change: undefined, versions, inverse };
  }
  const last = lastChange(model, stored.modelOwn, {
    by: context.actor(),
    at,
    operation: operation.type,
  });
  return {
    change: {
      deleteTripleIds: [...set.deleteIds, ...last.deleteIds],
      insert: [...set.insert, ...last.insert].map(toTripleInput),
    },
    versions,
    inverse,
  };
}

/**
 * Deletes a specialization (Archi: DeleteProfileCommand): the concepts that have it lose it
 * first. The inverse creates it again at its place and gives it back to them.
 */
async function buildDeleteProfile(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: DeleteProfileOperation,
  at: string,
): Promise<Built> {
  const { client, lastChange } = context;
  const { target } = operation;
  const { stored, object } = await profileSnapshot(
    context,
    model,
    modelId,
    target,
    operation.expected,
  );
  const users = await conceptsWithProfile(client, model, stored.subject);
  const taken = await rewriteConcepts(context, model, modelId, users, (concept) => {
    const profiles = (concept as { readonly profiles?: readonly string[] }).profiles ?? [];
    return { ...concept, profiles: profiles.filter((id) => id !== target.id) } as ModelObject;
  });
  const text = (name: string) => {
    const value = object[name];
    return typeof value === 'string' ? value : '';
  };
  const features = Array.isArray(object.features)
    ? (object.features as readonly Record<string, unknown>[]).map((feature) => ({
        name: typeof feature.name === 'string' ? feature.name : '',
        value: typeof feature.value === 'string' ? feature.value : '',
      }))
    : [];
  const position = valueOf(stored.own, RDF_TERMS.position);
  const last = lastChange(model, stored.modelOwn, {
    by: context.actor(),
    at,
    operation: operation.type,
  });
  return {
    change: {
      deleteTripleIds: [
        ...stored.stored.map(({ id }) => id),
        ...taken.deleteIds,
        ...last.deleteIds,
      ],
      insert: [...taken.insert, ...last.insert].map(toTripleInput),
    },
    versions: taken.versions,
    inverse: {
      type: 'createProfile',
      id: target.id,
      name: text('name'),
      conceptType: text('conceptType'),
      ...(text('imagePath') === '' ? {} : { imagePath: text('imagePath') }),
      ...(object.specialization === false ? { specialization: false } : {}),
      ...(features.length === 0 ? {} : { features }),
      position: Number(position ?? 0),
      restore: true,
      ...(taken.versions.length === 0
        ? {}
        : {
            concepts: taken.versions.map(({ target: concept, version }) => ({
              id: concept.kind === 'model' ? '' : concept.id,
              expected: version,
            })),
          }),
    },
  };
}

export function profileEdits(context: EditorContext) {
  /** Creates, changes, or deletes a specialization of the model. */
  function buildProfile(
    model: string,
    modelId: string,
    operation: CreateProfileOperation | SetProfileOperation | DeleteProfileOperation,
    at: string,
  ): Promise<Built> {
    switch (operation.type) {
      case 'createProfile':
        return buildCreateProfile(context, model, modelId, operation, at);
      case 'setProfile':
        return buildSetProfile(context, model, modelId, operation, at);
      case 'deleteProfile':
        return buildDeleteProfile(context, model, modelId, operation, at);
    }
  }

  return { buildProfile };
}
