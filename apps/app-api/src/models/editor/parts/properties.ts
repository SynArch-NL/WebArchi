/**
 * The user properties, as operations of the editor (ADR-0014): those of one object, where a
 * property is named by its place in the list, as keys may repeat, and those of several objects,
 * whose keys change across the model.
 *
 * Archi sources (Archi's own code, MIT): `UserPropertiesSection`, and for the keys
 * `UserPropertiesManagerDialog` with its `RenamePropertyKeyCommand` and `DeletePropertyKeyCommand`.
 */

import {
  changesPropertyKeys,
  isSubtypeOf,
  RDF_CLASSES,
  RDF_TERMS,
  withChangedKeys,
  type ModelObject,
} from '@webarchi/core';
import {
  isPropertyOf,
  metadataIri,
  objectsToTriples,
  propertyIri,
  refOf,
  tripleChange,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';

import type { StoredTriple } from '../../../healthydata/client.ts';
import { valueOf } from '../../../healthydata/stored-triples.ts';
import { classOf } from '../../deletion.ts';
import { predicateOf } from '../../mapping.ts';
import { inModel, ofClasses, textObject } from '../../model-queries.ts';
import { toTripleInput } from '../../model-store.ts';
import type {
  ChangePropertyKeysOperation,
  Operation,
  SetPropertyListsOperation,
  Target,
  TargetVersion,
} from '../../operations-contract.ts';
import { belongsTo, objectVersion, storedRdf } from '../../versions.ts';
import { assertModel, subjectOf, type Built, type EditorContext } from '../context.ts';
import { describe, OperationError } from '../errors.ts';
import { buildObjectEdit, type EditedObject, type ObjectChange } from '../object-edit.ts';
import { ownedByContainer } from '../owned-resources.ts';
import { assertXmlText } from '../request-checks.ts';

/** The operations on the property list of an object (Archi: UserPropertiesSection). */
type PropertyOperation = Extract<
  Operation,
  {
    readonly type:
      | 'addProperty'
      | 'setProperty'
      | 'removeProperty'
      | 'moveProperty'
      | 'sortProperties'
      | 'setProperties';
  }
>;

const PROPERTY_KEY = predicateOf('Property.key');
const PROPERTY_VALUE = predicateOf('Property.value');

/** The order of keys when properties are sorted, as Archi's Collator sorts them. */
const KEY_ORDER = new Intl.Collator('en');

interface PropertyItem {
  readonly key: string;
  readonly value: string;
}

/** The properties of an object as key and value. */
function propertiesOf(object: ModelObject): PropertyItem[] {
  const { properties } = object as { readonly properties?: unknown };
  return Array.isArray(properties)
    ? (properties as readonly Record<string, unknown>[]).map((item) => ({
        key: typeof item.key === 'string' ? item.key : '',
        value: typeof item.value === 'string' ? item.value : '',
      }))
    : [];
}

/** The object with the given properties. */
function withProperties(object: ModelObject, items: readonly PropertyItem[]): ModelObject {
  return {
    ...object,
    properties: items.map(({ key, value }) => ({ eClass: 'Property', key, value })),
  } as ModelObject;
}

function assertIndex(index: number, size: number, what: string): void {
  if (index >= size) {
    throw new OperationError(
      'InvalidIndex',
      `The ${what} ${String(index)} lies beyond the list of ${String(size)} properties`,
    );
  }
}

/** The object with its list of properties changed, with the inverse that sets it back. */
function changeProperties(edited: EditedObject, operation: PropertyOperation): ObjectChange {
  const { object, requireInterface } = edited;
  requireInterface('Properties', 'properties');
  switch (operation.type) {
    case 'addProperty': {
      assertXmlText(operation.key, 'key');
      assertXmlText(operation.value, 'value');
      const items = propertiesOf(object);
      const index = operation.index ?? items.length;
      assertIndex(index, items.length + 1, 'index');
      items.splice(index, 0, { key: operation.key, value: operation.value });
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'removeProperty',
          target: operation.target,
          index,
          expected: version,
        }),
      };
    }
    case 'setProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.index, items.length, 'index');
      const previous = items[operation.index] ?? { key: '', value: '' };
      const key = operation.key ?? previous.key;
      const value = operation.value ?? previous.value;
      assertXmlText(key, 'key');
      assertXmlText(value, 'value');
      items[operation.index] = { key, value };
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'setProperty',
          target: operation.target,
          index: operation.index,
          key: previous.key,
          value: previous.value,
          expected: version,
        }),
      };
    }
    case 'removeProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.index, items.length, 'index');
      const [removed] = items.splice(operation.index, 1);
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'addProperty',
          target: operation.target,
          index: operation.index,
          key: removed?.key ?? '',
          value: removed?.value ?? '',
          expected: version,
        }),
      };
    }
    case 'moveProperty': {
      const items = propertiesOf(object);
      assertIndex(operation.from, items.length, 'place');
      assertIndex(operation.to, items.length, 'place');
      const [moved] = items.splice(operation.from, 1);
      if (moved !== undefined) {
        items.splice(operation.to, 0, moved);
      }
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'moveProperty',
          target: operation.target,
          from: operation.to,
          to: operation.from,
          expected: version,
        }),
      };
    }
    case 'sortProperties':
    case 'setProperties': {
      const previous = propertiesOf(object);
      const items =
        operation.type === 'sortProperties'
          ? [...previous].sort((a, b) => KEY_ORDER.compare(a.key, b.key))
          : operation.properties.map(({ key, value }) => ({ key, value }));
      for (const { key, value } of items) {
        assertXmlText(key, 'key');
        assertXmlText(value, 'value');
      }
      return {
        changed: withProperties(object, items),
        inverse: (version) => ({
          type: 'setProperties',
          target: operation.target,
          properties: previous,
          expected: version,
        }),
      };
    }
  }
}

/** The target of an object with properties, by its IRI. */
function ownerTarget(subject: string, ref: ReturnType<typeof refOf>): Target {
  if (ref === undefined || ref.kind === 'profile') {
    throw new OperationError('NotApplicable', `${subject} has no properties of its own`);
  }
  return { kind: ref.kind, id: ref.id };
}

/** An object with user properties, read for a change of its list. */
interface PropertyOwner {
  readonly subject: string;
  readonly target: Target;
  readonly className: string;
  /** Its stored triples and those of what it owns, with their IDs. */
  readonly stored: readonly StoredRdfTriple[];
  /** Its properties in their order, with the subjects that hold them. */
  readonly properties: readonly PropertyItem[];
  readonly version: string;
}

/**
 * Objects with properties, read in a few searches: their own triples, and what they own
 * (properties, features, bendpoints, and for the model its metadata).
 */
async function propertyOwners(
  context: EditorContext,
  model: string,
  modelId: string,
  subjects: readonly string[],
): Promise<Map<string, PropertyOwner>> {
  const { client, queries } = context;
  const unique = [...new Set(subjects)];
  const ids = unique.flatMap((subject) => {
    const ref = refOf(model, subject);
    return ref === undefined ? [] : [ref.id];
  });
  const containers = unique.flatMap((subject) =>
    subject === model ? [subject, metadataIri(model)] : [subject],
  );
  const [modelOwn, graphs, owned] = await Promise.all([
    unique.includes(model)
      ? client.triplesOfSubject(model)
      : Promise.resolve([] as readonly StoredTriple[]),
    queries.byIds(model, ids),
    queries.ownedBy(containers),
  ]);
  const ownedBy = ownedByContainer(model, owned);
  const owners = new Map<string, PropertyOwner>();
  for (const subject of unique) {
    const ref = refOf(model, subject);
    // The object of the ID, when it is of the kind of the target.
    const graph = ref === undefined ? undefined : graphs.get(ref.id);
    const own =
      subject === model ? modelOwn : graph?.subject === subject ? graph.triples : undefined;
    if (own === undefined || own.length === 0) {
      throw new OperationError(
        subject === model ? 'ModelNotFound' : 'ObjectNotFound',
        subject === model
          ? `No model ${modelId} is stored`
          : `The model has no ${ref === undefined ? 'object' : `${ref.kind} ${ref.id}`}`,
      );
    }
    const mine = ownedBy.get(subject) ?? [];
    const stored = storedRdf([...own, ...mine.flatMap((graph) => graph.triples)]).filter(
      ({ triple }) => belongsTo(subject, triple.subject),
    );
    const properties = mine
      .filter(
        (graph) =>
          graph.triples.some(
            (triple) => triple.predicate === RDF_TERMS.container && triple.object === subject,
          ) &&
          graph.triples.some(
            (triple) =>
              triple.predicate === RDF_TERMS.type && triple.object === RDF_CLASSES.Property.iri,
          ),
      )
      .map((graph) => {
        const value = (predicate: string) => valueOf(graph.triples, predicate);
        return {
          position: Number(value(RDF_TERMS.position) ?? 0),
          item: { key: value(PROPERTY_KEY) ?? '', value: value(PROPERTY_VALUE) ?? '' },
        };
      })
      .sort((a, b) => a.position - b.position)
      .map(({ item }) => item);
    const [className = ''] = classOf(own) ?? [];
    owners.set(subject, {
      subject,
      target: subject === model ? { kind: 'model' } : ownerTarget(subject, ref),
      className,
      stored,
      properties,
      version: objectVersion(
        subject,
        stored.map(({ triple }) => triple),
      ),
    });
  }
  return owners;
}

/**
 * The change that gives an object another list of properties, written as the partial mapping
 * writes properties (`<owner>/property/<index>`), with the version after it.
 */
function propertyListChange(
  context: EditorContext,
  owner: PropertyOwner,
  modelId: string,
  items: readonly PropertyItem[],
): {
  readonly deleteIds: readonly string[];
  readonly insert: readonly RdfTriple[];
  readonly version: string;
} {
  const isProperty = (subject: string) => isPropertyOf(subject, owner.subject);
  const old = owner.stored.filter(({ triple }) => isProperty(triple.subject));
  const next = objectsToTriples(
    items.map((item, index) => ({
      object: { eClass: 'Property', key: item.key, value: item.value },
      container: owner.subject,
      position: index,
      iri: propertyIri(owner.subject, index),
    })),
    { baseIri: context.baseIri, modelId },
  );
  const set = tripleChange(old, next);
  return {
    deleteIds: set.deleteIds,
    insert: set.insert,
    version: objectVersion(owner.subject, [
      ...owner.stored
        .filter(({ triple }) => !isProperty(triple.subject))
        .map(({ triple }) => triple),
      ...next,
    ]),
  };
}

/**
 * Renames and deletes keys of the user properties across the model (Archi:
 * UserPropertiesManagerDialog, RenamePropertyKeyCommand, DeletePropertyKeyCommand), each
 * property decided by the key it had (`withChangedKeys` of `core`). The model's metadata entries
 * are no user properties.
 */
async function buildChangePropertyKeys(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: ChangePropertyKeysOperation,
  at: string,
): Promise<Built> {
  const { client, queries, lastChange } = context;
  const renamed = operation.renames.map((rename) => rename.key);
  const keys = [...renamed, ...operation.deletes];
  if (new Set(keys).size !== keys.length) {
    throw new OperationError(
      'NotApplicable',
      'A key is renamed or deleted more than once in one change',
    );
  }
  for (const rename of operation.renames) {
    assertXmlText(rename.newKey, 'key');
  }
  const change = {
    renames: new Map(operation.renames.map((rename) => [rename.key, rename.newKey])),
    deletes: new Set(operation.deletes),
  };
  const modelOwn = await client.triplesOfSubject(model);
  assertModel(modelOwn, modelId);
  const nothing: Operation = { type: 'changePropertyKeys', renames: [], deletes: [] };
  if (!changesPropertyKeys(change)) {
    return { change: undefined, versions: [], inverse: nothing };
  }
  // The properties with the keys; an empty key is not stored, so its properties are those
  // without one.
  const properties = [inModel(model), ofClasses([RDF_CLASSES.Property.iri])];
  const found = await (keys.includes('')
    ? client.subjectGraphsMatching(properties)
    : queries.searchByObjects(properties, PROPERTY_KEY, keys.map(textObject)));
  const metadata = metadataIri(model);
  const containers = [
    ...new Set(
      found.flatMap((graph) => {
        const key = valueOf(graph.triples, PROPERTY_KEY) ?? '';
        const container = valueOf(graph.triples, RDF_TERMS.container);
        return container === undefined || container === metadata || !keys.includes(key)
          ? []
          : [container];
      }),
    ),
  ];
  const owners = await propertyOwners(context, model, modelId, containers);
  const deleteIds: string[] = [];
  const insert: RdfTriple[] = [];
  const versions: TargetVersion[] = [];
  const lists: { target: Target; properties: PropertyItem[]; expected: string }[] = [];
  for (const owner of owners.values()) {
    const items = withChangedKeys(owner.properties, change);
    if (items === undefined) {
      continue;
    }
    const written = propertyListChange(context, owner, modelId, items);
    deleteIds.push(...written.deleteIds);
    insert.push(...written.insert);
    // The operation expects no version of the objects it changes: the answer gives the one it
    // replaced, from which the client follows its own change (issue #365).
    versions.push({ target: owner.target, version: written.version, previous: owner.version });
    lists.push({
      target: owner.target,
      properties: [...owner.properties],
      expected: written.version,
    });
  }
  if (lists.length === 0) {
    return { change: undefined, versions: [], inverse: nothing };
  }
  const last = lastChange(model, modelOwn, { by: context.actor(), at, operation: operation.type });
  return {
    change: {
      deleteTripleIds: [...deleteIds, ...last.deleteIds],
      insert: [...insert, ...last.insert].map(toTripleInput),
    },
    versions,
    inverse: { type: 'setPropertyLists', lists },
  };
}

/** Sets the properties of several objects, each at its expected version. */
async function buildSetPropertyLists(
  context: EditorContext,
  model: string,
  modelId: string,
  operation: SetPropertyListsOperation,
  at: string,
): Promise<Built> {
  const { client, lastChange } = context;
  const modelOwn = await client.triplesOfSubject(model);
  assertModel(modelOwn, modelId);
  const subjects = operation.lists.map((list) => subjectOf(model, list.target));
  if (new Set(subjects).size !== subjects.length) {
    throw new OperationError('NotApplicable', 'An object has more than one list of properties');
  }
  const owners = await propertyOwners(context, model, modelId, subjects);
  const conflicts = operation.lists.flatMap((list, index) => {
    const owner = owners.get(subjects[index] ?? '');
    return owner === undefined || owner.version === list.expected
      ? []
      : [{ target: list.target, expected: list.expected, version: owner.version }];
  });
  if (conflicts.length > 0) {
    throw new OperationError('ConflictingChange', 'An object has changed since it was read', {
      conflicts,
    });
  }
  const deleteIds: string[] = [];
  const insert: RdfTriple[] = [];
  const versions: TargetVersion[] = [];
  const lists: { target: Target; properties: PropertyItem[]; expected: string }[] = [];
  operation.lists.forEach((list, index) => {
    const owner = owners.get(subjects[index] ?? '');
    if (owner === undefined) {
      return;
    }
    if (!isSubtypeOf(owner.className, 'Properties')) {
      throw new OperationError(
        'NotApplicable',
        `${describe(list.target)} is a ${owner.className}, which has no properties of its own`,
      );
    }
    for (const item of list.properties) {
      assertXmlText(item.key, 'key');
      assertXmlText(item.value, 'value');
    }
    const written = propertyListChange(context, owner, modelId, list.properties);
    deleteIds.push(...written.deleteIds);
    insert.push(...written.insert);
    versions.push({ target: list.target, version: written.version });
    lists.push({
      target: list.target,
      properties: [...owner.properties],
      expected: written.version,
    });
  });
  const inverse: Operation = { type: 'setPropertyLists', lists };
  if (deleteIds.length === 0 && insert.length === 0) {
    return { change: undefined, versions, inverse };
  }
  const last = lastChange(model, modelOwn, { by: context.actor(), at, operation: operation.type });
  return {
    change: {
      deleteTripleIds: [...deleteIds, ...last.deleteIds],
      insert: [...insert, ...last.insert].map(toTripleInput),
    },
    versions,
    inverse,
  };
}

export function propertyEdits(context: EditorContext) {
  /** Changes the list of properties of one object. */
  function buildProperties(
    model: string,
    modelId: string,
    operation: PropertyOperation,
    at: string,
  ): Promise<Built> {
    const { target } = operation;
    return buildObjectEdit(context, { model, modelId, target, operation, at }, (edited) =>
      changeProperties(edited, operation),
    );
  }

  /** Changes the lists of properties of several objects. */
  function buildPropertyLists(
    model: string,
    modelId: string,
    operation: ChangePropertyKeysOperation | SetPropertyListsOperation,
    at: string,
  ): Promise<Built> {
    switch (operation.type) {
      case 'changePropertyKeys':
        return buildChangePropertyKeys(context, model, modelId, operation, at);
      case 'setPropertyLists':
        return buildSetPropertyLists(context, model, modelId, operation, at);
    }
  }

  return { buildProperties, buildPropertyLists };
}
