// The connections of a view as both shells draw and change them (ADR-0014), rebuilt after Archi's
// diagram editor (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/) as
// the classic shell's view editor made them, and moved out of it without a change of behaviour
// (touch-shell-plan §2.8):
// - where a connection of a type, or the Magic Connector, may start and end, under the rules that
//   the app-api installed and the relationships read so far (ArchimateDiagramConnectionPolicy);
// - a drawn connection, a plain one or a relationship's, after Archi's question when a relationship
//   of the type exists already between the concepts (CreateDiagramConnectionCommand,
//   CreateDiagramArchimateConnectionWithDialogCommand); the new connection is selected;
// - the Magic Connector's menus where it ended, and what a choice makes: a relationship to the
//   target, forward or in reverse, or a new element with its relationship and connection, whose
//   name is then edited in place (MagicConnectionCreationTool, MagicConnectionModelFactory);
// - an end of a connection moved to another component under the rules, after Archi's warning when
//   other views are affected (ArchimateDiagramConnectionPolicy `getReconnectCommand`,
//   ReconnectDiagramConnectionCommand);
// - Invert Connection Direction (InvertConnectionAction, InvertConnectionCommand) and Delete
//   Bendpoints (DeleteBendpointsAction) of the connections given.
// The edits run in turn with the view's other edits (`viewEdits.ts`). Each shell brings its
// presentation: the tool or gesture that draws, and the dialogs and menus of the questions, which
// it asks through `askExisting`, `askChoice`, and `askReconnect`. A question that the view closes
// before its answer makes nothing (`ViewEdits.ask`).

import type { QueryClient } from '@tanstack/react-query';
import type { Operation, Relation, TreeResponse } from '@webarchi/app-api-client';
import {
  PLAIN_CONNECTION,
  createArchiId,
  defaultFolderType,
  defaultName,
  existingRelationshipsOfType,
  getViewpoint,
  isAllowedConcept,
  isMagicConnectorTarget,
  isValidConnection,
  isValidRelationship,
  magicConnectorElementsFirst,
  magicConnectorRelationshipsFirst,
  magicConnectorTargetMenu,
  type ConceptRef,
  type ConceptType,
  type ConnectionType,
  type ElementType,
  type RelationshipType,
  type RelationshipsMatrix,
} from '@webarchi/core';
import type { ConnectionDrawn, ConnectRules, Diagram } from '@webarchi/diagram';
import {
  conceptIn,
  connectRulesFor,
  drawnConnectionOperation,
  endIn,
  graphOf,
  magicElementOperation,
} from '@webarchi/editing';
import { defaultSize, type Point, type Scene } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import { useLayoutEffect, useRef, type RefObject } from 'react';

import { conceptQuery, inTime, readQuery, relationsQuery } from '../api/queries.ts';
import {
  invalidateModel,
  type EditHooks,
  type EditingActions,
  type GoesBy,
} from '../editing/EditingContext.tsx';
import { OperationFailure } from '../editing/operations.ts';
import type { MenuEntry } from '../menu/ContextMenu.tsx';
import { sinceNow } from '../model/wentOn.ts';
import {
  elementsFirstEntries,
  magicContainerAt,
  relationshipsFirstEntries,
  targetMenuEntries,
  type MagicChoice,
  type MagicLabels,
} from './magicConnector.ts';
import { bendpointsScene, invertedScene, reconnectedScene } from './ownScene.ts';
import { wasDropped, type PlaceInOrder, type ViewEdits } from './viewEdits.ts';

/**
 * What a connection gesture draws: a connection of a type, a relationship's or a plain one, or the
 * Magic Connector's.
 */
export type ConnectionDrawing =
  | { readonly kind: 'connection'; readonly connectionType: ConnectionType }
  | { readonly kind: 'magic' };

/**
 * Archi's question when a relationship of the type exists already between the concepts
 * (CreateDiagramArchimateConnectionWithDialogCommand): show one of them, or create another.
 */
export interface ExistingQuestion {
  /** The name of the relationship's type, such as "Serving relation". */
  readonly type: string;
  readonly relationshipType: string;
  /** The labels of the source's and the target's concepts. */
  readonly source: string;
  readonly target: string;
  /** The relationships of the type between them, with their labels. */
  readonly relationships: readonly { readonly id: string; readonly label: string }[];
}

/** A new element connected from a component, as `createConnectedElement` makes it. */
export interface ConnectedElement {
  readonly sourceId: string;
  readonly containerId: string | undefined;
  /** The top left corner of the new object, absolute. */
  readonly at: Point;
  readonly elementType: ElementType;
  readonly relationshipType: RelationshipType;
  /** The new element's name; without it, the specialization's or Archi's default name. */
  readonly name?: string;
  /** The new element's specialization, a profile of the model for its class. */
  readonly profile?: string;
}

/**
 * The label of a relationship as Archi's New Connection question lists it: its name or the default
 * name of its class, with its specialization.
 */
export function relationshipLabel(relationship: {
  readonly name: string;
  readonly type: string;
  readonly specialization?: { readonly name: string } | undefined;
}): string {
  const name = relationship.name === '' ? defaultName(relationship.type) : relationship.name;
  return (
    name +
    (relationship.specialization === undefined ? '' : ` (${relationship.specialization.name})`)
  );
}

/** An end of a new connection, with its label in Archi's question. */
export interface NamedConcept {
  readonly concept: ConceptRef;
  readonly name: string;
}

/** The relationship that a new connection shows: a new one, or one that exists, by its ID. */
export type ConnectedRelationship =
  { readonly create: true } | { readonly create: false; readonly id: string };

/**
 * The relationships that the types of a new connection between two concepts go by, or from one alone, as
 * `ViewEdits.readRelationships` takes them (#609): one between the two; and, at a junction, any of its own,
 * as all the relationships of a junction have one type.
 */
export const typesGoBy = (source: ConceptRef, target?: ConceptRef): GoesBy => {
  const ends = [source, ...(target === undefined ? [] : [target])];
  const conceptIds = ends.map(({ id }) => id);
  return ends.some(({ type }) => type === 'Junction') ? [conceptIds] : [conceptIds, []];
};

/** An end of a connection moved to a component. */
export interface ReconnectedEnd {
  readonly connectionId: string;
  readonly end: 'source' | 'target';
  readonly componentId: string;
}

/**
 * What the relationship rules say of something that a shell offers; `unread` while they are not read. A
 * menu then shows it in its place, disabled, and offers it once they are there, without another gesture
 * (#575).
 */
export type RulesSay = 'allowed' | 'refused' | 'unread';

/** What a shell's view has at the moment, read at each use: it changes with every read. */
export interface ConnectionEditsState {
  /** The concepts that the view shows, for their labels in the New Connection question. */
  readonly concepts: ReadonlyMap<string, { readonly label: string }>;
  /** The view's viewpoint, which limits the types that the Magic Connector offers. */
  readonly viewpoint: string | undefined;
}

/** What a shell gives the connection edits of its view. */
export interface ConnectionEditsInput {
  readonly modelId: string;
  readonly viewId: string;
  /** The edits of the view (`useViewEdits`), in whose turn the connections' edits run. */
  readonly edits: ViewEdits;
  /** The view's engine. */
  readonly diagram: RefObject<Diagram | undefined>;
  /** The rules that the app-api installed (`matrixOf`); nothing until they are read. */
  readonly matrix: RelationshipsMatrix | undefined;
  /** The model tree as read, for the top-level folder of a new element; nothing until it is. */
  readonly tree: TreeResponse | undefined;
  /** The functions of the editing of the open model (`useEditingActions`). */
  readonly editing: EditingActions;
  readonly queries: QueryClient;
  readonly t: TFunction;
  /** What the view has at the moment, read at each use. */
  readonly state: () => ConnectionEditsState;
  /**
   * Asks Archi's question when a relationship of the type exists already between the concepts;
   * answers the relationship to show, or nothing to create another. The question closes, with
   * nothing, when `dropped` aborts: a refusal dropped the gesture (`PlaceInOrder`).
   */
  readonly askExisting: (
    question: ExistingQuestion,
    dropped: AbortSignal,
  ) => Promise<string | undefined>;
  /**
   * Shows the Magic Connector's menu at a point of the window; answers the choice, or nothing when
   * the menu closed without one. The menu closes when `dropped` aborts, as `askExisting` does.
   */
  readonly askChoice: (
    entries: readonly MenuEntry[],
    client: Point,
    dropped: AbortSignal,
  ) => Promise<MagicChoice | undefined>;
  /**
   * Asks Archi's warning before a reconnect that affects other views; answers whether to go on: not when
   * `dropped` aborts, which closes it.
   */
  readonly askReconnect: (dropped: AbortSignal) => Promise<boolean>;
}

/** The connection edits of a view, as `useConnectionEdits` offers them to its shell. */
export interface ConnectionEdits {
  /**
   * The relationship that a connection of a type between two concepts shows, after `askExisting` when one
   * exists already; nothing when the gesture that holds `place` was dropped, when the view closed before
   * the answer, or when the relationships could not be read, which a notice says.
   */
  readonly relationshipFor: (
    type: RelationshipType,
    source: NamedConcept,
    target: NamedConcept,
    place: PlaceInOrder,
  ) => Promise<ConnectedRelationship | undefined>;
  /** Reads the relationships of a component's concept for the rules, when they are not read yet. */
  readonly readRelationsOf: (componentId: string) => void;
  /**
   * Where a connection that is drawn may start and end (ArchimateDiagramConnectionPolicy), as the
   * engine takes them; nothing is allowed without a drawing, the rules, or the engine.
   */
  readonly connectRules: (drawing: ConnectionDrawing | undefined) => ConnectRules;
  /**
   * Writes a connection of a type between two components, with the specialization of a new
   * relationship, after `askExisting` when a relationship of the type exists already between the
   * concepts; the new connection is selected once the view is read again. It holds its place in
   * the line of the edits from the moment it is drawn while it reads and asks (#498): a gesture after
   * it is sent after it. A refusal before its edit is handed over drops it, its question closes,
   * and it writes nothing (#457). `gesture` is the shell's place, when the gesture asked its own
   * question first; the connection's edit is handed over in it.
   */
  readonly writeConnection: (
    connectionType: ConnectionType,
    profile: string | undefined,
    drawn: { readonly sourceId: string; readonly targetId: string },
    gesture?: PlaceInOrder,
  ) => Promise<void>;
  /**
   * A new element connected from a component, as the Magic Connector makes one ("Create
   * Element"): the element, named or with its default name and with a specialization, its object
   * at `at` in the container, and a relationship of the type from the source with its connection,
   * as one edit, built on `scene`. The new object is selected once the view is read again, its name
   * then edited in place with `editName`. Answers whether the edit was asked for: nothing is made
   * without the class's top-level folder. With `place`, the edit is handed over in the place of the
   * gesture that chose it (`PlaceInOrder`).
   */
  readonly createConnectedElement: (
    scene: Scene,
    created: ConnectedElement,
    editName: boolean,
    place?: PlaceInOrder,
  ) => boolean;
  /**
   * What the Magic Connector does where it ended: its menu (`askChoice`) at the pointer, and what
   * the choice makes.
   */
  readonly magicAt: (drawn: ConnectionDrawn) => Promise<void>;
  /** Whether an end of a connection may move to a component, under the rules of its type. */
  readonly reconnectAllowed: (
    connectionId: string,
    end: 'source' | 'target',
    componentId: string,
  ) => boolean;
  /** Moves an end of a connection to a component, after `askReconnect` when other views change. */
  readonly reconnectAt: (moved: ReconnectedEnd) => Promise<void>;
  /**
   * Whether the rules let Invert Connection Direction turn a relationship of the connections `ids` round;
   * nothing when none of them shows a relationship.
   */
  readonly mayInvert: (ids: readonly string[]) => RulesSay | undefined;
  /** Invert Connection Direction of the connections `ids`. */
  readonly invertConnections: (ids: readonly string[]) => Promise<void>;
  /** Delete Bendpoints of the connections `ids`. */
  readonly deleteBendpoints: (ids: readonly string[]) => void;
}

/**
 * The connection edits of a view of a model, on the view's edits (`useViewEdits`) and its engine:
 * drawing, the Magic Connector, reconnecting, inverting, and deleting bendpoints.
 */
export function useConnectionEdits(input: ConnectionEditsInput): ConnectionEdits {
  const { modelId, viewId, edits, diagram, matrix, tree, editing, queries, t } = input;
  const { runEdit, runShown, versionOf, knownRelations, appearance, newFigure, selectWhenRead } =
    edits;
  // What changes with every render, and the shell's questions, as they are at each use.
  const shell = useRef({
    state: input.state,
    askExisting: input.askExisting,
    askChoice: input.askChoice,
    askReconnect: input.askReconnect,
  });
  shell.current = {
    state: input.state,
    askExisting: input.askExisting,
    askChoice: input.askChoice,
    askReconnect: input.askReconnect,
  };

  // What follows from the rules shows once they are read, in the commit that has them, and without
  // another gesture (#575): the engine asks for them when it draws, and when the pointer moves.
  useLayoutEffect(() => {
    diagram.current?.rulesChanged();
  }, [diagram, matrix]);

  /** Reads the relationships of a component's concept for the rules, when they are not read yet. */
  const readRelationsOf = (componentId: string) => {
    const current = diagram.current;
    const concept = current === undefined ? undefined : conceptIn(current.scene(), componentId);
    if (concept !== undefined) {
      readQuery(queries, relationsQuery(modelId, concept.id)).catch(() => undefined);
    }
  };
  /**
   * Where the connection that is drawn may start and end (ArchimateDiagramConnectionPolicy): the
   * Magic Connector starts at a concept, takes a concept as its target unless one of the two is a
   * relationship of the other, and ends anywhere else too.
   */
  const connectRules = (drawing: ConnectionDrawing | undefined): ConnectRules => {
    const current = diagram.current;
    if (drawing === undefined || matrix === undefined || current === undefined) {
      return { canStart: () => false, canConnect: () => false };
    }
    const scene = () => current.scene();
    let ends: (string | undefined)[] = [];
    const rules = connectRulesFor(
      drawing.kind === 'magic' ? undefined : drawing.connectionType,
      scene,
      () => knownRelations(ends),
      matrix,
    );
    return {
      endsAnywhere: drawing.kind === 'magic',
      canStart: (id: string) => {
        readRelationsOf(id);
        ends = [conceptIn(scene(), id)?.id];
        return rules.canStart(id);
      },
      canConnect: (sourceId: string, targetId: string) => {
        readRelationsOf(targetId);
        const source = conceptIn(scene(), sourceId);
        const target = conceptIn(scene(), targetId);
        ends = [source?.id, target?.id];
        return (
          rules.canConnect(sourceId, targetId) &&
          (drawing.kind !== 'magic' ||
            (source !== undefined &&
              target !== undefined &&
              isMagicConnectorTarget(knownRelations(ends), source, target)))
        );
      },
    };
  };

  /**
   * The stored size of a component, -1 for a default, as a loop's bendpoints take it: after the
   * own edits that the scene shows (#448).
   */
  const storedSizeOf = (id: string): { width: number; height: number } => {
    const stored = edits.storedSizeOf(id);
    return {
      width: typeof stored.width === 'number' ? stored.width : -1,
      height: typeof stored.height === 'number' ? stored.height : -1,
    };
  };

  /**
   * Which relationship a drawn connection shows (CreateDiagramArchimateConnectionWithDialogCommand), as the
   * edits before the gesture leave the model, those that still wait in the view included (#609).
   */
  const relationshipFor: ConnectionEdits['relationshipFor'] = async (
    type,
    source,
    target,
    gesture,
  ) => {
    const { dropped } = gesture;
    const ends: GoesBy = [[source.concept.id], [target.concept.id]];
    let relations: Relation[];
    try {
      // A read that a gesture made meanwhile cancelled, as a selection that another figure's
      // drag changes, is read again (#498).
      relations = (await gesture.readRelationships(...ends)).flat();
    } catch (error: unknown) {
      gesture.fail(t('editing.labels.createConnection'), error);
      return undefined;
    }
    if (wasDropped(dropped)) {
      return undefined;
    }
    const existing = existingRelationshipsOfType(
      graphOf([relations]),
      source.concept,
      target.concept,
      type,
    );
    if (existing.length === 0) {
      return { create: true };
    }
    const labels = new Map(
      relations.map(({ relationship }) => [relationship.id, relationshipLabel(relationship)]),
    );
    const chosen = await edits.ask<string | undefined | null>(
      () =>
        shell.current.askExisting(
          {
            type: defaultName(type),
            relationshipType: type,
            source: source.name,
            target: target.name,
            relationships: existing.map(({ id }) => ({ id, label: labels.get(id) ?? '' })),
          },
          dropped,
        ),
      null,
      gesture,
    );
    // The question closed with the gesture, whose scene held the refused edit, or with the view.
    if (wasDropped(dropped) || chosen === null) {
      return undefined;
    }
    return chosen === undefined ? { create: true } : { create: false, id: chosen };
  };

  /**
   * Writes a connection between two components (CreateDiagramConnectionCommand,
   * CreateDiagramArchimateConnectionWithDialogCommand): a plain one, or a relationship's, after
   * Archi's question when one of the type exists already between the concepts; a connection from
   * an object to itself gets three bendpoints. The new connection is selected once the view is
   * read again. Built on the scene as it is now, it holds its place in the line while it
   * reads and asks (#498), and writes nothing when a refusal drops the gesture before its edit is
   * handed over (`PlaceInOrder`).
   */
  const writeConnection = async (
    connectionType: ConnectionType,
    profile: string | undefined,
    drawn: { readonly sourceId: string; readonly targetId: string },
    gesture: PlaceInOrder = edits.placeInOrder(),
  ) => {
    try {
      await writeConnectionIn(connectionType, profile, drawn, gesture);
    } finally {
      gesture.end();
    }
  };
  const writeConnectionIn = async (
    connectionType: ConnectionType,
    profile: string | undefined,
    drawn: { readonly sourceId: string; readonly targetId: string },
    place: PlaceInOrder,
  ) => {
    const { dropped } = place;
    const current = diagram.current;
    if (current === undefined || wasDropped(dropped)) {
      return;
    }
    const scene = current.scene();
    const id = createArchiId();
    const loop = drawn.sourceId === drawn.targetId ? storedSizeOf(drawn.sourceId) : undefined;
    const label = t('editing.labels.createConnection');
    let relationship:
      | { readonly create: true; readonly id: string; readonly profile?: string }
      | { readonly create: false; readonly id: string }
      | undefined;
    if (connectionType !== PLAIN_CONNECTION) {
      const source = conceptIn(scene, drawn.sourceId);
      const target = conceptIn(scene, drawn.targetId);
      if (source === undefined || target === undefined) {
        return;
      }
      const named = (concept: ConceptRef): NamedConcept => ({
        concept,
        name: shell.current.state().concepts.get(concept.id)?.label ?? concept.id,
      });
      const shows = await relationshipFor(connectionType, named(source), named(target), place);
      if (shows === undefined) {
        return;
      }
      relationship = shows.create
        ? { ...shows, id: createArchiId(), ...(profile === undefined ? {} : { profile }) }
        : shows;
    }
    const operation = drawnConnectionOperation(
      scene,
      {
        type: connectionType,
        sourceId: drawn.sourceId,
        targetId: drawn.targetId,
        id,
        ...(relationship === undefined ? {} : { relationship }),
        ...(loop === undefined ? {} : { loop }),
      },
      appearance,
    );
    selectWhenRead([id], place.wentOn);
    void place.send(label, operation, {
      hooks: {
        redone: (wentOn) => {
          selectWhenRead([id], wentOn);
        },
      },
    });
  };

  /** The concepts at the Magic Connector's ends in a scene; nothing without one at its source. */
  const magicEndsIn = (scene: Scene, drawn: Pick<ConnectionDrawn, 'sourceId' | 'targetId'>) => {
    const source = conceptIn(scene, drawn.sourceId);
    if (source === undefined) {
      return undefined;
    }
    const target = drawn.targetId === undefined ? undefined : conceptIn(scene, drawn.targetId);
    return { source, target };
  };
  /**
   * The Magic Connector's menu with the relationships of its ends read (MagicConnectionCreationTool
   * `handleCreateConnection`): on a concept that it takes, the valid types forward and in reverse;
   * elsewhere the menus of a new element, relationships first or, with `toggle`, elements first.
   */
  const magicMenuOf = (
    rules: RelationshipsMatrix,
    relations: Relation[][],
    ends: NonNullable<ReturnType<typeof magicEndsIn>>,
    drawn: Pick<ConnectionDrawn, 'targetId' | 'toggle'>,
  ): MenuEntry[] => {
    const { source, target } = ends;
    const graph = graphOf(relations);
    const viewpoint = getViewpoint(shell.current.state().viewpoint);
    const allowed = (type: ConceptType) => isAllowedConcept(viewpoint, type);
    const labels: MagicLabels = {
      phrase: (type, reverse) => t(`views.magic.${reverse ? 'reverse' : 'forward'}.${type}`),
      layer: (layer) => t(`views.magic.layers.${layer}`),
    };
    return drawn.targetId !== undefined && target !== undefined
      ? targetMenuEntries(magicConnectorTargetMenu(graph, source, target, allowed, rules), labels)
      : drawn.toggle
        ? elementsFirstEntries(magicConnectorElementsFirst(graph, source, allowed, rules), labels)
        : relationshipsFirstEntries(
            magicConnectorRelationshipsFirst(graph, source, allowed, rules),
            labels,
          );
  };
  const createConnectedElement: ConnectionEdits['createConnectedElement'] = (
    scene,
    created,
    editName,
    place,
  ) => {
    const folderType = defaultFolderType(created.elementType);
    const folder = tree?.items.find(
      (item) => item.kind === 'folder' && item.folderType === folderType,
    );
    if (folder === undefined) {
      return false;
    }
    const ids = {
      element: createArchiId(),
      object: createArchiId(),
      relationship: createArchiId(),
      connection: createArchiId(),
    };
    const operation = magicElementOperation(
      scene,
      {
        sourceId: created.sourceId,
        containerId: created.containerId,
        viewId,
        at: created.at,
        size: defaultSize(
          'DiagramModelArchimateObject',
          created.elementType,
          newFigure(created.elementType),
        ),
        folder: folder.id,
        elementType: created.elementType,
        ...(created.name === undefined ? {} : { name: created.name }),
        ...(created.profile === undefined ? {} : { profile: created.profile }),
        relationshipType: created.relationshipType,
        ids,
      },
      appearance,
    );
    if (operation === undefined) {
      return false;
    }
    selectWhenRead([ids.object], place?.wentOn ?? sinceNow(), editName);
    const label = t('editing.labels.createDiagramObject');
    const hooks: EditHooks = {
      redone: (wentOn) => {
        selectWhenRead([ids.object], wentOn);
      },
    };
    void (place === undefined
      ? runEdit(label, operation, hooks)
      : place.send(label, operation, { hooks }));
    return true;
  };

  /**
   * What a choice of the Magic Connector makes in a scene: the connection to the target, or the
   * element with its relationship and connection, whose name is then edited in place.
   */
  const magicChosenIn = async (
    scene: Scene,
    drawn: Pick<ConnectionDrawn, 'sourceId' | 'targetId' | 'at'>,
    choice: MagicChoice,
    gesture: PlaceInOrder,
  ) => {
    if (choice.kind === 'relationship' && drawn.targetId !== undefined) {
      // A reverse type goes from the target to the source (swapSourceAndTargetConcepts).
      await writeConnection(
        choice.type,
        undefined,
        choice.reverse
          ? { sourceId: drawn.targetId, targetId: drawn.sourceId }
          : { sourceId: drawn.sourceId, targetId: drawn.targetId },
        gesture,
      );
      return;
    }
    if (choice.kind !== 'element') {
      return;
    }
    // Archi selects the new element and edits its name (EDIT_NAME_ON_NEW_OBJECT).
    createConnectedElement(
      scene,
      {
        sourceId: drawn.sourceId,
        containerId: magicContainerAt(scene, drawn.at),
        at: drawn.at,
        elementType: choice.elementType,
        relationshipType: choice.relationshipType,
      },
      choice.elementType !== 'Junction',
      gesture,
    );
  };

  /**
   * What the Magic Connector does where it ended (MagicConnectionCreationTool
   * `handleCreateConnection`): on a concept it takes, the menu of the valid types forward and in
   * reverse; elsewhere the menus of a new element, relationships first or, with Ctrl, elements
   * first. A choice writes the connection, or the element with its relationship and connection,
   * whose name is then edited in place. Built on the scene as it is now, it holds its place in the
   * line while it reads and its menu is open (#498): a refusal before its edit is handed
   * over closes the menu, and nothing is made (#457).
   */
  const magicAt = async (drawn: ConnectionDrawn) => {
    const gesture = edits.placeInOrder();
    try {
      await magicWith(drawn, gesture);
    } finally {
      gesture.end();
    }
  };
  const magicWith = async (drawn: ConnectionDrawn, gesture: PlaceInOrder) => {
    const current = diagram.current;
    if (current === undefined || matrix === undefined) {
      return;
    }
    const scene = current.scene();
    const ends = magicEndsIn(scene, drawn);
    if (ends === undefined) {
      return;
    }
    const label = t('editing.labels.createDiagramObject');
    let relations: Relation[][];
    try {
      relations = await edits.readRelationships(...typesGoBy(ends.source, ends.target));
    } catch (error: unknown) {
      gesture.fail(label, error);
      return;
    }
    const entries = magicMenuOf(matrix, relations, ends, drawn);
    if (entries.length === 0 || wasDropped(gesture.dropped)) {
      return;
    }
    const choice = await edits.ask(
      () => shell.current.askChoice(entries, drawn.client, gesture.dropped),
      undefined,
      gesture,
    );
    if (choice === undefined || wasDropped(gesture.dropped)) {
      return;
    }
    await magicChosenIn(scene, drawn, choice, gesture);
  };

  /** The type of a connection for the rules: its relationship's, or a plain connection. */
  const connectionTypeOf = (connectionId: string): ConnectionType | undefined => {
    const connection = diagram.current
      ?.scene()
      .connections.find((each) => each.id === connectionId);
    if (connection === undefined) {
      return undefined;
    }
    return connection.eClass === PLAIN_CONNECTION
      ? PLAIN_CONNECTION
      : (connection.relationshipClass as RelationshipType | undefined);
  };

  /**
   * Whether an end of a connection may move to a component (ArchimateDiagramConnectionPolicy
   * `getReconnectCommand`): not to the component it is on, under the rules of its type with the
   * other end as it is.
   */
  const reconnectAllowed = (
    connectionId: string,
    end: 'source' | 'target',
    componentId: string,
  ): boolean => {
    const current = diagram.current;
    const type = connectionTypeOf(connectionId);
    const connection = current?.scene().connections.find((each) => each.id === connectionId);
    if (
      current === undefined ||
      connection === undefined ||
      type === undefined ||
      matrix === undefined
    ) {
      return false;
    }
    const scene = current.scene();
    const otherId = end === 'source' ? connection.targetId : connection.sourceId;
    if (componentId === (end === 'source' ? connection.sourceId : connection.targetId)) {
      return false;
    }
    readRelationsOf(componentId);
    const graph = knownRelations([
      conceptIn(scene, componentId)?.id,
      conceptIn(scene, otherId)?.id,
    ]);
    const moved = endIn(scene, componentId);
    const other = endIn(scene, otherId);
    return end === 'source'
      ? isValidConnection(graph, moved, other, type, matrix)
      : isValidConnection(graph, other, moved, type, matrix);
  };

  /**
   * A reconnect (ReconnectDiagramConnectionCommand, "Change Source Connection" and "Change Target
   * Connection"): its dry run names the other views whose connections it moves or deletes, and
   * then Archi's warning asks first; the edit expects the connection's version as read. It takes
   * its place in the line at once, as the other gestures that prepare do
   * (`guardedInOrder`), so a gesture after it waits for it. Its dry run comes after the edits
   * handed over before it, moved on over the user's own edits as the edit is (#449): a reconnect
   * right after an own change of the connection, such as its format, does not meet that change as
   * a conflict. A refusal of an edit before it drops it before its dry run, or before the question
   * when the refusal comes during the dry run. The view shows the new ends at once when the edit is
   * handed over (#448), so a gesture after it, such as a bendpoint dragged, is built on them. The
   * promise ends when the edit is handed over, or not made.
   */
  const reconnectAt = (moved: ReconnectedEnd): Promise<void> => {
    const label = t(
      moved.end === 'source' ? 'editing.labels.changeSource' : 'editing.labels.changeTarget',
    );
    const operation: Operation = {
      type: 'reconnect',
      target: { kind: 'component', id: moved.connectionId },
      expected: versionOf(moved.connectionId),
      end: moved.end,
      component: moved.componentId,
    };
    const after = (scene: Scene) =>
      reconnectedScene(scene, moved.connectionId, moved.end, moved.componentId, storedSizeOf);
    return new Promise((resolve) => {
      edits.guardedInOrder(
        label,
        async (guard) => {
          // A refusal of an edit before it, while the stack runs that edit, drops the reconnect:
          // it then sends no dry run and asks nothing.
          await edits.answered(guard);
          if (edits.dropped(guard)) {
            return;
          }
          const dryRun = await editing.dryRun(operation, guard.asked);
          if (edits.dropped(guard)) {
            return;
          }
          if ((dryRun.affectedViews ?? []).length > 0) {
            const proceed = await edits.ask(
              () => shell.current.askReconnect(guard.dropped),
              false,
              guard,
            );
            if (!proceed) {
              return;
            }
          }
          // On the scene as it is now, with the edits before the reconnect that it shows already.
          void edits.send(guard, label, operation, undefined, edits.show(after, guard));
          resolve();
        },
        () => {
          resolve();
        },
        { after },
      );
    });
  };

  /** The relationships that the connections `ids` show, each with its ends as the view shows them. */
  const shownRelationships = (ids: readonly string[]) => {
    const scene = diagram.current?.scene();
    if (scene === undefined) {
      return [];
    }
    const shown = new Map<
      string,
      { id: string; type: RelationshipType; source: ConceptRef; target: ConceptRef }
    >();
    for (const id of ids) {
      const connection = scene.connections.find((each) => each.id === id);
      const relationship = connection?.relationshipId;
      const type = connection?.relationshipClass as RelationshipType | undefined;
      const source = connection === undefined ? undefined : conceptIn(scene, connection.sourceId);
      const target = connection === undefined ? undefined : conceptIn(scene, connection.targetId);
      if (
        relationship !== undefined &&
        type !== undefined &&
        source !== undefined &&
        target !== undefined
      ) {
        shown.set(relationship, { id: relationship, type, source, target });
      }
    }
    return [...shown.values()];
  };
  /**
   * Those of them that may be turned round (InvertConnectionAction): valid from the target to the source,
   * with what the rules know.
   */
  const invertibleRelationships = (ids: readonly string[]) =>
    matrix === undefined
      ? []
      : shownRelationships(ids).filter(({ type, source, target }) =>
          isValidRelationship(knownRelations([source.id, target.id]), target, source, type, matrix),
        );
  const mayInvert: ConnectionEdits['mayInvert'] = (ids) => {
    if (shownRelationships(ids).length === 0) {
      return undefined;
    }
    if (matrix === undefined) {
      return 'unread';
    }
    return invertibleRelationships(ids).length > 0 ? 'allowed' : 'refused';
  };

  /** A relationship as the model has it now, for a turn. */
  const readConcept = (id: string) =>
    inTime(() => readQuery(queries, { ...conceptQuery(modelId, id), staleTime: 0 }));

  /**
   * Invert Connection Direction (InvertConnectionCommand) of the connections `ids`. The
   * relationships are read when it runs, and turned round only while their ends are those that the
   * view shows: the direction that the user turns round is the one shown (ADR-0014). The edit
   * expects the versions of that read, so a change after it meets the conflict at the app-api. A
   * relationship that someone turned round or reconnected since the view was read is a conflict at
   * once: nothing is done, and the model is read again. It takes its place in the line at
   * once and reads after the edits handed over before it are answered, as a reconnect's dry run
   * does: a turn right after an own turn or reconnect reads the ends that those stored. The view
   * shows the turned connections at once when it is handed over (#448), so a gesture after it is
   * built on their new direction. The promise ends when the edit is handed over, or not made.
   */
  const invertConnections = (ids: readonly string[]): Promise<void> => {
    const relationships = invertibleRelationships(ids);
    if (relationships.length === 0) {
      return Promise.resolve();
    }
    const label = t('editing.labels.invertConnection');
    const after = (scene: Scene) =>
      invertedScene(
        scene,
        relationships.map(({ id }) => id),
      );
    return new Promise((resolve) => {
      edits.guardedInOrder(
        label,
        async (guard) => {
          await edits.answered(guard);
          if (edits.dropped(guard)) {
            return;
          }
          const read = await Promise.all(relationships.map(({ id }) => readConcept(id)));
          if (edits.dropped(guard)) {
            return;
          }
          const changed = relationships.filter((shown, index) => {
            const stored = read[index];
            return stored?.source?.id !== shown.source.id || stored.target?.id !== shown.target.id;
          });
          if (changed.length > 0) {
            editing.report(
              label,
              new OperationFailure(409, {
                code: 'ConflictingChange',
                message: `${changed.map(({ id }) => id).join(', ')} no longer runs as the view shows it`,
              }),
            );
            invalidateModel(queries, modelId);
            return;
          }
          const onScene = edits.show(after, guard);
          void edits.send(
            guard,
            label,
            {
              type: 'invertRelationships',
              targets: relationships.map(({ id }, index) => ({
                target: { kind: 'concept' as const, id },
                expected: read[index]?.version ?? '',
              })),
            },
            undefined,
            onScene,
          );
          resolve();
        },
        () => {
          resolve();
        },
        { after },
      );
    });
  };

  /**
   * Delete Bendpoints (Archi: DeleteBendpointsAction): every connection of `ids` with bendpoints
   * loses them, as one setBendpoints with the versions of the view as read; the view shows it at
   * once (#448).
   */
  const deleteBendpoints = (ids: readonly string[]) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const changes = ids.flatMap((id) => {
      const connection = figure.connections.find((each) => each.id === id);
      return connection === undefined || connection.bendpoints.length === 0
        ? []
        : [{ target: { kind: 'component' as const, id }, expected: versionOf(id), bendpoints: [] }];
    });
    if (changes.length > 0) {
      void runShown(
        t('editing.labels.deleteBendpoints'),
        { type: 'setBendpoints', changes },
        {
          scene: bendpointsScene(
            figure,
            changes.map(({ target }) => ({ id: target.id, bendpoints: [] })),
          ),
        },
      );
    }
  };

  return {
    relationshipFor,
    readRelationsOf,
    connectRules,
    writeConnection,
    createConnectedElement,
    magicAt,
    reconnectAllowed,
    reconnectAt,
    mayInvert,
    invertConnections,
    deleteBendpoints,
  };
}
