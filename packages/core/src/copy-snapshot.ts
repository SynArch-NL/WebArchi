// Copy and paste of diagram components: what a copy takes, and what a paste makes of it.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…/diagram/actions/:
//   CopySnapshot.java        the snapshot (getTopLevelObjectsToCopy, hasAncestorSelected,
//                            createSnapshotObjects, createAutomaticSnapshotConnections,
//                            isSelectedConnectionCopyable), canPasteToDiagram,
//                            isValidPasteComponent, getPasteCommand, needsNewArchimateConcepts,
//                            calculateXYOffset, getMinimumPoint, createPasteObjects,
//                            createPasteConnections, and PasteCommand.copyProfiles
//   CopyAction.java          calculateEnabled: a copy needs a diagram object
//   PasteSpecialAction.java  with the preference DIAGRAM_PASTE_SPECIAL_BEHAVIOR (PasteAction)
// and from com.archimatetool.model/…/util/ArchimateModelUtils.java getProfileByNameAndType.
//
// Deviations from Archi (refinement of iteration 14):
// - The snapshot holds the absolute place of each top-level object at the time of the copy, and
//   a paste uses it. Archi takes the original's place at the time of the paste, and a cut nested
//   child's place relative to its old parent, since the original has no parent any more.
// - The top-level objects keep the view's order. Archi's comparator orders siblings only.
// - Under Paste Special's "reference", a concept that no longer exists is copied. Archi refers
//   to the deleted concept, which then is in no folder.
// - A paste is plain data for the app-api's operation instead of a command.

import { profileByNameAndType } from './profiles.ts';
import type {
  AnyArchimateConcept,
  AnyDiagramModel,
  AnyDiagramModelConnection,
  AnyDiagramModelObject,
  Profile,
} from './generated/model-types.ts';

type Fields = Readonly<Record<string, unknown>>;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A copy of diagram components, as Archi's `CopySnapshot` keeps it: frozen at the time of the copy,
 * so that editing or deleting the originals does not change what a paste makes.
 */
export interface CopySnapshot {
  /** The class of the view copied from: a paste goes into a view of the same class only. */
  readonly viewClass: string;
  /**
   * The top-level objects in the view's order, each with all its nested children. A top-level
   * object has its absolute place; nested children keep theirs. Objects hold no connections.
   */
  readonly objects: readonly AnyDiagramModelObject[];
  /** The copied connections, with the IDs of their copied ends; they hold no connections. */
  readonly connections: readonly AnyDiagramModelConnection[];
  /** The concepts that the copied components show, as they were at the time of the copy. */
  readonly concepts: readonly AnyArchimateConcept[];
  /** The specializations of those concepts, as they were, for a paste into another model. */
  readonly profiles: readonly Profile[];
}

const fields = (value: unknown): Fields => value as Fields;
const listOf = (value: unknown): readonly Fields[] =>
  Array.isArray(value) ? (value as Fields[]) : [];
const objectsIn = (value: unknown) => listOf(value) as unknown as readonly AnyDiagramModelObject[];
const connectionsIn = (value: unknown) =>
  listOf(value) as unknown as readonly AnyDiagramModelConnection[];
const textOf = (object: Fields, name: string): string | undefined => {
  const value = object[name];
  return typeof value === 'string' ? value : undefined;
};

/** The concept that a diagram component shows, if it shows one. */
export function conceptIdOf(component: Fields): string | undefined {
  return textOf(component, 'archimateElement') ?? textOf(component, 'archimateRelationship');
}

interface PlacedObject {
  readonly object: AnyDiagramModelObject;
  readonly parent: string | undefined;
  readonly absolute: Point;
}

interface ViewIndex {
  /** Every object in the view's order (pre-order), with its parent and absolute place. */
  readonly objects: ReadonlyMap<string, PlacedObject>;
  /** Every connection in the view's order: an object's, then those of its connections. */
  readonly connections: ReadonlyMap<string, AnyDiagramModelConnection>;
}

function indexView(view: AnyDiagramModel): ViewIndex {
  const objects = new Map<string, PlacedObject>();
  const connections = new Map<string, AnyDiagramModelConnection>();
  const addConnections = (owner: Fields) => {
    for (const connection of connectionsIn(owner.sourceConnections)) {
      connections.set(connection.id, connection);
      addConnections(fields(connection));
    }
  };
  const visit = (container: Fields, parent: string | undefined, origin: Point) => {
    for (const object of objectsIn(container.children)) {
      const bounds = fields(fields(object).bounds ?? {});
      const absolute = {
        x: origin.x + (typeof bounds.x === 'number' ? bounds.x : 0),
        y: origin.y + (typeof bounds.y === 'number' ? bounds.y : 0),
      };
      objects.set(object.id, { object, parent, absolute });
      addConnections(fields(object));
      visit(fields(object), object.id, absolute);
    }
  };
  visit(fields(view), undefined, { x: 0, y: 0 });
  return { objects, connections };
}

/** Whether a selection can be copied: it holds a diagram object (`CopyAction.calculateEnabled`). */
export function canCopy(view: AnyDiagramModel, selected: readonly string[]): boolean {
  const { objects } = indexView(view);
  return selected.some((id) => objects.has(id));
}

/** An object without connections, its nested children without them too. */
function withoutConnections(object: AnyDiagramModelObject): AnyDiagramModelObject {
  const copy: Record<string, unknown> = { ...fields(object) };
  if ('sourceConnections' in copy) {
    copy.sourceConnections = [];
  }
  if ('targetConnections' in copy) {
    copy.targetConnections = [];
  }
  if (Array.isArray(copy.children)) {
    copy.children = objectsIn(copy.children).map(withoutConnections);
  }
  return copy as unknown as AnyDiagramModelObject;
}

function connectionWithoutConnections(
  connection: AnyDiagramModelConnection,
): AnyDiagramModelConnection {
  return { ...connection, sourceConnections: [], targetConnections: [] };
}

function withPlace(object: AnyDiagramModelObject, place: Point): AnyDiagramModelObject {
  const bounds = fields(fields(object).bounds ?? {});
  return {
    ...object,
    bounds: { ...bounds, eClass: 'Bounds', x: place.x, y: place.y },
  } as AnyDiagramModelObject;
}

/**
 * The snapshot of a selection in a view (`CopySnapshot`): the selected objects without a selected
 * ancestor, each with all its nested children, and every connection between the copied objects,
 * whether selected or not, also to a copied connection. A selected connection with an end
 * outside the copy is left out. `concept` gives the concepts in full, as they are now, and
 * `profile` the specializations of the model, which a paste into another model needs.
 */
export function copySnapshot(
  view: AnyDiagramModel,
  selected: readonly string[],
  concept: (id: string) => AnyArchimateConcept | undefined,
  profile: (id: string) => Profile | undefined = () => undefined,
): CopySnapshot {
  const index = indexView(view);
  const chosen = new Set(selected);
  const hasAncestorSelected = (id: string): boolean => {
    let parent = index.objects.get(id)?.parent;
    while (parent !== undefined) {
      if (chosen.has(parent)) {
        return true;
      }
      parent = index.objects.get(parent)?.parent;
    }
    return false;
  };
  const topLevel = [...index.objects.values()].filter(
    ({ object }) => chosen.has(object.id) && !hasAncestorSelected(object.id),
  );

  // The copied objects: the top-level ones and everything nested in them.
  const copied = new Set<string>();
  const copy = (object: Fields) => {
    copied.add(textOf(object, 'id') ?? '');
    listOf(object.children).forEach(copy);
  };
  topLevel.forEach(({ object }) => {
    copy(fields(object));
  });

  // Every connection at a copied object (createAutomaticSnapshotConnections), in the view's order.
  const atCopied = [...index.connections.values()].filter(
    (connection) =>
      copied.has(textOf(fields(connection), 'source') ?? '') ||
      copied.has(textOf(fields(connection), 'target') ?? ''),
  );
  const candidates = new Set(atCopied.map((connection) => connection.id));
  const copyable = (connection: AnyDiagramModelConnection, seen: ReadonlySet<string>): boolean => {
    if (seen.has(connection.id)) {
      return false;
    }
    const ends = [textOf(fields(connection), 'source'), textOf(fields(connection), 'target')];
    return ends.every((end) => {
      if (end === undefined || !(copied.has(end) || candidates.has(end))) {
        return false;
      }
      const endConnection = index.connections.get(end);
      return (
        endConnection === undefined || copyable(endConnection, new Set([...seen, connection.id]))
      );
    });
  };
  const connections = atCopied.filter((connection) => copyable(connection, new Set()));

  const objects = topLevel.map(({ object, absolute }) =>
    withPlace(withoutConnections(object), absolute),
  );
  const conceptIds = new Set<string>();
  const collect = (object: Fields) => {
    const id = conceptIdOf(object);
    if (id !== undefined) {
      conceptIds.add(id);
    }
    listOf(object.children).forEach(collect);
  };
  objects.forEach((object) => {
    collect(fields(object));
  });
  connections.forEach((connection) => {
    collect(fields(connection));
  });
  const concepts = [...conceptIds]
    .map(concept)
    .filter((item): item is AnyArchimateConcept => item !== undefined);
  const profileIds = new Set(
    concepts.flatMap((item) => {
      const ids = fields(item).profiles;
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    }),
  );
  return {
    viewClass: view.eClass,
    objects,
    connections: connections.map(connectionWithoutConnections),
    concepts,
    profiles: [...profileIds].map(profile).filter((item): item is Profile => item !== undefined),
  };
}

/** Every component of a snapshot: the objects with their nested children, and the connections. */
export function snapshotComponents(snapshot: CopySnapshot): readonly Fields[] {
  const result: Fields[] = [];
  const visit = (object: Fields) => {
    result.push(object);
    listOf(object.children).forEach(visit);
  };
  snapshot.objects.forEach((object) => {
    visit(fields(object));
  });
  return [...result, ...snapshot.connections.map(fields)];
}

/** The concepts that the components of a snapshot show, each once. */
export function snapshotConceptIds(snapshot: CopySnapshot): readonly string[] {
  const ids = snapshotComponents(snapshot)
    .map(conceptIdOf)
    .filter((id): id is string => id !== undefined);
  return [...new Set(ids)];
}

export interface PasteTarget {
  /** The class of the view pasted into. */
  readonly viewClass: string;
  /** Whether the target's model has a view, which a view reference needs. */
  readonly hasView: (id: string) => boolean;
}

/** Whether a component of a snapshot can be pasted (`isValidPasteComponent`). */
function isValidPasteComponent(component: Fields, target: PasteTarget): boolean {
  if (component.eClass === 'DiagramModelReference') {
    const view = textOf(component, 'referencedModel');
    return view !== undefined && target.hasView(view);
  }
  return true;
}

/**
 * Whether a snapshot can be pasted into a view (`canPasteToDiagram`): the view is of the class
 * copied from, and one of the top-level objects can be pasted there, since a view reference needs
 * its view in the target's model. Archi asks it of any component, a connection or a nested child
 * included, and then pastes nothing when no top-level object can be pasted: a connection comes only
 * with its ends, a child only with its parent (`pastePlan`). Here the paste is refused instead
 * (#361), since a paste that adds nothing would be an edit with nothing to undo.
 */
export function canPaste(snapshot: CopySnapshot, target: PasteTarget): boolean {
  return (
    snapshot.viewClass === target.viewClass &&
    snapshot.objects.some((object) => isValidPasteComponent(fields(object), target))
  );
}

/** The two values of Archi's preference "Paste Special behaviour" (0 and 1). */
export type PasteSpecialBehaviour = 'reference' | 'duplicate';

export interface PasteFacts {
  /** Whether the target view is in the model copied from. */
  readonly sameModel: boolean;
  /** Whether a concept that a copied component shows no longer exists in that model. */
  readonly conceptMissing: boolean;
  /** Whether the target view already shows a concept that a copied component shows. */
  readonly conceptInTargetView: boolean;
  /** Paste Special and its behaviour; a plain paste when not given. */
  readonly special?: PasteSpecialBehaviour;
}

/**
 * Whether a paste copies the concepts or refers to them, for the whole paste: copies into another
 * model; Paste Special as its behaviour says; otherwise copies when a concept no longer exists or
 * the target view already shows one of them (`needsNewArchimateConcepts`). A concept that no
 * longer exists is copied under "reference" too, where Archi refers to it.
 */
export function pasteMakesCopies(facts: PasteFacts): boolean {
  if (!facts.sameModel || facts.special === 'duplicate') {
    return true;
  }
  if (facts.special === 'reference') {
    return facts.conceptMissing;
  }
  return facts.conceptMissing || facts.conceptInTargetView;
}

/** How far each paste without a point moves the copy (`calculateXYOffset`). */
export const PASTE_STEP = 10;

/**
 * The top left of the top-level objects of a snapshot (`getMinimumPoint`), or nothing when it has
 * no objects.
 */
export function snapshotOrigin(snapshot: CopySnapshot): Point | undefined {
  if (snapshot.objects.length === 0) {
    return undefined;
  }
  const places = snapshot.objects.map((object) => {
    const bounds = fields(fields(object).bounds ?? {});
    return {
      x: typeof bounds.x === 'number' ? bounds.x : 0,
      y: typeof bounds.y === 'number' ? bounds.y : 0,
    };
  });
  return {
    x: Math.min(...places.map((place) => place.x)),
    y: Math.min(...places.map((place) => place.y)),
  };
}

/**
 * The offset of the next paste of a snapshot (`calculateXYOffset`): with a point pressed in the
 * view, the top left of the copy lands there; without one, the previous offset moves by another
 * {@link PASTE_STEP}. The first offset of a snapshot is 0, 0.
 */
export function nextPasteOffset(previous: Point, snapshot: CopySnapshot, pressed?: Point): Point {
  if (pressed === undefined) {
    return { x: previous.x + PASTE_STEP, y: previous.y + PASTE_STEP };
  }
  const origin = snapshotOrigin(snapshot);
  return origin === undefined ? previous : { x: pressed.x - origin.x, y: pressed.y - origin.y };
}

/** Archi's mark of a copied element's name within its model (`CopySnapshot_1`). */
export const COPY_NAME_SUFFIX = ' (copy)';

/** The name of a copied element within its model: "Name (copy)". */
export function copyName(name: string | undefined): string {
  return `${name ?? ''}${COPY_NAME_SUFFIX}`;
}

export interface PasteOptions extends PasteTarget {
  /** Whether the paste copies the concepts ({@link pasteMakesCopies}). */
  readonly copies: boolean;
  /** Whether the target view is in the model copied from, which names copies "(copy)". */
  readonly sameModel: boolean;
  /** The offset of the top-level objects ({@link nextPasteOffset}). */
  readonly offset: Point;
  /** A new ID for a component or a copied concept. */
  readonly newId: () => string;
}

/** What a paste adds: the objects, the connections, and the copied concepts. */
export interface PastePlan {
  /** The top-level objects for the view, each with its nested children, without connections. */
  readonly objects: readonly AnyDiagramModelObject[];
  /** The new connections, with the IDs of their new ends; each belongs to its source. */
  readonly connections: readonly AnyDiagramModelConnection[];
  /** The copies of concepts for the model, in the order of the components; empty for references. */
  readonly concepts: readonly AnyArchimateConcept[];
}

/**
 * What pasting a snapshot into a view adds (`getPasteCommand`, `createPasteObjects`,
 * `createPasteConnections`): a copy of every component with a new ID, the top-level objects
 * moved by the offset. A view reference to a view outside the target's model is left out with
 * what it contains, and so is a connection with an end left out. With copies, every component
 * that shows a concept shows a new copy of the snapshot's concept, an element's named "(copy)"
 * within the same model, and every relationship connects the concepts of its new ends; without,
 * the components show the original concepts.
 */
export function pastePlan(snapshot: CopySnapshot, options: PasteOptions): PastePlan {
  const concepts = new Map(snapshot.concepts.map((concept) => [concept.id, concept]));
  const newIds = new Map<string, string>();
  const copies: AnyArchimateConcept[] = [];
  const copiedConceptOf = new Map<string, AnyArchimateConcept>();

  const copyConcept = (componentId: string, conceptId: string, rename: boolean): string => {
    const original = concepts.get(conceptId);
    if (original === undefined) {
      throw new Error(`The snapshot has no concept ${conceptId}`);
    }
    const copy = {
      ...original,
      id: options.newId(),
      ...(rename ? { name: copyName(original.name) } : {}),
    } as AnyArchimateConcept;
    copies.push(copy);
    copiedConceptOf.set(componentId, copy);
    return copy.id;
  };

  const pasteObject = (object: Fields, topLevel: boolean): AnyDiagramModelObject | undefined => {
    if (!isValidPasteComponent(object, options)) {
      return undefined;
    }
    const id = options.newId();
    newIds.set(textOf(object, 'id') ?? '', id);
    const result: Record<string, unknown> = { ...object, id };
    if (topLevel) {
      const bounds = fields(object.bounds ?? {});
      result.bounds = {
        ...bounds,
        eClass: 'Bounds',
        x: (typeof bounds.x === 'number' ? bounds.x : 0) + options.offset.x,
        y: (typeof bounds.y === 'number' ? bounds.y : 0) + options.offset.y,
      };
    }
    const element = textOf(object, 'archimateElement');
    if (element !== undefined && options.copies) {
      result.archimateElement = copyConcept(id, element, options.sameModel);
    }
    if (Array.isArray(object.children)) {
      result.children = listOf(object.children)
        .map((child) => pasteObject(child, false))
        .filter((child): child is AnyDiagramModelObject => child !== undefined);
    }
    return result as unknown as AnyDiagramModelObject;
  };
  const objects = snapshot.objects
    .map((object) => pasteObject(fields(object), true))
    .filter((object): object is AnyDiagramModelObject => object !== undefined);

  // The connections whose ends are pasted, also through other connections.
  let kept = snapshot.connections.map(fields);
  for (;;) {
    const present = new Set([...newIds.keys(), ...kept.map((item) => textOf(item, 'id'))]);
    const next = kept.filter(
      (connection) =>
        present.has(textOf(connection, 'source')) && present.has(textOf(connection, 'target')),
    );
    if (next.length === kept.length) {
      break;
    }
    kept = next;
  }
  for (const connection of kept) {
    newIds.set(textOf(connection, 'id') ?? '', options.newId());
  }
  const newIdOf = (id: string | undefined): string => {
    const result = newIds.get(id ?? '');
    if (result === undefined) {
      throw new Error(`No pasted component for ${id ?? 'nothing'}`);
    }
    return result;
  };
  const connections = kept.map((connection) => {
    const id = newIdOf(textOf(connection, 'id'));
    const result: Record<string, unknown> = {
      ...connection,
      id,
      source: newIdOf(textOf(connection, 'source')),
      target: newIdOf(textOf(connection, 'target')),
    };
    const relationship = textOf(connection, 'archimateRelationship');
    if (relationship !== undefined && options.copies) {
      result.archimateRelationship = copyConcept(id, relationship, false);
    }
    return result as unknown as AnyDiagramModelConnection;
  });

  // A copied relationship connects the concepts of its new ends (`connect` and `reconnect`).
  if (options.copies) {
    const conceptAt = (componentId: string): string | undefined =>
      copiedConceptOf.get(componentId)?.id;
    for (const connection of connections) {
      const copy = copiedConceptOf.get(connection.id);
      if (copy === undefined) {
        continue;
      }
      const source = conceptAt(textOf(fields(connection), 'source') ?? '');
      const target = conceptAt(textOf(fields(connection), 'target') ?? '');
      const index = copies.indexOf(copy);
      const connected = { ...copy, source, target } as AnyArchimateConcept;
      copies[index] = connected;
      copiedConceptOf.set(connection.id, connected);
    }
  }
  return { objects, connections, concepts: copies };
}

/**
 * The specialization of a model that a pasted concept takes in another model
 * (`PasteCommand.copyProfiles`, `getProfileByNameAndType`): the one with the same name, compared
 * without case, and the same concept type.
 */
export function matchingProfile(
  profiles: readonly Profile[],
  name: string,
  conceptType: string,
): Profile | undefined {
  return profileByNameAndType(profiles, name, conceptType);
}
