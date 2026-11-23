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
// The view's edits that both shells make (`views/viewEdits.ts`) keep their order and their guards
// against the view's reads, hand the reads to the engine, and make the moves, ARM, a new object,
// the objects of a drop, a rename, and the deletes; this editor brings the engine's mount with its
// tools, the selection, the dialogs, the menus, and the keys.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PLAIN_CONNECTION,
  createArchiId,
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
  type ConceptType,
  type ConnectionType,
  type RelationshipType,
  modelTreeSelection,
  sameTypeSelection,
  type AnyDiagramModel,
  type QuickAddEntry,
} from '@webarchi/core';
import { useViewEdits, type Rename } from '../../views/viewEdits.ts';
import { timed, useViewScene } from '../../views/viewScene.ts';
import {
  painterCursor,
  painterSource,
  painterSourceOf,
  setPainterSource,
  usePainterSource,
} from './formatPainter.ts';
import type { Operation } from '@webarchi/app-api-client';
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
  canCopySelection,
  canPasteInto,
  componentIn,
  conceptIn,
  connectRulesFor,
  cutTargets,
  draggedObjects,
  drawnConnectionOperation,
  endIn,
  graphOf,
  magicElementOperation,
  matchedBounds,
  matrixOf,
  nameText,
  pasteOf,
  reordered,
  TREE_DRAG_FORMAT,
  type Alignment,
  type LabelEdit,
  type Match,
} from '@webarchi/editing';
import {
  defaultFillColour,
  defaultSize,
  fontPixels,
  objectDefaultSize,
  parseFont,
  type Scene,
  type Bounds,
  type Point,
  type SceneObject,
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
  readSnapshot,
  readView,
  relationsQuery,
  treeQuery,
  uncancelled,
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
  const select =
    typeof values.select === 'string'
      ? values.select
      : Array.isArray(values.select)
        ? values.select.filter((each): each is string => typeof each === 'string')
        : undefined;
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
  /**
   * The concept or component to select, for the request that opened the view; or the components
   * that a switch from the touch shell hands over, which become the workbench's selection too.
   */
  select: string | readonly string[] | undefined;
  request: number;
  panel: DockviewPanelApi;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const editing = useEditing();
  const queries = useQueryClient();
  const { modelId, selected, selection, linked } = workbench;
  const { ask: askDelete, dialog: deleteDialog } = useDelete();
  const generate = useGenerateView();
  // The view and its scene, as both shells read and draw them (viewScene.ts).
  const read = useViewScene(modelId, viewId);
  const { content, model, concepts, views, scene } = read;
  // The top-level folders, for the folder of a new element, and the model's specializations.
  const tree = useQuery(treeQuery(modelId));
  const profiles: readonly MenuProfile[] = menuProfiles(modelId, model.data?.profiles);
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
  const [labelEdit, setLabelEdit] = useState<(Rename & { value: string }) | undefined>(undefined);
  /** Changes with the viewport while a label is under edit, so that its editor follows it. */
  const [, setViewportTick] = useState(0);
  const editingLabel = useRef(false);
  // The installed rules, for drawing connections.
  const metamodel = useQuery(metamodelQuery());
  const matrix = useMemo(
    () => (metamodel.data === undefined ? undefined : matrixOf(metamodel.data)),
    [metamodel.data],
  );
  // The edits of the view as both shells make them, with the engine that shows it (viewEdits.ts).
  // The engine is mounted here with the tools of this shell; its callbacks see the latest of the
  // editor through the refs below, which are set before the engine is mounted.
  const edits = useViewEdits({
    modelId,
    viewId,
    read,
    tree: tree.data,
    matrix,
    editing,
    queries,
    t,
    host,
    diagram,
    mount: (element, shownScene, viewEdits) => {
      const mounted = timed('webarchi:draw', () =>
        mountDiagram(element, shownScene, {
          grid,
          // Two fingers zoom and move the view; a finger is otherwise the mouse's left button
          // (touch-shell-plan §2.9).
          touch: { pinch: true },
          // The rules of the tool in hand, read at each use.
          connectRules: {
            canStart: (id) => connectRules.current().canStart(id),
            canConnect: (sourceId, targetId) =>
              connectRules.current().canConnect(sourceId, targetId),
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
          // A move, a resize, and bendpoints; the scene shown; a gesture under way.
          ...viewEdits,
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
      mounted.setMode(modeOf(tool));
      return mounted;
    },
    applySelection: (chosen) => {
      apply.current(chosen);
    },
    editName: (id) => {
      editLabel.current(id);
    },
    leaveGone: () => {
      editing.notice(t('editing.viewGone'));
      latest.current.workbench.closeViews([viewId]);
    },
    closeViews: workbench.closeViews,
  });
  const { runEdit, versionOf, knownRelations, appearance, newFigure } = edits;
  const { selectWhenShown, selectWhenRead } = edits;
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

  /**
   * A creation gesture of the palette's tool: a note, a group, or the object of a new element in
   * the container under the press, at the default size for a click or the drawn size for a drag,
   * as the view's edits make it (`viewEdits.ts`); the tool returns to selection unless it is kept
   * on. Quick Add creates with the tool of its entry (`used`).
   */
  const createAt = (creation: Creation, used: PaletteTool = tool) => {
    if (used.kind !== 'object' && used.kind !== 'element') {
      return;
    }
    if (edits.createAt(used, creation) && used === tool && !keepTool) {
      setTool(SELECT_TOOL);
    }
  };
  const create = useRef(createAt);
  create.current = createAt;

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
    selectWhenRead([id]);
    void runEdit(label, operation, {
      redone: () => {
        selectWhenRead([id]);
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
    selectWhenRead([ids.object], choice.elementType !== 'Junction');
    void runEdit(label, operation, {
      redone: () => {
        selectWhenRead([ids.object]);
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

  /** Delete from View of the selected objects and connections, as the view's edits make it. */
  const deleteFromView = () => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    edits.deleteFromView(current.selection().ids);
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
    // over (`settled` of the view's edits), and the command stack has run what it was handed.
    diagram.current?.flush();
    const before = edits.settled();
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
        ? [{ id: each.id, kind: each.kind }]
        : [],
    );
    if (concepts.length === 0) {
      return;
    }
    edits.deleteFromModel(concepts, askDelete);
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
    if (diagram.current === undefined || !workbench.canEdit) {
      return;
    }
    const edit = edits.startRename(id);
    if (edit === undefined) {
      return;
    }
    editingLabel.current = true;
    setLabelEdit({ ...edit, value: edit.text });
  };
  const commitLabelEdit = () => {
    const edit = labelEdit;
    editingLabel.current = false;
    setLabelEdit(undefined);
    host.current?.focus({ preventScroll: true });
    if (edit === undefined || edit.value === edit.text) {
      return;
    }
    edits.rename(edit, edit.value);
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
   * A drop of objects of the model tree (Archi: ArchimateDNDEditPolicy, "Add Elements"), in the
   * container under the pointer, as the view's edits add them; with Ctrl held, a copy, which adds
   * no connections to the elements.
   */
  const dropAt = async (event: DragEvent) => {
    const current = diagram.current;
    const dragged = draggedObjects(event.dataTransfer);
    if (current === undefined || dragged?.modelId !== modelId) {
      return;
    }
    const client = { x: event.clientX, y: event.clientY };
    const copy = event.ctrlKey || event.dataTransfer.dropEffect === 'copy';
    await edits.addFromModel(dragged, {
      at: current.pointAt(client),
      containerId: current.containerAt(client),
      copy,
    });
  };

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
    const handedOver = typeof select !== 'string';
    const figures = (handedOver ? select : [select]).flatMap((id) =>
      figuresOf(current.scene(), id),
    );
    current.select(figures);
    if (figures[0] !== undefined) {
      current.reveal(figures[0]);
    }
    if (handedOver) {
      apply.current(current.selection());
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
      {edits.armQuestion === undefined ? null : (
        <ArmDialog
          plan={edits.armQuestion}
          onDone={(chosen) => {
            edits.answerArm(chosen);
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
