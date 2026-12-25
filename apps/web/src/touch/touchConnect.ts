// The touch shell's `⊕` (touch-shell-plan §2.4, #172): the connect handle of a selected element
// or connection asks for the target first, then the relationship (the user's decision of
// 2026-11-22).
// - A tap on `⊕`, or `Connect…` in a menu, opens the picker with only the elements of the model
//   and the types of new elements that the rules allow from the source (`connectTargets.ts`). The
//   new element goes beside the source, and an element of the model that the view does not show
//   comes there with its object.
// - A drag of `⊕` onto an object or connection in the view asks for the relationship only; it shows
//   as allowed only where a relationship is valid. A drag onto an empty spot, or onto a group or a
//   note, which the Magic Connector takes as empty space, opens the picker there, which places the
//   target at that spot, in the group under it.
// - Then the valid relationships appear, forward and in reverse with the Magic Connector's phrases;
//   one is not asked. A relationship of the chosen type between the two that exists already brings
//   Archi's New Connection question: reference it, or create a new one.
// - From a note or a group, `⊕` draws a plain connection to what it is dragged onto.
// - The targets of a connection's `⊕` leave out its own ends, of which it is a relationship. When
//   no relationship turns out valid once both ends are read, a message says so.
// The rules, the connections, and the questions' data are the classic shell's
// (`views/connectionEdits.ts`, `@webarchi/editing`'s Magic Connector); a new element named in the
// picker is not edited in place, as with the picker of T3.
// - `⊕`'s gesture holds its place in the view's order from the moment it is made while it reads,
//   asks, or has its picker open (`PlaceInOrder`, #498), so an edit after it is sent after it. A
//   refusal of an edit of the view meanwhile drops the gesture, as it drops the edits that wait
//   (#457): the picker or the question closes, and nothing is made. So does the close of the view,
//   by Back or by a switch to the classic shell, before the user answered (`ViewEdits.ask`, #510).

import type { Relation, TreeResponse } from '@webarchi/app-api-client';
import {
  createArchiId,
  createRelationshipGraph,
  defaultFolderType,
  defaultName,
  existingRelationshipsOfType,
  getViewpoint,
  isAllowedConcept,
  PLAIN_CONNECTION,
  type ConceptRef,
  type ConceptType,
  type ElementType,
  type RelationshipGraph,
  type RelationshipRef,
  type RelationshipType,
  type RelationshipsMatrix,
} from '@webarchi/core';
import type { ConnectHandleGesture, ConnectRules, Diagram } from '@webarchi/diagram';
import { conceptIn, magicExistingOperation, relationshipsOf } from '@webarchi/editing';
import { defaultSize, type Bounds, type Point, type Scene } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import { useRef, useState, type RefObject } from 'react';

import type { EditingActions } from '../editing/EditingContext.tsx';
import { relationshipLabel, type ConnectionEdits } from '../views/connectionEdits.ts';
import { magicContainerAt } from '../views/magicConnector.ts';
import { wasDropped, whenDropped, type PlaceInOrder, type ViewEdits } from '../views/viewEdits.ts';
import type { ConnectMode } from './AddPicker.tsx';
import type { ConnectQuestions } from './connectQuestions.tsx';
import {
  connectTargets,
  optionsBetween,
  type ConnectTargets,
  type RelationshipOption,
} from './connectTargets.ts';
import type { NewEntry } from './newEntries.ts';

/** How far, in units of the model, beside its source a new target goes. */
const BESIDE = 60;
/** The size of a new target's object, to keep it inside its container. */
const NEW_SIZE = { width: 120, height: 55 };

/** The picker of `⊕` while it is open: its mode, and where its target goes. */
export interface ConnectPicking {
  readonly mode: ConnectMode;
  readonly sourceId: string;
  readonly source: ConceptRef;
  readonly targets: ConnectTargets;
  /** The top left corner of a new target's object, absolute, and the container there. */
  readonly at: Point;
  readonly containerId: string | undefined;
  /** Where the picker opens, in the window, on a wide screen. */
  readonly client: { readonly x: number; readonly y: number } | undefined;
  /** The gesture's place in the view's order (`PlaceInOrder`): a refusal closes the picker. */
  readonly gesture: PlaceInOrder;
}

export interface TouchConnectInput {
  readonly viewId: string;
  readonly diagram: RefObject<Diagram | undefined>;
  readonly edits: ViewEdits;
  readonly connections: ConnectionEdits;
  readonly questions: ConnectQuestions;
  readonly matrix: RelationshipsMatrix | undefined;
  readonly tree: TreeResponse | undefined;
  readonly editing: EditingActions;
  readonly t: TFunction;
  readonly canEdit: boolean;
  /** The view's viewpoint, which limits the types. */
  readonly viewpoint: string | undefined;
  /** The label of a concept that the view shows, its name or its class's, for the questions. */
  readonly nameOf: (conceptId: string) => string | undefined;
}

export interface TouchConnect {
  /** Where `⊕` may start and end, as the engine takes them. */
  readonly rules: ConnectRules;
  /** What `⊕`'s tap or drag does. */
  readonly gesture: (gesture: ConnectHandleGesture) => void;
  /** Opens the picker of `⊕` from a component, as its tap and `Connect…` do. */
  readonly pickFrom: (sourceId: string) => void;
  /** The picker of `⊕` while it is open. */
  readonly picking: ConnectPicking | undefined;
  readonly closePicker: () => void;
  /** Connects to an element of the model chosen in the picker. */
  readonly chooseExisting: (element: {
    readonly id: string;
    readonly type: string;
    readonly name: string;
  }) => void;
  /** Connects to a new element of an entry, named or not; answers whether it was asked for. */
  readonly chooseNew: (entry: NewEntry, name: string) => boolean;
}

/** The labels of the relationships that concepts' relations hold, as the classic shell names them. */
function relationshipLabels(relations: readonly (readonly Relation[])[]): Map<string, string> {
  return new Map(
    relations.flatMap((items) =>
      items.map(({ relationship }) => [relationship.id, relationshipLabel(relationship)] as const),
    ),
  );
}

/**
 * The relationships around concepts, with the relationship of a connection that is the source:
 * the relations of a relationship do not hold the relationship itself, which ties it to its ends.
 */
export function graphWith(
  relations: readonly (readonly Relation[])[],
  scene: Scene,
  sourceId: string,
): RelationshipGraph {
  const known = relationshipsOf(relations);
  const connection = scene.connections.find((each) => each.id === sourceId);
  const own = connection === undefined ? undefined : conceptIn(scene, sourceId);
  const from = connection === undefined ? undefined : conceptIn(scene, connection.sourceId);
  const to = connection === undefined ? undefined : conceptIn(scene, connection.targetId);
  const self: RelationshipRef[] =
    own === undefined || from === undefined || to === undefined
      ? []
      : [{ id: own.id, type: own.type as RelationshipType, source: from, target: to }];
  return createRelationshipGraph([...known, ...self]);
}

/** Whether bounds lie wholly inside other bounds. */
const inside = (inner: Bounds, outer: Bounds) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/**
 * Where a new target of `⊕` goes beside its source: right of an object, in the first container up
 * from the object's own that holds it whole, or the view; or beside the middle of a connection's
 * middle segment, in the view.
 */
export function besideOf(
  scene: Scene,
  sourceId: string,
): { readonly at: Point; readonly containerId: string | undefined } {
  /** The first container from `id` up whose bounds hold a new object at a point; the view at last. */
  const holding = (id: string | undefined, at: Point): string | undefined => {
    const container = scene.objects.find((each) => each.id === id);
    if (container === undefined) {
      return undefined;
    }
    return inside({ ...at, ...NEW_SIZE }, container.bounds)
      ? container.id
      : holding(container.parentId, at);
  };
  const object = scene.objects.find((each) => each.id === sourceId);
  if (object !== undefined) {
    const at = { x: object.bounds.x + object.bounds.width + BESIDE, y: object.bounds.y };
    return { at, containerId: holding(object.parentId, at) };
  }
  const points = scene.connections.find((each) => each.id === sourceId)?.points ?? [];
  const after = points[Math.floor(points.length / 2)] ?? { x: 0, y: 0 };
  const before = points[Math.floor(points.length / 2) - 1] ?? after;
  const middle =
    points.length % 2 === 0 ? { x: (before.x + after.x) / 2, y: (before.y + after.y) / 2 } : after;
  return { at: { x: middle.x + BESIDE, y: middle.y + BESIDE }, containerId: undefined };
}

export function useTouchConnect(input: TouchConnectInput): TouchConnect {
  const { viewId, diagram, edits, connections, questions, matrix, tree, editing, t } = input;
  const [picking, setPicking] = useState<ConnectPicking | undefined>(undefined);
  /** The picker that opened last, until a choice or a close takes its gesture, and says so to `ask`. */
  const openPicker = useRef<{ readonly gesture: PlaceInOrder; readonly answered: () => void }>(
    undefined,
  );
  /** Takes the gesture of the picker that is open; false when it was taken from it already. */
  const takeGesture = (gesture: PlaceInOrder): boolean => {
    const open = openPicker.current;
    if (open?.gesture !== gesture) {
      return false;
    }
    openPicker.current = undefined;
    open.answered();
    return true;
  };
  /** Ends the gesture of a picker without a choice, unless a choice took it. */
  const endPicker = (gesture: PlaceInOrder) => {
    if (takeGesture(gesture)) {
      gesture.end();
    }
  };
  // The engine's rules read the latest of these at each use.
  const latest = useRef(input);
  latest.current = input;

  const allowedIn = () => {
    const viewpoint = getViewpoint(latest.current.viewpoint);
    return (type: ConceptType) => isAllowedConcept(viewpoint, type);
  };
  const sceneNow = (): Scene | undefined => diagram.current?.scene();
  const nameOf = (concept: ConceptRef, fallback?: string) =>
    latest.current.nameOf(concept.id) ?? fallback ?? defaultName(concept.type);

  const rules: ConnectRules = {
    canStart: (id) => {
      const { canEdit, connections: now } = latest.current;
      return (
        canEdit &&
        (now.connectRules({ kind: 'magic' }).canStart(id) ||
          now.connectRules({ kind: 'connection', connectionType: PLAIN_CONNECTION }).canStart(id))
      );
    },
    canConnect: (sourceId, targetId) => {
      const scene = sceneNow();
      const { connections: now, edits: shown, matrix: rules } = latest.current;
      const source = scene === undefined ? undefined : conceptIn(scene, sourceId);
      if (scene === undefined || source === undefined) {
        return now
          .connectRules({ kind: 'connection', connectionType: PLAIN_CONNECTION })
          .canConnect(sourceId, targetId);
      }
      // A concept's `⊕` takes a group or a note as empty space, and a concept only where a
      // relationship is valid with what the rules know so far.
      const target = conceptIn(scene, targetId);
      if (target === undefined || rules === undefined) {
        return false;
      }
      return (
        now.connectRules({ kind: 'magic' }).canConnect(sourceId, targetId) &&
        optionsBetween(
          shown.knownRelations([source.id, target.id]),
          source,
          target,
          allowedIn(),
          rules,
        ).length > 0
      );
    },
  };

  /** The relationship that the user chooses between two concepts, after their relations are read. */
  const relationshipBetween = async (
    sourceId: string,
    source: ConceptRef,
    target: ConceptRef,
    dropped: AbortSignal,
    targetName?: string,
  ): Promise<
    | {
        readonly option: RelationshipOption;
        readonly relations: readonly (readonly Relation[])[];
      }
    | undefined
  > => {
    if (matrix === undefined) {
      return undefined;
    }
    let relations: Relation[][];
    try {
      relations = await connections.readRelations([source.id, target.id]);
    } catch (error: unknown) {
      editing.report(t('editing.labels.createConnection'), error);
      return undefined;
    }
    if (wasDropped(dropped)) {
      return undefined;
    }
    const scene = sceneNow();
    const graph =
      scene === undefined ? createRelationshipGraph([]) : graphWith(relations, scene, sourceId);
    const options = optionsBetween(graph, source, target, allowedIn(), matrix);
    if (options.length === 0) {
      editing.notice(
        t('touch.connect.none', { source: nameOf(source), target: nameOf(target, targetName) }),
      );
      return undefined;
    }
    const option = await edits.ask(
      'connection',
      () => questions.askRelationship(nameOf(source), nameOf(target, targetName), options, dropped),
      undefined,
    );
    return option === undefined || wasDropped(dropped) ? undefined : { option, relations };
  };

  /** A connection between two components that the view shows: a relationship's, or a plain one. */
  const connectShown = async (sourceId: string, targetId: string) => {
    const gesture = edits.placeInOrder();
    try {
      const scene = sceneNow();
      if (scene === undefined) {
        return;
      }
      const source = conceptIn(scene, sourceId);
      const target = conceptIn(scene, targetId);
      if (source === undefined || target === undefined) {
        await connections.writeConnection(
          PLAIN_CONNECTION,
          undefined,
          { sourceId, targetId },
          gesture,
        );
        return;
      }
      const chosen = await relationshipBetween(sourceId, source, target, gesture.dropped);
      if (chosen === undefined) {
        return;
      }
      const { option } = chosen;
      await connections.writeConnection(
        option.type,
        undefined,
        option.reverse ? { sourceId: targetId, targetId: sourceId } : { sourceId, targetId },
        gesture,
      );
    } finally {
      gesture.end();
    }
  };

  /** Opens the picker of `⊕` from a component, with a new target at a point or beside it. */
  const pickAt = async (
    sourceId: string,
    place: { readonly at: Point; readonly containerId: string | undefined } | undefined,
    client: { readonly x: number; readonly y: number } | undefined,
  ) => {
    const scene = sceneNow();
    const source = scene === undefined ? undefined : conceptIn(scene, sourceId);
    if (scene === undefined || source === undefined) {
      // A note's or a group's `⊕` connects only what it is dragged onto.
      editing.notice(t('touch.connect.dragHint'));
      return;
    }
    if (matrix === undefined) {
      return;
    }
    // From here until a choice in the picker hands its edit over, or the picker closes.
    const gesture = edits.placeInOrder();
    let relations: Relation[][];
    try {
      relations = await connections.readRelations([source.id]);
    } catch (error: unknown) {
      gesture.end();
      editing.report(t('editing.labels.createConnection'), error);
      return;
    }
    if (wasDropped(gesture.dropped)) {
      gesture.end();
      return;
    }
    let targets: ReturnType<typeof connectTargets>;
    let at: Point;
    let containerId: string | undefined;
    try {
      targets = connectTargets(graphWith(relations, scene, sourceId), source, allowedIn(), matrix);
      ({ at, containerId } = place ?? besideOf(scene, sourceId));
    } catch (error: unknown) {
      // No picker opens: the place is given up, so the later edits of the view go on.
      gesture.end();
      editing.report(t('editing.labels.createConnection'), error);
      return;
    }
    // A picker that this one replaces makes nothing any more.
    if (openPicker.current !== undefined) {
      endPicker(openPicker.current.gesture);
    }
    const picked = new Promise<undefined>((resolve) => {
      openPicker.current = {
        gesture,
        answered: () => {
          resolve(undefined);
        },
      };
    });
    whenDropped(gesture.dropped, () => {
      setPicking((open) => (open?.gesture === gesture ? undefined : open));
      endPicker(gesture);
    });
    // The picker is a question too: it goes with the view, and its gesture then ends.
    void edits
      .ask('picker', () => picked, undefined)
      .then(() => {
        endPicker(gesture);
      });
    setPicking({
      gesture,
      mode: {
        from: nameOf(source),
        allows: (element) =>
          targets.optionsTo({ id: element.id, type: element.type as ConceptType }).length > 0,
        newTypes: targets.newTypes,
      },
      sourceId,
      source,
      targets,
      at,
      containerId,
      client,
    });
  };

  const gesture = (handled: ConnectHandleGesture) => {
    if (!latest.current.canEdit) {
      return;
    }
    if (handled.kind === 'tap') {
      void pickAt(handled.sourceId, undefined, undefined);
      return;
    }
    const scene = sceneNow();
    if (scene === undefined) {
      return;
    }
    if (conceptIn(scene, handled.sourceId) === undefined) {
      // A note's or a group's plain connection, where the rules allow it.
      if (handled.allowed && handled.targetId !== undefined) {
        void connectShown(handled.sourceId, handled.targetId);
      }
      return;
    }
    const target = handled.targetId === undefined ? undefined : conceptIn(scene, handled.targetId);
    if (handled.targetId !== undefined && target !== undefined) {
      // A concept: its relationship, or a message when none is valid.
      void connectShown(handled.sourceId, handled.targetId);
      return;
    }
    // An empty spot, a group, or a note: the picker there, the engine says `allowed` only of a
    // component that takes the connection.
    void pickAt(
      handled.sourceId,
      { at: handled.at, containerId: magicContainerAt(scene, handled.at) },
      handled.client,
    );
  };

  /** Takes the open picker off the screen; its gesture is the caller's from then on. */
  const takePicking = () => {
    const opened = picking;
    setPicking(undefined);
    if (opened !== undefined) {
      takeGesture(opened.gesture);
    }
    return opened;
  };

  const chooseExisting: TouchConnect['chooseExisting'] = (element) => {
    const opened = takePicking();
    if (opened === undefined) {
      return;
    }
    const { gesture } = opened;
    void (async () => {
      try {
        await connectExisting(opened, element);
      } finally {
        gesture.end();
      }
    })();
  };
  /** Connects to an element of the model chosen in the picker that `opened` was. */
  const connectExisting = async (
    opened: ConnectPicking,
    element: Parameters<TouchConnect['chooseExisting']>[0],
  ) => {
    const { dropped } = opened.gesture;
    const target: ConceptRef = { id: element.id, type: element.type as ConceptType };
    const chosen = await relationshipBetween(
      opened.sourceId,
      opened.source,
      target,
      dropped,
      element.name,
    );
    const scene = sceneNow();
    if (chosen === undefined || scene === undefined) {
      return;
    }
    const { option, relations } = chosen;
    // An element that the view shows is connected where it is.
    const shown = scene.objects.find((object) => object.elementId === element.id);
    if (shown !== undefined) {
      await connections.writeConnection(
        option.type,
        undefined,
        option.reverse
          ? { sourceId: shown.id, targetId: opened.sourceId }
          : { sourceId: opened.sourceId, targetId: shown.id },
        opened.gesture,
      );
      return;
    }
    // Otherwise its object comes with the connection, and with the relationship unless one of
    // the type exists between the two and the user references it.
    const from = option.reverse ? target : opened.source;
    const to = option.reverse ? opened.source : target;
    const labels = relationshipLabels(relations);
    const existing = existingRelationshipsOfType(
      graphWith(relations, sceneNow() ?? scene, opened.sourceId),
      from,
      to,
      option.type,
    );
    const referenced =
      existing.length === 0
        ? undefined
        : await edits.ask<string | undefined | null>(
            'connection',
            () =>
              questions.askExisting(
                {
                  type: defaultName(option.type),
                  relationshipType: option.type,
                  source: option.reverse ? element.name : nameOf(opened.source),
                  target: option.reverse ? nameOf(opened.source) : element.name,
                  relationships: existing.map((each) => ({
                    id: each.id,
                    label: labels.get(each.id) ?? defaultName(each.type),
                  })),
                },
                dropped,
              ),
            null,
          );
    // The question closed with the gesture, or with the view: it makes nothing.
    if (wasDropped(dropped) || referenced === null) {
      return;
    }
    const ids = { object: createArchiId(), connection: createArchiId() };
    const operation = magicExistingOperation(
      sceneNow() ?? scene,
      {
        sourceId: opened.sourceId,
        containerId: opened.containerId,
        viewId,
        at: opened.at,
        size: defaultSize(
          'DiagramModelArchimateObject',
          element.type,
          edits.newFigure(element.type),
        ),
        element: { id: element.id, type: element.type as ElementType },
        relationship:
          referenced === undefined
            ? { create: true, type: option.type, id: createArchiId() }
            : { create: false, type: option.type, id: referenced },
        reverse: option.reverse,
        ids,
      },
      edits.appearance,
    );
    if (operation === undefined) {
      return;
    }
    edits.selectWhenRead([ids.object]);
    void opened.gesture.send(t('editing.labels.createConnection'), operation, {
      hooks: {
        redone: () => {
          edits.selectWhenRead([ids.object]);
        },
      },
    });
  };

  const chooseNew: TouchConnect['chooseNew'] = (entry, name) => {
    const opened = takePicking();
    if (opened === undefined) {
      return false;
    }
    const options = opened.targets.optionsToNew(entry.elementType);
    const hasFolder = tree?.items.some(
      (item) => item.kind === 'folder' && item.folderType === defaultFolderType(entry.elementType),
    );
    if (options.length === 0 || hasFolder !== true) {
      opened.gesture.end();
      editing.notice(t('touch.add.notCreated'));
      return false;
    }
    const { gesture } = opened;
    void (async () => {
      try {
        await connectNew(opened, entry, name, options);
      } finally {
        gesture.end();
      }
    })();
    return true;
  };
  /** Connects to a new element of an entry chosen in the picker that `opened` was. */
  const connectNew = async (
    opened: ConnectPicking,
    entry: NewEntry,
    name: string,
    options: readonly RelationshipOption[],
  ) => {
    const { dropped } = opened.gesture;
    const option = await edits.ask(
      'connection',
      () =>
        questions.askRelationship(
          nameOf(opened.source),
          name === '' ? (entry.profile?.name ?? defaultName(entry.elementType)) : name,
          options,
          dropped,
        ),
      undefined,
    );
    const scene = sceneNow();
    // The question closed with the gesture, or with the view: it makes nothing.
    if (option === undefined || scene === undefined || wasDropped(dropped)) {
      return;
    }
    // Archi edits the name of a new element at once (EDIT_NAME_ON_NEW_OBJECT), unless the picker
    // named it, or it is a junction.
    connections.createConnectedElement(
      scene,
      {
        sourceId: opened.sourceId,
        containerId: opened.containerId,
        at: opened.at,
        elementType: entry.elementType as ElementType,
        relationshipType: option.type,
        ...(name === '' ? {} : { name }),
        ...(entry.profile === undefined ? {} : { profile: entry.profile.id }),
      },
      name === '' && entry.elementType !== 'Junction',
      opened.gesture,
    );
  };

  return {
    rules,
    gesture,
    pickFrom: (sourceId) => {
      void pickAt(sourceId, undefined, undefined);
    },
    picking,
    // The picker reports its close before the choice that closed it: the choice, in the same
    // task, takes the gesture over (`takePicking`), and a close alone ends it.
    closePicker: () => {
      const open = openPicker.current;
      setPicking(undefined);
      queueMicrotask(() => {
        if (open !== undefined) {
          endPicker(open.gesture);
        }
      });
    },
    chooseExisting,
    chooseNew,
  };
}
