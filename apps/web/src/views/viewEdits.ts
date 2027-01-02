// The editing of a view as both shells make it (ADR-0008, ADR-0014, ADR-0020), rebuilt after
// Archi's diagram editor (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/)
// as the classic shell's view editor made it, and moved out of it without a change of behaviour
// (touch-shell-plan §2.8):
// - the edits of the view go in the order of the gestures and actions that made them, each in its place in
//   the line of the model's edits (`EditingActions.ask`, #567) and under a guard against the view's reads
//   from the end of its gesture until its answer, and a refused edit drops the edits of the view that wait
//   behind it (performance plan, phases B and C);
// - the engine shows the reads that may be shown, keeps the scene of a gesture until it ends,
//   freezes after an edit whose outcome is not known, and asks for a failed read again; the
//   versions of the read it shows are what the edits expect, but for a gesture that depends on every
//   child of a container and reads the view itself (below), which expects those of its own read;
// - the engine is read-only for a user who may not change the model, as the app-api's `access`
//   on the model says, and follows that answer when it changes while the view is open (#300): no
//   gesture changes the scene on the screen, so the screen shows nothing that an edit of a reader
//   would have to take back; Archi has no read-only editor;
// - a move, a resize, a new container, and bendpoints, as the engine reports them, are one edit
//   (the layout policy's AddObjectCommand and SetConstraintObjectCommand, CreateBendpointCommand,
//   MoveBendpointCommand, DeleteBendpointCommand);
// - nesting element objects in an element's object, by a move, a new element, or objects of the
//   model tree, offers new relationships between them and adds the connections of hidden
//   relationships that the view lacks, as the model's ARM settings say, in the same edit
//   (CreateNestedArchimateConnectionsWithDialogCommand); the shell asks the question; and a move out
//   of an element's object adds the connections that the view lacks between the two (#604);
// - a new object at a point (CreateDiagramObjectCommand, CreateDiagramArchimateObjectCommand),
//   objects of the model tree added at a point (ArchimateDNDEditPolicy), a rename in place
//   (the edit parts' direct edit), Delete from View (GEF's DeleteAction), and Delete from Model
//   (DeleteFromModelAction), whose question the shell asks;
// - new objects are selected once the read that holds them is shown, and the name of a new one
//   edited then (EDIT_NAME_ON_NEW_OBJECT), unless the user went on since they asked for them, or for the
//   Redo that brings them back (`model/wentOn.ts`, #602); a gesture that depends on every child of a container
//   (Order ▸, Delete from View (keep children)) counts them before that, as Archi does: in its turn
//   it reads the view itself and is made on that read (ADR-0014, #476); it counts the objects that come
//   into a container by another way than the view's own edits in the same way, such as those that an
//   Undo brings back or that another tab nests in it (#506), and is made in the same way after every
//   Undo and Redo, whatever it did (#585);
// - a nesting and a drop from the model tree add the connections that the view lacks in their turn: they
//   read the view themselves when an edit before them may have added or moved some that their scene does
//   not have (ADR-0014, #603);
// - a gesture goes by the relationships as the edits before it leave them (`relationshipsStored`, ADR-0014,
//   #609), and waits only for those that can change one that it goes by, so that ARM's question opens at
//   once behind any other;
// - an edit waits for its reads in time (`inTime`, ADR-0014, #574), as the edits behind it wait too: when one
//   is not answered by then, it is not made, and what waits behind it goes on. Behind a nesting or a move,
//   which the view shows at once, that was made on a scene that never came, and is dropped (`dropBehind`);
// - an Undo or a Redo runs in the command stack, but the view shows at once what it leaves, as it shows
//   its own edits, so that a gesture right after it is built on that (`follow`, ADR-0014, #566): it keeps
//   what each edit changed on the scene (`sceneChange.ts`). While one waits for its turn, so that what it
//   leaves is not known, a gesture that is built on the scene is not made, with a notice;
// - a question that an edit asks the user first ends with the view: once nobody can answer it any
//   more, it has the answer that chooses nothing, and what waits behind it goes on (#510). One of a view
//   that is out of sight, behind another tab, opens once the view is in sight, and until then the user is
//   told of it, and only the later edits of the view wait for it (#573, #567): these stepped aside with the
//   edit that asks, so an Undo or a Redo made elsewhere is done before them, and the view shows it so. When
//   it has to do with one of them, all of them are dropped (`showBefore`). A question closes once its edit is
//   dropped.
// Each shell brings its presentation: the engine's mount with its own options, what a selection
// does, the dialogs of the questions, and the palette, menus, and keys that ask for the edits.

import type { QueryClient } from '@tanstack/react-query';
import {
  AppApiError,
  type Operation,
  type OperationResult,
  type Relation,
  type TreeResponse,
  type ViewContent,
} from '@webarchi/app-api-client';
import {
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_ARM_SETTINGS,
  DEFAULT_LEGEND_OPTIONS,
  DEFAULT_NAMES,
  LEGEND_FEATURE,
  createArchiId,
  defaultFolderType,
  defaultName,
  getFeature,
  getViewpoint,
  isAllowedConcept,
  isRelationshipType,
  legendOptionsString,
  newComponent,
  newComponentFormats,
  offersNewRelationship,
  type AppearanceDefaults,
  type ArmOffer,
  type ComponentKind,
  type ConceptType,
  type Feature,
  type NestedRelationshipOption,
  type RelationshipGraph,
  type RelationshipsMatrix,
} from '@webarchi/core';
import type { Creation, Diagram, DiagramOptions, Selection } from '@webarchi/diagram';
import {
  addsObjects,
  containersAddedTo,
  armOperations,
  armPlan,
  componentIn,
  connectionsChangedBy,
  dropPlan,
  graphOf,
  labelEditOf,
  labelEditOperation,
  leavingConnections,
  missingOperations,
  outcomeOf,
  type Addressable,
  type ArmInput,
  type ArmObject,
  type ArmPlan,
  type ChangedRelationships,
  type ChangedConnection,
  type DraggedObjects,
  type EditInTurn,
  type EditKey,
  type EditOutcome,
  type KnownRelationship,
  type LabelEdit,
} from '@webarchi/editing';
import {
  defaultSize,
  LEGEND_DEFAULT_SIZE,
  type Bendpoint,
  type Point,
  type Scene,
  type SceneObject,
} from '@webarchi/notation';
import { keyForCount } from '@webarchi/texts';
import type { TFunction } from 'i18next';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import {
  conceptQuery,
  inTime,
  queryKeys,
  readAgain,
  readAnew,
  readQuery,
  ReadTooLate,
  relationsQuery,
  nextEventSequence,
  readView,
  viewReadStartOf,
} from '../api/queries.ts';
import { prepareDelete, runDelete, type DeleteQuestion } from '../editing/deletes.ts';
import {
  isMissing,
  viewGroup,
  type AskedAs,
  type AskedEdit,
  type EditingActions,
  type GoesBy,
} from '../editing/EditingContext.tsx';
import type { HistoryStep, StepOnView } from '../editing/historySteps.ts';
import { canEditWith } from '../model/access.ts';
import { sinceNow, type WentOn } from '../model/wentOn.ts';
import { useInSight } from '../shells/inSight.tsx';
import { OperationFailure } from '../editing/operations.ts';
import { EDIT_ANSWER_MEASURE, EDIT_SHOWN_MEASURE, measuredSince } from './timeline.ts';
import { deletedScene, storedBy, storedWith, type OwnScene, type OwnStored } from './ownScene.ts';
import {
  changedScene,
  changesMeet,
  drawnAsShown,
  knowsAllOf,
  sceneChange,
  type SceneChange,
  type ShownChange,
} from './sceneChange.ts';
import { storedScene, type ViewScene } from './viewScene.ts';

/** The bounds of a diagram object relative to its container, as the model stores them. */
function relativeTo(
  object: SceneObject,
  objects: readonly SceneObject[],
): { x: number; y: number; width: number; height: number } {
  const parent = objects.find((each) => each.id === object.parentId);
  return {
    x: object.bounds.x - (parent?.bounds.x ?? 0),
    y: object.bounds.y - (parent?.bounds.y ?? 0),
    width: object.bounds.width,
    height: object.bounds.height,
  };
}

/** The bounds of a component in the view as read, to keep a default size (-1). */
function readBoundsOf(
  view: Readonly<Record<string, unknown>> | undefined,
  id: string,
): { readonly width?: unknown; readonly height?: unknown } {
  const bounds = componentIn(view ?? {}, id)?.bounds;
  return typeof bounds === 'object' && bounds !== null ? bounds : {};
}

/** The components that an operation deletes from the view, of those that a scene shows. */
function deletedBy(operation: Operation, scene: Scene): string[] {
  if (operation.type === 'compound') {
    return operation.operations.flatMap((each) => deletedBy(each, scene));
  }
  const targets = operation.type === 'delete' ? operation.targets : [];
  const named = new Set(
    targets.flatMap(({ target }) => (target.kind === 'component' ? [target.id] : [])),
  );
  return [...scene.objects, ...scene.connections].flatMap(({ id }) => (named.has(id) ? [id] : []));
}

/**
 * The scene that an Undo or a Redo leaves of a scene of the view (#566): with what the view showed of
 * its edit put back, or made again, and without the components that it deletes, such as a new object,
 * which the view showed only once it had read it. The scene itself when it changes nothing of it.
 */
function steppedScene(scene: Scene, { step, change, sends }: HistoryStep): Scene {
  const changed =
    change === undefined
      ? scene
      : changedScene(scene, change.scene, step === 'undo' ? 'before' : 'after');
  const gone = sends === undefined ? [] : deletedBy(sends, changed);
  return gone.length === 0 ? changed : deletedScene(changed, gone);
}

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

type CommandHooksOf = NonNullable<Parameters<EditingActions['run']>[2]>;

/** The scene that an edit leaves of the one that it is made on; nothing when that has nothing to change. */
type ShownAfter = (scene: Scene) => OwnScene | undefined;

/** An edit of the view that may ask the user a question (`ViewEdits.ask`). */
export interface Asker {
  /** Aborts when the edit is dropped, by a refusal or by an Undo made elsewhere: its question closes. */
  readonly dropped: AbortSignal;
  /** The edit and its place in the line. */
  readonly asked: Pick<AskedEdit, 'edit' | 'before'>;
}

/**
 * The edit of a gesture of the view that reads or asks before its edit is known, and that holds its
 * place in the line of the edits from the moment it was made (#498): a connection drawn, the Magic
 * Connector's or `⊕`'s, which read relationships and may ask the user, and a cut or a paste, which
 * wait for a copy's read. It reads and asks beside the preparations of the view, on the scene as it was
 * when the gesture was made, while the edits after it wait until it hands its edit over (`send`) or gives
 * its place up (`end`). A refusal of an edit of the view, or an edit whose outcome is not known,
 * drops it as it drops the edits that wait (decision 10 of the performance plan, #457): `dropped`
 * aborts, so that its open question closes, and the gesture makes nothing; the message of the
 * dropped edits counts it.
 */
export interface PlaceInOrder extends Asker {
  /** Whether the user went on since the gesture: what it makes is not selected then. */
  readonly wentOn: WentOn;
  /**
   * As `ViewEdits.readRelationships`, with the edits before the gesture that are not handed over yet, such
   * as one that asks too.
   */
  readonly readRelationships: (...by: GoesBy) => Promise<Relation[][]>;
  /**
   * Hands the gesture's edit over in its place, under its guard from now on, as `runEdit` does. The view
   * shows what it leaves when its turn comes, when it was asked for with that (`after` of `placeInOrder`).
   * Nothing is sent when the gesture was dropped or ended, or while the view takes no change.
   */
  readonly send: (
    label: string,
    operation: Operation,
    options?: { readonly hooks?: CommandHooksOf },
  ) => Promise<OperationResult | undefined>;
  /** Gives the place up without an edit; after `send`, nothing more. No refusal counts it then. */
  readonly end: () => void;
  /**
   * Gives the place up as what the gesture waits for failed, such as a read that is too late (`inTime`,
   * #574), with a notice that names its edit; without one when it was dropped, which its message says.
   */
  readonly fail: (label: string, error: unknown) => void;
}

/**
 * Whether a gesture was dropped (`PlaceInOrder.dropped`), read anew at each call: a refusal may
 * drop it while the gesture waits for a read or an answer.
 */
export const wasDropped = (dropped: AbortSignal): boolean => dropped.aborted;

/** Calls `close` once when a gesture is dropped (`PlaceInOrder.dropped`), at once if it was. */
export function whenDropped(dropped: AbortSignal, close: () => void): void {
  if (dropped.aborted) {
    close();
    return;
  }
  dropped.addEventListener('abort', close, { once: true });
}

/** One edit under its guard: whether it was handed over to the command stack, and whether its guard ended. */
export interface Guard extends Asker {
  /** When the edit began: the gesture's release, or the moment it was asked for (D6). */
  readonly startedAt: number;
  handedOver: boolean;
  ended: boolean;
  /** Releases the hold on the reads after the edits that the guard keeps (phase C). */
  readonly release: () => void;
  /** The place of the edit among all that is asked for (`EditingActions.ask`). */
  readonly asked: AskedEdit;
  /**
   * What the edit changes that the view shows only after its read, when it adds objects (`addsObjects`,
   * #476), or adds or moves connections (#603).
   */
  adding?: Adding;
}

/**
 * What an own edit adds to the view, until a read of the view shows it: objects, from when the edit is
 * asked for (#476), with the containers that get them, as far as it is known then, and exactly once it is
 * handed over (#507), and the connections that it adds or moves
 * (`connectionsChangedBy`), from when it is handed over, as ARM, a drop, and a reconnect know theirs only
 * then (#603); and when the edit was answered, in the order of events, once it was.
 */
interface Adding {
  readonly objects: boolean;
  containers: readonly string[];
  connections: readonly ChangedConnection[];
  answeredAt: number | undefined;
}

/**
 * What an edit in its turn finds (`knownInTurn`): its guard, and the view, as the gesture found it, or as
 * read in the edit's turn when that was done already.
 */
interface FoundInTurn {
  readonly guard: Guard;
  readonly scene: Scene;
  readonly readInTurn?: boolean;
}

/** A view that a gesture is made on: as the screen shows it, or as the model stores it (#510). */
export interface ViewState {
  readonly scene: Scene;
  readonly versionOf: (id: string) => string;
  readonly storedSizeOf: (id: string) => { readonly width?: unknown; readonly height?: unknown };
}

/** The edit that a gesture makes on a view, and the scene that the edit leaves of it. */
export interface MadeEdit {
  readonly operation: Operation;
  readonly after: () => OwnScene;
}

/**
 * What an edit goes on with when a read fails that it can be made without: nothing. A read that is too
 * late (`inTime`) fails the edit all the same, which has kept the edits behind it long enough (#574).
 */
function unlessTooLate(error: unknown): undefined {
  if (error instanceof ReadTooLate) {
    throw error;
  }
  return undefined;
}

/** A relationship as read, with its ends, as the rules know it; nothing without its ends. */
function knownOf(item: {
  readonly id: string;
  readonly type: string;
  readonly source?: {
    readonly id: string;
    readonly kind: 'element' | 'relationship';
    readonly type: string;
  };
  readonly target?: {
    readonly id: string;
    readonly kind: 'element' | 'relationship';
    readonly type: string;
  };
}): KnownRelationship[] {
  return item.source === undefined || item.target === undefined
    ? []
    : [{ id: item.id, type: item.type, source: item.source, target: item.target }];
}

/**
 * The engine's options of the view's edits, which a shell puts among the engine's options: the
 * callbacks of the edits, and whether the engine is read-only to begin with, which the user's
 * access to the model decides for both shells (#300).
 */
export type ViewEngineEdits = Required<
  Pick<DiagramOptions, 'onChange' | 'onSceneShown' | 'onGesture' | 'readOnly'>
>;

/** What a new object shows: a new element of a class, or a note, a legend, or a group. */
export type NewObject =
  | {
      readonly kind: 'element';
      readonly elementType: string;
      /** The specialization of the new element. */
      readonly profile?: { readonly id: string };
      /**
       * The new element's name, as the touch shell's picker names it in one step; without it, the
       * default name, edited in place at once.
       */
      readonly name?: string;
    }
  | {
      readonly kind: 'object';
      readonly eClass: 'DiagramModelGroup' | 'DiagramModelNote';
      /** A note that is a legend. */
      readonly legend?: boolean;
    };

/**
 * What came of asking for a new object: the edit was asked for (`asked`); there was nothing to make
 * it with yet, without the engine or the top-level folder of the class (`unready`); or the view takes
 * no change, after an edit whose outcome is not known or while an Undo or a Redo waits, which a notice
 * says (`frozen`).
 */
export type CreateOutcome = 'asked' | 'unready' | 'frozen';

/**
 * The scene that an edit of the view started from, which a refusal takes the engine back to,
 * the connections whose new ends the scene shows at once (`OwnScene`), and what the edit changed on
 * the scene, for an Undo of it (#566).
 */
export interface OnScene {
  readonly before: Scene;
  /** What the view stored by its own edits before it (`OwnStored`), which a refusal goes back to. */
  readonly stored?: OwnStored;
  readonly connections?: readonly string[];
  readonly change?: ShownChange;
}

/** A scene of the view, with what the view stored by its own edits then. */
type SceneBefore = Required<Pick<OnScene, 'before' | 'stored'>>;

/**
 * An edit that the engine shows and that waits for its turn: an edit prepared in turn and shown
 * when it is handed over, which goes before it, gives its scene to go back to its own change. An Undo or a
 * Redo that has nothing to do with it goes before it too, and it is drawn again on that (`showBefore`, #566). A
 * gesture that is made on the view as stored changes something else than it showed, and names that in its
 * turn (`runOnChildren`).
 */
interface WaitingShown extends OnScene {
  before: Scene;
  stored: OwnStored;
  change?: ShownChange;
}

/** What a read of the view gave, for the edits that are built on it. */
interface ReadOfView extends Pick<ViewScene, 'concepts'>, Pick<ViewContent, 'view'> {
  readonly scene: Scene;
  /** When it began, in the order of events, to tell a read after an edit's answer. */
  readonly began: number | undefined;
  readonly versions: Readonly<Record<string, string>>;
}

/** An Undo or a Redo that was asked for and has not ended, as the view shows it (#566). */
interface ShownStep {
  /**
   * Whether the view shows what it leaves, if that is anything of the view: not once what it was shown on is
   * gone. It is not known until all before the step is handed over (`EditingActions.stepWaits`).
   */
  shown: boolean | undefined;
  /** The scene that it was shown on, to go back to: the one before the shown edits that wait. */
  onScene: SceneBefore | undefined;
  /** What it changes of that scene, if anything. */
  change: SceneChange | undefined;
  /** The components that are shown as it leaves them. */
  components: readonly string[];
}

/** A label under direct edit, with what makes its edit to `text` (ADR-0014). */
export type Rename = LabelEdit & { readonly to: (text: string) => Operation | EditInTurn };

/** What a shell gives the edits of its view. */
export interface ViewEditsInput {
  readonly modelId: string;
  readonly viewId: string;
  /** The view and its scene, as `useViewScene` reads them. */
  readonly read: ViewScene;
  /** The model tree as read, for the top-level folder of a new element; nothing until it is. */
  readonly tree: TreeResponse | undefined;
  /** The rules that the app-api installed (`matrixOf`), for ARM; nothing until they are read. */
  readonly matrix: RelationshipsMatrix | undefined;
  /** The functions of the editing of the open model (`useEditingActions`). */
  readonly editing: EditingActions;
  readonly queries: QueryClient;
  readonly t: TFunction;
  /** The element that the engine is mounted in. */
  readonly host: RefObject<HTMLElement | null>;
  /** The view's engine: mounted on the first scene shown, and destroyed when the view closes. */
  readonly diagram: RefObject<Diagram | undefined>;
  /**
   * Mounts the engine on the first scene shown, with the shell's own options and the options of
   * the view's edits (`edits`) among them: their callbacks, and `readOnly` for a reader.
   */
  readonly mount: (element: HTMLElement, scene: Scene, edits: ViewEngineEdits) => Diagram;
  /** Gives the shell the engine's selection once a new object of an edit is selected by itself. */
  readonly applySelection: (selection: Selection) => void;
  /**
   * Gives the shell the selection that the engine had already, once a read brought what the shell
   * lacked of the selected objects (#566): it takes it only while it still has this view's selection,
   * and not over one that the user made elsewhere since. A shell that keeps the IDs of the engine
   * alone, and looks the rest up in each read, needs none.
   */
  readonly selectionKnown?: (selection: Selection) => void;
  /** Starts the edit of an object's name in place, for a new object that Archi names at once. */
  readonly editName: (id: string) => void;
  /**
   * Leaves the view when the fresh read that it waits for after an edit whose outcome is not known
   * says that the view is gone, as that edit itself may have deleted it.
   */
  readonly leaveGone: () => void;
  /** Closes the views that a delete took along. */
  readonly closeViews: (ids: readonly string[]) => void;
}

/** The edits of a view, as `useViewEdits` offers them to its shell. */
export interface ViewEdits {
  /**
   * Waits for the user's answer to a question that an edit of the view, or a gesture that holds a
   * place (`placeInOrder`), asks first; every such question is asked through this. The answer is `none`
   * when the view closes before the user answers, and at once when it has closed already, also when
   * the other shell takes the view over: nobody can answer the question then, and all that was
   * asked for after its edit would wait for ever (#510). It is `none` too when the edit was dropped, also
   * after the user answered: by an Undo or a Redo before it, as that is refused or changes what the edit
   * was made on.
   *
   * One question of the view is asked at a time, whatever it opens (#619): the next one once the one
   * before it is answered or ended, and not at all when the edit that asks (`by`) has been dropped by
   * then. So `question` only opens it and waits for the user, and for nothing that may wait for another
   * question; and it closes once its edit is dropped.
   */
  readonly ask: <T>(question: () => Promise<T>, none: T, by: Asker) => Promise<T>;
  /**
   * Whether a question of the view waits for the user's answer while the view is out of sight, behind
   * another tab (#573). The editing of the model knows of it too (`EditingActions.asksUnseen`), for its
   * notice.
   */
  readonly asksUnseen: boolean;
  /**
   * Runs an edit of the view in turn, under its guard; nothing when it was dropped or not started. One that
   * is made in its turn (`EditInTurn`) adds no objects; `known` is what is known of it before.
   */
  readonly runEdit: (
    label: string,
    operation: Operation | EditInTurn,
    hooks?: CommandHooksOf,
    refused?: (error: unknown, sent: boolean) => boolean,
    known?: Operation,
  ) => Promise<OperationResult | undefined>;
  /**
   * Prepares an edit in turn, under its guard from now on, for an edit that reads or asks first:
   * the edits after it wait until it has handed its edit over (`send`). Nothing starts while the
   * view takes no change, or while an Undo or a Redo waits for its turn (#566), with a notice; a
   * preparation that a refusal before it dropped, or that hands nothing over, ends its guard, and
   * `skipped` follows. One that fails makes no edit, and a notice names it by its `label`. So `prepare`
   * waits for a read of its own with `inTime`: the edits behind it wait too (#574). One that the view shows
   * in its turn (`show`) tells what it leaves (`after`): an Undo made before it elsewhere may change that.
   */
  readonly guardedInOrder: (
    label: string,
    prepare: (guard: Guard) => Promise<void>,
    skipped?: () => void,
    options?: { readonly after?: ShownAfter },
  ) => void;
  /**
   * Runs an edit of the view in turn, under its guard, as `runEdit` does, and shows at once the
   * scene that it leaves (`after`), as the engine shows its own drags (ADR-0014, #448): a gesture
   * right after it is built on what the user sees. A refusal takes the engine back to the scene
   * before, as it does a refused drag. Nothing is shown while the view takes no change, or to a
   * user who may not change the model.
   */
  readonly runShown: (
    label: string,
    operation: Operation,
    after: OwnScene,
    hooks?: CommandHooksOf,
  ) => Promise<OperationResult | undefined>;
  /**
   * Shows at once the scene that an edit prepared in turn under `guard` leaves (`after` of the
   * scene as it is), right before `send` hands the edit over with what this answers (`onScene`);
   * nothing when the view takes no change or the user may not change the model, and the edit is
   * then sent without it. A gesture made while the preparation waited, or under way when it is
   * shown, is built on the scene before it, so the connections that it shows moved are named only
   * when no other edit waits behind it and no gesture that holds the engine's scene is under way.
   * The edits shown behind it go back to a scene with its change when they are refused, and a
   * refusal of it goes back to the scene before them too, as they are dropped with it.
   */
  readonly show: (after: ShownAfter, guard: Guard) => OnScene | undefined;
  /**
   * The width and height that the view stores for a component, -1 for a default size, after the
   * own edits that its scene shows (`OwnStored`): what a gesture keeps of a default size.
   */
  readonly storedSizeOf: (id: string) => { readonly width?: unknown; readonly height?: unknown };
  /** The view's connection router as stored after the own edits that its scene shows. */
  readonly storedRouter: () => unknown;
  /**
   * Hands an edit that `guardedInOrder` prepared over to the command stack, under its guard. A
   * refused edit drops the edits that wait behind it, and the engine goes back to
   * `onScene.before`; after an edit whose outcome is not known, the view takes no change until it
   * was read again. `refused` handles a refusal itself; when it answers true, no notice shows.
   */
  readonly send: (
    guard: Guard,
    label: string,
    operation: Operation | EditInTurn,
    hooks?: CommandHooksOf,
    onScene?: OnScene,
    refused?: (error: unknown, sent: boolean) => boolean,
  ) => Promise<OperationResult | undefined>;
  /** Waits until all that was asked for so far is done, as the snapshot of a copy does. */
  readonly settled: () => Promise<void>;
  /**
   * Waits until all that was asked for before the edit of a preparation is answered, the Undos and Redos
   * that the view shows already among it, and a refusal of an edit of the view is handled: the preparation
   * may then ask `dropped`.
   */
  readonly answered: (guard: Guard) => Promise<void>;
  /**
   * Whether an edit that is built on what the view shows is not made, with a notice, as an Undo or a
   * Redo before it waits for its turn (#566). `afterSteps` does not wait for that one: an edit that
   * reads in its own place in the line would then wait for a step that waits for it.
   */
  readonly refusedForStep: () => boolean;
  /**
   * Whether a refusal since the preparation under `guard` began dropped it: its edit is not sent,
   * so it reads and asks nothing more either.
   */
  readonly dropped: (guard: Guard) => boolean;
  /**
   * Takes the place in the line of a gesture that reads or asks before its edit is known
   * (`PlaceInOrder`): the edits after it wait for it, and a refusal before it hands its edit over
   * drops it and closes its open question. With `adding`, its edit adds objects to that container, such as
   * a paste to the view, and counts as one from now on, also while it waits (#476): a gesture that
   * `runOnChildren` runs, asked for after it, counts its objects. Without it, an edit that it sends and that adds
   * objects counts as one from when it is sent, and a view that opens waits for the gesture from now on, as
   * a Cut or a connection drawn changes what the view shows (#587). With `after`, the view shows what its edit
   * leaves when its turn comes. While an Undo or a Redo waits for its turn, the gesture is dropped at once,
   * with a notice (#566).
   */
  readonly placeInOrder: (options?: {
    readonly adding?: string;
    readonly after?: ShownAfter;
  }) => PlaceInOrder;
  /**
   * Whether own edits add objects to a container, or to the view itself, that the view does not show yet.
   * They come in front of all that it shows there, so the menus offer Order ▸ and Delete from View (keep
   * children) by them, as Archi does, which shows them at once (#507).
   */
  readonly addsInto: (containerId: string | undefined) => boolean;
  /**
   * The version of a component, or of the view, as the read that the engine shows has it, or, for one
   * that an Undo or a Redo brought back since, the version that it left with (#566).
   */
  readonly versionOf: (id: string) => string;
  /**
   * Runs a gesture that depends on every child of a container (Order ▸, Delete from View (keep
   * children)) as the edit that `make` gives for a view; none when it gives nothing. While the view
   * shows every object of its own edits, and nothing else may have changed the children since its read,
   * such as an Undo (`EditingActions.childrenMayDiffer`, #506, #585), that is the view as shown.
   * Otherwise Archi counts the new objects, which it shows at once, and this view shows them only after
   * its read (ADR-0014, #476):
   * the gesture shows at once what it leaves of the view as shown, and in its turn, once the edits before
   * it are answered, it reads the view and is made on that read, with the versions of that read.
   * A refusal before it drops it as it drops the edits that wait. When the view cannot be read, it is
   * not made, with a notice, and the edits of the view behind it are dropped, as they were made on
   * the scene that it left; `laterStands` keeps them for a gesture that they do not depend on. Without
   * that, the gesture is not made while an Undo or a Redo waits for its turn either, with a notice (#566).
   */
  readonly runOnChildren: (
    label: string,
    make: (view: ViewState) => MadeEdit | undefined,
    options?: { readonly laterStands?: boolean },
  ) => void;
  /** The relationships of the concepts whose relations are read: what the rules know of the model. */
  readonly knownRelations: (conceptIds: readonly (string | undefined)[]) => RelationshipGraph;
  /**
   * The relations of each of these concepts, as the edits in the command stack leave them (#609). It waits
   * for one that can change a relationship of theirs, to one another or to `others`, or to any concept
   * without `others`, and for an Undo or a Redo (`afterSteps`); otherwise it takes what is read already.
   */
  readonly readRelationships: (...by: GoesBy) => Promise<Relation[][]>;
  /** The model's appearance defaults, which new components get; Archi's until the model is read. */
  readonly appearance: AppearanceDefaults;
  /** The figure that a new object of an element class gets (DEFAULT_FIGURE_PREFIX). */
  readonly newFigure: (elementType: string | undefined) => number;
  /**
   * Selects new objects of an edit at once when the view shows them, or else once it does, unless the
   * user went on since they were asked for (`wentOn`).
   */
  readonly selectWhenShown: (ids: readonly string[], wentOn: WentOn) => void;
  /**
   * Selects new objects of an edit once a read that holds them is shown, unless the user went on; with
   * `editName`, the name of the first is edited then.
   */
  readonly selectWhenRead: (ids: readonly string[], wentOn: WentOn, editName?: boolean) => void;
  /** The plan of ARM's question that is open, for the shell's dialog; nothing when none is. */
  readonly armQuestion: ArmPlan | undefined;
  /** Answers ARM's question that is open with the relationships chosen; none creates none. */
  readonly answerArm: (chosen: ReadonlyMap<string, NestedRelationshipOption>) => void;
  /**
   * A new object at a point in a container (`creation`): a note, a group, a legend, or the object
   * of a new element, at the default size for a point or the drawn size. Answers what came of it.
   */
  readonly createAt: (what: NewObject, creation: Creation) => CreateOutcome;
  /**
   * Objects of the model tree added at a point in a container, with their connections, or as a
   * copy without the connections to the elements.
   */
  readonly addFromModel: (
    dragged: DraggedObjects,
    place: { readonly at: Point; readonly containerId: string | undefined; readonly copy: boolean },
  ) => Promise<void>;
  /**
   * The label of an object or connection to edit in place, with the version that its rename
   * expects; nothing for one without a label, or while the view takes no change. A gesture under
   * way ends.
   */
  readonly startRename: (id: string) => Rename | undefined;
  /** Renames a label under direct edit to `text`: one rename, or setContent for a note. */
  readonly rename: (edit: Rename, text: string) => void;
  /** Delete from View of the objects and connections `ids`. */
  readonly deleteFromView: (ids: readonly string[]) => void;
  /**
   * Delete from Model of the concepts: once what the delete takes along is read, `ask` asks the
   * shell's question with it, whose `confirm` deletes them.
   */
  readonly deleteFromModel: (
    concepts: readonly Addressable[],
    ask: (question: DeleteQuestion) => void,
  ) => void;
}

/**
 * Asks the questions of a view's edits for as long as the view is open (`ViewEdits.ask`), and tells
 * the edits whose question has not ended: the one that is open, and those that wait for it.
 */
function useAsk(): {
  readonly ask: ViewEdits['ask'];
  readonly asks: readonly Pick<Asker, 'asked'>[];
} {
  const [asks, setAsks] = useState<readonly Pick<Asker, 'asked'>[]>([]);
  /** Aborts when the view closes. */
  const life = useRef(new AbortController());
  useEffect(() => {
    // Mounted again, as Strict Mode does: the view is open again.
    if (life.current.signal.aborted) {
      life.current = new AbortController();
    }
    return () => {
      life.current.abort();
    };
  }, []);
  /** The question asked for last, until it is answered or ended. */
  const last = useRef<Promise<unknown>>(undefined);
  const ask: ViewEdits['ask'] = <T>(
    question: () => Promise<T>,
    none: T,
    { asked, dropped }: Asker,
  ): Promise<T> => {
    const { signal } = life.current;
    const askNow = (): Promise<T> => {
      if (signal.aborted || dropped.aborted) {
        return Promise.resolve(none);
      }
      return new Promise((resolve, reject) => {
        const closed = () => {
          resolve(none);
        };
        signal.addEventListener('abort', closed, { once: true });
        void question()
          .then(resolve, reject)
          .finally(() => {
            signal.removeEventListener('abort', closed);
          });
      });
    };
    // An edit may ask its next question before the one before it is taken off here, as `⊕` does.
    const asking = { asked };
    setAsks((now) => [...now, asking]);
    // With none open it is asked at once, in this task: a refusal that drops the edit right after
    // this closes it (`dropWaiting`).
    const before = last.current;
    const answer = (before === undefined ? askNow() : before.then(askNow, askNow)).finally(() => {
      setAsks((now) => now.filter((each) => each !== asking));
      if (last.current === answer) {
        last.current = undefined;
      }
    });
    last.current = answer;
    // An Undo or a Redo made elsewhere may still wait before an edit that stepped aside for its question. The
    // view shows it before what waits (`showStep`), so the edit goes on once it is over, unless that drops it.
    return answer.then(async (answered) => {
      await asked.before(({ step }) => step !== 'run');
      return dropped.aborted ? none : answered;
    });
  };
  return { ask, asks };
}

/**
 * The edits of a view of a model, with the engine that shows it: the engine is mounted by the
 * shell's `mount` on the first scene shown, updated with every read that may be shown, and
 * destroyed when the view closes.
 */
export function useViewEdits(input: ViewEditsInput): ViewEdits {
  const { modelId, viewId, read, tree, matrix, editing, queries, t, host, diagram, mount } = input;
  const { content, model, concepts, scene } = read;
  const view = content.data?.view;
  // A reader's engine is read-only (#300): the app-api's `access` on the model decides, as it does
  // for what the shells show and hide, and the web only follows it. The scene waits for the read
  // of the model, so the answer is there when the engine is mounted.
  const readOnly = !canEditWith(model.data?.access);
  // The callbacks of the engine and the edits that wait see the latest of these through this.
  const inSight = useInSight();
  const latest = useRef({
    concepts,
    view,
    readOnly,
    inSight,
    applySelection: input.applySelection,
    selectionKnown: input.selectionKnown,
    editName: input.editName,
    leaveGone: input.leaveGone,
    closeViews: input.closeViews,
  });
  latest.current = {
    concepts,
    view,
    readOnly,
    inSight,
    applySelection: input.applySelection,
    selectionKnown: input.selectionKnown,
    editName: input.editName,
    leaveGone: input.leaveGone,
    closeViews: input.closeViews,
  };
  /** The new objects to select once the view that holds them is read (`ViewEdits.selectWhenRead`). */
  const pendingSelect = useRef<
    | { readonly ids: readonly string[]; readonly wentOn: WentOn; readonly editName: boolean }
    | undefined
  >(undefined);
  const selectWhenRead: ViewEdits['selectWhenRead'] = (ids, wentOn, editName = false) => {
    pendingSelect.current = { ids, wentOn, editName };
  };
  /**
   * The preparations of the view's edits, one after another: one that waits for ARM's reads or its dialog
   * first (`guardedInOrder`) holds back those after it, which build on its scene and may ask too. Each edit
   * has its place in the line of the command stack from when it is asked for (`EditingActions.ask`).
   */
  const order = useRef<Promise<unknown>>(Promise.resolve());
  /**
   * The reads of this view against its own edits (ADR-0008, performance plan phase B): every edit
   * of the view is guarded from the end of its gesture, or the action that asked for it, until
   * its answer; a read that arrives meanwhile, or that began before the last answer, is not shown. What
   * was made before the view opened is no matter of these: it opens once that is read (`useStarted`).
   */
  const [reads] = useState(editing.viewReads);
  /** Reads the view again when a read was dropped while the edits were under way, and none follows by itself. */
  const readMissed = () => {
    if (reads.needsRead()) {
      void readAgain(queries, { queryKey: queryKeys.view(modelId, viewId) });
    }
  };
  /** The group of the edits made here in the command stack, for dropping the ones that wait. */
  const [editGroup] = useState(() => viewGroup(viewId));
  /**
   * Aborts, and makes room for another, when the edits of the view that wait are dropped, after one was
   * refused or its outcome is not known: a preparation of an earlier generation ends, and does not hand
   * its edit over.
   */
  const generation = useRef(new AbortController());
  /** The preparations of edits that wait their turn, not handed over yet. */
  const preparing = useRef(0);
  /**
   * The places of the gestures that read or ask before their edit is known and have neither handed it
   * over nor ended (`PlaceInOrder`).
   */
  const places = useRef(new Set<AbortController>());
  /** The holds on the reads of the guards that have not ended, released when the view closes. */
  const guardHolds = useRef(new Set<() => void>());
  /** Whether the view closed: its edits that wait go on, and hold no read any more. */
  const closed = useRef(false);
  /**
   * Whether the engine went back already for the failure that is being handled, or must not, as the
   * outcome is not known. An edit that is not made, as what it reads was not read (`dropBehind`), goes back
   * only as it ends (`shownSkipped`).
   */
  const wentBack = useRef(true);
  /** What the own edits that the scene shows stored, until a read shows them (`OwnStored`). */
  const ownStored = useRef<OwnStored>({ sizes: new Map() });
  /** The Undos and Redos asked for that have not ended, in their order (#566). */
  const steps = useRef(new Set<ShownStep>());
  /**
   * The versions of the objects and connections that an Undo or a Redo shows and that the read shown
   * lacks: those that the edit found them at (#566).
   */
  const broughtBack = useRef(new Map<string, string>());
  /** Whether an Undo or a Redo was asked for of which the view does not show yet what it leaves. */
  const stepWaits = () =>
    editing.stepWaits() || [...steps.current].some(({ shown }) => shown === false);
  /**
   * Whether a gesture that is built on the scene is not made, with a notice, as an Undo or a Redo
   * before it waits for its turn: the scene is not the one that it will be stored on (#566).
   */
  const refusedForStep = (): boolean => {
    if (!stepWaits()) {
      return false;
    }
    editing.notice(t('editing.stepWaits'));
    return true;
  };
  /**
   * What the own edits add that the view does not show yet: the objects of those asked for (#476), and
   * the connections of those handed over (#603).
   */
  const unshown = useRef(new Set<Adding>());
  /**
   * An own edit that adds objects to `containers` is asked for: its objects count from now on (#476). Without
   * containers it is one that adds or moves connections alone.
   */
  const beginAdding = (containers?: readonly string[]): Adding => {
    const adding: Adding = {
      objects: containers !== undefined,
      containers: containers ?? [],
      connections: [],
      answeredAt: undefined,
    };
    unshown.current.add(adding);
    return adding;
  };
  /** The same for an operation, if it adds any. */
  const addingOf = (operation: Operation | undefined): Adding | undefined =>
    operation !== undefined && addsObjects(operation)
      ? beginAdding(containersAddedTo(operation))
      : undefined;
  const addsInto = (containerId = viewId) =>
    [...unshown.current].some(({ containers }) => containers.includes(containerId));
  /** The connections that the own edits handed over added or moved and that no read shows yet (#603). */
  const unshownConnections = () => [...unshown.current].flatMap(({ connections }) => connections);
  /**
   * An own edit that adds objects or connections ended: one dropped, or one that changed nothing,
   * adds nothing that a read has to show; the others wait for a read that began after their answer.
   */
  const endAdding = (adding: Adding, outcome: EditOutcome, answeredAt?: number) => {
    if (outcome === 'dropped' || outcome === 'unchanged') {
      unshown.current.delete(adding);
    } else {
      adding.answeredAt = answeredAt ?? nextEventSequence();
      if (outcome === 'refused') {
        // The gestures still wait for the read that tells why, but nothing comes into a container.
        adding.containers = [];
      }
    }
  };
  /** The size of a component as stored after the own edits that the scene shows (`OwnStored`). */
  const storedSizeOf = (id: string) =>
    ownStored.current.sizes.get(id) ?? readBoundsOf(latest.current.view, id);
  /** The view's connection router as stored after own edits that stored `stored`. */
  const routerIn = (stored: OwnStored) =>
    stored.router ?? latest.current.view?.connectionRouterType;
  /**
   * What an edit, or a step of one, changed on the scene, for the next step of it (#566): from
   * `before` to `after`, with what the view stored then; nothing when it changed nothing there. `on`
   * is the view that the edit was made on, that on the screen without it.
   */
  const changeOf = (
    before: { readonly scene: Scene; readonly stored: OwnStored },
    after: { readonly scene: Scene; readonly stored: OwnStored },
    on: Pick<ViewState, 'versionOf' | 'storedSizeOf'> = {
      versionOf,
      storedSizeOf: (id) => readBoundsOf(latest.current.view, id),
    },
  ): ShownChange | undefined => {
    const scene = sceneChange(before.scene, after.scene);
    if (scene === undefined) {
      return undefined;
    }
    // With the sizes that the edit gave without another scene, as Match Size gives an object that has
    // that size as its default.
    const sized = [...after.stored.sizes]
      .filter(([id, size]) => before.stored.sizes.get(id) !== size)
      .map(([id]) => id);
    const routers = routerIn(before.stored) !== routerIn(after.stored);
    const storedIn = (stored: OwnStored): OwnStored => {
      const router = routerIn(stored);
      return {
        sizes: new Map(
          [...scene.ids, ...sized].flatMap((id) => {
            const { width, height } = stored.sizes.get(id) ?? on.storedSizeOf(id);
            return typeof width === 'number' && typeof height === 'number'
              ? [[id, { width, height }] as const]
              : [];
          }),
        ),
        ...(routers && typeof router === 'number' ? { router } : {}),
      };
    };
    return {
      scene,
      stored: { before: storedIn(before.stored), after: storedIn(after.stored) },
      versions: new Map(scene.ids.map((id) => [id, on.versionOf(id)] as const)),
    };
  };

  const { ask, asks } = useAsk();
  // A question of a view behind another tab opens once the view is in sight (`useModalDialog`, and the
  // Magic Connector's menu of the shell). Until then the model's editing says that the view asks (#573), and
  // lets all else go on without it: the edits made elsewhere, and the reads that the edits of this view hold.
  // So what the user makes in the view in front is stored and shows, and this view keeps its scene while an
  // edit of it is under way (`reads`), as one that asks ARM's question or warns before a reconnect is.
  const asksUnseen = !inSight && asks.length > 0;
  /** Whether the edits of the view that wait stepped aside for that, for the Undos made elsewhere. */
  const aside = useRef(false);
  const { asksUnseen: tellUnseen } = editing;
  const viewName = textOf(view ?? {}, 'name') || t('properties.view');
  useEffect(() => {
    if (!asksUnseen) {
      return undefined;
    }
    aside.current = true;
    const back = tellUnseen(
      editGroup,
      { viewId, view: viewName },
      asks.map(({ asked }) => asked.edit),
    );
    return () => {
      aside.current = false;
      back();
    };
  }, [asksUnseen, asks, tellUnseen, editGroup, viewId, viewName]);

  /** The edits that the engine shows and that wait for their turn, in the view's order. */
  const waitingShown = useRef<WaitingShown[]>([]);
  const leaveWaiting = (entry: OnScene | undefined) => {
    waitingShown.current = waitingShown.current.filter((each) => each !== entry);
  };
  /**
   * What the edits that wait and that the view shows only in their turn will change of the scene: a reconnect,
   * a turn of relationships, and a Cut, which tell it when they are asked for (`after`).
   */
  const willChange = useRef(new Map<EditKey, SceneChange>());
  const tellChange = (edit: EditKey, after: ShownAfter | undefined) => {
    const scene = diagram.current?.scene();
    const left = scene === undefined ? undefined : after?.(scene)?.scene;
    const change = scene && left && sceneChange(scene, left);
    if (change !== undefined) {
      willChange.current.set(edit, change);
    }
  };
  /** Takes the engine back to the scene before an edit, with what the view stored then. */
  const goBack = (onScene: OnScene) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    wentBack.current = true;
    current.update(onScene.before);
    shown.current = onScene.before;
    if (onScene.stored !== undefined) {
      ownStored.current = onScene.stored;
    }
  };
  /**
   * The scene of the view without a gesture under way, of which the engine has the middle: that of the
   * last read or edit shown.
   */
  const withoutGesture = (current: Diagram): Scene =>
    (gestureUnderWay.current ? shown.current : undefined) ?? current.scene();
  /**
   * The scene that a refusal of what is handed over now goes back to, with what the view stores then.
   * What comes after it is dropped with it: the edits that wait, and a gesture under way.
   */
  const sceneNow = (current: Diagram): SceneBefore => {
    const [first] = waitingShown.current;
    return {
      before: first?.before ?? withoutGesture(current),
      stored: first?.stored ?? ownStored.current,
    };
  };
  /**
   * Shows another scene before the edits that wait, as an Undo or a Redo that is done before them leaves it,
   * or as it was without that; `change` is what differs. When that has to do with one of them (`changesMeet`),
   * that edit was made on something that is not there: all that waits is dropped, with a notice. Otherwise
   * each is as right as before, and is drawn again on the other scene, as its Redo would draw it.
   */
  const showBefore = (
    current: Diagram,
    { before, stored }: SceneBefore,
    change: SceneChange | undefined,
  ) => {
    const waiting = [
      ...waitingShown.current.map((entry) => entry.change?.scene),
      ...willChange.current.values(),
    ];
    if (change && waiting.some((each) => each && changesMeet(change, each))) {
      const count = dropEdits();
      wentBack.current = true;
      editing.notice(t(keyForCount('editing.stepDropped', count), { count, view: viewName }));
    }
    let [scene, storedNow] = [before, stored];
    for (const entry of waitingShown.current) {
      entry.before = scene;
      entry.stored = storedNow;
      if (entry.change !== undefined) {
        scene = changedScene(scene, entry.change.scene, 'after');
        storedNow = storedWith(storedNow, entry.change.stored.after);
      }
    }
    current.update(scene);
    shown.current = scene;
    ownStored.current = storedNow;
  };
  /** The scene that the Undos and Redos were shown on goes: each is shown again in its turn. */
  const showStepsAgain = () => {
    for (const step of steps.current) {
      // One that is not due yet, as it waits or stepped aside with another view, stays so.
      step.shown &&= false;
    }
  };
  /** The guard's edit leaves the preparations: handed over, or ended without being handed over. */
  const handOver = (guard: Guard) => {
    if (!guard.handedOver) {
      guard.handedOver = true;
      preparing.current -= 1;
      willChange.current.delete(guard.asked.edit);
    }
  };
  const endGuard = (guard: Guard, outcome: EditOutcome) => {
    if (guard.ended) {
      return;
    }
    guard.ended = true;
    guard.release();
    handOver(guard);
    // The answer came before the reads it set off began; a dropped edit has no answer.
    const answeredAt = outcome === 'dropped' ? undefined : editing.lastAnswerAt(editGroup);
    reads.editEnded(outcome, answeredAt);
    if (guard.adding !== undefined) {
      endAdding(guard.adding, outcome, answeredAt);
    }
    readMissed();
  };
  /** Says that the edits of the view behind a refused one were not made, in one message. */
  const noticeDropped = (count: number) => {
    if (count > 0) {
      editing.notice(t(keyForCount('editing.laterDropped', count), { count }));
    }
  };
  /**
   * Drops the edits of the view that wait behind a refused one, or one whose outcome is not
   * known: the preparations not handed over yet, also one whose ARM question is open; the edits
   * in the command stack's queue left it with the failure (`takeDropped`); and the gestures that
   * hold a place before their edit is known, whose questions close (#457, #498). Each
   * comes after the refused edit in the view's order, made on a scene that holds it (decision 10 of
   * the performance plan). Each counts once. Answers how many.
   */
  const dropEdits = (): number => {
    generation.current.abort();
    generation.current = new AbortController();
    wentBack.current = false;
    waitingShown.current = [];
    willChange.current.clear();
    // ARM's question of a preparation that is dropped closes, with no relationship chosen: its
    // edit is not sent, and the guard ends with the preparation instead of with the user.
    const open = armOpen.current;
    if (open !== undefined) {
      armOpen.current = undefined;
      setArmQuestion(undefined);
      open(new Map<string, NestedRelationshipOption>());
    }
    // So do the questions of the gestures that hold a place: they make nothing after this.
    const gestures = [...places.current];
    places.current.clear();
    for (const gesture of gestures) {
      gesture.abort();
    }
    return editing.takeDropped(editGroup) + preparing.current + gestures.length;
  };
  /** The same behind an edit that is not made, whose scene goes, and with it what the steps showed on it. */
  const dropWaiting = (): number => {
    showStepsAgain();
    return dropEdits();
  };
  /**
   * Drops what waits behind an edit that the view shows and that is not made in its turn, as what it reads
   * was not read (#510, #574): it was made on a scene that never came. What is under way began on that
   * scene too: moves by the keys are reported now, to be dropped and counted with the rest, and a drag
   * ends without its result. The edit itself is still among the preparations that are counted; the screen
   * goes back to the scene before it as it ends (`shownSkipped`).
   */
  const dropBehind = () => {
    diagram.current?.flush();
    diagram.current?.cancel();
    noticeDropped(dropWaiting() - 1);
  };
  /**
   * What follows when an edit of the view was refused, or its outcome is not known, or an Undo or a
   * Redo that the view shows (#566): what waits behind it is dropped (`dropWaiting`), and the engine
   * goes back to the scene before it, or is frozen. Answers how many edits were dropped.
   */
  const afterFailure = (
    error: unknown,
    outcome: Extract<EditOutcome, 'refused' | 'unknown'>,
    onScene: OnScene | undefined,
  ): number => {
    const current = diagram.current;
    const dropped = dropWaiting();
    if (outcome === 'refused') {
      current?.cancel();
      if (onScene !== undefined) {
        goBack(onScene);
      }
      // The view is read again: everything by the editing context for a conflict, a
      // missing object, and no access; the view alone for the other refusals.
      const status = error instanceof AppApiError ? error.status : undefined;
      if (status !== 409 && status !== 404 && status !== 403) {
        void readAgain(queries, { queryKey: queryKeys.view(modelId, viewId) });
      }
    } else {
      // Nothing goes back: the edit may be stored.
      wentBack.current = true;
      current?.setFrozen(true);
    }
    return dropped;
  };
  /**
   * Hands an edit of the view over to the command stack, under its guard. A refused edit takes
   * along what was built on it: the waiting edits are dropped, a gesture under way ends, and the
   * engine goes back to `onScene.before`, the scene the refused gesture started from, which holds
   * the edits stored before it and nothing after; for an edit that the view does not show, that is
   * the scene as it is handed over (`sceneNow`). An edit whose outcome is not known may be
   * stored: nothing goes back, the waiting edits are dropped all the same, and the view takes no
   * change until a read that began after this moment is shown (the engine frozen). `refused`
   * handles a refusal itself; when it answers true, no notice shows.
   */
  const send = (
    guard: Guard,
    label: string,
    operation: Operation | EditInTurn,
    hooks?: CommandHooksOf,
    onScene?: OnScene,
    refused?: (error: unknown, sent: boolean) => boolean,
  ): Promise<OperationResult | undefined> => {
    leaveWaiting(onScene);
    // A preparation that outlived a refusal, or that ends while the view takes no change, hands
    // nothing over: its edit was made on a scene that the model never got.
    if (guard.dropped.aborted || reads.isBlocked()) {
      endGuard(guard, 'dropped');
      return Promise.resolve(undefined);
    }
    handOver(guard);
    const back = onScene ?? (diagram.current === undefined ? undefined : sceneNow(diagram.current));
    const connections = typeof operation === 'function' ? [] : connectionsChangedBy(operation);
    if (guard.adding?.objects === true && typeof operation !== 'function') {
      // A drop knows only now whether it adds objects or connections alone.
      guard.adding.containers = containersAddedTo(operation);
    }
    if (connections.length > 0) {
      guard.adding ??= beginAdding();
      guard.adding.connections = connections;
    }
    return editing
      .run(
        label,
        operation,
        hooks,
        (error, sent) => {
          const outcome = sent ? outcomeOf(error) : 'dropped';
          if (outcome !== 'dropped') {
            // Moves by the keys that have not come to rest are reported now, to be dropped and counted with
            // what waits behind the edit (#568). While the view takes no change it would only refuse them.
            diagram.current?.flush();
          }
          endGuard(guard, outcome);
          if (outcome === 'dropped') {
            // The refusal before it said so, and took the engine back; or it was not made in its turn, and
            // what waits behind it goes on.
            return outcomeOf(error) === outcome || refused?.(error, sent) === true;
          }
          const dropped = afterFailure(error, outcome, back);
          const handled = refused?.(error, sent) === true;
          noticeDropped(dropped);
          return handled;
        },
        editGroup,
        onScene,
        guard.asked,
      )
      .then((result) => {
        endGuard(guard, result === undefined ? 'dropped' : result.changed ? 'stored' : 'unchanged');
        if (result?.changed === true) {
          measuredSince(EDIT_ANSWER_MEASURE, guard.startedAt);
          answeredEdit.current = {
            startedAt: guard.startedAt,
            answered: editing.lastAnswerAt(editGroup) ?? nextEventSequence(),
          };
        }
        return result;
      });
  };
  /**
   * A guard from now on, of the generation whose end is `dropped`, that holds the view's reads and counts
   * among the preparations until its edit is handed over or dropped; `adding` counts it as an own edit
   * that adds objects (#476).
   */
  const newGuard = (
    dropped: AbortSignal,
    startedAt: number,
    asked: AskedEdit,
    adding?: Adding,
  ): Guard => {
    const held = editing.hold(editGroup);
    const release = () => {
      guardHolds.current.delete(release);
      held();
    };
    guardHolds.current.add(release);
    if (closed.current) {
      release();
    }
    reads.editStarted();
    preparing.current += 1;
    return {
      dropped,
      startedAt,
      handedOver: false,
      ended: false,
      release,
      asked,
      ...(adding === undefined ? {} : { adding }),
    };
  };
  /**
   * Runs `task`, the preparation of an edit asked for now, after those before it. Whatever comes of it, the
   * edit is handed over by then or gives its place up, once the view went back for it: an Undo behind it
   * shows then.
   */
  const enqueue = (asked: AskedEdit, task: () => Promise<void>) => {
    order.current = order.current
      .then(task)
      .catch(() => undefined)
      .then(asked.end);
  };
  /**
   * Prepares an edit in turn, under its guard from now on: the edits after it wait until it has
   * handed its edit over (`send`). Nothing starts while the view takes no change; a preparation
   * that a refusal before it dropped, or that hands nothing over, ends its guard. One that fails, such as
   * by a read that is too late (`inTime`, #574), makes no edit, which a notice says, and what waits behind
   * it goes on, unless `failed` drops it. `as` tells what is known of its edit.
   */
  const guardedInOrder = (
    label: string,
    prepare: (guard: Guard) => Promise<void>,
    skipped?: () => void,
    {
      endedAt,
      adding,
      failed,
      after,
      ...as
    }: {
      readonly endedAt?: number | undefined;
      readonly adding?: Adding | undefined;
      readonly failed?: () => void;
      readonly after?: ShownAfter;
    } & Omit<AskedAs, 'adds'> = {},
  ): void => {
    if (reads.isBlocked()) {
      editing.notice(t('editing.viewFrozen'));
      if (adding !== undefined) {
        endAdding(adding, 'dropped');
      }
      skipped?.();
      return;
    }
    const asked = editing.ask(editGroup, { ...as, adds: adding?.objects === true });
    tellChange(asked.edit, after);
    // A release's time stamp where the gesture gave one; one from another clock is never later.
    const guard = newGuard(
      generation.current.signal,
      Math.min(endedAt ?? Number.POSITIVE_INFINITY, performance.now()),
      asked,
      adding,
    );
    enqueue(asked, async () => {
      if (guard.dropped.aborted) {
        endGuard(guard, 'dropped');
        skipped?.();
        return;
      }
      try {
        // A refusal ends one that still reads or asks at once, as others wait for its place.
        await Promise.race([
          prepare(guard),
          new Promise<void>((resolve) => {
            whenDropped(guard.dropped, resolve);
          }),
        ]);
      } catch (error: unknown) {
        // One that a refusal dropped meanwhile is in the message of the dropped edits.
        if (!guard.handedOver && !wasDropped(guard.dropped)) {
          editing.report(label, error);
          failed?.();
        }
      } finally {
        if (!guard.handedOver) {
          endGuard(guard, 'dropped');
          skipped?.();
        }
      }
    });
  };
  /**
   * Runs an edit of the view in turn, under its guard; nothing when it was dropped or not started.
   * An edit that adds objects is counted as one from now on (#476).
   */
  const runEdit = (
    label: string,
    operation: Operation | EditInTurn,
    hooks?: CommandHooksOf,
    refused?: (error: unknown, sent: boolean) => boolean,
    known = typeof operation === 'function' ? undefined : operation,
  ): Promise<OperationResult | undefined> =>
    new Promise((resolve) => {
      guardedInOrder(
        label,
        async (guard) => {
          resolve(await send(guard, label, operation, hooks, undefined, refused));
        },
        () => {
          resolve(undefined);
        },
        {
          adding: addingOf(known),
          changed: [],
          operation: known,
        },
      );
    });
  /**
   * Whether a gesture that holds the engine's scene is under way (a drag, a resize, a bendpoint
   * dragged, moves by the keys not reported yet), as the engine reports it (`onGesture`). It was
   * built on the scene before an edit shown meanwhile, which the engine keeps from the screen until
   * it ends and drops when it reports a change (`Diagram.update`), and its edit comes after that
   * edit in the view's order: so that edit names no connections as shown (`OnScene`).
   */
  const gestureUnderWay = useRef(false);
  /** Whether the engine may show an own edit at once: the view takes changes, and the user may. */
  const mayShow = () =>
    diagram.current !== undefined && !latest.current.readOnly && !reads.isBlocked();
  /**
   * Shows the scene that an own edit leaves at once (#448) when it is asked for, as the last edit
   * of the view's order, unless the view takes no change or the user may not change the model;
   * answers the scene to go back to, with what the view stored before it, and the connections
   * that it shows moved. The edit waits for its turn among the shown ones (`waitingShown`).
   */
  const showAsked = (after: OwnScene, operation: Operation): WaitingShown | undefined => {
    const current = diagram.current;
    if (current === undefined || !mayShow()) {
      return undefined;
    }
    const before = { scene: current.scene(), stored: ownStored.current };
    const stored = storedBy(operation, ownStored.current);
    const change = changeOf(before, { scene: after.scene, stored });
    const entry: WaitingShown = {
      before: before.scene,
      stored: before.stored,
      ...(change === undefined ? {} : { change }),
      // A gesture under way is built on the scene before it, as in `show`.
      ...(after.connections === undefined || gestureUnderWay.current
        ? {}
        : { connections: after.connections }),
    };
    current.update(after.scene);
    shown.current = after.scene;
    ownStored.current = stored;
    waitingShown.current = [...waitingShown.current, entry];
    return entry;
  };
  /**
   * Shows the scene that an edit prepared in turn under `guard` leaves (see `ViewEdits.show`). The
   * edits before it in the view's order were handed over, so the shown edits that wait are all
   * behind it: they were shown on the scene before it, and its refusal drops them.
   */
  const show = (make: ShownAfter, guard: Guard): OnScene | undefined => {
    const current = diagram.current;
    if (current === undefined || !mayShow()) {
      return undefined;
    }
    const scene = withoutGesture(current);
    const after = make(scene);
    if (after === undefined) {
      return undefined;
    }
    const stored = ownStored.current;
    const change = changeOf({ scene, stored }, { scene: after.scene, stored });
    const onScene: OnScene = {
      ...sceneNow(current),
      ...(change === undefined ? {} : { change }),
      // A preparation or a held place behind it, or a gesture under way, is a gesture built on
      // the scene before it: then the connections are not named, and such a gesture on them keeps
      // meeting the conflict. The engine does not show a gesture under way this scene: it keeps
      // the one that the gesture started on, and drops this one when the gesture reports a change.
      ...(after.connections === undefined ||
      gestureUnderWay.current ||
      preparing.current + places.current.size - (guard.handedOver ? 0 : 1) > 0
        ? {}
        : { connections: after.connections }),
    };
    for (const entry of waitingShown.current) {
      entry.before = make(entry.before)?.scene ?? entry.before;
    }
    current.update(after.scene);
    shown.current = after.scene;
    return onScene;
  };
  /**
   * Shows what an Undo or a Redo leaves of the view (#566). The edits of the view that wait to be handed
   * over are stored after it, so it is before them on the scene (`showBefore`). A gesture under way began
   * on the scene before it and ends without its result, as Archi's tools end theirs when the command stack
   * changed; moves by the keys are reported first. Nothing is shown while the view takes no change, or to a
   * user who may not change the model.
   */
  const showStep = (here: ShownStep, step: HistoryStep | undefined) => {
    const current = diagram.current;
    const make = (scene: Scene) => (step === undefined ? scene : steppedScene(scene, step));
    const shows = current !== undefined && mayShow();
    if (shows && gestureUnderWay.current && make(current.scene()) !== current.scene()) {
      current.flush();
      current.cancel();
    }
    here.shown = true;
    here.onScene = undefined;
    here.change = undefined;
    here.components = [];
    if (!shows) {
      return;
    }
    here.onScene = sceneNow(current);
    const { stored } = here.onScene;
    const before = { scene: here.onScene.before, stored };
    const change = step?.change;
    here.components = change?.scene.viewId === viewId ? change.scene.ids : [];
    const scene = make(before.scene);
    if (step === undefined || scene === before.scene) {
      return;
    }
    const now = step.step === 'undo' ? change?.stored.before : change?.stored.after;
    const after = { scene, stored: now === undefined ? stored : storedWith(stored, now) };
    for (const [id, version] of change?.versions ?? []) {
      if (shownRead.current?.versions[id] === undefined) {
        broughtBack.current.set(id, version);
      }
    }
    const made = step.step === 'undo' ? changeOf(after, before) : changeOf(before, after);
    here.change = made?.scene;
    showBefore(current, { before: scene, stored: after.stored }, here.change);
    if (made !== undefined) {
      here.components = [...new Set([...here.components, ...made.scene.ids])];
      if (change === undefined || knowsAllOf(made.scene, change.scene)) {
        step.keep(made);
      }
    }
  };
  /**
   * Takes an Undo or a Redo that is not made off the scene of a view that stepped aside. The edits that wait
   * there stay, but for those made on what it had left since (`showBefore`).
   */
  const takeOff = ({ onScene, change }: ShownStep) => {
    showStepsAgain();
    if (diagram.current !== undefined && onScene !== undefined) {
      showBefore(diagram.current, onScene, change);
    }
  };
  /**
   * Follows an Undo or a Redo from when it is asked for until it ended (`HistoryView.follow`). From when
   * all before it is handed over, the view shows no read, as while an edit of its own is under way
   * (`HistorySteps`).
   * Moves by the keys that have not come to rest are reported first: they were asked for before it, so it
   * applies to them.
   */
  const follow = (dropQueued: () => void): StepOnView => {
    diagram.current?.flush();
    const here: ShownStep = {
      shown: undefined,
      onScene: undefined,
      change: undefined,
      components: [],
    };
    steps.current.add(here);
    return {
      expect: (step) => {
        // Until it shows: what the keys moved while it waited is not made (`showStep`).
        here.shown = false;
        showStep(here, step);
      },
      begin: (step) => {
        if (here.shown !== true) {
          // The scene that it was shown on is gone, with a refused edit or step before it.
          showStep(here, step);
        } else if (step !== undefined || here.change === undefined || here.onScene === undefined) {
          return;
        } else if (aside.current) {
          takeOff(here);
        } else {
          // It does nothing after all: what was made meanwhile was made on a scene that never came.
          diagram.current?.flush();
          dropQueued();
          const dropped = dropWaiting();
          diagram.current?.cancel();
          goBack(here.onScene);
          noticeDropped(dropped);
        }
      },
      shown: () => (diagram.current === undefined ? [] : here.components),
      end: (outcome, _answeredAt, error) => {
        steps.current.delete(here);
        // A view that shows nothing of the step waits for the read, but is not frozen for it.
        const failed =
          (outcome === 'refused' || outcome === 'unknown') && here.change !== undefined;
        if (failed && aside.current) {
          takeOff(here);
        } else if (failed) {
          // Moves by the keys were made on what the step left: they are dropped and counted too.
          diagram.current?.flush();
          if (outcome === 'unknown') {
            reads.block();
          }
          dropQueued();
          noticeDropped(afterFailure(error, outcome, here.onScene));
          if (outcome === 'unknown') {
            // The notice of the Undo or the Redo says only that it was not possible.
            editing.notice(t('editing.viewFrozen'));
          }
        }
        readMissed();
      },
    };
  };
  const latestFollow = useRef(follow);
  latestFollow.current = follow;
  const { followHistory } = editing;
  useEffect(
    () =>
      followHistory({
        group: editGroup,
        follow: (dropQueued) => latestFollow.current(dropQueued),
      }),
    [followHistory, editGroup],
  );
  /**
   * What follows when an edit that the engine showed when it was asked for, now, is not handed over:
   * when it was dropped and nothing took the engine back, it does so itself (`wentBack`).
   */
  const shownSkipped = (onScene: OnScene | undefined) => {
    const { signal } = generation.current;
    return () => {
      leaveWaiting(onScene);
      if (signal.aborted && !wentBack.current && onScene !== undefined) {
        goBack(onScene);
      }
    };
  };
  /** Runs an edit in turn whose scene the engine shows at once (see `ViewEdits.runShown`). */
  const runShown = (
    label: string,
    operation: Operation,
    after: OwnScene,
    hooks?: CommandHooksOf,
  ): Promise<OperationResult | undefined> => {
    if (refusedForStep()) {
      return Promise.resolve(undefined);
    }
    const onScene = showAsked(after, operation);
    const skipped = shownSkipped(onScene);
    return new Promise((resolve) => {
      guardedInOrder(
        label,
        async (guard) => {
          resolve(await send(guard, label, operation, hooks, onScene));
        },
        () => {
          skipped();
          resolve(undefined);
        },
        { operation },
      );
    });
  };
  /**
   * The view as the model stores it now, past the read on the screen; read once more if it fails, or
   * does not answer in time, as edits wait for it.
   */
  const readStored = async (): Promise<ViewState> => {
    const read = () => inTime((signal) => readView(modelId, viewId, signal));
    const stored = await read().catch(read);
    return {
      scene: storedScene(stored, model.data?.arm),
      versionOf: (id) => stored.versions[id] ?? '',
      storedSizeOf: (id) => readBoundsOf(stored.view, id),
    };
  };
  /**
   * Whether the view may have other objects and connections than the read shown, by what the model's
   * editing counts for every view (`childrenMayDiffer` there): an Undo or a Redo (#585), an import,
   * another tab's change that brings objects (#506), and an own edit that adds objects, before the one
   * `asked` for if that has its place already.
   */
  const changedSinceRead = (asked?: AskedEdit) =>
    editing.childrenMayDiffer(shownRead.current?.began, asked);
  /**
   * Whether the children of a container may be others than the view shows: it lacks new ones of the
   * view's own edits (`unshown`, #476), or the view changed since its read (`changedSinceRead`).
   */
  const childrenMayDiffer = () =>
    [...unshown.current].some(({ objects }) => objects) || changedSinceRead();
  /**
   * The scene of the view as stored, for an edit in its turn that depends on what the edits before it
   * changed (#603): it waits until they are answered and reads the view itself, as `runOnChildren` does.
   * Nothing when a refusal among them dropped the edit; it fails when the view cannot be read.
   */
  const storedInTurn = async (guard: Guard): Promise<Scene | undefined> => {
    await answered(guard);
    if (wasDropped(guard.dropped)) {
      return undefined;
    }
    const { scene: stored } = await readStored();
    return wasDropped(guard.dropped) ? undefined : stored;
  };
  /** Runs a gesture that depends on every child of a container (see `ViewEdits.runOnChildren`). */
  const runOnChildren: ViewEdits['runOnChildren'] = (label, make, options) => {
    const current = diagram.current;
    // Order ▸ is made also while an Undo or a Redo waits, which can be shown after it: it moves nothing on
    // the canvas and nothing to another container. Delete from View (keep children) is not (#566).
    if (current === undefined || (options?.laterStands !== true && refusedForStep())) {
      return;
    }
    const seen = make({ scene: current.scene(), versionOf, storedSizeOf });
    if (!childrenMayDiffer()) {
      if (seen !== undefined) {
        void runShown(label, seen.operation, seen.after());
      }
      return;
    }
    /** What the gesture shows, with the scene to go back to; nothing while the view takes no change. */
    const onScene = seen === undefined ? undefined : showAsked(seen.after(), seen.operation);
    /** Not made: the screen goes back, unless a later edit is on it, whose read shows the rest. */
    const takeBack = () => {
      if (onScene !== undefined && waitingShown.current.at(-1) === onScene) {
        goBack(onScene);
      }
    };
    const inTurn = async (guard: Guard) => {
      // The view reads nothing for the screen while its edits are under way, those behind this one
      // among them, so the gesture does not wait for such a read: it reads the view itself, once
      // what was asked for before it is answered, and a refusal among that is handled.
      await answered(guard);
      if (wasDropped(guard.dropped)) {
        return;
      }
      let read: ViewState | undefined;
      try {
        read = await readStored();
      } catch {
        read = undefined;
      }
      if (wasDropped(guard.dropped)) {
        return;
      }
      if (read === undefined) {
        editing.notice(t('editing.childrenNotRead', { label }));
        if (options?.laterStands === true) {
          takeBack();
          return;
        }
        dropBehind();
        return;
      }
      const current = diagram.current;
      const asSent: WaitingShown | undefined =
        onScene ?? (current === undefined ? undefined : sceneNow(current));
      // Made on what is stored, and drawn as on the screen before it, for its Undo.
      const stored: ViewState =
        asSent === undefined
          ? read
          : { ...read, scene: drawnAsShown(read.scene, asSent.before, read.storedSizeOf) };
      const made = make(stored);
      if (made === undefined) {
        takeBack();
        return;
      }
      // An Undo of it takes back what is sent, which may hold objects that the screen did not show: it
      // is kept as what the edit changed of the view as it was read for it.
      const none: OwnStored = { sizes: new Map() };
      const change = changeOf(
        { scene: stored.scene, stored: none },
        { scene: made.after().scene, stored: storedBy(made.operation, none) },
        stored,
      );
      if (asSent !== undefined) {
        delete asSent.change;
        if (change !== undefined) {
          asSent.change = change;
        }
      }
      void send(guard, label, made.operation, undefined, asSent);
    };
    guardedInOrder(label, inTurn, shownSkipped(onScene), { changed: [] });
  };
  /**
   * Takes the place in the line of a gesture that reads or asks before its edit is known
   * (`PlaceInOrder`, #498): the edits after it wait until it hands its edit over or gives its place
   * up. Its guard begins when it hands its edit over, the moment the edit was asked for (D6): the
   * view's reads are not held while it reads or asks. A refusal before then aborts `dropped`
   * (`dropWaiting`), which gives the place up. With `adding`, it counts as an own edit that adds
   * objects from now on (#476), until it gives its place up or its edit ends; without it, an edit
   * that it sends and that adds objects (`addsObjects`), such as the Magic Connector's new element,
   * counts as one from when it is sent, as `runEdit` counts it. A view that opens waits for the place too,
   * until its edit is answered or it gives the place up, unless it adds objects (#587).
   */
  const placeInOrder: ViewEdits['placeInOrder'] = (options) => {
    const controller = new AbortController();
    const wentOn = sinceNow();
    if (refusedForStep()) {
      controller.abort();
      return {
        dropped: controller.signal,
        asked: { edit: {}, before: () => Promise.resolve() },
        wentOn,
        readRelationships: () => Promise.resolve([]),
        send: () => Promise.resolve(undefined),
        end: () => undefined,
        fail: () => undefined,
      };
    }
    const { signal } = generation.current;
    const adding = options?.adding === undefined ? undefined : beginAdding([options.adding]);
    const asked = editing.ask(editGroup, { adds: adding !== undefined });
    tellChange(asked.edit, options?.after);
    let give: (turn: (() => Promise<void>) | undefined) => void = () => undefined;
    /** Without an edit, its turn is over when it comes, and it adds nothing that a read has to show. */
    const makesNothing = () => {
      give(undefined);
      willChange.current.delete(asked.edit);
      if (adding !== undefined) {
        endAdding(adding, 'dropped');
      }
    };
    const given = new Promise<(() => Promise<void>) | undefined>((resolve) => {
      give = resolve;
    });
    let done = false;
    /** Leaves the places; false when it left them already, handed over, ended, or dropped. */
    const leave = () => {
      if (done) {
        return false;
      }
      done = true;
      places.current.delete(controller);
      return true;
    };
    /** Gives the place up without an edit; false when it left it already. */
    const giveUp = () => {
      const held = leave();
      if (held) {
        makesNothing();
      }
      return held;
    };
    places.current.add(controller);
    whenDropped(controller.signal, giveUp);
    enqueue(asked, async () => {
      const turn = await given;
      await turn?.();
    });
    return {
      dropped: controller.signal,
      asked,
      wentOn,
      readRelationships: (...by) => readStoredRelationships(asked, false, ...by),
      send: (label, operation, { hooks } = {}) => {
        if (!leave()) {
          return Promise.resolve(undefined);
        }
        if (reads.isBlocked()) {
          editing.notice(t('editing.viewFrozen'));
          makesNothing();
          return Promise.resolve(undefined);
        }
        const guard = newGuard(signal, performance.now(), asked, adding ?? addingOf(operation));
        return new Promise((resolve) => {
          give(async () => {
            let result: OperationResult | undefined;
            try {
              if (guard.dropped.aborted) {
                return;
              }
              const onScene = options?.after === undefined ? undefined : show(options.after, guard);
              result = await send(guard, label, operation, hooks, onScene);
            } finally {
              // Outlived by a refusal, or a throw before the edit was handed over: the guard
              // ends, as in `guardedInOrder`, so the edits after it go on.
              if (!guard.handedOver) {
                endGuard(guard, 'dropped');
              }
              resolve(result);
            }
          });
        });
      },
      end: () => {
        giveUp();
      },
      fail: (label, error) => {
        if (giveUp()) {
          editing.report(label, error);
        }
      },
    };
  };
  const latestRunShown = useRef(runShown);
  latestRunShown.current = runShown;
  /** The answer of the ARM question that is open, for closing it when its edit is dropped. */
  const armOpen = useRef<
    ((chosen: ReadonlyMap<string, NestedRelationshipOption>) => void) | undefined
  >(undefined);
  /** The ARM dialog, with the answer. */
  const [armQuestion, setArmQuestion] = useState<
    | {
        readonly plan: ArmPlan;
        readonly answer: (chosen: ReadonlyMap<string, NestedRelationshipOption>) => void;
      }
    | undefined
  >(undefined);
  const answerArm = (chosen: ReadonlyMap<string, NestedRelationshipOption>) => {
    const question = armQuestion;
    if (question === undefined) {
      return;
    }
    armOpen.current = undefined;
    setArmQuestion(undefined);
    question.answer(chosen);
  };

  /** The model's appearance defaults, which new components get; Archi's until the model is read. */
  const appearance = model.data?.appearance ?? DEFAULT_APPEARANCE_DEFAULTS;
  /** The figure that a new object of an element class gets (DEFAULT_FIGURE_PREFIX). */
  const newFigure = (elementType: string | undefined) =>
    elementType === undefined
      ? 0
      : (newComponentFormats(
          { eClass: 'DiagramModelArchimateObject', conceptType: elementType },
          appearance,
        ).figure ?? 0);
  /** The scene as the engine last had it from a read or an edit, to tell what a gesture changed. */
  const shown = useRef<Scene | undefined>(undefined);
  /** The scene as last read: what a gesture goes back to when its edit cannot be saved. */
  const readScene = useRef<Scene | undefined>(undefined);
  /** The read of every scene that was read, by the scene (ADR-0014). */
  const readOfScene = useRef(new WeakMap<Scene, ReadOfView>());
  /**
   * The last edit that was answered, with its start and its answer in the order of events, until a
   * read of the view that holds it is shown (D6).
   */
  const answeredEdit = useRef<{ readonly startedAt: number; readonly answered: number }>(undefined);
  /**
   * The read that the engine shows: an edit of the view expects its versions, and a rename its names. A
   * read that came during a gesture waits for its end in the engine; until it is shown, the gesture's
   * edit expects the versions of the read it started from, so that a change by someone else in
   * between still conflicts.
   */
  const shownRead = useRef<ReadOfView | undefined>(undefined);
  const versionOf = (id: string): string =>
    shownRead.current?.versions[id] ?? broughtBack.current.get(id) ?? '';

  /** An object that shows an element, as ARM looks at it, with the name of the element. */
  const armObjectOf = (object: SceneObject | undefined): ArmObject | undefined => {
    if (object?.elementId === undefined || object.elementClass === undefined) {
      return undefined;
    }
    const type = object.elementClass as ConceptType;
    const name = latest.current.concepts.get(object.elementId)?.name ?? '';
    return {
      objectId: object.id,
      concept: { id: object.elementId, type },
      name: name === '' ? DEFAULT_NAMES[type] : name,
    };
  };

  /**
   * What an edit in its turn goes by when it adds the connections between a parent and its children
   * (#603): the relationships of the concepts, as the edits before it leave them (`relationshipsStored`),
   * and the view. That is the scene that the edit found, unless an own edit added a connection between the
   * parent and a child, or moved any, that the scene lacks, or the view changed since its read
   * (`changedSinceRead`). Then the relationships are read anew, once every edit before it is answered, and
   * so is the view, if a relationship leaves something to connect: one between the parent and a child; or
   * one between the parent and a relationship, as ARM connects the parent to the connection of that one,
   * which any own edit may have added.
   *
   * A move out of an element (`arm` false) always reads the relationships anew so: one of them may have been
   * deleted just before, and the whole move would be refused with the connection of it (#604). ARM waits for
   * less (#609), so that its question opens at once behind an edit that changes none that it goes by.
   *
   * The view is left out when it had to be read and could not be: which connections it lacks is then
   * not known. Nothing when the relationships cannot be read, or when a refusal dropped the edit. It fails
   * when either is not read in time, so that the edit is not made (#574).
   */
  const knownInTurn = async (
    { guard, scene, readInTurn = false }: FoundInTurn,
    parent: ArmObject,
    children: readonly ArmObject[],
    { conceptIds, arm }: { readonly conceptIds: readonly string[]; readonly arm: boolean },
  ): Promise<
    { readonly view: Scene | undefined; readonly graph: RelationshipGraph } | undefined
  > => {
    const childIds = new Set(children.map(({ objectId }) => objectId));
    const betweenThem = (one: string | undefined, other: string | undefined) =>
      (one === undefined || one === parent.objectId) &&
      (other === undefined || childIds.has(other));
    const changed =
      readInTurn ||
      changedSinceRead(guard.asked) ||
      unshownConnections().some(
        ({ sourceId, targetId }) =>
          betweenThem(sourceId, targetId) || betweenThem(targetId, sourceId),
      );
    // ARM connects the parent to the connection of a relationship too.
    const relationshipIds = scene.connections.flatMap(({ relationshipId }) => relationshipId ?? []);
    const relations = await readStoredRelationships(
      guard.asked,
      changed || !arm,
      conceptIds,
      relationshipIds,
    ).catch(unlessTooLate);
    if (relations === undefined) {
      return undefined;
    }
    const graph = graphOf(relations);
    const related = [
      ...[...graph.outgoing(parent.concept.id)].map(({ target }) => target),
      ...[...graph.incoming(parent.concept.id)].map(({ source }) => source),
    ];
    const toChild = related.some(({ id }) => children.some(({ concept }) => concept.id === id));
    const toRelationship = arm && related.some(({ type }) => isRelationshipType(type));
    const mayLack = changed
      ? toChild || toRelationship
      : toRelationship && unshownConnections().length > 0;
    const view = mayLack && !readInTurn ? await storedInTurn(guard).catch(unlessTooLate) : scene;
    return wasDropped(guard.dropped) ? undefined : { view, graph };
  };

  /**
   * ARM for objects nested in an element's object (CreateNestedArchimateConnectionsWithDialogCommand):
   * the relationships of the parent and the children are read, after the edits before it that can change
   * one (`relationshipsStored`), the dialog asks when it offers new relationships, and the operations of
   * the chosen relationships and of the missing connections follow; none is chosen when the view closes
   * before the answer. Missing are the connections that the view lacks in the edit's turn (`knownInTurn`),
   * none when that is not known. Nothing when the model's settings do not offer it for this kind of
   * nesting, when the relationships cannot be read, or when a refusal dropped the edit meanwhile; a new
   * element has none yet.
   */
  const armFor = async (
    found: FoundInTurn,
    input: {
      readonly offer: ArmOffer;
      readonly parent: ArmObject | undefined;
      readonly children: readonly ArmObject[];
      /** The children whose elements are new, which have no relationships to read. */
      readonly created?: ReadonlySet<string>;
      /** The connections that the edit itself adds. */
      readonly added?: ArmInput['connections'];
    },
  ): Promise<Operation[]> => {
    const settings = model.data?.arm ?? DEFAULT_ARM_SETTINGS;
    const { parent, children } = input;
    if (
      parent === undefined ||
      children.length === 0 ||
      matrix === undefined ||
      !offersNewRelationship(settings, input.offer)
    ) {
      return [];
    }
    const conceptIds = [parent, ...children]
      .map((each) => each.concept.id)
      .filter((id) => input.created?.has(id) !== true);
    const known = await knownInTurn(found, parent, children, { conceptIds, arm: true });
    if (known === undefined) {
      return [];
    }
    const { view, graph } = known;
    const viewpoint = getViewpoint(textOf(latest.current.view ?? {}, 'viewpoint'));
    const plan = armPlan({
      settings,
      offer: input.offer,
      parent,
      children,
      parentChildren: [
        ...(view?.objects ?? [])
          .filter((object) => object.parentId === parent.objectId)
          .map((object) => object.id),
        ...children.map(({ objectId }) => objectId),
      ],
      connections: [...(view?.connections ?? []), ...(input.added ?? [])],
      graph,
      matrix,
      allowed: (type) => isAllowedConcept(viewpoint, type),
    });
    if (plan === undefined) {
      return [];
    }
    const chosen =
      plan.rows.length === 0
        ? new Map<string, NestedRelationshipOption>()
        : await ask<ReadonlyMap<string, NestedRelationshipOption>>(
            () =>
              new Promise((resolve) => {
                armOpen.current = resolve;
                setArmQuestion({ plan, answer: resolve });
              }),
            new Map(),
            found.guard,
          );
    return armOperations(
      view === undefined ? { ...plan, missing: [] } : plan,
      chosen,
      createArchiId,
    );
  };

  /**
   * The connections that the view lacks between an element's object and the objects that a move took
   * out of it, for the relationships that the nesting stood for (#604). As for ARM, the view lacks them in
   * the edit's turn (`knownInTurn`), and nothing is added when that is not known.
   */
  const connectionsOfLeaving = async (
    found: FoundInTurn,
    parent: ArmObject | undefined,
    children: readonly ArmObject[],
  ): Promise<Operation[]> => {
    const settings = model.data?.arm ?? DEFAULT_ARM_SETTINGS;
    if (parent === undefined || !settings.useNestedConnections) {
      return [];
    }
    const known = await knownInTurn(found, parent, children, {
      conceptIds: [parent.concept.id],
      arm: false,
    });
    if (known?.view === undefined) {
      return [];
    }
    const { graph, view } = known;
    return missingOperations(
      leavingConnections({ settings, parent, children, connections: view.connections, graph }),
      createArchiId,
    );
  };

  /** The objects that a move took out of elements' objects, by the object that they left. */
  const leavingOf = (
    before: Scene,
    moves: readonly { readonly target: { readonly id: string } }[],
  ): ReadonlyMap<string, readonly ArmObject[]> => {
    const leaving = new Map<string, ArmObject[]>();
    for (const { target } of moves) {
      const object = before.objects.find(({ id }) => id === target.id);
      const child = armObjectOf(object);
      if (object?.parentId !== undefined && child !== undefined) {
        leaving.set(object.parentId, [...(leaving.get(object.parentId) ?? []), child]);
      }
    }
    return leaving;
  };

  /** The ends of the relationships that ARM may make at a move: what is nested, and what it is in. */
  const nestedEnds = (
    changed: Scene,
    moves: readonly {
      readonly target: { readonly id: string };
      readonly container: { readonly id: string };
    }[],
  ): ChangedRelationships =>
    moves.flatMap(({ target, container }) => {
      const [parent, child] = [container.id, target.id].map((id) =>
        armObjectOf(changed.objects.find((object) => object.id === id)),
      );
      return parent === undefined || child === undefined
        ? []
        : [[parent.concept.id, child.concept.id] as const];
    });

  /**
   * What a move adds to the view: the connections of the elements that it took out of another one, and
   * ARM for the objects that it nested in elements' objects (ArchimateContainerLayoutPolicy), a dialog
   * for each parent.
   */
  const addedByMoves = async (
    guard: Guard,
    before: Scene,
    changed: Scene,
    moves: readonly {
      readonly target: { readonly id: string };
      readonly container: { readonly kind: string; readonly id: string };
    }[],
  ): Promise<Operation[]> => {
    const operations: Operation[] = [];
    for (const [parentId, children] of leavingOf(before, moves)) {
      operations.push(
        ...(await connectionsOfLeaving(
          { guard, scene: changed },
          armObjectOf(before.objects.find(({ id }) => id === parentId)),
          children,
        )),
      );
    }
    const parents = new Set(
      moves.flatMap((move) => (move.container.kind === 'component' ? [move.container.id] : [])),
    );
    for (const parentId of parents) {
      const children = moves.flatMap((move) => {
        const child =
          move.container.id === parentId
            ? armObjectOf(changed.objects.find((object) => object.id === move.target.id))
            : undefined;
        return child === undefined ? [] : [child];
      });
      operations.push(
        ...(await armFor(
          { guard, scene: changed },
          {
            offer: 'movedElement',
            parent: armObjectOf(changed.objects.find((object) => object.id === parentId)),
            children,
          },
        )),
      );
    }
    return operations;
  };

  /**
   * A gesture that moved, resized, or nested objects, as one edit with the versions of the view as
   * read: a `reparentComponents` of the objects whose container changed and a `setBounds` of
   * the others whose bounds did (Archi: the layout policy's AddObjectCommand and
   * SetConstraintObjectCommand, "Move/Resize"), as a compound when both. The engine keeps the
   * changed scene until the view is read again.
   */
  const applyEdit = (changed: Scene, before: Scene, endedAt?: number) => {
    shown.current = changed;
    const previous = new Map(before.objects.map((object) => [object.id, object]));
    const sameBounds = (a: ReturnType<typeof relativeTo>, b: ReturnType<typeof relativeTo>) =>
      a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
    const moves: Extract<Operation, { type: 'reparentComponents' }>['moves'][number][] = [];
    const changes: Extract<Operation, { type: 'setBounds' }>['changes'][number][] = [];
    for (const object of changed.objects) {
      const was = previous.get(object.id);
      if (was === undefined) {
        continue;
      }
      const relative = relativeTo(object, changed.objects);
      const wasRelative = relativeTo(was, before.objects);
      if (was.parentId === object.parentId && sameBounds(relative, wasRelative)) {
        continue;
      }
      // A default size (-1) stays one while only the place changed, as Archi keeps it; one that
      // an own edit that the scene shows changed is none any more (#448).
      const stored = storedSizeOf(object.id);
      const sameSize =
        was.bounds.width === object.bounds.width && was.bounds.height === object.bounds.height;
      const bounds = {
        ...relative,
        width: sameSize && stored.width === -1 ? -1 : relative.width,
        height: sameSize && stored.height === -1 ? -1 : relative.height,
      };
      const target = { kind: 'component' as const, id: object.id };
      const expected = versionOf(object.id);
      if (was.parentId !== object.parentId) {
        moves.push({
          target,
          expected,
          container:
            object.parentId === undefined
              ? { kind: 'view', id: viewId }
              : { kind: 'component', id: object.parentId },
          bounds,
        });
      } else {
        changes.push({ target, expected, bounds });
      }
    }
    // A drag of a bendpoint (CreateBendpointCommand, MoveBendpointCommand, DeleteBendpointCommand).
    const wasConnection = new Map(
      before.connections.map((connection) => [connection.id, connection]),
    );
    const keyOf = (bendpoints: readonly Bendpoint[]) =>
      bendpoints
        .map((each) => [each.startX, each.startY, each.endX, each.endY].join(','))
        .join(' ');
    const sameBendpoints = (a: readonly Bendpoint[], b: readonly Bendpoint[]) =>
      keyOf(a) === keyOf(b);
    const bent = changed.connections.flatMap((connection) => {
      const was = wasConnection.get(connection.id);
      return was === undefined || sameBendpoints(was.bendpoints, connection.bendpoints)
        ? []
        : [{ connection, was }];
    });
    const operations: Operation[] = [
      ...(moves.length > 0 ? [{ type: 'reparentComponents' as const, moves }] : []),
      ...(changes.length > 0 ? [{ type: 'setBounds' as const, changes }] : []),
      ...(bent.length > 0
        ? [
            {
              type: 'setBendpoints' as const,
              changes: bent.map(({ connection }) => ({
                target: { kind: 'component' as const, id: connection.id },
                expected: versionOf(connection.id),
                bendpoints: connection.bendpoints.map(({ startX, startY, endX, endY }) => ({
                  startX,
                  startY,
                  endX,
                  endY,
                })),
              })),
            },
          ]
        : []),
    ];
    const [onlyBent] = bent;
    const label =
      operations.length === 1 && bent.length === 1 && onlyBent !== undefined
        ? onlyBent.connection.bendpoints.length > onlyBent.was.bendpoints.length
          ? t('editing.labels.createBendpoint')
          : onlyBent.connection.bendpoints.length < onlyBent.was.bendpoints.length
            ? t('editing.labels.deleteBendpoint')
            : t('editing.labels.moveBendpoint')
        : t('editing.labels.setBounds');
    const [single] = operations;
    if (single === undefined) {
      // Nothing to store; a read that came during the gesture was dropped for the edit that is
      // not made, so the newest read is shown now.
      const current = diagram.current;
      const newest = readScene.current;
      if (current !== undefined && newest !== undefined && newest !== shownRead.current?.scene) {
        current.update(newest);
      }
      return;
    }
    if (refusedForStep()) {
      diagram.current?.update(before);
      shown.current = before;
      return;
    }
    // The engine shows the gesture already: it waits for its turn as a shown edit.
    const was = ownStored.current;
    ownStored.current = operations.reduce((stored, each) => storedBy(each, stored), was);
    const change = changeOf(
      { scene: before, stored: was },
      { scene: changed, stored: ownStored.current },
    );
    const onScene: WaitingShown = {
      before,
      stored: was,
      ...(change === undefined ? {} : { change }),
    };
    waitingShown.current = [...waitingShown.current, onScene];
    guardedInOrder(
      label,
      async (guard) => {
        // ARM for what the move nested in an element's object, and the connections of what it took out
        // of one, in the same edit.
        const all: Operation[] = [
          ...operations,
          ...(await addedByMoves(guard, before, changed, moves)),
        ];
        const operation: Operation =
          all.length === 1
            ? single
            : {
                type: 'compound',
                operations: all as Extract<Operation, { type: 'compound' }>['operations'],
              };
        // A refusal takes the gesture back to the scene it started from (`send`).
        void send(guard, label, operation, undefined, onScene);
      },
      shownSkipped(onScene),
      { endedAt, changed: nestedEnds(changed, moves), failed: dropBehind },
    );
  };
  const edit = useRef(applyEdit);
  edit.current = applyEdit;

  /**
   * A new object in the container under a point, or a drawn one: a note, a group, or the object
   * of a new element, at the default size for a point or the drawn size for a drag (Archi:
   * CreateDiagramObjectCommand, CreateDiagramArchimateObjectCommand); a new element is a compound
   * of createElement in the top-level folder of its class and addComponents. The new object is
   * selected once the view is read again. Nothing without the engine, or without the folder.
   */
  const createAt = (what: NewObject, creation: Creation): CreateOutcome => {
    const wentOn = sinceNow();
    const current = diagram.current;
    if (current === undefined) {
      return 'unready';
    }
    // As `guardedInOrder` would start nothing, the caller hears so now.
    if (reads.isBlocked()) {
      editing.notice(t('editing.viewFrozen'));
      return 'frozen';
    }
    if (refusedForStep()) {
      return 'frozen';
    }
    const figure = current.scene();
    const container = figure.objects.find((object) => object.id === creation.containerId);
    const elementType = what.kind === 'element' ? what.elementType : undefined;
    const eClass = what.kind === 'object' ? what.eClass : 'DiagramModelArchimateObject';
    const legend = what.kind === 'object' && what.legend === true;
    const size =
      creation.bounds.width > 0
        ? { width: creation.bounds.width, height: creation.bounds.height }
        : legend
          ? LEGEND_DEFAULT_SIZE
          : defaultSize(eClass, elementType, newFigure(elementType));
    const bounds = {
      x: creation.bounds.x - (container?.bounds.x ?? 0),
      y: creation.bounds.y - (container?.bounds.y ?? 0),
      ...size,
    };
    const id = createArchiId();
    const place = {
      container:
        container === undefined
          ? { kind: 'view' as const, id: viewId }
          : { kind: 'component' as const, id: container.id },
    };
    let operation: Operation;
    if (what.kind === 'object') {
      // ArchimateDiagramModelFactory names a group, and a legend "Legend" with the default
      // options; the formats of the providers and the model's defaults follow (newComponent).
      const kind: ComponentKind = legend
        ? { eClass: what.eClass, legend: true }
        : { eClass: what.eClass };
      const object =
        what.eClass === 'DiagramModelGroup'
          ? { eClass: what.eClass, id, name: defaultName(what.eClass), bounds }
          : legend
            ? {
                eClass: what.eClass,
                id,
                name: t('views.palette.legend'),
                bounds,
                features: [
                  {
                    eClass: 'Feature',
                    name: LEGEND_FEATURE,
                    value: legendOptionsString(DEFAULT_LEGEND_OPTIONS),
                  },
                ],
              }
            : { eClass: what.eClass, id, bounds };
      operation = {
        type: 'addComponents',
        components: [{ ...place, object: newComponent(object, kind, appearance) }],
      };
    } else {
      const folderType = defaultFolderType(what.elementType);
      const folder = tree?.items.find(
        (item) => item.kind === 'folder' && item.folderType === folderType,
      );
      if (folder === undefined) {
        return 'unready';
      }
      const elementId = createArchiId();
      operation = {
        type: 'compound',
        operations: [
          {
            type: 'createElement',
            folder: folder.id,
            elementType: what.elementType,
            id: elementId,
            ...(what.profile === undefined ? {} : { profile: what.profile.id }),
            ...(what.name === undefined ? {} : { name: what.name }),
          },
          {
            type: 'addComponents',
            components: [
              {
                ...place,
                object: newComponent(
                  {
                    eClass: 'DiagramModelArchimateObject',
                    id,
                    archimateElement: elementId,
                    bounds,
                  },
                  { eClass: 'DiagramModelArchimateObject', conceptType: what.elementType },
                  appearance,
                ),
              },
            ],
          },
        ],
      };
    }
    const label = t('editing.labels.createDiagramObject');
    const createNew = async (guard: Guard) => {
      // ARM for a new element in an element's object (CreateDiagramArchimateObjectCommand), in
      // the same edit.
      const created = operation.type === 'compound' ? operation.operations[0] : undefined;
      const nested =
        created?.type === 'createElement' && created.id !== undefined && container !== undefined
          ? await armFor(
              { guard, scene: figure },
              {
                offer: 'newElement',
                parent: armObjectOf(container),
                children: [
                  {
                    objectId: id,
                    concept: { id: created.id, type: created.elementType as ConceptType },
                    name: created.name ?? DEFAULT_NAMES[created.elementType as ConceptType],
                  },
                ],
                created: new Set([created.id]),
              },
            )
          : [];
      if (wasDropped(guard.dropped)) {
        return;
      }
      const all: Operation =
        nested.length === 0 || operation.type !== 'compound'
          ? operation
          : {
              ...operation,
              operations: [...operation.operations, ...nested] as typeof operation.operations,
            };
      // Archi edits the name of a new object at once (EDIT_NAME_ON_NEW_OBJECT), not of a junction
      // nor of a legend, whose edit part has no direct edit (LegendEditPart), nor of an element
      // named already.
      const editName =
        elementType !== 'Junction' &&
        !legend &&
        (what.kind !== 'element' || what.name === undefined);
      selectWhenRead([id], wentOn, editName);
      void send(guard, label, all, {
        redone: (wentOn) => {
          selectWhenRead([id], wentOn);
        },
      });
    };
    // No gesture before the next read can go by a relationship of the new element, which ARM may make.
    const adding = beginAdding([place.container.id]);
    guardedInOrder(label, createNew, undefined, { adding, changed: [] });
    return 'asked';
  };

  /** The relationships of the concepts whose relations are read: what the rules know of the model. */
  const knownRelations = (conceptIds: readonly (string | undefined)[]) =>
    graphOf(
      conceptIds.flatMap((conceptId) => {
        const items =
          conceptId === undefined
            ? undefined
            : queries.getQueryData(relationsQuery(modelId, conceptId).queryKey)?.items;
        return items === undefined ? [] : [items];
      }),
    );

  /**
   * Waits until the edits before a gesture that can change a relationship that it goes by are answered
   * (#609), and answers with what the gesture then reads the relationships: anew after an edit that changed
   * one, and otherwise what was read before too. An Undo or a Redo counts for every gesture (`afterSteps`),
   * as what it changes is known only in its turn; with `anew`, every edit does. Each read has the limit
   * of `inTime`: the wait for those edits, which may ask the user, does not count.
   */
  const relationshipsStored = async (
    asked: AskedEdit | undefined,
    anew: boolean,
    ...by: GoesBy
  ) => {
    if (anew && asked !== undefined) {
      await answered({ asked });
    }
    const stepped = anew || (await afterSteps()).staleTime === 0;
    const changed = await editing.relationshipsStored(asked, ...by);
    const read = stepped || changed ? readAnew : readQuery;
    const readInTime: typeof readQuery = (client, options) => inTime(() => read(client, options));
    return readInTime;
  };
  /** The relations of each of these concepts after that (see `ViewEdits.readRelationships`). */
  const readStoredRelationships = async (
    asked: AskedEdit | undefined,
    anew: boolean,
    ...by: GoesBy
  ): Promise<Relation[][]> => {
    const read = await relationshipsStored(asked, anew, ...by);
    const answers = await Promise.all(
      [...new Set(by[0])].map((id) => read(queries, relationsQuery(modelId, id))),
    );
    return answers.map(({ items }) => items);
  };

  /**
   * The relationships that objects of the model tree bring to the view, by the object (dropPlan), as the
   * edits before the drop leave them (`relationshipsStored`): of a dropped concept with any other, as the
   * drop connects it to whatever the view shows.
   */
  const relationshipsOf = async (
    asked: AskedEdit,
    items: DraggedObjects['items'],
    anew: boolean,
  ) => {
    const relationships = new Map<string, readonly KnownRelationship[]>();
    const conceptIds = items.map(({ id }) => id);
    const read = await relationshipsStored(asked, anew, conceptIds);
    await Promise.all(
      items.map(async (item) => {
        if (item.kind === 'element') {
          const response = await read(queries, relationsQuery(modelId, item.id));
          relationships.set(
            item.id,
            response.items.map((each) => ({
              id: each.relationship.id,
              type: each.relationship.type,
              source: each.source,
              target: each.target,
            })),
          );
        } else if (item.kind === 'relationship') {
          relationships.set(item.id, knownOf(await read(queries, conceptQuery(modelId, item.id))));
        }
      }),
    );
    return relationships;
  };

  /**
   * ARM for the elements dropped into an element's object (ArchimateDNDEditPolicy), in the same
   * edit: the dropped objects and the connections that the drop adds count.
   */
  const armOfDrop = async (
    found: FoundInTurn,
    parent: ArmObject | undefined,
    operation: Operation,
  ): Promise<Operation[]> => {
    const added = operation.type === 'addComponents' ? operation.components : [];
    const droppedObjects = added.flatMap(({ object }) =>
      object.eClass === 'DiagramModelArchimateObject' &&
      typeof object.id === 'string' &&
      typeof object.archimateElement === 'string'
        ? [{ objectId: object.id, elementId: object.archimateElement }]
        : [],
    );
    if (parent === undefined || droppedObjects.length === 0) {
      return [];
    }
    try {
      const children = await Promise.all(
        droppedObjects.map(async ({ objectId, elementId }): Promise<ArmObject> => {
          const concept = await inTime(() => readQuery(queries, conceptQuery(modelId, elementId)));
          const type = concept.type as ConceptType;
          return {
            objectId,
            concept: { id: elementId, type },
            name: concept.name === '' ? DEFAULT_NAMES[type] : concept.name,
          };
        }),
      );
      const droppedConnections = added.flatMap(({ object }) =>
        object.eClass === 'DiagramModelArchimateConnection' &&
        typeof object.id === 'string' &&
        typeof object.source === 'string' &&
        typeof object.target === 'string'
          ? [
              {
                id: object.id,
                sourceId: object.source,
                targetId: object.target,
                ...(typeof object.archimateRelationship === 'string'
                  ? { relationshipId: object.archimateRelationship }
                  : {}),
              },
            ]
          : [],
      );
      return await armFor(found, {
        offer: 'modelTreeElement',
        parent,
        children,
        added: droppedConnections,
      });
    } catch (error: unknown) {
      // As armFor does: elements that cannot be read skip ARM, and the drop is made.
      unlessTooLate(error);
      return [];
    }
  };

  /**
   * Objects of the model tree added to the view (Archi: ArchimateDNDEditPolicy, "Add Elements"):
   * their objects, references, and connections in the container at the point, as one
   * addComponents, after the relationships of the added elements and the ends of the added
   * relationships are read; a copy, as with Ctrl held, adds no connections to the elements. It is made
   * in the container as shown at the drop, and connects to what the view shows then, or to what the view
   * has in the drop's turn when the edits before it may have changed that (#603). It takes its place in
   * the line at the drop, and reads in its turn: a gesture asked for after it that counts its
   * objects comes after it (#476, #510). The promise ends when the edit is handed over, or not made.
   */
  const addFromModel = (
    dragged: DraggedObjects,
    { at, containerId, copy }: { at: Point; containerId: string | undefined; copy: boolean },
  ): Promise<void> => {
    const wentOn = sinceNow();
    const current = diagram.current;
    if (current === undefined || dragged.modelId !== modelId || refusedForStep()) {
      return Promise.resolve();
    }
    const figure = current.scene();
    const label = t('editing.labels.addElements');
    const container = figure.objects.find((object) => object.id === containerId);
    const parent = armObjectOf(container);
    return new Promise((resolve) => {
      const add = async (guard: Guard) => {
        // The view as shown at the drop. When the drop connects something and the edits before it may
        // have changed which objects and connections the view has, both the view and the relationships
        // are read once these are answered (#603).
        let found: Scene | undefined = figure;
        const connects = dragged.items.some(
          ({ kind }) => kind === 'relationship' || (kind === 'element' && !copy),
        );
        const readInTurn =
          connects && (unshownConnections().length > 0 || changedSinceRead(guard.asked));
        if (readInTurn) {
          found = await storedInTurn(guard);
        }
        if (found === undefined) {
          return;
        }
        const relationships = await relationshipsOf(guard.asked, dragged.items, readInTurn);
        const plan = dropPlan({
          dragged,
          viewId,
          scene: found,
          shown: figure,
          containerId,
          at,
          relationships,
          copy,
          defaults: appearance,
        });
        // A refusal of an edit before it may drop it while it reads: it then asks nothing.
        if (plan === undefined || wasDropped(guard.dropped)) {
          return;
        }
        const nested = await armOfDrop({ guard, scene: found, readInTurn }, parent, plan.operation);
        if (wasDropped(guard.dropped)) {
          return;
        }
        const operation: Operation =
          nested.length === 0
            ? plan.operation
            : {
                type: 'compound',
                operations: [plan.operation, ...nested] as Extract<
                  Operation,
                  { type: 'compound' }
                >['operations'],
              };
        selectWhenRead(plan.objectIds, wentOn);
        void send(guard, label, operation, {
          redone: (wentOn) => {
            selectWhenRead(plan.objectIds, wentOn);
          },
        });
        resolve();
      };
      // ARM may relate what it adds to the element that it is dropped into.
      const changed = parent === undefined ? [] : 'any';
      guardedInOrder(label, add, resolve, {
        adding: beginAdding([container?.id ?? viewId]),
        changed,
      });
    });
  };

  /**
   * Direct editing (Archi: the edit parts' performRequest with REQ_DIRECT_EDIT, and the Rename
   * action): the label of an object or connection, its text as stored, and where its editor goes;
   * a gesture under way ends. A name is one line; the edit is one rename or setContent.
   */
  const startRename = (id: string): Rename | undefined => {
    const current = diagram.current;
    if (current === undefined) {
      return undefined;
    }
    if (reads.isBlocked()) {
      editing.notice(t('editing.viewFrozen'));
      return undefined;
    }
    // The read that is on the canvas, and not one that came since: the user goes by the text there.
    const { concepts: known, view: stored, began: readFrom } = shownRead.current ?? {};
    // An Undo shows an object again before the view has read it, and its text comes with that read.
    if (componentIn(stored ?? {}, id) === undefined) {
      return undefined;
    }
    const asRead = labelEditOf(current.scene(), id, {
      conceptName: (conceptId) => known?.get(conceptId)?.name ?? '',
      componentText: (componentId, field) =>
        textOf(componentIn(stored ?? {}, componentId) ?? {}, field),
      textAlignment: (componentId) => {
        const value = componentIn(stored ?? {}, componentId)?.textAlignment;
        return typeof value === 'number' ? value : undefined;
      },
      textPosition: (connectionId) => {
        const value = componentIn(stored ?? {}, connectionId)?.textPosition;
        return typeof value === 'number' ? value : undefined;
      },
      // A feature, read as the scene reads it for the label (buildScene).
      textRelativePosition: (connectionId) => {
        const features = componentIn(stored ?? {}, connectionId)?.features;
        const relative = Number(
          Array.isArray(features)
            ? getFeature(features as readonly Feature[], 'textRelativePosition')?.value
            : undefined,
        );
        return Number.isInteger(relative) ? relative : undefined;
      },
      font: (componentId) => {
        const component = componentIn(stored ?? {}, componentId) ?? {};
        const font = textOf(component, 'font');
        const fontColour = textOf(component, 'fontColor');
        return {
          ...(font === '' ? {} : { font }),
          ...(fontColour === '' ? {} : { fontColour }),
        };
      },
    });
    if (asRead === undefined || refusedForStep()) {
      return undefined;
    }
    current.cancel();
    // A text that the user stored just before is the one to go on with, while the read of this view does
    // not show it yet (#663).
    const own = editing.ownTexts.of(asRead, readFrom);
    const edit = { ...asRead, text: own.at(-1) ?? asRead.text };
    // The version that the text was read at goes with the edit (ADR-0014): a change by someone
    // else before the commit conflicts, instead of being overwritten with the stale text. A
    // component's version comes with the view.
    const { target } = edit;
    if (target.kind === 'component') {
      const version = versionOf(target.id);
      return { ...edit, to: (text) => labelEditOperation(edit, text, version) };
    }
    // A concept is read with the editor when no own edit gives it a name that the view does not show, so
    // that its rename goes out at once: the version counts while the name is the one that the view shows.
    // Otherwise it is read in the turn of the rename, which all own edits before it are stored by: its name
    // is the one that the last of them left, or that the view shows. Any other is someone else's, and a
    // conflict, as for Invert Connection Direction.
    const query = conceptQuery(modelId, target.id);
    const early = own.length > 0 ? undefined : readQuery(queries, { ...query, staleTime: 0 });
    early?.catch(() => undefined);
    const to =
      (text: string): EditInTurn =>
      async (_left, movedOn) => {
        const first = await early?.catch(() => undefined);
        if (first?.name === asRead.text) {
          return movedOn(labelEditOperation(edit, text, first.version));
        }
        const { name, version } = await readAnew(queries, query);
        if (name !== (editing.ownTexts.stored(asRead, readFrom) ?? asRead.text)) {
          throw new OperationFailure(409, {
            code: 'ConflictingChange',
            message: `${target.id} no longer has the name that the view shows`,
          });
        }
        return labelEditOperation(edit, text, version);
      };
    return { ...edit, to };
  };
  const rename = (edit: Rename, text: string) => {
    const label = t(
      edit.field === 'content' ? 'editing.labels.setContent' : 'editing.labels.rename',
    );
    // An editor that goes without a press or a blur, as the user goes to another view in the touch shell
    // (`model/leaving.ts`, #571).
    const goes = editing.fieldGoes();
    /** Tells of its text as dropped when the app-api finds the object gone, and not of a refused edit. */
    const dropped = (error: unknown) => {
      if (goes === undefined || !isMissing(error)) {
        return false;
      }
      editing.dropTyping(goes);
      return true;
    };
    void runEdit(label, edit.to(text), undefined, dropped, labelEditOperation(edit, text, ''));
  };

  /**
   * Delete from View (Archi: GEF's DeleteAction with PartComponentEditPolicy and
   * DiagramCommandFactory): the objects and connections leave the view, with what is nested in or
   * attached to them (the app-api takes those along), as one delete with the versions of the view
   * as read; no question is asked. The inverse is a restore. The view shows it at once (#448).
   */
  const deleteFromView = (ids: readonly string[]) => {
    const current = diagram.current;
    const targets = ids.map((id) => ({
      target: { kind: 'component' as const, id },
      expected: versionOf(id),
    }));
    if (targets.length === 0 || current === undefined) {
      return;
    }
    void runShown(
      t('editing.labels.deleteFromView'),
      { type: 'delete', targets },
      { scene: deletedScene(current.scene(), ids) },
    );
  };

  /**
   * Delete from Model (Archi: DeleteFromModelAction): the concepts leave the model, with their
   * relationships and every component that shows them in any view; with the question and the
   * impact of the dry run, as the model tree asks them (`deletes.ts`). The delete runs in turn with
   * the view's other edits once the user confirms it, and the view shows at once the components
   * of this view that its dry run names as taken along (#448), so that a gesture right after it is
   * not built on them.
   */
  const deleteFromModel = (
    deleted: readonly Addressable[],
    ask: (question: DeleteQuestion) => void,
  ) => {
    if (deleted.length === 0 || refusedForStep()) {
      return;
    }
    const label = t('editing.labels.deleteFromModel');
    // The versions that it expects are read once the Undos and Redos under way are stored.
    afterSteps()
      .then(() => prepareDelete(modelId, queries, editing.dryRun, deleted))
      .then((prepared) => {
        ask({
          impact: prepared.impact,
          confirm: () => {
            const current = diagram.current;
            if (current === undefined) {
              // The view closed while the question was open: nothing to show.
              void runDelete(editing.run, label, prepared, latest.current.closeViews);
              return;
            }
            const scene = current.scene();
            const gone = prepared.impact.components
              .map(({ id }) => id)
              .filter(
                (id) =>
                  scene.objects.some((object) => object.id === id) ||
                  scene.connections.some((connection) => connection.id === id),
              );
            // With the editing as it is when the user confirms it.
            void runDelete(
              (runLabel, operation, hooks) =>
                latestRunShown.current(
                  runLabel,
                  operation,
                  { scene: deletedScene(scene, gone) },
                  hooks,
                ),
              label,
              prepared,
              latest.current.closeViews,
            );
          },
        });
      })
      .catch((error: unknown) => {
        editing.report(t('editing.labels.delete'), error);
      });
  };

  const selectWhenShown: ViewEdits['selectWhenShown'] = (ids, wentOn) => {
    selectWhenRead(ids, wentOn);
    const taken = shown.current;
    // Only the selection: the read shown, and its versions, stay what they are; the scene of a
    // gesture under way has no versions.
    if (taken !== undefined) {
      createdShown.current(taken);
    }
  };

  /**
   * A read that the engine takes into use, the one that it is mounted on and one that equals the read
   * shown before among them: its versions are what the edits expect from now on, an own edit leads on no
   * more from a version that it shows (`EditingActions.versionsRead`), and new objects are selected
   * once the read that holds them is shown (Archi selects them and edits the name of a created one). The
   * engine itself takes out of the selection what the read lacks.
   */
  const onSceneShown = (taken: Scene) => {
    shown.current = taken;
    // The scene a refused gesture started from is an edited scene, not a read: the versions stay
    // those of the last read, moved on by the client's own edits (ADR-0014).
    const read = readOfScene.current.get(taken);
    if (read !== undefined) {
      // The scene of a read has nothing that an own edit stored since: a new read holds it, and one that
      // equals the read before says that it is not stored. Going back to the scene of a read
      // puts back what was stored then (`goBack`).
      ownStored.current = { sizes: new Map() };
      // The shells know what an Undo brought back by its read, also when it is selected already.
      const known = diagram.current?.selection();
      if (known?.ids.some((id) => broughtBack.current.has(id)) === true) {
        latest.current.selectionKnown?.(known);
      }
      broughtBack.current.clear();
      const { began } = read;
      if (began !== undefined) {
        // A read that is shown again keeps the time at which it began, so it says nothing new.
        editing.versionsRead(viewId, read.versions, began);
      }
      shownRead.current = read;
      // The first read that began after the edit's answer holds it, in the order of events that
      // reads and answers share (`nextEventSequence`). An older read shown again, as after a
      // gesture that changed nothing, does not.
      const last = answeredEdit.current;
      if (last !== undefined && began !== undefined && began > last.answered) {
        measuredSince(EDIT_SHOWN_MEASURE, last.startedAt);
        answeredEdit.current = undefined;
      }
      // So does it hold the objects that the own edits answered before it began added (#476).
      for (const adding of unshown.current) {
        if (adding.answeredAt !== undefined && began !== undefined && began > adding.answeredAt) {
          unshown.current.delete(adding);
        }
      }
    }
    selectCreated(taken);
  };
  /**
   * Selects the new objects that wait for a scene that holds them, and edits a new one's name; when the
   * user went on, or is at another view that hides this one, they are only there.
   */
  const selectCreated = (taken: Scene) => {
    const current = diagram.current;
    const pending = pendingSelect.current;
    if (current === undefined || pending === undefined) {
      return;
    }
    const created = pending.ids.filter(
      (id) =>
        taken.objects.some((object) => object.id === id) ||
        taken.connections.some((connection) => connection.id === id),
    );
    const [first] = created;
    if (first === undefined) {
      return;
    }
    pendingSelect.current = undefined;
    if (pending.wentOn() || !latest.current.inSight) {
      return;
    }
    current.select(created);
    latest.current.applySelection(current.selection());
    if (pending.editName) {
      latest.current.editName(first);
    }
  };
  const sceneShown = useRef(onSceneShown);
  sceneShown.current = onSceneShown;
  /** The hold on the reads after the edits while a gesture is under way (phase C). */
  const gestureHold = useRef<(() => void) | undefined>(undefined);
  const onGesture = (underWay: boolean) => {
    gestureUnderWay.current = underWay;
    gestureHold.current?.();
    gestureHold.current = underWay ? editing.hold() : undefined;
  };
  const gesture = useRef(onGesture);
  gesture.current = onGesture;
  useEffect(() => {
    const holds = guardHolds.current;
    closed.current = false;
    return () => {
      closed.current = true;
      gestureHold.current?.();
      gestureHold.current = undefined;
      // A preparation still waiting for the user, such as ARM's question, holds no read any more.
      for (const release of [...holds]) {
        release();
      }
    };
  }, []);
  const createdShown = useRef(selectCreated);
  createdShown.current = selectCreated;

  /** The reads asked for again since the last one shown, for the growing wait between them. */
  const retries = useRef(0);
  // The engine, mounted once the scene is there and kept while the view is read again.
  useEffect(() => {
    const element = host.current;
    if (scene === undefined || element === null) {
      return;
    }
    const began = viewReadStartOf(modelId, viewId, content.dataUpdatedAt);
    if (content.data !== undefined) {
      readOfScene.current.set(scene, {
        scene,
        began,
        // The view's own version too, which Connection Router ▸ expects.
        versions: { ...content.data.versions, [viewId]: content.data.version },
        view: content.data.view,
        concepts,
      });
    }
    const current = diagram.current;
    if (current === undefined && !editing.modelEdits.shownBy(began)) {
      // An edit was made since the read was found to have all: the view is still being read.
      read.startLater();
      return;
    }
    // The read is shown only when no edit of the view is under way and it began after the last
    // answer (ADR-0008, performance plan phase B); a read that came too early is dropped, as a
    // newer one follows, and is no read to go back to either. The first read has no start to
    // compare. A read whose answer equals the one before gives the same scene, which is shown
    // again all the same: the engine may hold an edit's scene that the model never got.
    const wasBlocked = reads.isBlocked();
    if (reads.readArrived(began) === 'drop') {
      // Dropped with no edit under way: no read follows by itself, so one is asked for.
      readMissed();
      return;
    }
    readScene.current = scene;
    retries.current = 0;
    if (current !== undefined) {
      if (wasBlocked) {
        // The read after an edit whose outcome was not known: the view takes changes again.
        current.setFrozen(false);
      }
      // Shown at once, or after a gesture under way (sceneShown).
      current.update(scene);
      return;
    }
    diagram.current = mount(element, scene, {
      readOnly,
      onChange: (changed, before, endedAt) => {
        edit.current(changed, before, endedAt);
      },
      onSceneShown: (taken) => {
        sceneShown.current(taken);
      },
      onGesture: (underWay) => {
        gesture.current(underWay);
      },
    });
    // The engine tells of a scene that it is updated with, and not of its first one.
    sceneShown.current(scene);
    // The scene and the time of its read decide; the rest is read through `latest`, and the
    // engine's callbacks through their refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, content.dataUpdatedAt]);
  // The access may change while the view is open, as when an owner changes the user's role, which
  // the model's event stream tells (ADR-0019): the engine follows, and ends a gesture under way. It
  // follows in the commit that shows the access (#521), so that no press after it is taken as before.
  useLayoutEffect(() => {
    diagram.current?.setReadOnly(readOnly);
  }, [diagram, readOnly]);
  useEffect(
    () => () => {
      diagram.current?.destroy();
      diagram.current = undefined;
    },
    // The engine's ref is the shell's for the view's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // After an edit whose outcome is not known, the view waits for a fresh read: one that fails is
  // asked for again; a view that the edit itself deleted ends the recovery (performance plan,
  // phase B). A view that opens and waits for what the edits before it left does the same (#599).
  const contentError = content.isError ? content.error : undefined;
  const refetchContent = content.refetch;
  const opens = !read.started && content.data !== undefined;
  useEffect(() => {
    if (contentError === undefined) {
      return undefined;
    }
    const status = contentError instanceof AppApiError ? contentError.status : undefined;
    const decision = reads.readFailed(status, opens);
    if (decision === 'gone') {
      latest.current.leaveGone();
      return undefined;
    }
    if (decision !== 'retry') {
      return undefined;
    }
    // After a second, then twice as long each time, up to half a minute.
    const wait = Math.min(30_000, 1000 * 2 ** retries.current);
    retries.current += 1;
    const timer = setTimeout(() => {
      void refetchContent();
    }, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [contentError, opens, refetchContent, viewId, reads]);

  const answered = ({ asked }: Pick<Guard, 'asked'>) => asked.before();
  /**
   * Waits for the Undos and Redos under way, whose result the view shows already (#566), before a
   * preparation reads what its edit is built on, and answers how fresh the read has to be: with one
   * of them not read yet, what was read before may be from before it, and it stays so while the
   * preparation itself holds back the reads after the edits. Without one it waits for nothing.
   */
  const afterSteps = async (): Promise<{ readonly staleTime?: 0 }> => {
    if (!editing.stepUnread()) {
      return {};
    }
    await editing.settled();
    return { staleTime: 0 };
  };

  return {
    ask,
    asksUnseen,
    runEdit,
    runShown,
    runOnChildren,
    show,
    storedSizeOf,
    storedRouter: () => routerIn(ownStored.current),
    guardedInOrder: (label, prepare, skipped, options) => {
      if (refusedForStep()) {
        skipped?.();
        return;
      }
      guardedInOrder(label, prepare, skipped, options);
    },
    send,
    settled: editing.allSettled,
    answered,
    refusedForStep,
    dropped: (guard) => wasDropped(guard.dropped),
    placeInOrder,
    addsInto,
    versionOf,
    knownRelations,
    readRelationships: (...by) => readStoredRelationships(undefined, false, ...by),
    appearance,
    newFigure,
    selectWhenShown,
    selectWhenRead,
    armQuestion: armQuestion?.plan,
    answerArm,
    createAt,
    addFromModel,
    startRename,
    rename,
    deleteFromView,
    deleteFromModel,
  };
}
