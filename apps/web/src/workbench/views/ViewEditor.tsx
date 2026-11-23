// A view in a tab of the editor area, drawn by the own engine of ADR-0012 (`@webarchi/diagram` on
// the scene of `@webarchi/notation`). Rebuilt after Archi's diagram editor
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/):
// - it opens at 100%, and zooms in steps, to 100%, or to fit;
// - the engine stays while the view is read again after an edit: the scene is updated in place,
//   and the viewport and the selection stay (GEF refreshes its edit parts in place);
// - the selection tool selects an object or connection with a press, more with Ctrl, the primary
//   selection with Shift, and the objects within a marquee drawn on the background; the marquee
//   tool takes the connections within it too; Ctrl+A selects all (SelectAllAction); the
//   properties show the selection: one object's concept with the figure's own appearance, label,
//   figure, and image, the component itself when it has no concept, "(Multiple Selection)" for
//   several, or the view for the background;
// - the context menu of the selection, with Archi's groups (AbstractDiagramEditorContextMenuProvider),
//   at the pointer or, by the keyboard, at the primary selection; Alt+Enter shows the properties;
// - with "Link to Editor" on (TreeSelectionSynchroniser, off by default as `LINK_VIEW`), the
//   selection shows in the model tree, a selection in the tree selects the concept's figures here,
//   and activating the view selects it in the tree; Select in Model Tree does so once;
// - the active view is the workbench's, for the viewpoint filter of the tree and the outline,
//   until another view becomes active or this one is out of sight;
// - opened from "Used in Views", also when it is open already, it selects the concept
//   (EditorManager.openDiagramEditor and `selectObjects` of UsedInViewsSection);
// - the toolbar exports the view as an image (`ExportMenu`);
// - the images that the view shows load before it is drawn, and a view reference shows the name
//   of its view;
// - a component with a label expression shows the text that the app-api rendered for it;
// - the nested connections that it hides follow the model's ARM settings;
// - the Magic Connector draws from a concept to an existing object or connection, with a menu of
//   the valid types both ways, or to empty space, a group, or a note, with menus of the
//   relationships and the element types that a new element may be (MagicConnectionCreationTool);
// - nesting element objects in an element's object, by a move, a new element of the palette, or
//   a drop from the model tree, offers new relationships between them and adds the connections of
//   hidden relationships that the view lacks, as the model's ARM settings say, in the same edit
//   (CreateNestedArchimateConnectionsWithDialogCommand);
// - a drag of an end of a selected connection moves it to another component, under the rules,
//   after Archi's warning when other views are affected; Invert Connection Direction turns a
//   relationship round in every view (ReconnectDiagramConnectionCommand, InvertConnectionCommand);
// - a relationship tool or the Connection tool of the palette draws a connection from a component
//   where it may start to one where it may end (ArchimateDiagramConnectionPolicy), under the rules
//   that the app-api installed; a relationship of the same type between the same concepts brings
//   Archi's question whether to show it or create another
//   (CreateDiagramArchimateConnectionWithDialogCommand), and the new connection is selected;
// - building the scene and drawing it are timed in the browser's performance timeline
//   (`webarchi:scene`, `webarchi:draw`), for the measurement of opening a view (pnpm measure:view);
// - Ctrl+F and Find/Replace... open the Find/Replace dialog for the view (`viewFind.ts`);
// - Select in Model Tree selects the concepts of the selected objects and connections, the views
//   of view references, or the view itself from its background, all at once
//   (SelectElementInTreeAction); Select Objects of Same Type selects every object and connection
//   of a selected class (SelectSameObjectTypeAction);
// - Copy As Image to Clipboard (Ctrl+Shift+C) puts the whole view at 100% as a PNG on the
//   browser's clipboard (ExportAsImageToClipboardAction), where the page is a secure context;
// - Shift+A with the pointer over an ArchiMate view opens Quick Add (`QuickAdd.tsx`), whose entry
//   is created as the palette creates it, with its top left at the pointer.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_ARM_SETTINGS,
  PLAIN_CONNECTION,
  createArchiId,
  DEFAULT_NAMES,
  defaultFolderType,
  defaultName,
  existingRelationshipsOfType,
  getViewpoint,
  aspectRatioSize,
  colourClassOf,
  componentKindOf,
  isPaintable,
  paintedFormats,
  isAllowedConcept,
  isElementType,
  isValidConnection,
  isValidRelationship,
  isMagicConnectorTarget,
  magicConnectorElementsFirst,
  magicConnectorRelationshipsFirst,
  magicConnectorTargetMenu,
  offersNewRelationship,
  type ArmOffer,
  type ConceptType,
  type ConnectionType,
  type NestedRelationshipOption,
  type RelationshipType,
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_LEGEND_OPTIONS,
  LEGEND_FEATURE,
  legendOptionsString,
  newComponent,
  newComponentFormats,
  modelTreeSelection,
  sameTypeSelection,
  type AnyDiagramModel,
  type ComponentKind,
  type QuickAddEntry,
} from '@webarchi/core';
import { textMeasure } from './textMeasure.ts';
import {
  painterCursor,
  painterSource,
  painterSourceOf,
  setPainterSource,
  usePainterSource,
} from './formatPainter.ts';
import {
  AppApiError,
  type Operation,
  type OperationResult,
  type ViewContent,
} from '@webarchi/app-api-client';
import {
  DEFAULT_GRID,
  mountDiagram,
  toScreen,
  type ConnectionDrawn,
  type ConnectRules,
  type DiagramTarget,
  type Viewport,
  type Creation,
  type Diagram,
  type DiagramMode,
  type GridSettings,
  type Selection,
} from '@webarchi/diagram';
import {
  alignedBounds,
  armOperations,
  armPlan,
  canCopySelection,
  canPasteInto,
  componentIn,
  conceptIn,
  connectRulesFor,
  cutTargets,
  draggedObjects,
  drawnConnectionOperation,
  dropPlan,
  endIn,
  graphOf,
  labelEditOf,
  labelEditOperation,
  magicElementOperation,
  matchedBounds,
  matrixOf,
  nameText,
  outcomeOf,
  pasteOf,
  reordered,
  TREE_DRAG_FORMAT,
  ViewReads,
  type Alignment,
  type ArmInput,
  type ArmObject,
  type ArmPlan,
  type EditOutcome,
  type KnownRelationship,
  type LabelEdit,
  type Match,
} from '@webarchi/editing';
import {
  buildScene,
  defaultFillColour,
  defaultSize,
  fontPixels,
  LEGEND_DEFAULT_SIZE,
  objectDefaultSize,
  parseFont,
  viewImagePaths,
  type Bendpoint,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type Bounds,
  type Point,
  type SceneObject,
  type SceneView,
  type ViewInput,
} from '@webarchi/notation';
import type { DockviewPanelApi, IDockviewPanelProps } from 'dockview-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import {
  conceptQuery,
  metamodelQuery,
  modelQuery,
  queryKeys,
  readAgain,
  readSnapshot,
  readView,
  relationsQuery,
  treeQuery,
  uncancelled,
  viewImagesQuery,
  viewQuery,
  viewReadStartOf,
} from '../../api/queries.ts';
import { invalidateModel, useEditing } from '../../editing/EditingContext.tsx';
import { applyOperation, OperationFailure } from '../../editing/operations.ts';
import { ConfirmDialog } from '../../dialog/ConfirmDialog.tsx';
import { ClassIcon, MenuIcon } from '../../icons.tsx';
import { ContextMenu, type MenuEntry } from '../../menu/ContextMenu.tsx';
import { useRevealInTree } from '../properties/sections.tsx';
import { useDelete } from '../tree/removeAndDuplicate.tsx';
import { heldCopy, holdCopyOf, setPasteOffset, useHeldCopy, whenCopied } from '../clipboard.ts';
import { openFindReplace } from '../findReplace.ts';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';
import type { ActiveDiagram } from '../diagrams.ts';
import { menuProfiles, type MenuProfile } from '../tree/treeMenu.ts';
import { ArmDialog } from './ArmDialog.tsx';
import { ExportMenu } from './ExportMenu.tsx';
import { canCopyImage, copyPngToClipboard } from './exportView.ts';
import { useGenerateView, type GenerateElement } from './GenerateView.tsx';
import {
  elementsFirstEntries,
  magicChoiceOf,
  magicContainerAt,
  relationshipsFirstEntries,
  targetMenuEntries,
  type MagicChoice,
  type MagicLabels,
} from './magicConnector.ts';
import { Palette, SELECT_TOOL, type PaletteTool } from './Palette.tsx';
import { lastPasteSpecial, rememberPasteSpecial } from './pasteSpecial.ts';
import { QuickAdd } from './QuickAdd.tsx';
import styles from './ViewEditor.module.css';
import { findSourceOf, useViewFind } from './viewFind.ts';
import { isReadAction, viewMenu, type ViewActionId, type ViewMenuState } from './viewMenu.ts';

/** The engine's mode for a tool of the palette: a connection tool connects, another creates. */
const modeOf = (tool: PaletteTool): DiagramMode =>
  tool.kind === 'select' || tool.kind === 'marquee'
    ? tool.kind
    : tool.kind === 'formatPainter'
      ? // The Format Painter takes the clicks before the engine does (paintAt).
        'select'
      : tool.kind === 'connection' || tool.kind === 'magic'
        ? 'connect'
        : 'create';

/** The palette's tool that creates what an entry of Quick Add adds. */
const quickAddTool = (entry: QuickAddEntry): PaletteTool =>
  entry.kind === 'element'
    ? { kind: 'element', elementType: entry.elementType }
    : entry.kind === 'object'
      ? { kind: 'object', eClass: entry.eClass }
      : { kind: 'object', eClass: 'DiagramModelNote', legend: true };

/** The zoom levels of the editor's steps. */
const ZOOM_LEVELS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

/**
 * The cell editor over a label (Archi's LabelDirectEditManager and MultiLineTextDirectEditManager):
 * a text area over the object's bounds at the viewport's scale, with the focus and the text
 * selected; Enter commits a name, Ctrl+Enter a content, Escape cancels, a blur commits.
 */
function LabelEditor({
  edit,
  viewport,
  onChange,
  onCommit,
  onCancel,
}: {
  edit: LabelEdit & { value: string };
  viewport: Viewport;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);
  const ended = useRef(false);
  useEffect(() => {
    const element = field.current;
    if (element !== null) {
      element.focus({ preventScroll: true });
      element.select();
    }
  }, []);
  const end = (commit: boolean) => {
    if (ended.current) {
      return;
    }
    ended.current = true;
    if (commit) {
      onCommit();
    } else {
      onCancel();
    }
  };
  const topLeft = toScreen(viewport, { x: edit.bounds.x, y: edit.bounds.y });
  const { k } = viewport;
  const editorFont = parseFont(edit.font);
  return (
    <textarea
      ref={field}
      className={styles.labelEditor}
      aria-label={t('views.labelEditor')}
      value={edit.value}
      rows={edit.multiLine ? 3 : 1}
      wrap={edit.multiLine ? 'soft' : 'off'}
      style={{
        left: topLeft.x,
        top: topLeft.y,
        width: Math.max(40, edit.bounds.width * k),
        height: Math.max(
          20,
          (edit.multiLine ? edit.bounds.height : Math.min(edit.bounds.height, 22)) * k,
        ),
        textAlign:
          edit.textAlignment === 1 ? 'left' : edit.textAlignment === 4 ? 'right' : 'center',
        // The figure's font at the viewport's scale, as Archi's cell editor takes it.
        fontFamily: `"${editorFont.family}", sans-serif`,
        fontSize: fontPixels(editorFont) * k,
        fontWeight: editorFont.bold ? 'bold' : 'normal',
        fontStyle: editorFont.italic ? 'italic' : 'normal',
        color: edit.fontColour ?? '#000000',
      }}
      onChange={(event) => {
        onChange(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          end(false);
        } else if (event.key === 'Enter' && (!edit.multiLine || event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          end(true);
        }
      }}
      onBlur={() => {
        end(true);
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
      }}
    />
  );
}

/**
 * The grid and snapping of the views, kept per browser (Archi keeps them as preferences): the
 * toggles of Position ▸ change them for every view.
 */
const GRID_KEY = 'webarchi.diagram.grid.v1';

function storedGrid(): GridSettings {
  try {
    const stored = window.localStorage.getItem(GRID_KEY);
    if (stored !== null) {
      const values = JSON.parse(stored) as Partial<GridSettings>;
      return {
        size: typeof values.size === 'number' && values.size > 0 ? values.size : DEFAULT_GRID.size,
        snap: values.snap ?? DEFAULT_GRID.snap,
        visible: values.visible ?? DEFAULT_GRID.visible,
        guides: values.guides ?? DEFAULT_GRID.guides,
      };
    }
  } catch {
    // Storage that cannot be read gives the defaults.
  }
  return DEFAULT_GRID;
}

function storeGrid(grid: GridSettings): void {
  try {
    window.localStorage.setItem(GRID_KEY, JSON.stringify(grid));
  } catch {
    // Storage that cannot be written keeps the setting for this page only.
  }
}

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

type ViewConcept = ViewContent['concepts'][number];

/**
 * A step of opening a view, timed in the browser's performance timeline (User Timing). Only the
 * latest timing of each step is kept, so that the timeline does not grow over a session.
 */
function timed<T>(name: string, step: () => T): T {
  const start = performance.now();
  try {
    return step();
  } finally {
    performance.clearMeasures(name);
    performance.measure(name, { start, end: performance.now() });
  }
}

const NO_IMAGES: ReadonlyMap<string, SceneImage> = new Map();

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/**
 * The figures to select for an ID: the component with that ID, as a Validator issue reveals one;
 * or else the figures of a concept, the objects of an element and the connections of a
 * relationship. Archi IDs are unique within a model, so the two cannot be confused.
 */
function figuresOf(scene: Scene, id: string): string[] {
  if (
    scene.objects.some((object) => object.id === id) ||
    scene.connections.some((connection) => connection.id === id)
  ) {
    return [id];
  }
  return [
    ...scene.objects.filter((object) => object.elementId === id).map((object) => object.id),
    ...scene.connections
      .filter((connection) => connection.relationshipId === id && !connection.hidden)
      .map((connection) => connection.id),
  ];
}

/** The key of a selection of the workbench, to tell the view's own selection from another. */
const keyOf = (selection: readonly { readonly id: string }[]) =>
  selection.map((each) => each.id).join('\n');

/**
 * The dockview panel of a view: its parameters say which view, and what to select in it for the
 * request that opened it.
 */
export function ViewPanel({ params, api }: IDockviewPanelProps) {
  const values = params as Record<string, unknown>;
  const viewId = typeof values.viewId === 'string' ? values.viewId : '';
  const select = typeof values.select === 'string' ? values.select : undefined;
  const request = typeof values.request === 'number' ? values.request : 0;
  return <ViewEditor key={viewId} viewId={viewId} select={select} request={request} panel={api} />;
}

function ViewEditor({
  viewId,
  select,
  request,
  panel,
}: {
  viewId: string;
  /** The concept to select, for the request that opened the view. */
  select: string | undefined;
  request: number;
  panel: DockviewPanelApi;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const editing = useEditing();
  const queries = useQueryClient();
  const { modelId, selected, selection, linked } = workbench;
  const { start: startDeleteFromModel, dialog: deleteDialog } = useDelete();
  const generate = useGenerateView();
  const content = useQuery(viewQuery(modelId, viewId));
  // The top-level folders, for the folder of a new element, and the model's specializations.
  const tree = useQuery(treeQuery(modelId));
  const model = useQuery(modelQuery(modelId));
  const profiles: readonly MenuProfile[] = menuProfiles(modelId, model.data?.profiles);
  /** The new objects to select once the view that holds them is read. */
  const pendingSelect = useRef<readonly string[]>([]);
  /** The copy that the clipboard holds, in this tab or another (clipboard.ts). */
  const held = useHeldCopy();
  /**
   * The point last pressed in the view, in the view's coordinates, where the next paste puts the
   * top left of the copy (PasteAction's mouse listener); a copy and a paste forget it.
   */
  const lastPress = useRef<Point | undefined>(undefined);
  /** Paste Special's question, with the answer chosen so far. */
  const [pasteSpecial, setPasteSpecial] = useState<'reference' | 'duplicate' | undefined>(
    undefined,
  );
  const [clipboardFailure, setClipboardFailure] = useState<string | undefined>(undefined);
  /** The pointer over the view, in the window, for Quick Add; nothing when it is elsewhere. */
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  /** Quick Add's popup: where it opened, with the container and the point of the new object. */
  const [quickAdd, setQuickAdd] = useState<
    | {
        readonly at: { readonly x: number; readonly y: number };
        readonly containerId: string | undefined;
        readonly point: Point;
      }
    | undefined
  >(undefined);
  const revealInTree = useRevealInTree();
  const host = useRef<HTMLDivElement>(null);
  const diagram = useRef<Diagram | undefined>(undefined);
  /** The selection that this view gave the workbench, so that it does not come back to it. */
  const selectedHere = useRef<string | undefined>(undefined);
  const [scale, setScale] = useState(1);
  const [tool, setTool] = useState<PaletteTool>(SELECT_TOOL);
  const [keepTool, setKeepTool] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const [menuState, setMenuState] = useState<ViewMenuState | undefined>(undefined);
  const [exportFailure, setExportFailure] = useState<string | undefined>(undefined);
  const [grid, setGrid] = useState<GridSettings>(storedGrid);
  /** The label under direct edit, with the text as typed so far. */
  const [labelEdit, setLabelEdit] = useState<
    (LabelEdit & { value: string; expected: Promise<string> }) | undefined
  >(undefined);
  /** Changes with the viewport while a label is under edit, so that its editor follows it. */
  const [, setViewportTick] = useState(0);
  const editingLabel = useRef(false);
  /** Whether the object selected next edits its name at once (a new object of the palette). */
  const pendingEdit = useRef(false);
  // The installed rules, for drawing connections.
  const metamodel = useQuery(metamodelQuery());
  const matrix = useMemo(
    () => (metamodel.data === undefined ? undefined : matrixOf(metamodel.data)),
    [metamodel.data],
  );
  /**
   * Archi's question when a relationship of the type exists already between the concepts
   * (CreateDiagramArchimateConnectionWithDialogCommand): show one of them, or create another.
   */
  const [existingChoice, setExistingChoice] = useState<
    | {
        readonly type: string;
        readonly relationshipType: string;
        readonly source: string;
        readonly target: string;
        readonly relationships: readonly { readonly id: string; readonly label: string }[];
        readonly choose: (relationshipId: string | undefined) => void;
      }
    | undefined
  >(undefined);
  const [chosenRelationship, setChosenRelationship] = useState<string | undefined>(undefined);
  /**
   * The edits of the view in the order of the gestures and actions that made them: an edit that
   * waits for ARM's reads or its dialog first (`guardedInOrder`) holds back the edits after it,
   * which would otherwise overtake it and meet its change as a conflict. The command stack runs
   * the edits in the order they reach it.
   */
  const order = useRef<Promise<unknown>>(Promise.resolve());
  /**
   * The reads of this view against its own edits (ADR-0008, performance plan phase B): every edit
   * of the view is guarded from the end of its gesture, or the action that asked for it, until
   * its answer; a read that arrives meanwhile, or that began before the last answer, is not shown.
   */
  const reads = useRef(new ViewReads());
  /** The group of this view's edits in the command stack, for dropping the ones that wait. */
  const editGroup = `view:${viewId}`;
  /**
   * Grows when the edits of the view that wait are dropped, after one was refused or its outcome
   * is not known: a preparation of an earlier generation does not hand its edit over.
   */
  const generation = useRef(0);
  /** The preparations of edits that wait their turn, not handed over yet. */
  const preparing = useRef(0);
  /** The holds on the reads of the guards that have not ended, released when the view closes. */
  const guardHolds = useRef(new Set<() => void>());
  /**
   * Whether the engine went back already for the failure that is being handled, or must not: the
   * refused gesture itself went back, or the outcome is not known. Otherwise the first dropped
   * gesture behind a failed edit without a scene of its own (a menu's action) takes the engine
   * back to where it started, so that its movement does not stay on the screen.
   */
  const wentBack = useRef(true);
  /**
   * One edit under its guard: the generation it belongs to, whether it was handed over to the
   * command stack, and whether its guard ended.
   */
  interface Guard {
    readonly generation: number;
    handedOver: boolean;
    ended: boolean;
    /** Releases the hold on the reads after the edits that the guard keeps (phase C). */
    readonly release: () => void;
  }
  /** The guard's edit leaves the preparations: handed over, or ended without being handed over. */
  const handOver = (guard: Guard) => {
    if (!guard.handedOver) {
      guard.handedOver = true;
      preparing.current -= 1;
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
    reads.current.editEnded(
      outcome,
      outcome === 'dropped' ? undefined : editing.lastAnswerAt(editGroup),
    );
    // A read was dropped while the edits were under way, and none follows by itself.
    if (reads.current.needsRead()) {
      void readAgain(queries, { queryKey: queryKeys.view(modelId, viewId) });
    }
  };
  /** Says that the edits of the view behind a refused one were not made, in one message. */
  const noticeDropped = (count: number) => {
    if (count === 1) {
      editing.notice(t('editing.laterDroppedOne'));
    } else if (count > 1) {
      editing.notice(t('editing.laterDropped', { count }));
    }
  };
  /**
   * Drops the edits of the view that wait behind a refused one, or one whose outcome is not
   * known: the preparations not handed over yet, also one whose ARM question is open; the edits
   * in the command stack's queue left it with the failure (`takeDropped`). They were made on a
   * scene that holds the refused edit (decision 10 of the performance plan). Answers how many.
   */
  const dropWaiting = (): number => {
    generation.current += 1;
    wentBack.current = false;
    // ARM's question of a preparation that is dropped closes, with no relationship chosen: its
    // edit is not sent, and the guard ends with the preparation instead of with the user.
    const open = armOpen.current;
    if (open !== undefined) {
      armOpen.current = undefined;
      setArmQuestion(undefined);
      open(new Map<string, NestedRelationshipOption>());
    }
    return editing.takeDropped(editGroup) + preparing.current;
  };
  /**
   * Hands an edit of the view over to the command stack, under its guard. A refused edit takes
   * along what was built on it: the waiting edits are dropped, a gesture under way ends, and the
   * engine goes back to `revert.before`, the scene the refused gesture started from, which holds
   * the edits stored before it and nothing after. An edit whose outcome is not known may be
   * stored: nothing goes back, the waiting edits are dropped all the same, and the view takes no
   * change until a read that began after this moment is shown (the engine frozen). `refused`
   * handles a refusal itself; when it answers true, no notice shows.
   */
  const send = (
    guard: Guard,
    label: string,
    operation: Operation,
    hooks?: CommandHooksOf,
    revert?: { readonly before: Scene },
    refused?: (error: unknown) => boolean,
  ): Promise<OperationResult | undefined> => {
    // A preparation that outlived a refusal, or that ends while the view takes no change, hands
    // nothing over: its edit was made on a scene that the model never got.
    if (guard.generation !== generation.current || reads.current.isBlocked()) {
      endGuard(guard, 'dropped');
      return Promise.resolve(undefined);
    }
    handOver(guard);
    return editing
      .run(
        label,
        operation,
        hooks,
        (error) => {
          const outcome = outcomeOf(error);
          endGuard(guard, outcome);
          const current = diagram.current;
          if (outcome === 'dropped') {
            // The refusal before it said so. The first dropped gesture takes the engine back to
            // where it started when the failed edit had no scene to go back to.
            if (!wentBack.current && revert !== undefined && current !== undefined) {
              wentBack.current = true;
              current.update(revert.before);
              shown.current = revert.before;
            }
            return true;
          }
          const dropped = dropWaiting();
          if (outcome === 'refused') {
            current?.cancel();
            if (revert !== undefined && current !== undefined) {
              wentBack.current = true;
              current.update(revert.before);
              shown.current = revert.before;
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
          const handled = refused?.(error) === true;
          noticeDropped(dropped);
          return handled;
        },
        editGroup,
      )
      .then((result) => {
        endGuard(guard, result === undefined ? 'dropped' : result.changed ? 'stored' : 'unchanged');
        return result;
      });
  };
  type CommandHooksOf = NonNullable<Parameters<typeof editing.run>[2]>;
  /**
   * Prepares an edit in turn, under its guard from now on: the edits after it wait until it has
   * handed its edit over (`send`). Nothing starts while the view takes no change; a preparation
   * that a refusal before it dropped, or that hands nothing over, ends its guard.
   */
  const guardedInOrder = (prepare: (guard: Guard) => Promise<void>, skipped?: () => void): void => {
    if (reads.current.isBlocked()) {
      editing.notice(t('editing.viewFrozen'));
      skipped?.();
      return;
    }
    const held = editing.hold();
    const release = () => {
      guardHolds.current.delete(release);
      held();
    };
    guardHolds.current.add(release);
    const guard: Guard = {
      generation: generation.current,
      handedOver: false,
      ended: false,
      release,
    };
    reads.current.editStarted();
    preparing.current += 1;
    order.current = order.current
      .then(async () => {
        if (guard.generation !== generation.current) {
          endGuard(guard, 'dropped');
          skipped?.();
          return;
        }
        try {
          await prepare(guard);
        } finally {
          if (!guard.handedOver) {
            endGuard(guard, 'dropped');
            skipped?.();
          }
        }
      })
      .catch(() => undefined);
  };
  /** Runs an edit of the view in turn, under its guard; nothing when it was dropped or not started. */
  const runEdit = (
    label: string,
    operation: Operation,
    hooks?: CommandHooksOf,
    refused?: (error: unknown) => boolean,
  ): Promise<OperationResult | undefined> =>
    new Promise((resolve) => {
      guardedInOrder(
        async (guard) => {
          resolve(await send(guard, label, operation, hooks, undefined, refused));
        },
        () => {
          resolve(undefined);
        },
      );
    });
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
  /** Archi's warning before a reconnect that affects other views, with the answer. */
  const [reconnectQuestion, setReconnectQuestion] = useState<
    ((proceed: boolean) => void) | undefined
  >(undefined);
  /** A menu of the Magic Connector, at the pointer, with what its items make. */
  const [magicMenu, setMagicMenu] = useState<
    | {
        readonly at: { readonly x: number; readonly y: number };
        readonly entries: readonly MenuEntry[];
        readonly choose: (choice: MagicChoice) => void;
      }
    | undefined
  >(undefined);

  const view = content.data?.view;
  const concepts = useMemo(
    () => new Map<string, ViewConcept>(content.data?.concepts.map((each) => [each.id, each])),
    [content.data],
  );
  const views = useMemo(
    () =>
      new Map<string, SceneView>(
        content.data?.views.map((each) => [each.id, { type: each.type, name: each.name }]),
      ),
    [content.data],
  );
  const imagePaths = useMemo(
    () =>
      content.data === undefined
        ? []
        : viewImagePaths(
            content.data.view as unknown as ViewInput,
            concepts as ReadonlyMap<string, SceneConcept>,
          ),
    [content.data, concepts],
  );
  const loadedImages = useQuery({
    ...viewImagesQuery(modelId, imagePaths),
    enabled: imagePaths.length > 0,
  });
  const images = imagePaths.length === 0 ? NO_IMAGES : loadedImages.data;
  // The model's ARM settings decide the nested connections that the view hides; the scene waits
  // for them, so that a hidden connection does not show for a moment; without them, Archi's defaults.
  const arm = model.data?.arm ?? (model.isError ? DEFAULT_ARM_SETTINGS : undefined);
  const fillColours = model.data?.appearance.fillColours;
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
  const scene = useMemo(
    () =>
      content.data === undefined || images === undefined || arm === undefined
        ? undefined
        : timed('webarchi:scene', () =>
            buildScene(
              content.data.view as unknown as ViewInput,
              concepts as ReadonlyMap<string, SceneConcept>,
              textMeasure(),
              {
                images,
                views,
                labels: new Map(Object.entries(content.data.labels)),
                arm,
                // A legend with the colour scheme User shows the model's colours.
                ...(fillColours === undefined ? {} : { fillColours }),
              },
            ),
          ),
    [content.data, concepts, images, views, arm, fillColours],
  );
  const viewSelection = useMemo<Selected | undefined>(
    () =>
      view === undefined
        ? undefined
        : {
            id: viewId,
            kind: 'view',
            type: textOf(view, 'eClass'),
            label: textOf(view, 'name') || t('properties.view'),
            ...(textOf(view, 'eClass') === 'ArchimateDiagramModel'
              ? { viewpoint: textOf(view, 'viewpoint') }
              : {}),
          },
    [view, viewId, t],
  );
  // The callbacks of the engine see the latest of these through this.
  const versions = content.data?.versions;
  const latest = useRef({
    workbench,
    revealInTree,
    concepts,
    viewSelection,
    versions,
    view,
    views,
  });
  latest.current = { workbench, revealInTree, concepts, viewSelection, versions, view, views };
  /** The scene as the engine last had it from a read or an edit, to tell what a gesture changed. */
  const shown = useRef<Scene | undefined>(undefined);
  /** The scene as last read: what a gesture goes back to when its edit cannot be saved. */
  const readScene = useRef<Scene | undefined>(undefined);
  /** The versions of every scene read, by the scene (ADR-0014). */
  const versionsOfScene = useRef(new WeakMap<Scene, Readonly<Record<string, string>>>());
  /**
   * The read that the engine shows and its versions: what an edit of the view expects. A read
   * that came during a gesture waits for its end in the engine; until it is shown, the gesture's
   * edit expects the versions of the read it started from, so that a change by someone else in
   * between still conflicts.
   */
  const shownRead = useRef<Scene | undefined>(undefined);
  const shownVersions = useRef<Readonly<Record<string, string>> | undefined>(undefined);
  const versionOf = (id: string): string => shownVersions.current?.[id] ?? '';

  // The tab's title is the view's name.
  useEffect(() => {
    if (viewSelection !== undefined) {
      panel.setTitle(viewSelection.label);
    }
  }, [panel, viewSelection]);

  /**
   * The workbench's selection for the engine's: the concept of each object or connection that
   * shows one, the component itself otherwise, and the view when nothing is selected.
   */
  const applySelection = (chosenIds: Selection) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const {
      workbench: now,
      revealInTree: showInTree,
      concepts: known,
      viewSelection: own,
    } = latest.current;
    const figure = current.scene();
    for (const id of chosenIds.ids) {
      const selectedConnection = figure.connections.find((each) => each.id === id);
      if (selectedConnection !== undefined) {
        readRelationsOf(selectedConnection.sourceId);
        readRelationsOf(selectedConnection.targetId);
      }
    }
    const chosen = chosenIds.ids.flatMap((id): Selected[] => {
      const object = figure.objects.find((each) => each.id === id);
      const connection =
        object === undefined ? figure.connections.find((each) => each.id === id) : undefined;
      const pressed = object ?? connection;
      if (pressed === undefined) {
        return [];
      }
      const conceptId = object?.elementId ?? connection?.relationshipId;
      const concept = conceptId === undefined ? undefined : known.get(conceptId);
      const component = { viewId, id: pressed.id };
      return [
        concept !== undefined
          ? {
              id: concept.id,
              kind: concept.kind,
              type: concept.type,
              label: concept.label,
              component,
            }
          : {
              id: pressed.id,
              kind: 'component',
              // A legend has its own icon and hint (NoteUIProvider, HintsView).
              type: object?.drawing.legend === undefined ? pressed.eClass : 'DiagramModelLegend',
              label: pressed.text.trim() === '' ? defaultName(pressed.eClass) : pressed.text,
              component,
            },
      ];
    });
    const [first] = chosen;
    if (first === undefined) {
      if (own !== undefined) {
        selectedHere.current = keyOf([own]);
        now.select(own);
      }
      return;
    }
    selectedHere.current = keyOf(chosen);
    now.select(chosen.length === 1 ? first : chosen);
    const concept = chosen.find((each) => each.kind !== 'component');
    if (now.linked && concept !== undefined) {
      void showInTree(concept.id).catch(() => undefined);
    }
  };
  const apply = useRef(applySelection);
  apply.current = applySelection;

  // Find/Replace in this view (DiagramEditorFindReplaceProvider).
  const findOwner = `view:${useId()}`;
  const hiddenConnection = (id: string) =>
    diagram.current?.scene().connections.find((each) => each.id === id)?.hidden === true;
  useViewFind(findOwner, {
    shown: () =>
      content.data === undefined
        ? undefined
        : {
            view: content.data.view as unknown as AnyDiagramModel,
            source: findSourceOf(content.data, hiddenConnection),
          },
    // A read of its own, not one under way that began before the versions were read.
    readAgain: () => readView(modelId, viewId),
    hidden: hiddenConnection,
    selection: () => diagram.current?.selection().ids ?? [],
    select: (ids) => {
      const current = diagram.current;
      if (current === undefined) {
        return;
      }
      current.select(ids);
      if (ids[0] !== undefined) {
        current.reveal(ids[0]);
      }
      apply.current(current.selection());
    },
    modelId,
    run: (label, operation) => runEdit(label, operation),
  });

  /**
   * What Select in Model Tree selects for the view's selection (SelectElementInTreeAction): the
   * view itself when nothing is selected, as its background is then.
   */
  const inTreeOf = (ids: readonly string[]): string[] => {
    const stored = latest.current.view;
    return stored === undefined
      ? []
      : modelTreeSelection(stored as unknown as AnyDiagramModel, ids.length === 0 ? [viewId] : ids);
  };
  /** Copy As Image to Clipboard: the whole view at 100%, whatever the selection and the zoom. */
  const copyAsImage = () => {
    const shownScene = diagram.current?.scene();
    if (shownScene === undefined) {
      return;
    }
    setExportFailure(undefined);
    copyPngToClipboard(shownScene).catch((error: unknown) => {
      setExportFailure(error instanceof Error ? error.message : String(error));
    });
  };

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
   * ARM for objects nested in an element's object (CreateNestedArchimateConnectionsWithDialogCommand):
   * the relationships of the parent and the children are read, the dialog asks when it offers new
   * relationships, and the operations of the chosen relationships and of the missing connections
   * follow. Nothing when the model's settings do not offer it for this kind of nesting, or the
   * relationships cannot be read; a new element has none yet.
   */
  const armFor = async (input: {
    readonly offer: ArmOffer;
    readonly parent: ArmObject | undefined;
    readonly children: readonly ArmObject[];
    /** The children whose elements are new, which have no relationships to read. */
    readonly created?: ReadonlySet<string>;
    readonly parentChildren: readonly string[];
    readonly connections: ArmInput['connections'];
  }): Promise<Operation[]> => {
    const settings = model.data?.arm ?? DEFAULT_ARM_SETTINGS;
    const { parent } = input;
    if (
      parent === undefined ||
      input.children.length === 0 ||
      matrix === undefined ||
      !offersNewRelationship(settings, input.offer)
    ) {
      return [];
    }
    const read = [parent, ...input.children]
      .map((each) => each.concept.id)
      .filter((id) => input.created?.has(id) !== true);
    try {
      await Promise.all(read.map((id) => queries.query(relationsQuery(modelId, id))));
    } catch {
      return [];
    }
    const viewpoint = getViewpoint(textOf(latest.current.view ?? {}, 'viewpoint'));
    const plan = armPlan({
      settings,
      offer: input.offer,
      parent,
      children: input.children,
      parentChildren: input.parentChildren,
      connections: input.connections,
      graph: knownRelations(read),
      matrix,
      allowed: (type) => isAllowedConcept(viewpoint, type),
    });
    if (plan === undefined) {
      return [];
    }
    const chosen =
      plan.rows.length === 0
        ? new Map<string, NestedRelationshipOption>()
        : await new Promise<ReadonlyMap<string, NestedRelationshipOption>>((resolve) => {
            armOpen.current = resolve;
            setArmQuestion({ plan, answer: resolve });
          });
    return armOperations(plan, chosen, createArchiId);
  };

  /**
   * ARM for the objects that a move nested in elements' objects (ArchimateContainerLayoutPolicy),
   * a dialog for each parent.
   */
  const armOfMoves = async (
    changed: Scene,
    moves: readonly {
      readonly target: { readonly id: string };
      readonly container: { readonly kind: string; readonly id: string };
    }[],
  ): Promise<Operation[]> => {
    const operations: Operation[] = [];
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
        ...(await armFor({
          offer: 'movedElement',
          parent: armObjectOf(changed.objects.find((object) => object.id === parentId)),
          children,
          parentChildren: changed.objects
            .filter((object) => object.parentId === parentId)
            .map((object) => object.id),
          connections: changed.connections,
        })),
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
  const applyEdit = (changed: Scene, before: Scene) => {
    shown.current = changed;
    const previous = new Map(before.objects.map((object) => [object.id, object]));
    const storedOf = (id: string): { width?: unknown; height?: unknown } => {
      const found = componentIn(latest.current.view ?? {}, id);
      const bounds = found?.bounds;
      return typeof bounds === 'object' && bounds !== null ? bounds : {};
    };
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
      // A default size (-1) stays one while only the place changed, as Archi keeps it.
      const stored = storedOf(object.id);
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
      if (current !== undefined && newest !== undefined && newest !== shownRead.current) {
        current.update(newest);
      }
      return;
    }
    guardedInOrder(async (guard) => {
      // ARM for what the move nested in an element's object, in the same edit. A preparation that
      // fails makes no edit: the gesture goes back to where it started, and the failure shows.
      let all: Operation[];
      try {
        all = [...operations, ...(await armOfMoves(changed, moves))];
      } catch (error: unknown) {
        editing.report(label, error);
        if (shown.current === changed) {
          diagram.current?.update(before);
          shown.current = before;
        }
        return;
      }
      const operation: Operation =
        all.length === 1
          ? single
          : {
              type: 'compound',
              operations: all as Extract<Operation, { type: 'compound' }>['operations'],
            };
      // A refusal takes the gesture back to the scene it started from (`send`).
      void send(guard, label, operation, undefined, { before });
    });
  };
  const edit = useRef(applyEdit);
  edit.current = applyEdit;

  /**
   * A creation gesture of the palette's tool: a note, a group, or the object of a new element in
   * the container under the press, at the default size for a click or the drawn size for a drag
   * (Archi: CreateDiagramObjectCommand, CreateDiagramArchimateObjectCommand); a new element is a
   * compound of createElement in the top-level folder of its class and addComponents. The new
   * object is selected once the view is read again; the tool returns to selection unless it is
   * kept on. Quick Add creates with the tool of its entry (`used`).
   */
  const createAt = (creation: Creation, used: PaletteTool = tool) => {
    const current = diagram.current;
    if (current === undefined || (used.kind !== 'object' && used.kind !== 'element')) {
      return;
    }
    const figure = current.scene();
    const container = figure.objects.find((object) => object.id === creation.containerId);
    const elementType = used.kind === 'element' ? used.elementType : undefined;
    const eClass = used.kind === 'object' ? used.eClass : 'DiagramModelArchimateObject';
    const legend = used.kind === 'object' && used.legend === true;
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
    if (used.kind === 'object') {
      // ArchimateDiagramModelFactory names a group, and a legend "Legend" with the default
      // options; the formats of the providers and the model's defaults follow (newComponent).
      const kind: ComponentKind = legend
        ? { eClass: used.eClass, legend: true }
        : { eClass: used.eClass };
      const object =
        used.eClass === 'DiagramModelGroup'
          ? { eClass: used.eClass, id, name: defaultName(used.eClass), bounds }
          : legend
            ? {
                eClass: used.eClass,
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
            : { eClass: used.eClass, id, bounds };
      operation = {
        type: 'addComponents',
        components: [{ ...place, object: newComponent(object, kind, appearance) }],
      };
    } else {
      const folderType = defaultFolderType(used.elementType);
      const folder = tree.data?.items.find(
        (item) => item.kind === 'folder' && item.folderType === folderType,
      );
      if (folder === undefined) {
        return;
      }
      const elementId = createArchiId();
      operation = {
        type: 'compound',
        operations: [
          {
            type: 'createElement',
            folder: folder.id,
            elementType: used.elementType,
            id: elementId,
            ...(used.profile === undefined ? {} : { profile: used.profile.id }),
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
                  { eClass: 'DiagramModelArchimateObject', conceptType: used.elementType },
                  appearance,
                ),
              },
            ],
          },
        ],
      };
    }
    if (used === tool && !keepTool) {
      setTool(SELECT_TOOL);
    }
    guardedInOrder(async (guard) => {
      // ARM for a new element in an element's object (CreateDiagramArchimateObjectCommand), in
      // the same edit.
      const created = operation.type === 'compound' ? operation.operations[0] : undefined;
      const nested =
        created?.type === 'createElement' && created.id !== undefined && container !== undefined
          ? await armFor({
              offer: 'newElement',
              parent: armObjectOf(container),
              children: [
                {
                  objectId: id,
                  concept: { id: created.id, type: created.elementType as ConceptType },
                  name: DEFAULT_NAMES[created.elementType as ConceptType],
                },
              ],
              created: new Set([created.id]),
              parentChildren: [
                ...figure.objects
                  .filter((object) => object.parentId === container.id)
                  .map((object) => object.id),
                id,
              ],
              connections: figure.connections,
            })
          : [];
      const all: Operation =
        nested.length === 0 || operation.type !== 'compound'
          ? operation
          : {
              ...operation,
              operations: [...operation.operations, ...nested] as typeof operation.operations,
            };
      pendingSelect.current = [id];
      // Archi edits the name of a new object at once (EDIT_NAME_ON_NEW_OBJECT), not of a junction
      // nor of a legend, whose edit part has no direct edit (LegendEditPart).
      pendingEdit.current = elementType !== 'Junction' && !legend;
      void send(guard, t('editing.labels.createDiagramObject'), all, {
        redone: () => {
          pendingSelect.current = [id];
        },
      });
    });
  };
  const create = useRef(createAt);
  create.current = createAt;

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
  /** Reads the relationships of a component's concept for the rules, when they are not read yet. */
  const readRelationsOf = (componentId: string) => {
    const current = diagram.current;
    const concept = current === undefined ? undefined : conceptIn(current.scene(), componentId);
    if (concept !== undefined) {
      queries.query(relationsQuery(modelId, concept.id)).catch(() => undefined);
    }
  };
  /**
   * Where the connection tool in hand may start and end (ArchimateDiagramConnectionPolicy): the
   * Magic Connector starts at a concept, takes a concept as its target unless one of the two is a
   * relationship of the other, and ends anywhere else too.
   */
  const rulesOfTool = (): ConnectRules => {
    const current = diagram.current;
    if (
      (tool.kind !== 'connection' && tool.kind !== 'magic') ||
      matrix === undefined ||
      current === undefined
    ) {
      return { canStart: () => false, canConnect: () => false };
    }
    const scene = () => current.scene();
    let ends: (string | undefined)[] = [];
    const rules = connectRulesFor(
      tool.kind === 'magic' ? undefined : tool.connectionType,
      scene,
      () => knownRelations(ends),
      matrix,
    );
    return {
      endsAnywhere: tool.kind === 'magic',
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
          (tool.kind !== 'magic' ||
            (source !== undefined &&
              target !== undefined &&
              isMagicConnectorTarget(knownRelations(ends), source, target)))
        );
      },
    };
  };
  const connectRules = useRef(rulesOfTool);
  connectRules.current = rulesOfTool;

  /**
   * Writes a connection between two components (CreateDiagramConnectionCommand,
   * CreateDiagramArchimateConnectionWithDialogCommand): a plain one, or a relationship's, after
   * Archi's question when one of the type exists already between the concepts; a connection from
   * an object to itself gets three bendpoints. The new connection is selected once the view is
   * read again.
   */
  const writeConnection = async (
    connectionType: ConnectionType,
    profile: string | undefined,
    drawn: { readonly sourceId: string; readonly targetId: string },
  ) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const scene = current.scene();
    const id = createArchiId();
    const stored = storedBoundsOf(drawn.sourceId);
    const loop =
      drawn.sourceId === drawn.targetId
        ? {
            width: typeof stored.width === 'number' ? stored.width : -1,
            height: typeof stored.height === 'number' ? stored.height : -1,
          }
        : undefined;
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
      let existing: readonly { readonly id: string; readonly label: string }[];
      try {
        const relations = await queries.query(relationsQuery(modelId, source.id));
        const labels = new Map(
          relations.items.map((item) => [item.relationship.id, item.relationship]),
        );
        existing = existingRelationshipsOfType(
          graphOf([relations.items]),
          source,
          target,
          connectionType,
        ).map((each) => {
          const found = labels.get(each.id);
          const name = found?.name ?? '';
          return {
            id: each.id,
            label:
              (name === '' ? defaultName(each.type) : name) +
              (found?.specialization === undefined ? '' : ` (${found.specialization.name})`),
          };
        });
      } catch (error: unknown) {
        editing.report(label, error);
        return;
      }
      const chosen =
        existing.length === 0
          ? undefined
          : await new Promise<string | undefined>((resolve) => {
              setChosenRelationship(existing[0]?.id);
              setExistingChoice({
                type: defaultName(connectionType),
                relationshipType: connectionType,
                source: latest.current.concepts.get(source.id)?.label ?? source.id,
                target: latest.current.concepts.get(target.id)?.label ?? target.id,
                relationships: existing,
                choose: resolve,
              });
            });
      relationship =
        chosen === undefined
          ? {
              create: true,
              id: createArchiId(),
              ...(profile === undefined ? {} : { profile }),
            }
          : { create: false, id: chosen };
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
    pendingSelect.current = [id];
    void runEdit(label, operation, {
      redone: () => {
        pendingSelect.current = [id];
      },
    });
  };

  /**
   * What the Magic Connector does where it ended (MagicConnectionCreationTool
   * `handleCreateConnection`): on a concept it takes, the menu of the valid types forward and in
   * reverse; elsewhere the menus of a new element, relationships first or, with Ctrl, elements
   * first. A choice writes the connection, or the element with its relationship and connection,
   * whose name is then edited in place.
   */
  const magicAt = async (drawn: ConnectionDrawn) => {
    const current = diagram.current;
    if (current === undefined || matrix === undefined) {
      return;
    }
    const scene = current.scene();
    const source = conceptIn(scene, drawn.sourceId);
    if (source === undefined) {
      return;
    }
    const target = drawn.targetId === undefined ? undefined : conceptIn(scene, drawn.targetId);
    const label = t('editing.labels.createDiagramObject');
    let relations: Awaited<ReturnType<typeof readRelations>>;
    try {
      relations = await readRelations([source.id, target?.id]);
    } catch (error: unknown) {
      editing.report(label, error);
      return;
    }
    const graph = graphOf(relations);
    const viewpoint = getViewpoint(latest.current.viewSelection?.viewpoint);
    const allowed = (type: ConceptType) => isAllowedConcept(viewpoint, type);
    const labels: MagicLabels = {
      phrase: (type, reverse) => t(`views.magic.${reverse ? 'reverse' : 'forward'}.${type}`),
      layer: (layer) => t(`views.magic.layers.${layer}`),
    };
    const entries =
      drawn.targetId !== undefined && target !== undefined
        ? targetMenuEntries(
            magicConnectorTargetMenu(graph, source, target, allowed, matrix),
            labels,
          )
        : drawn.toggle
          ? elementsFirstEntries(
              magicConnectorElementsFirst(graph, source, allowed, matrix),
              labels,
            )
          : relationshipsFirstEntries(
              magicConnectorRelationshipsFirst(graph, source, allowed, matrix),
              labels,
            );
    if (entries.length === 0) {
      return;
    }
    const choice = await new Promise<MagicChoice | undefined>((resolve) => {
      setMagicMenu({ at: drawn.client, entries, choose: resolve });
      magicClosed.current = () => {
        resolve(undefined);
      };
    });
    if (choice === undefined) {
      return;
    }
    if (choice.kind === 'relationship' && drawn.targetId !== undefined) {
      // A reverse type goes from the target to the source (swapSourceAndTargetConcepts).
      await writeConnection(
        choice.type,
        undefined,
        choice.reverse
          ? { sourceId: drawn.targetId, targetId: drawn.sourceId }
          : { sourceId: drawn.sourceId, targetId: drawn.targetId },
      );
      return;
    }
    if (choice.kind !== 'element') {
      return;
    }
    const folderType = defaultFolderType(choice.elementType);
    const folder = tree.data?.items.find(
      (item) => item.kind === 'folder' && item.folderType === folderType,
    );
    if (folder === undefined) {
      return;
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
        sourceId: drawn.sourceId,
        containerId: magicContainerAt(scene, drawn.at),
        viewId,
        at: drawn.at,
        size: defaultSize(
          'DiagramModelArchimateObject',
          choice.elementType,
          newFigure(choice.elementType),
        ),
        folder: folder.id,
        elementType: choice.elementType,
        relationshipType: choice.relationshipType,
        ids,
      },
      appearance,
    );
    if (operation === undefined) {
      return;
    }
    // Archi selects the new element and edits its name (EDIT_NAME_ON_NEW_OBJECT).
    pendingSelect.current = [ids.object];
    pendingEdit.current = choice.elementType !== 'Junction';
    void runEdit(label, operation, {
      redone: () => {
        pendingSelect.current = [ids.object];
      },
    });
  };
  /** Called when the Magic Connector's menu closes without a choice. */
  const magicClosed = useRef<() => void>(() => undefined);

  /** Reads the relationships of concepts, those already read at once. */
  const readRelations = (conceptIds: readonly (string | undefined)[]) =>
    Promise.all(
      [...new Set(conceptIds)].flatMap((conceptId) =>
        conceptId === undefined
          ? []
          : [queries.query(relationsQuery(modelId, conceptId)).then((answer) => answer.items)],
      ),
    );

  /**
   * A connection drawn with the tool in hand; the tool returns to selection unless it is kept on.
   */
  const connectAt = async (drawn: ConnectionDrawn | undefined) => {
    const used = tool;
    if (!keepTool) {
      setTool(SELECT_TOOL);
    }
    if (drawn === undefined) {
      return;
    }
    if (used.kind === 'magic') {
      await magicAt(drawn);
    } else if (used.kind === 'connection' && drawn.targetId !== undefined) {
      await writeConnection(used.connectionType, used.profile?.id, {
        sourceId: drawn.sourceId,
        targetId: drawn.targetId,
      });
    }
  };
  const connect = useRef(connectAt);
  connect.current = connectAt;

  /** The stored bounds of a component, to keep a default size (-1) when only its place changes. */
  const storedBoundsOf = (id: string): { width?: unknown; height?: unknown } => {
    const found = componentIn(latest.current.view ?? {}, id);
    const bounds = found?.bounds;
    return typeof bounds === 'object' && bounds !== null ? bounds : {};
  };

  /**
   * Delete from View (Archi: GEF's DeleteAction with PartComponentEditPolicy and
   * DiagramCommandFactory): the selected objects and connections leave the view, with what is
   * nested in or attached to them (the app-api takes those along), as one delete with the
   * versions of the view as read; no question is asked. The inverse is a restore.
   */
  const deleteFromView = () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const targets = current.selection().ids.map((id) => ({
      target: { kind: 'component' as const, id },
      expected: versionOf(id),
    }));
    if (targets.length === 0) {
      return;
    }
    void runEdit(t('editing.labels.deleteFromView'), { type: 'delete', targets });
  };

  /** The elements that the selected objects show, for Generate View For... (GenerateViewAction). */
  const generateElements = (): GenerateElement[] => {
    const current = diagram.current;
    if (current === undefined) {
      return [];
    }
    const figure = current.scene();
    return current.selection().ids.flatMap((id) => {
      const elementId = figure.objects.find((object) => object.id === id)?.elementId;
      const concept = elementId === undefined ? undefined : concepts.get(elementId);
      return concept === undefined
        ? []
        : [
            {
              id: concept.id,
              type: concept.type,
              label: concept.name === '' ? defaultName(concept.type) : concept.name,
            },
          ];
    });
  };

  /** Selects new objects of an edit at once when the view shows them, or else once it does. */
  const selectWhenShown = (ids: readonly string[]) => {
    pendingSelect.current = ids;
    const taken = shown.current;
    // Only the selection: the read shown, and its versions, stay what they are; the scene of a
    // gesture under way has no versions.
    if (taken !== undefined) {
      createdShown.current(taken);
    }
  };

  /**
   * Copy (CopyAction): the app-api reads the snapshot of the selection, which the clipboard keeps.
   * It answers true when the copy is held.
   */
  const copySelection = async (): Promise<boolean> => {
    const ids = diagram.current?.selection().ids ?? [];
    if (!canCopySelection(latest.current.view, ids)) {
      return false;
    }
    // The copy forgets the point pressed at once: a press after it, while the snapshot is read,
    // is where the next paste goes.
    lastPress.current = undefined;
    // A move by the keys that still rests is made now, and the snapshot is read once the edits
    // under way are done, so that the copy holds them: an edit waiting for its question is handed
    // over (`order`), and the command stack has run what it was handed.
    diagram.current?.flush();
    const before = order.current.then(() => editing.settled());
    try {
      await holdCopyOf(before.then(() => readSnapshot(modelId, viewId, ids)));
      setClipboardFailure(undefined);
      return true;
    } catch (error: unknown) {
      setClipboardFailure(error instanceof Error ? error.message : String(error));
      return false;
    }
  };

  /**
   * Cut (CutAction): a copy, and then the selected objects leave the view with what is nested in
   * or attached to them, as one "Cut" in the history.
   */
  const cutSelection = async () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const ids = cutTargets(current.selection().ids, (id) =>
      figure.objects.some((object) => object.id === id),
    );
    if (!(await copySelection())) {
      return;
    }
    void runEdit(t('editing.labels.cut'), {
      type: 'delete',
      targets: ids.map((id) => ({
        target: { kind: 'component' as const, id },
        expected: versionOf(id),
      })),
    });
  };

  /**
   * Paste and Paste Special (PasteAction, PasteSpecialAction): the copy held, at the point pressed
   * or another 10 on, as one "Paste"; the pasted objects are selected.
   */
  const pasteHeld = async (special?: 'reference' | 'duplicate') => {
    const pressed = lastPress.current;
    lastPress.current = undefined;
    await whenCopied();
    const copy = heldCopy();
    if (copy === undefined || !canPasteInto(copy, latest.current.view, modelId)) {
      return;
    }
    const { operation, offset } = pasteOf(copy, viewId, pressed, special);
    setPasteOffset(offset);
    let pasted: readonly string[] = [];
    void runEdit(t('editing.labels.paste'), operation, {
      redone: () => {
        selectWhenShown(pasted);
      },
    }).then((result) => {
      pasted = result?.pasted ?? [];
      selectWhenShown(pasted);
    });
  };

  /**
   * Delete from View (keep children) (Archi: DeleteContainerAction): the children of every
   * selected container move to its container, at the same place on the canvas, and then the
   * container leaves the view; as one compound of reparentComponents and delete.
   */
  const deleteKeepChildren = () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const chosen = new Set(current.selection().ids);
    const containers = figure.objects.filter(
      (object) =>
        chosen.has(object.id) && figure.objects.some((each) => each.parentId === object.id),
    );
    if (containers.length === 0) {
      return;
    }
    // The nearest container above that the delete does not take: Archi's action handles the
    // containers one after the other, so the children of a container in a deleted container end
    // up where that container's children go.
    const deleted = new Set(containers.map((container) => container.id));
    const keptAbove = (container: SceneObject): SceneObject | undefined => {
      let parent = figure.objects.find((each) => each.id === container.parentId);
      while (parent !== undefined && deleted.has(parent.id)) {
        const above = parent.parentId;
        parent = figure.objects.find((each) => each.id === above);
      }
      return parent;
    };
    const moves = containers.flatMap((container) => {
      const parent = keptAbove(container);
      const origin = { x: parent?.bounds.x ?? 0, y: parent?.bounds.y ?? 0 };
      return (
        figure.objects
          // A child that is a deleted container itself stays where it is: its own children move,
          // and a move would change the version that its delete expects.
          .filter((child) => child.parentId === container.id && !deleted.has(child.id))
          .map((child) => {
            const stored = storedBoundsOf(child.id);
            return {
              target: { kind: 'component' as const, id: child.id },
              expected: versionOf(child.id),
              container:
                parent === undefined
                  ? { kind: 'view' as const, id: viewId }
                  : { kind: 'component' as const, id: parent.id },
              bounds: {
                x: child.bounds.x - origin.x,
                y: child.bounds.y - origin.y,
                width: stored.width === -1 ? -1 : child.bounds.width,
                height: stored.height === -1 ? -1 : child.bounds.height,
              },
            };
          })
      );
    });
    void runEdit(t('editing.labels.deleteKeepChildren'), {
      type: 'compound',
      operations: [
        { type: 'reparentComponents', moves },
        {
          type: 'delete',
          targets: containers.map((container) => ({
            target: { kind: 'component' as const, id: container.id },
            expected: versionOf(container.id),
          })),
        },
      ],
    });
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
  const canReconnect = useRef(reconnectAllowed);
  canReconnect.current = reconnectAllowed;

  /**
   * A reconnect (ReconnectDiagramConnectionCommand, "Change Source Connection" and "Change Target
   * Connection"): its dry run names the other views whose connections it moves or deletes, and
   * then Archi's warning asks first; the edit expects the connection's version as read.
   */
  const reconnectAt = async (moved: {
    readonly connectionId: string;
    readonly end: 'source' | 'target';
    readonly componentId: string;
  }) => {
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
    try {
      const dryRun = await applyOperation(modelId, operation, { dryRun: true });
      if ((dryRun.affectedViews ?? []).length > 0) {
        const proceed = await new Promise<boolean>((resolve) => {
          setReconnectQuestion(() => resolve);
        });
        if (!proceed) {
          return;
        }
      }
    } catch (error: unknown) {
      editing.report(label, error);
      return;
    }
    void runEdit(label, operation);
  };
  const reconnectEnd = useRef(reconnectAt);
  reconnectEnd.current = reconnectAt;

  /**
   * The relationships of the selected connections that may be turned round
   * (InvertConnectionAction: valid from the target to the source, with what the rules know), each
   * with its ends as the view shows them.
   */
  const invertibleRelationships = (): {
    readonly id: string;
    readonly source: string;
    readonly target: string;
  }[] => {
    const current = diagram.current;
    if (current === undefined || matrix === undefined) {
      return [];
    }
    const scene = current.scene();
    const shown = new Map<string, { id: string; source: string; target: string }>();
    for (const id of current.selection().ids) {
      const connection = scene.connections.find((each) => each.id === id);
      const relationship = connection?.relationshipId;
      const type = connection?.relationshipClass as RelationshipType | undefined;
      const source = connection === undefined ? undefined : conceptIn(scene, connection.sourceId);
      const target = connection === undefined ? undefined : conceptIn(scene, connection.targetId);
      if (
        relationship !== undefined &&
        type !== undefined &&
        source !== undefined &&
        target !== undefined &&
        isValidRelationship(knownRelations([source.id, target.id]), target, source, type, matrix)
      ) {
        shown.set(relationship, { id: relationship, source: source.id, target: target.id });
      }
    }
    return [...shown.values()];
  };

  /**
   * Connection Router ▸ Manual or Manhattan (ConnectionRouterAction, ConnectionRouterTypeCommand,
   * "Connection Router"): the router of the view, expecting its version as read. Nothing happens
   * for the router it has; the shortest path router that Archi no longer offers counts as Manual
   * in the menu, and Manual replaces it.
   */
  const setConnectionRouter = (connectionRouterType: 0 | 2) => {
    const stored = latest.current.view?.connectionRouterType;
    if ((typeof stored === 'number' ? stored : 0) === connectionRouterType) {
      return;
    }
    void runEdit(t('editing.labels.setConnectionRouter'), {
      type: 'setConnectionRouter',
      target: { kind: 'view', id: viewId },
      connectionRouterType,
      expected: versionOf(viewId),
    });
  };

  /**
   * Invert Connection Direction (InvertConnectionCommand). The relationships are read when it runs,
   * and turned round only while their ends are those that the view shows: the direction that the
   * user turns round is the one shown (ADR-0014). The edit expects the versions of that read, so a
   * change after it meets the conflict at the app-api. A relationship that someone turned round or
   * reconnected since the view was read is a conflict at once: nothing is done, and the model is
   * read again.
   */
  const invertConnections = async () => {
    const relationships = invertibleRelationships();
    if (relationships.length === 0) {
      return;
    }
    const label = t('editing.labels.invertConnection');
    try {
      const read = await Promise.all(
        relationships.map(({ id }) =>
          uncancelled(() => queries.query({ ...conceptQuery(modelId, id), staleTime: 0 })),
        ),
      );
      const changed = relationships.filter((shown, index) => {
        const stored = read[index];
        return stored?.source?.id !== shown.source || stored.target?.id !== shown.target;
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
      void runEdit(label, {
        type: 'invertRelationships',
        targets: relationships.map(({ id }, index) => ({
          target: { kind: 'concept' as const, id },
          expected: read[index]?.version ?? '',
        })),
      });
    } catch (error: unknown) {
      editing.report(label, error);
    }
  };

  /**
   * Delete Bendpoints (Archi: DeleteBendpointsAction): every selected connection with bendpoints
   * loses them, as one setBendpoints with the versions of the view as read.
   */
  const deleteBendpoints = () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const changes = current.selection().ids.flatMap((id) => {
      const connection = figure.connections.find((each) => each.id === id);
      return connection === undefined || connection.bendpoints.length === 0
        ? []
        : [{ target: { kind: 'component' as const, id }, expected: versionOf(id), bendpoints: [] }];
    });
    if (changes.length > 0) {
      void runEdit(t('editing.labels.deleteBendpoints'), { type: 'setBendpoints', changes });
    }
  };

  /**
   * Delete from Model (Archi: DeleteFromModelAction): the concepts that the selection shows leave
   * the model, with their relationships and every component that shows them in any view; with the
   * question and the impact of the dry run, as the model tree asks them.
   */
  const deleteFromModel = () => {
    const concepts = selection.flatMap((each) =>
      each.kind === 'element' || each.kind === 'relationship'
        ? [
            {
              id: each.id,
              kind: each.kind,
              type: each.type,
              text: each.label,
              label: each.label,
              name: each.label,
            },
          ]
        : [],
    );
    if (concepts.length === 0) {
      return;
    }
    startDeleteFromModel(concepts, () => undefined, t('editing.labels.deleteFromModel'));
  };

  /**
   * New bounds of objects, as one setBounds with the versions of the view as read, relative to
   * their containers; a default size (-1) stays one while the size does not change.
   */
  const setBoundsOf = (
    label: string,
    changes: readonly { readonly object: SceneObject; readonly bounds: Bounds }[],
  ) => {
    const current = diagram.current;
    if (current === undefined || changes.length === 0) {
      return;
    }
    const figure = current.scene();
    void runEdit(label, {
      type: 'setBounds',
      changes: changes.map(({ object, bounds }) => {
        const parent = figure.objects.find((each) => each.id === object.parentId);
        const stored = storedBoundsOf(object.id);
        const sameSize =
          bounds.width === object.bounds.width && bounds.height === object.bounds.height;
        return {
          target: { kind: 'component' as const, id: object.id },
          expected: versionOf(object.id),
          bounds: {
            x: bounds.x - (parent?.bounds.x ?? 0),
            y: bounds.y - (parent?.bounds.y ?? 0),
            width: sameSize && stored.width === -1 ? -1 : bounds.width,
            height: sameSize && stored.height === -1 ? -1 : bounds.height,
          },
        };
      }),
    });
  };

  /** The selected objects, in the order of the selection, and the primary one. */
  const selectedObjects = () => {
    const current = diagram.current;
    if (current === undefined) {
      return { objects: [], primary: undefined };
    }
    const figure = current.scene();
    const chosen = current.selection();
    const objects = chosen.ids.flatMap((id) => {
      const object = figure.objects.find((each) => each.id === id);
      return object === undefined ? [] : [object];
    });
    return { objects, primary: objects.find((object) => object.id === chosen.primary) };
  };

  /**
   * Order ▸ (Archi: ObjectPositionAction): the selected objects move among the children of their
   * containers as Archi's list moves them, one after the other; every child of a changed container
   * gets its new place, as one reorderComponents.
   */
  const reorder = (kind: 'bringToFront' | 'bringForward' | 'sendToBack' | 'sendBackward') => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const changed = reordered(current.scene(), current.selection().ids, kind);
    if (changed.length === 0) {
      return;
    }
    void runEdit(t(`views.menu.${kind}`), {
      type: 'reorderComponents',
      changes: changed.map(({ id, position }) => ({
        target: { kind: 'component' as const, id },
        expected: versionOf(id),
        position,
      })),
    });
  };

  /** Position ▸ Align (GEF's AlignmentAction): the others line up with the primary selection. */
  const align = (alignment: Alignment) => {
    const { objects, primary } = selectedObjects();
    if (primary === undefined || objects.length < 2) {
      return;
    }
    setBoundsOf(t(`views.menu.${alignment}`), alignedBounds(objects, primary, alignment));
  };

  /** Position ▸ Match (GEF's MatchWidthAction, MatchHeightAction, MatchSizeAction). */
  const match = (what: Match) => {
    const { objects, primary } = selectedObjects();
    if (primary === undefined || objects.length < 2) {
      return;
    }
    setBoundsOf(t(`views.menu.${what}`), matchedBounds(objects, primary, what));
  };

  /**
   * The sizes that Reset Image Aspect Ratio gives the selected objects (ResetAspectRatioAction):
   * an image object, or an object that its image fills, keeps its larger side and takes the
   * image's ratio for the other, when they differ by more than 0.01.
   */
  const aspectRatioChanges = () =>
    selectedObjects().objects.flatMap((object) => {
      const image = object.drawing.image;
      if (image === undefined || (object.eClass !== 'DiagramModelImage' && image.position !== 9)) {
        return [];
      }
      const size = aspectRatioSize(object.bounds, image);
      return size === undefined ? [] : [{ object, bounds: { ...object.bounds, ...size } }];
    });

  /**
   * Default Size (Archi: DefaultEditPartSizeAction): the default size of each object's figure
   * (`getDefaultSize`): a legend's fits its entries, an image's is the image's.
   */
  const applyDefaultSize = () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const scene = current.scene();
    const { objects } = selectedObjects();
    const changes = objects.flatMap((object) => {
      const size = objectDefaultSize(scene, object);
      return size.width === object.bounds.width && size.height === object.bounds.height
        ? []
        : [{ object, bounds: { ...object.bounds, ...size } }];
    });
    setBoundsOf(t('views.menu.defaultSize'), changes);
  };

  /**
   * Direct editing (Archi: the edit parts' performRequest with REQ_DIRECT_EDIT, and the Rename
   * action): the label of an object or connection in an editor over it; Enter commits a name,
   * Ctrl+Enter the content of a note (Enter is a new line there), Escape cancels, and the editor
   * commits when it loses the focus. A name is one line; the edit is one rename or setContent.
   */
  const startLabelEdit = (id: string) => {
    const current = diagram.current;
    if (current === undefined || !workbench.canEdit) {
      return;
    }
    if (reads.current.isBlocked()) {
      editing.notice(t('editing.viewFrozen'));
      return;
    }
    const { concepts: known, view: stored } = latest.current;
    const edit = labelEditOf(current.scene(), id, {
      conceptName: (conceptId) => known.get(conceptId)?.name ?? '',
      componentText: (componentId, field) =>
        textOf(componentIn(stored ?? {}, componentId) ?? {}, field),
      textAlignment: (componentId) => {
        const value = componentIn(stored ?? {}, componentId)?.textAlignment;
        return typeof value === 'number' ? value : undefined;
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
    if (edit === undefined) {
      return;
    }
    current.cancel();
    // The version that the text was read at goes with the edit (ADR-0014): a change by someone
    // else before the commit conflicts, instead of being overwritten with the stale text. A
    // component's version comes with the view. A concept is read now, and its version is taken
    // only while its name is the one that the view shows: a name that someone changed since the
    // view was read is a conflict at the commit, as for Invert Connection Direction. A failed read
    // shows when the edit is committed.
    const { target } = edit;
    const expected: Promise<string> =
      target.kind === 'component'
        ? Promise.resolve(versionOf(target.id))
        : uncancelled(() =>
            queries.query({ ...conceptQuery(modelId, target.id), staleTime: 0 }),
          ).then((read) => {
            if (read.name !== edit.text) {
              throw new OperationFailure(409, {
                code: 'ConflictingChange',
                message: `${target.id} no longer has the name that the view shows`,
              });
            }
            return read.version;
          });
    expected.catch(() => undefined);
    editingLabel.current = true;
    setLabelEdit({ ...edit, value: edit.text, expected });
  };
  const commitLabelEdit = () => {
    const edit = labelEdit;
    editingLabel.current = false;
    setLabelEdit(undefined);
    host.current?.focus({ preventScroll: true });
    if (edit === undefined || edit.value === edit.text) {
      return;
    }
    const label = t(
      edit.field === 'content' ? 'editing.labels.setContent' : 'editing.labels.rename',
    );
    edit.expected.then(
      (version) => {
        void runEdit(label, labelEditOperation(edit, edit.value, version));
      },
      (error: unknown) => {
        editing.report(label, error);
        // A conflict found before the edit was sent: the model is read again, as after one that
        // the app-api answers.
        if (error instanceof OperationFailure && error.status === 409) {
          invalidateModel(queries, modelId);
        }
      },
    );
  };
  const cancelLabelEdit = () => {
    editingLabel.current = false;
    setLabelEdit(undefined);
    host.current?.focus({ preventScroll: true });
  };
  const editLabel = useRef(startLabelEdit);
  editLabel.current = startLabelEdit;

  /**
   * A double click (REQ_OPEN) elsewhere than on the label: a reference opens the view it refers to
   * (DiagramModelReferenceEditPart), anything else shows the Properties.
   */
  const open = (target: DiagramTarget) => {
    const current = diagram.current;
    const object = current?.scene().objects.find((each) => each.id === target.id);
    if (object?.eClass === 'DiagramModelReference') {
      const referenced = textOf(
        componentIn(latest.current.view ?? {}, target.id) ?? {},
        'referencedModel',
      );
      const view = latest.current.views.get(referenced);
      if (referenced !== '') {
        workbench.openView({ id: referenced, label: view?.name ?? referenced });
      }
      return;
    }
    workbench.showPanel('properties');
  };
  const openTarget = useRef(open);
  openTarget.current = open;

  /** Whether a drag over the canvas is the tree's, of this model (checked again at the drop). */
  const acceptsDrag = (event: DragEvent) => event.dataTransfer.types.includes(TREE_DRAG_FORMAT);

  /**
   * A drop of objects of the model tree (Archi: ArchimateDNDEditPolicy, "Add Elements"): their
   * objects, references, and connections in the container under the pointer, as one
   * addComponents, after the relationships of the dropped elements and the ends of the dropped
   * relationships are read; with Ctrl held, a copy, which adds no connections to the elements.
   */
  const dropAt = async (event: DragEvent) => {
    const current = diagram.current;
    const dragged = draggedObjects(event.dataTransfer);
    if (current === undefined || dragged?.modelId !== modelId) {
      return;
    }
    const client = { x: event.clientX, y: event.clientY };
    const copy = event.ctrlKey || event.dataTransfer.dropEffect === 'copy';
    const at = current.pointAt(client);
    const containerId = current.containerAt(client);
    const known = (item: {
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
    }): KnownRelationship[] =>
      item.source === undefined || item.target === undefined
        ? []
        : [{ id: item.id, type: item.type, source: item.source, target: item.target }];
    const relationships = new Map<string, readonly KnownRelationship[]>();
    const label = t('editing.labels.addElements');
    try {
      await Promise.all(
        dragged.items.map(async (item) => {
          if (item.kind === 'element') {
            const response = await queries.query(relationsQuery(modelId, item.id));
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
            relationships.set(item.id, known(await queries.query(conceptQuery(modelId, item.id))));
          }
        }),
      );
    } catch (error: unknown) {
      editing.report(label, error);
      return;
    }
    const plan = dropPlan({
      dragged,
      viewId,
      scene: current.scene(),
      containerId,
      at,
      relationships,
      copy,
      defaults: appearance,
    });
    if (plan === undefined) {
      return;
    }
    // ARM for the elements dropped into an element's object (ArchimateDNDEditPolicy), in the same
    // edit: the dropped objects and the connections that the drop adds count.
    const parent = armObjectOf(current.scene().objects.find((object) => object.id === containerId));
    const added =
      plan.operation.type === 'addComponents' && containerId !== undefined
        ? plan.operation.components
        : [];
    const droppedObjects = added.flatMap(({ object }) =>
      object.eClass === 'DiagramModelArchimateObject' &&
      typeof object.id === 'string' &&
      typeof object.archimateElement === 'string'
        ? [{ objectId: object.id, elementId: object.archimateElement }]
        : [],
    );
    const nestedOf = async (): Promise<Operation[]> => {
      if (parent === undefined || droppedObjects.length === 0) {
        return [];
      }
      try {
        const children = await Promise.all(
          droppedObjects.map(async ({ objectId, elementId }): Promise<ArmObject> => {
            const concept = await queries.query(conceptQuery(modelId, elementId));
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
        return await armFor({
          offer: 'modelTreeElement',
          parent,
          children,
          parentChildren: [
            ...current
              .scene()
              .objects.filter((object) => object.parentId === parent.objectId)
              .map((object) => object.id),
            ...droppedObjects.map((each) => each.objectId),
          ],
          connections: [...current.scene().connections, ...droppedConnections],
        });
      } catch {
        // As armFor does: elements that cannot be read skip ARM, and the drop is made.
        return [];
      }
    };
    guardedInOrder(async (guard) => {
      const nested = await nestedOf();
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
      pendingSelect.current = plan.objectIds;
      void send(guard, label, operation, {
        redone: () => {
          pendingSelect.current = plan.objectIds;
        },
      });
    });
  };

  /**
   * A read that the engine takes into use: its versions are what the edits expect from now on, and
   * new objects are selected once the read that holds them is shown (Archi selects them and edits
   * the name of a created one). The engine itself takes out of the selection what the read lacks.
   */
  const onSceneShown = (taken: Scene) => {
    shown.current = taken;
    // The scene a refused gesture started from is an edited scene, not a read: the versions stay
    // those of the last read, moved on by the client's own edits (ADR-0014).
    const versions = versionsOfScene.current.get(taken);
    if (versions !== undefined) {
      shownRead.current = taken;
      shownVersions.current = versions;
    }
    selectCreated(taken);
  };
  /** Selects the new objects that wait for a scene that holds them, and edits a new one's name. */
  const selectCreated = (taken: Scene) => {
    const current = diagram.current;
    const created = pendingSelect.current.filter(
      (id) =>
        taken.objects.some((object) => object.id === id) ||
        taken.connections.some((connection) => connection.id === id),
    );
    if (current === undefined || created.length === 0) {
      return;
    }
    pendingSelect.current = [];
    current.select(created);
    apply.current(current.selection());
    if (pendingEdit.current && created[0] !== undefined) {
      pendingEdit.current = false;
      editLabel.current(created[0]);
    }
  };
  const sceneShown = useRef(onSceneShown);
  sceneShown.current = onSceneShown;
  /** The hold on the reads after the edits while a gesture is under way (phase C). */
  const gestureHold = useRef<(() => void) | undefined>(undefined);
  const onGesture = (underWay: boolean) => {
    gestureHold.current?.();
    gestureHold.current = underWay ? editing.hold() : undefined;
  };
  const gesture = useRef(onGesture);
  gesture.current = onGesture;
  useEffect(
    () => () => {
      gestureHold.current?.();
      gestureHold.current = undefined;
      // A preparation still waiting for the user, such as ARM's question, holds no read any more.
      for (const release of [...guardHolds.current]) {
        release();
      }
    },
    [],
  );
  const createdShown = useRef(selectCreated);
  createdShown.current = selectCreated;

  // The engine, mounted once the scene is there and kept while the view is read again.
  useEffect(() => {
    const element = host.current;
    if (scene === undefined || element === null) {
      return;
    }
    if (content.data !== undefined) {
      // The view's own version too, which Connection Router ▸ expects.
      versionsOfScene.current.set(scene, {
        ...content.data.versions,
        [viewId]: content.data.version,
      });
    }
    const current = diagram.current;
    // The read is shown only when no edit of the view is under way and it began after the last
    // answer (ADR-0008, performance plan phase B); a read that came too early is dropped, as a
    // newer one follows, and is no read to go back to either. The first read has no start to
    // compare. A read whose answer equals the one before gives the same scene, which is shown
    // again all the same: the engine may hold an edit's scene that the model never got.
    const wasBlocked = reads.current.isBlocked();
    if (
      reads.current.readArrived(viewReadStartOf(modelId, viewId, content.dataUpdatedAt)) === 'drop'
    ) {
      // Dropped with no edit under way: no read follows by itself, so one is asked for.
      if (reads.current.needsRead()) {
        void readAgain(queries, { queryKey: queryKeys.view(modelId, viewId) });
      }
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
    diagram.current = timed('webarchi:draw', () =>
      mountDiagram(element, scene, {
        grid,
        // Two fingers zoom and move the view; a finger is otherwise the mouse's left button
        // (touch-shell-plan §2.9).
        touch: { pinch: true },
        // The rules of the tool in hand, read at each use.
        connectRules: {
          canStart: (id) => connectRules.current().canStart(id),
          canConnect: (sourceId, targetId) => connectRules.current().canConnect(sourceId, targetId),
          get endsAnywhere() {
            return connectRules.current().endsAnywhere === true;
          },
        },
        canReconnect: (connectionId, end, componentId) =>
          canReconnect.current(connectionId, end, componentId),
        onReconnect: (moved) => {
          void reconnectEnd.current(moved);
        },
        onConnect: (drawn) => {
          void connect.current(drawn);
        },
        onSelectionChange: (chosen) => {
          apply.current(chosen);
        },
        onChange: (changed, before) => {
          edit.current(changed, before);
        },
        onSceneShown: (taken) => {
          sceneShown.current(taken);
        },
        onGesture: (underWay) => {
          gesture.current(underWay);
        },
        onEdit: (target) => {
          editLabel.current(target.id);
        },
        onOpen: (target) => {
          openTarget.current(target);
        },
        onCreate: (creation) => {
          create.current(creation);
        },
        onViewport: (viewport) => {
          if (editingLabel.current) {
            setViewportTick((tick) => tick + 1);
          }
          setScale(viewport.k);
          if (latest.current.workbench.diagrams.active()?.viewId === viewId) {
            latest.current.workbench.diagrams.changed();
          }
        },
      }),
    );
    diagram.current.setMode(modeOf(tool));
    shown.current = scene;
    shownRead.current = scene;
    shownVersions.current = versionsOfScene.current.get(scene);
    // The scene and the time of its read decide; the rest is read through `latest`, `apply`, and
    // `edit`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, content.dataUpdatedAt]);
  useEffect(
    () => () => {
      diagram.current?.destroy();
      diagram.current = undefined;
    },
    [],
  );
  // After an edit whose outcome is not known, the view waits for a fresh read: one that fails is
  // asked for again; a view that the edit itself deleted ends the recovery (performance plan,
  // phase B).
  const contentError = content.isError ? content.error : undefined;
  const refetchContent = content.refetch;
  /** The reads asked for again since the last one shown, for the growing wait between them. */
  const retries = useRef(0);
  useEffect(() => {
    if (contentError === undefined) {
      return undefined;
    }
    const status = contentError instanceof AppApiError ? contentError.status : undefined;
    const decision = reads.current.readFailed(status);
    if (decision === 'gone') {
      editing.notice(t('editing.viewGone'));
      latest.current.workbench.closeViews([viewId]);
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
    // The editing context and the texts are stable for the view's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentError, refetchContent, viewId]);
  useEffect(() => {
    diagram.current?.setMode(modeOf(tool));
  }, [tool]);

  /**
   * The Format Painter (FormatPainterTool): with the tool in hand, a click on an object or a
   * connection takes its format when the painter is empty, and paints it on the component
   * otherwise, as one "Format Painter" with the formats that core's `paintedFormats` gives; a
   * junction and an image object take part in neither. A double click on the background clears
   * the painter. The clicks do not reach the engine, so they select nothing.
   */
  const paintAt = useRef<(client: Point) => void>(() => undefined);
  paintAt.current = (client) => {
    const target = diagram.current?.targetAt(client);
    const component =
      target === undefined ? undefined : componentIn(latest.current.view ?? {}, target.id);
    if (target === undefined || component === undefined) {
      return;
    }
    const conceptId =
      textOf(component, 'archimateElement') || textOf(component, 'archimateRelationship');
    const kind = componentKindOf(
      component,
      conceptId === '' ? undefined : latest.current.concepts.get(conceptId)?.type,
    );
    if (!isPaintable(kind)) {
      return;
    }
    const source = painterSource();
    if (source === undefined) {
      setPainterSource(painterSourceOf(modelId, component, kind));
      return;
    }
    const formats = paintedFormats(
      source,
      { component, kind },
      {
        defaultFillColour: (each) => defaultFillColour(colourClassOf(each)),
        copyImage: source.modelId === modelId,
      },
    );
    if (Object.keys(formats).length > 0) {
      void runEdit(t('editing.labels.formatPainter'), {
        type: 'setFormat',
        target: { kind: 'component', id: target.id },
        formats: formats as Extract<Operation, { type: 'setFormat' }>['formats'],
        expected: versionOf(target.id),
      });
    }
  };
  useEffect(() => {
    const element = host.current;
    if (element === null || tool.kind !== 'formatPainter') {
      return undefined;
    }
    let pressed = false;
    const swallow = (event: Event) => {
      event.stopImmediatePropagation();
      event.stopPropagation();
    };
    const down = (event: PointerEvent) => {
      if (event.button === 0) {
        swallow(event);
        pressed = true;
        element.focus({ preventScroll: true });
      }
    };
    const up = (event: PointerEvent) => {
      if (event.button === 0 && pressed) {
        swallow(event);
        pressed = false;
        paintAt.current({ x: event.clientX, y: event.clientY });
      }
    };
    const twice = (event: MouseEvent) => {
      if (event.button === 0) {
        swallow(event);
        if (diagram.current?.targetAt({ x: event.clientX, y: event.clientY }) === undefined) {
          setPainterSource(undefined);
        }
      }
    };
    element.addEventListener('pointerdown', down, true);
    element.addEventListener('pointerup', up, true);
    element.addEventListener('dblclick', twice, true);
    return () => {
      element.removeEventListener('pointerdown', down, true);
      element.removeEventListener('pointerup', up, true);
      element.removeEventListener('dblclick', twice, true);
    };
  }, [tool]);
  // The cursor of the Format Painter, in the colour of what it holds (FormatPainterInfo).
  const painter = usePainterSource();
  const [painterCursorStyle, setPainterCursorStyle] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (tool.kind !== 'formatPainter') {
      setPainterCursorStyle(undefined);
      return undefined;
    }
    let live = true;
    void painterCursor(painter?.colour).then((cursor) => {
      if (live) {
        setPainterCursorStyle(cursor);
      }
    });
    return () => {
      live = false;
    };
  }, [tool, painter]);
  useEffect(() => {
    diagram.current?.setGrid(grid);
    storeGrid(grid);
  }, [grid]);

  // The concept or component that the view was opened for: each request selects and shows it,
  // once, when the engine has a scene; a later read does not select it again (performance plan,
  // B3).
  const selectedRequest = useRef<number | undefined>(undefined);
  useEffect(() => {
    const current = diagram.current;
    if (
      current === undefined ||
      select === undefined ||
      scene === undefined ||
      selectedRequest.current === request
    ) {
      return;
    }
    selectedRequest.current = request;
    const figures = figuresOf(current.scene(), select);
    current.select(figures);
    if (figures[0] !== undefined) {
      current.reveal(figures[0]);
    }
  }, [scene, select, request]);

  // The active view: when this tab becomes active, the workbench follows it.
  useEffect(() => {
    if (view === undefined || scene === undefined) {
      return;
    }
    const controller: ActiveDiagram = {
      viewId,
      scene: () => diagram.current?.scene() ?? scene,
      viewport: () => diagram.current?.viewport() ?? { x: 0, y: 0, k: 1 },
      size: () => diagram.current?.size() ?? { width: 0, height: 0 },
      panTo: (centre) => {
        diagram.current?.panTo(centre);
      },
    };
    const activate = () => {
      const { workbench: now, revealInTree: showInTree } = latest.current;
      now.setActiveView({
        id: viewId,
        viewpoint:
          textOf(view, 'eClass') === 'ArchimateDiagramModel'
            ? textOf(view, 'viewpoint')
            : undefined,
      });
      now.diagrams.setActive(controller);
      if (now.linked) {
        void showInTree(viewId).catch(() => undefined);
      }
    };
    /** This view is no longer the active one, when it was. */
    const deactivate = () => {
      const { workbench: now } = latest.current;
      if (now.diagrams.active()?.viewId === viewId) {
        now.diagrams.setActive(undefined);
      }
      now.setActiveView((active) => (active?.id === viewId ? undefined : active));
    };
    if (panel.isActive) {
      activate();
    }
    const listeners = [
      panel.onDidActiveChange((event) => {
        if (event.isActive) {
          activate();
        }
      }),
      // Another tab in front of it, such as the welcome tab, takes it out of sight.
      panel.onDidVisibilityChange((event) => {
        if (!event.isVisible) {
          deactivate();
        }
      }),
    ];
    return () => {
      for (const listener of listeners) {
        listener.dispose();
      }
      deactivate();
    };
    // The view decides; the rest is read through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, scene, panel]);

  // A selection elsewhere selects the figures of its concepts here, when the tree is linked
  // (TreeSelectionSynchroniser selects the figures of every selected concept).
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || !linked || selected === undefined) {
      return;
    }
    if (selectedHere.current === keyOf(selection)) {
      return;
    }
    selectedHere.current = undefined;
    const concepts = selection.filter(
      (each) => each.kind === 'element' || each.kind === 'relationship',
    );
    if (concepts.length > 0) {
      const figures = concepts.flatMap((each) => figuresOf(current.scene(), each.id));
      current.select(figures);
      if (figures[0] !== undefined) {
        current.reveal(figures[0]);
      }
    }
  }, [selection, selected, linked]);

  const zoomStep = (direction: 1 | -1) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const k = current.viewport().k;
    const next =
      direction > 0
        ? ZOOM_LEVELS.find((level) => level > k + 1e-6)
        : [...ZOOM_LEVELS].reverse().find((level) => level < k - 1e-6);
    if (next !== undefined) {
      current.zoomTo(next);
    }
  };

  /** Opens the menu for the engine's selection at a point of the window. */
  const openMenu = (at: { x: number; y: number }) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const chosen = current.selection();
    setMenuState({
      selected: chosen.ids.flatMap((id): ViewMenuState['selected'][number][] => {
        const object = figure.objects.find((each) => each.id === id);
        if (object !== undefined) {
          const siblings = figure.objects.filter((each) => each.parentId === object.parentId);
          return [
            {
              id,
              kind: 'object' as const,
              concept: object.elementId !== undefined,
              container: figure.objects.some((each) => each.parentId === id),
              first: siblings[0]?.id === id,
              last: siblings.at(-1)?.id === id,
            },
          ];
        }
        const connection = figure.connections.find((each) => each.id === id);
        return connection === undefined
          ? []
          : [
              {
                id,
                kind: 'connection' as const,
                concept: connection.relationshipId !== undefined,
                container: false,
                bendpoints: connection.bendpoints.length > 0,
              },
            ];
      }),
      undo: editing.state.undo,
      redo: editing.state.redo,
      grid,
      copy: canCopySelection(latest.current.view, chosen.ids),
      copyImage: canCopyImage(),
      inTree: inTreeOf(chosen.ids).length > 0,
      generate: generateElements().some((element) => isElementType(element.type)),
      paste: canPasteInto(held, latest.current.view, modelId),
      invertible: invertibleRelationships().length > 0,
      router: diagram.current?.scene().router === 'manhattan' ? 'manhattan' : 'manual',
      aspectRatio: aspectRatioChanges().length > 0,
    });
    setMenuAt(at);
  };
  /** The menu by the keyboard: at the primary selection, or at the top left of the view. */
  const openMenuAtSelection = () => {
    const current = diagram.current;
    const element = host.current;
    if (current === undefined || element === null) {
      return;
    }
    const box = element.getBoundingClientRect();
    const primary = current.selection().primary;
    const object = current.scene().objects.find((each) => each.id === primary);
    if (object === undefined) {
      openMenu({ x: box.left + 24, y: box.top + 24 });
      return;
    }
    const point = toScreen(current.viewport(), {
      x: object.bounds.x + object.bounds.width / 2,
      y: object.bounds.y + object.bounds.height / 2,
    });
    openMenu({ x: box.left + point.x, y: box.top + point.y });
  };
  const act = (id: ViewActionId) => {
    // A reader takes the reads only (ADR-0016): the rule that filters the menu, asked again here
    // for an action a key reaches.
    if (!workbench.canEdit && !isReadAction(id)) {
      editing.notice(t('workbench.readOnly'));
      return;
    }
    const current = diagram.current;
    switch (id) {
      case 'undo':
        void editing.undo();
        break;
      case 'redo':
        void editing.redo();
        break;
      case 'generateView':
        generate.start(generateElements());
        break;
      case 'cut':
        void cutSelection();
        break;
      case 'copy':
        void copySelection();
        break;
      case 'copyAsImage':
        copyAsImage();
        break;
      case 'paste':
        void pasteHeld();
        break;
      case 'pasteSpecial':
        void whenCopied().then(() => {
          if (canPasteInto(heldCopy(), latest.current.view, modelId)) {
            setPasteSpecial(lastPasteSpecial());
          }
        });
        break;
      case 'delete':
        deleteFromView();
        break;
      case 'deleteKeepChildren':
        deleteKeepChildren();
        break;
      case 'deleteFromModel':
        deleteFromModel();
        break;
      case 'deleteBendpoints':
        deleteBendpoints();
        break;
      case 'invertConnection':
        void invertConnections();
        break;
      case 'routerManual':
        setConnectionRouter(0);
        break;
      case 'routerManhattan':
        setConnectionRouter(2);
        break;
      case 'bringToFront':
      case 'bringForward':
      case 'sendToBack':
      case 'sendBackward':
        reorder(id);
        break;
      case 'alignLeft':
      case 'alignCenter':
      case 'alignRight':
      case 'alignTop':
      case 'alignMiddle':
      case 'alignBottom':
        align(id);
        break;
      case 'matchWidth':
      case 'matchHeight':
      case 'matchSize':
        match(id);
        break;
      case 'defaultSize':
        applyDefaultSize();
        break;
      case 'resetAspectRatio':
        setBoundsOf(t('views.menu.resetAspectRatio'), aspectRatioChanges());
        break;
      case 'rename': {
        // Once the menu has closed and given the focus back, so that the editor keeps it.
        const primary = current?.selection().primary;
        if (primary !== undefined) {
          setTimeout(() => {
            editLabel.current(primary);
          }, 0);
        }
        break;
      }
      case 'selectInTree': {
        const targets = inTreeOf(current?.selection().ids ?? []);
        if (targets.length > 0) {
          void revealInTree(targets).catch(() => undefined);
        }
        break;
      }
      case 'selectSameType': {
        const stored = latest.current.view;
        if (current === undefined || stored === undefined) {
          break;
        }
        const same = sameTypeSelection(
          stored as unknown as AnyDiagramModel,
          current.selection().ids,
          (id) => latest.current.concepts.get(id)?.type,
          hiddenConnection,
        );
        if (same.length > 0) {
          current.select(same, current.selection().primary);
          apply.current(current.selection());
        }
        break;
      }
      case 'snapToGrid':
        setGrid((current) => ({ ...current, snap: !current.snap }));
        break;
      case 'gridVisible':
        setGrid((current) => ({ ...current, visible: !current.visible }));
        break;
      case 'snapToGuides':
        setGrid((current) => ({ ...current, guides: !current.guides }));
        break;
      case 'findReplace':
        openFindReplace(findOwner);
        break;
      case 'properties':
        workbench.showPanel('properties');
        break;
      default:
        // The edits of the later worksets of iteration 11 are disabled in the menu.
        break;
    }
    current?.cancel();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    const key = event.key.toLowerCase();
    // A reader changes nothing: the keys that edit do nothing for them (ADR-0016).
    const edits =
      (command && !event.shiftKey && (key === 'x' || key === 'd' || key === 'g')) ||
      (command && key === 'v') ||
      (command && key === '/') ||
      event.key === 'F2' ||
      event.key === 'Delete' ||
      (event.key.startsWith('Arrow') && !event.altKey && !event.ctrlKey) ||
      (key === 'a' && event.shiftKey && !command);
    if (!workbench.canEdit && edits) {
      event.preventDefault();
      editing.notice(t('workbench.readOnly'));
      return;
    }
    if (command && key === 'a') {
      event.preventDefault();
      apply.current(current.selectAll());
    } else if (command && key === 'c' && event.shiftKey) {
      event.preventDefault();
      current.cancel();
      if (canCopyImage()) {
        copyAsImage();
      }
    } else if (command && (key === 'c' || key === 'x') && !event.shiftKey) {
      event.preventDefault();
      current.cancel();
      void (key === 'c' ? copySelection() : cutSelection());
    } else if (command && key === 'g' && !event.shiftKey) {
      event.preventDefault();
      current.cancel();
      act('generateView');
    } else if (
      key === 'a' &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      tool.kind !== 'magic' &&
      tool.kind !== 'connection'
    ) {
      // Quick Add (NewElementHandler), in an ArchiMate view with the pointer over it.
      const at = pointer.current;
      if (
        at === undefined ||
        textOf(latest.current.view ?? {}, 'eClass') !== 'ArchimateDiagramModel'
      ) {
        return;
      }
      event.preventDefault();
      current.cancel();
      const point = current.pointAt(at);
      setQuickAdd({
        at,
        containerId: current.containerAt(at),
        point: { x: Math.round(point.x), y: Math.round(point.y) },
      });
    } else if (command && key === 'f' && !event.shiftKey) {
      event.preventDefault();
      current.cancel();
      act('findReplace');
    } else if (command && key === 'v') {
      event.preventDefault();
      current.cancel();
      act(event.shiftKey ? 'pasteSpecial' : 'paste');
    } else if (event.key.startsWith('Arrow') && !event.altKey && !event.ctrlKey) {
      // The arrow keys move the selection by a pixel, or a grid step with Shift; the moves are
      // one change once the keys rest.
      const step = event.shiftKey ? grid.size : 1;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      if (dx !== 0 || dy !== 0) {
        event.preventDefault();
        current.nudge(dx, dy);
      }
    } else if (event.key === 'F2') {
      event.preventDefault();
      const primary = current.selection().primary;
      if (primary !== undefined) {
        startLabelEdit(primary);
      }
    } else if ((event.ctrlKey || event.metaKey) && event.key === '/') {
      event.preventDefault();
      applyDefaultSize();
    } else if (event.key === 'Delete' && !event.ctrlKey && !event.altKey) {
      // Delete removes the selection from the view; Shift+Delete deletes it from the model.
      event.preventDefault();
      current.cancel();
      if (event.shiftKey) {
        deleteFromModel();
      } else {
        deleteFromView();
      }
    } else if (event.key === 'Escape') {
      current.cancel();
      if (tool.kind !== 'select' && tool.kind !== 'marquee') {
        setTool(SELECT_TOOL);
        setKeepTool(false);
      }
    } else if (event.altKey && event.key === 'Enter') {
      event.preventDefault();
      workbench.showPanel('properties');
    } else if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      event.preventDefault();
      openMenuAtSelection();
    }
  };

  return (
    <div className={styles.editor}>
      <div className={styles.toolbar} role="toolbar" aria-label={t('views.toolbar')}>
        <button
          type="button"
          className={styles.tool}
          title={t('views.zoomOut')}
          aria-label={t('views.zoomOut')}
          onClick={() => {
            zoomStep(-1);
          }}
        >
          −
        </button>
        <button
          type="button"
          className={styles.zoom}
          title={t('views.actualSize')}
          aria-label={t('views.actualSize')}
          onClick={() => {
            diagram.current?.zoomTo(1);
          }}
        >
          {`${String(Math.round(scale * 100))}%`}
        </button>
        <button
          type="button"
          className={styles.tool}
          title={t('views.zoomIn')}
          aria-label={t('views.zoomIn')}
          onClick={() => {
            zoomStep(1);
          }}
        >
          +
        </button>
        <button
          type="button"
          className={styles.fit}
          onClick={() => {
            diagram.current?.fit();
          }}
        >
          {t('views.fit')}
        </button>
        <ExportMenu
          scene={() => diagram.current?.scene()}
          viewName={viewSelection?.label ?? viewId}
          onFailure={setExportFailure}
        />
      </div>
      {exportFailure === undefined ? null : (
        <p role="alert" className={styles.message}>
          {t('views.exportFailed', { message: exportFailure })}
        </p>
      )}
      {clipboardFailure === undefined ? null : (
        <p role="alert" className={styles.message}>
          {t('views.copyFailed', { message: clipboardFailure })}
        </p>
      )}
      {content.isError ? (
        <p role="alert" className={styles.message}>
          {t('views.failed', { message: content.error.message })}
        </p>
      ) : content.isPending ? (
        <p role="status" className={styles.message}>
          {t('views.loading')}
        </p>
      ) : null}
      <div className={styles.body}>
        <div
          ref={host}
          className={styles.canvas}
          style={painterCursorStyle === undefined ? undefined : { cursor: painterCursorStyle }}
          role="img"
          aria-label={viewSelection?.label ?? t('views.loading')}
          data-view={viewId}
          tabIndex={0}
          onPointerDown={(event) => {
            host.current?.focus({ preventScroll: true });
            lastPress.current = diagram.current?.pointAt({ x: event.clientX, y: event.clientY });
          }}
          onPointerMove={(event) => {
            pointer.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerLeave={() => {
            pointer.current = undefined;
          }}
          onKeyDown={onKeyDown}
          onDragOver={(event) => {
            if (acceptsDrag(event)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = event.ctrlKey ? 'copy' : 'move';
            }
          }}
          onDrop={(event) => {
            if (acceptsDrag(event)) {
              event.preventDefault();
              void dropAt(event);
            }
          }}
          onContextMenu={(event) => {
            const current = diagram.current;
            if (current === undefined) {
              return;
            }
            event.preventDefault();
            // A right click outside the selection selects what it is on, alone; on the background,
            // nothing (GEF's selection tool).
            const target = current.targetAt({ x: event.clientX, y: event.clientY });
            const chosen = current.selection();
            if (target === undefined ? chosen.ids.length > 0 : !chosen.ids.includes(target.id)) {
              current.select(target === undefined ? [] : [target.id]);
              apply.current(current.selection());
            }
            openMenu({ x: event.clientX, y: event.clientY });
          }}
        />
        {labelEdit === undefined || diagram.current === undefined ? null : (
          <LabelEditor
            edit={labelEdit}
            viewport={diagram.current.viewport()}
            onChange={(value) => {
              setLabelEdit((current) =>
                current === undefined
                  ? undefined
                  : { ...current, value: current.multiLine ? value : nameText(value) },
              );
            }}
            onCommit={commitLabelEdit}
            onCancel={cancelLabelEdit}
          />
        )}
        {/* A reader gets no palette (ADR-0016). */}
        {workbench.canEdit ? (
          <Palette
            viewpoint={viewSelection?.viewpoint}
            profiles={profiles}
            active={tool}
            onChoose={(chosen, keep) => {
              setTool(chosen);
              setKeepTool(keep);
              host.current?.focus({ preventScroll: true });
            }}
          />
        ) : null}
      </div>
      {deleteDialog}
      {generate.dialog}
      {quickAdd === undefined ? null : (
        <QuickAdd
          at={quickAdd.at}
          viewpoint={textOf(latest.current.view ?? {}, 'viewpoint') || undefined}
          onChoose={(entry) => {
            setQuickAdd(undefined);
            host.current?.focus({ preventScroll: true });
            create.current(
              {
                containerId: quickAdd.containerId,
                bounds: { ...quickAdd.point, width: 0, height: 0 },
              },
              quickAddTool(entry),
            );
          }}
          onClose={() => {
            setQuickAdd(undefined);
            host.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {pasteSpecial === undefined ? null : (
        <ConfirmDialog
          title={t('views.pasteSpecial.title')}
          question={t('views.pasteSpecial.question')}
          confirmLabel={t('views.pasteSpecial.paste')}
          cancelLabel={t('views.pasteSpecial.cancel')}
          onConfirm={() => {
            rememberPasteSpecial(pasteSpecial);
            setPasteSpecial(undefined);
            void pasteHeld(pasteSpecial);
          }}
          onCancel={() => {
            setPasteSpecial(undefined);
          }}
        >
          <div
            role="radiogroup"
            aria-label={t('views.pasteSpecial.question')}
            className={styles.choices}
          >
            {(['reference', 'duplicate'] as const).map((choice) => (
              <label key={choice} className={styles.choice}>
                <input
                  type="radio"
                  name="paste-special"
                  checked={pasteSpecial === choice}
                  onChange={() => {
                    setPasteSpecial(choice);
                  }}
                />
                {t(
                  choice === 'reference'
                    ? 'views.pasteSpecial.reference'
                    : 'views.pasteSpecial.duplicate',
                )}
              </label>
            ))}
          </div>
        </ConfirmDialog>
      )}
      {magicMenu === undefined ? null : (
        <ContextMenu
          label={t('views.magic.menu')}
          entries={magicMenu.entries}
          at={magicMenu.at}
          icon={(type) => <MenuIcon icon={type} />}
          onChoose={(id) => {
            const choice = magicChoiceOf(id);
            setMagicMenu(undefined);
            if (choice === undefined) {
              magicClosed.current();
            } else {
              magicMenu.choose(choice);
            }
          }}
          onClose={() => {
            setMagicMenu(undefined);
            // The menu closes before it reports a choice: the choice wins, a close alone ends it.
            setTimeout(() => {
              magicClosed.current();
            }, 0);
          }}
        />
      )}
      {armQuestion === undefined ? null : (
        <ArmDialog
          plan={armQuestion.plan}
          onDone={(chosen) => {
            armOpen.current = undefined;
            setArmQuestion(undefined);
            armQuestion.answer(chosen);
          }}
        />
      )}
      {reconnectQuestion === undefined ? null : (
        <ConfirmDialog
          title={t('views.reconnect.title')}
          question={t('views.reconnect.question')}
          onConfirm={() => {
            setReconnectQuestion(undefined);
            reconnectQuestion(true);
          }}
          onCancel={() => {
            setReconnectQuestion(undefined);
            reconnectQuestion(false);
          }}
        />
      )}
      {existingChoice === undefined ? null : (
        <ConfirmDialog
          title={t('views.newConnection.title')}
          question={`${existingChoice.type}\n\n${t('views.newConnection.exists', {
            source: existingChoice.source,
            target: existingChoice.target,
          })}\n\n${t('views.newConnection.choose')}`}
          confirmLabel={t('views.newConnection.select')}
          cancelLabel={t('views.newConnection.new')}
          onConfirm={() => {
            setExistingChoice(undefined);
            existingChoice.choose(chosenRelationship);
          }}
          onCancel={() => {
            // Closing the dialog creates a new relationship, as Archi's New does.
            setExistingChoice(undefined);
            existingChoice.choose(undefined);
          }}
        >
          <div
            role="listbox"
            aria-label={t('views.newConnection.relationships')}
            className={styles.choices}
          >
            {existingChoice.relationships.map((each) => (
              <div
                key={each.id}
                role="option"
                tabIndex={-1}
                aria-selected={each.id === chosenRelationship}
                className={styles.choice}
                onClick={() => {
                  setChosenRelationship(each.id);
                }}
                onDoubleClick={() => {
                  setExistingChoice(undefined);
                  existingChoice.choose(each.id);
                }}
              >
                <ClassIcon type={existingChoice.relationshipType} />
                {each.label}
              </div>
            ))}
          </div>
        </ConfirmDialog>
      )}
      {menuAt === undefined || menuState === undefined ? null : (
        <ContextMenu
          label={t('views.menuLabel')}
          entries={viewMenu(menuState, t, { canEdit: workbench.canEdit })}
          at={menuAt}
          onChoose={(id) => {
            act(id as ViewActionId);
          }}
          onClose={() => {
            setMenuAt(undefined);
          }}
        />
      )}
    </div>
  );
}
