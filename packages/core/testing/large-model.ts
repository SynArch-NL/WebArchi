// A deterministic large model for performance tests and storage measurements: the same seed and
// size give the same model on every machine. Its shape follows a large real repository:
// elements of every type in nested folders, valid relationships between them, and views that
// show related elements with their connections, nested objects, groups, notes, and bendpoints.

import {
  ARCHI_MODEL_VERSION,
  DEFAULT_NAMES,
  ELEMENT_CATEGORIES,
  addDefaultFolders,
  createObject,
  defaultFolderType,
  getValidRelationshipTypes,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type AnyDiagramModelObject,
  type ArchimateModel,
  type ConceptType,
  type ElementType,
  type Folder,
  type ModelClassName,
  type ModelObject,
  type RelationshipType,
} from '../src/index.ts';

export interface LargeModelSize {
  readonly elements: number;
  readonly relationships: number;
  readonly views: number;
  /** ArchiMate objects per view; a view also gets a group and a note. */
  readonly objectsPerView: number;
  /** User folders per top folder. */
  readonly foldersPerLayer: number;
}

/** A large real repository, as big Archi models are. */
export const LARGE_MODEL_SIZE: LargeModelSize = {
  elements: 10_000,
  relationships: 20_000,
  views: 400,
  objectsPerView: 40,
  foldersPerLayer: 20,
};

/** A random number generator with a seed (mulberry32), so the model is the same everywhere. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const ELEMENT_TYPES: readonly ElementType[] = ELEMENT_CATEGORIES.flatMap((category) =>
  category.elementTypes.filter((type) => type !== 'Junction'),
);

const LOREM =
  'Describes the responsibility, the owner, and the lifecycle of this concept in the enterprise, with links to the documents that govern it.';

/** A concept of any type with the given values. */
function concept(type: ConceptType, values: Record<string, unknown>): AnyArchimateConcept {
  return createObject(type as ModelClassName, values as never) as unknown as AnyArchimateConcept;
}

/** Builds a large model; the same seed and size give the same model. */
export function buildLargeModel(
  size: LargeModelSize = LARGE_MODEL_SIZE,
  seed = 20261008,
): ArchimateModel {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const chance = (probability: number) => next() < probability;

  // Elements, each in its top folder or one of its user folders.
  const elements: AnyArchimateConcept[] = [];
  const folderOf = new Map<string, number>();
  for (let index = 0; index < size.elements; index++) {
    const type = pick(ELEMENT_TYPES);
    const id = `id-e${String(index)}`;
    elements.push(
      concept(type, {
        id,
        name: `${DEFAULT_NAMES[type]} ${String(index)}`,
        ...(chance(0.3) ? { documentation: `${LOREM} (${String(index)})` } : {}),
        properties: chance(0.5)
          ? Array.from({ length: 1 + Math.floor(next() * 3) }, (_, number) =>
              createObject('Property', {
                key: `Key ${String(number)}`,
                value: `Value ${String(index)}`,
              }),
            )
          : [],
      }),
    );
    folderOf.set(id, Math.floor(next() * (size.foldersPerLayer + 1)) - 1);
  }

  // Relationships of a valid type between random elements; views show related elements.
  const validTypes = new Map<string, readonly RelationshipType[]>();
  const typesFor = (source: ElementType, target: ElementType) => {
    const key = `${source}>${target}`;
    let types = validTypes.get(key);
    if (types === undefined) {
      types = getValidRelationshipTypes(source, target);
      validTypes.set(key, types);
    }
    return types;
  };
  const relationships: AnyArchimateConcept[] = [];
  const outgoing = new Map<string, AnyArchimateConcept[]>();
  for (let index = 0; relationships.length < size.relationships; index++) {
    const source = pick(elements);
    const target = pick(elements);
    const types = typesFor(source.eClass as ElementType, target.eClass as ElementType);
    if (types.length === 0) {
      continue;
    }
    const relationship = concept(pick(types), {
      id: `id-r${String(index)}`,
      source: source.id,
      target: target.id,
      ...(chance(0.2) ? { name: `Relation ${String(index)}` } : {}),
    });
    relationships.push(relationship);
    outgoing.set(source.id, [...(outgoing.get(source.id) ?? []), relationship]);
  }

  // Views: a start element and its neighbours, laid out in a grid, with their connections.
  const views: AnyDiagramModel[] = [];
  for (let viewIndex = 0; viewIndex < size.views; viewIndex++) {
    const shown = new Map<string, string>(); // element ID -> diagram object ID
    const queue = [pick(elements).id];
    while (shown.size < size.objectsPerView && queue.length > 0) {
      const elementId = queue.shift();
      if (elementId !== undefined && !shown.has(elementId)) {
        shown.set(elementId, `id-v${String(viewIndex)}-o${String(shown.size)}`);
        queue.push(
          ...(outgoing.get(elementId) ?? []).map(
            (relationship) => (relationship as { target: string }).target,
          ),
        );
      }
      if (queue.length === 0 && shown.size < size.objectsPerView) {
        queue.push(pick(elements).id);
      }
    }
    const connections = new Map<string, ModelObject[]>();
    const targets = new Map<string, string[]>();
    let connectionIndex = 0;
    for (const [elementId, objectId] of shown) {
      for (const relationship of outgoing.get(elementId) ?? []) {
        const targetObject = shown.get((relationship as { target: string }).target);
        if (targetObject === undefined) {
          continue;
        }
        const id = `id-v${String(viewIndex)}-c${String(connectionIndex++)}`;
        connections.set(objectId, [
          ...(connections.get(objectId) ?? []),
          createObject('DiagramModelArchimateConnection', {
            id,
            source: objectId,
            target: targetObject,
            archimateRelationship: relationship.id,
            bendpoints: chance(0.1)
              ? [
                  createObject('DiagramModelBendpoint', {
                    startX: 20,
                    startY: 40,
                    endX: -20,
                    endY: -40,
                  }),
                ]
              : [],
          }),
        ]);
        targets.set(targetObject, [...(targets.get(targetObject) ?? []), id]);
      }
    }
    const objects: AnyDiagramModelObject[] = [...shown].map(([elementId, objectId], position) =>
      createObject('DiagramModelArchimateObject', {
        id: objectId,
        archimateElement: elementId,
        bounds: createObject('Bounds', {
          x: 24 + (position % 8) * 160,
          y: 100 + Math.floor(position / 8) * 100,
          width: 120,
          height: 55,
        }),
        ...(chance(0.1) ? { fillColor: '#ffffb5' } : {}),
        sourceConnections: (connections.get(objectId) ?? []) as never,
        targetConnections: targets.get(objectId) ?? [],
      }),
    );
    // A third of the views nest their last two objects in the first one.
    const [first] = objects;
    const nested =
      first !== undefined && chance(1 / 3) && objects.length > 3
        ? [
            { ...first, children: objects.slice(-2) } as AnyDiagramModelObject,
            ...objects.slice(1, -2),
          ]
        : objects;
    views.push(
      createObject('ArchimateDiagramModel', {
        id: `id-v${String(viewIndex)}`,
        name: `View ${String(viewIndex)}`,
        ...(chance(0.3) ? { viewpoint: 'layered' } : {}),
        children: [
          createObject('DiagramModelNote', {
            id: `id-v${String(viewIndex)}-note`,
            content: `View ${String(viewIndex)}: ${LOREM}`,
            bounds: createObject('Bounds', { x: 24, y: 12, width: 400, height: 60 }),
          }),
          createObject('DiagramModelGroup', {
            id: `id-v${String(viewIndex)}-group`,
            name: 'Scope',
            bounds: createObject('Bounds', { x: 460, y: 12, width: 300, height: 60 }),
          }),
          ...nested,
        ],
      }),
    );
  }

  // Folders: user folders per top folder, filled round-robin by the folder number drawn above.
  const contents = new Map<string, { direct: ModelObject[]; folders: ModelObject[][] }>();
  const place = (object: ModelObject & { id: string }, folderNumber: number) => {
    const type = defaultFolderType(object.eClass) ?? 'other';
    let entry = contents.get(type);
    if (entry === undefined) {
      entry = { direct: [], folders: Array.from({ length: size.foldersPerLayer }, () => []) };
      contents.set(type, entry);
    }
    (folderNumber < 0 ? entry.direct : (entry.folders[folderNumber] ?? entry.direct)).push(object);
  };
  for (const element of elements) {
    place(element, folderOf.get(element.id) ?? -1);
  }
  for (const relationship of relationships) {
    place(relationship, Math.floor(next() * (size.foldersPerLayer + 1)) - 1);
  }
  for (const view of views) {
    place(view, Math.floor(next() * (size.foldersPerLayer + 1)) - 1);
  }

  const empty = addDefaultFolders(
    createObject('ArchimateModel', {
      id: 'id-large',
      name: 'Large model',
      version: ARCHI_MODEL_VERSION,
    }),
    {
      newId: (() => {
        let number = 0;
        return () => `id-top-${String(++number)}`;
      })(),
    },
  );
  const folders: Folder[] = empty.folders.map((folder) => {
    const entry = contents.get(folder.type);
    if (entry === undefined) {
      return folder;
    }
    return {
      ...folder,
      folders: entry.folders
        .map((elementsOfFolder, number) =>
          createObject('Folder', {
            id: `id-${folder.type}-f${String(number)}`,
            name: `${folder.name} ${String(number)}`,
            elements: elementsOfFolder as never,
          }),
        )
        .filter((subfolder) => subfolder.elements.length > 0),
      elements: entry.direct as never,
    };
  });
  return { ...empty, folders };
}
