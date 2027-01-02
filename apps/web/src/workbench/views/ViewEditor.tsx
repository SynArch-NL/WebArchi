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
// the objects of a drop, a rename, and the deletes; the connection edits that both shells make
// (`views/connectionEdits.ts`) give the rules of drawing, and write a drawn connection, the
// Magic Connector's choice, a reconnect, an inversion, and the deletion of bendpoints. Order,
// Align, Match, Default Size, Reset Image Aspect Ratio, and the Connection Router
// (`views/arrangeEdits.ts`), Cut, Copy, and Paste (`views/clipboardEdits.ts`), and what the Format
// Painter paints (`views/formatPainter.ts`) are both shells' too, and so are Delete from View
// (keep children) and the zoom's steps (`views/zoom.ts`). This editor brings the engine's
// mount with its tools, the selection, the dialogs, the menus, and the keys.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  defaultName,
  isElementType,
  sameTypeSelection,
  type AnyDiagramModel,
  type QuickAddEntry,
} from '@webarchi/core';
import { useConnectionEdits, type ExistingQuestion } from '../../views/connectionEdits.ts';
import { useViewEdits, whenDropped, type Rename } from '../../views/viewEdits.ts';
import { timed, useViewScene } from '../../views/viewScene.ts';
import {
  paintableComponent,
  paintOperation,
  painterCursor,
  painterSource,
  painterSourceOf,
  setPainterSource,
  usePainterSource,
} from '../../views/formatPainter.ts';
import { arrangeEdits } from '../../views/arrangeEdits.ts';
import { clipboardEdits } from '../../views/clipboardEdits.ts';
import { conceptsOf, generateElementsOf, inModelOf } from '../../views/viewSelection.ts';
import { zoomStep as zoomBy } from '../../views/zoom.ts';
import {
  mountDiagram,
  toScreen,
  type ConnectionDrawn,
  type ConnectRules,
  type DiagramTarget,
  type Creation,
  type Diagram,
  type DiagramMode,
  type GridSettings,
  type Selection,
} from '@webarchi/diagram';
import {
  canCopySelection,
  canPasteInto,
  componentIn,
  draggedObjects,
  isTreeDragOf,
  matrixOf,
  TREE_DRAG_FORMAT,
} from '@webarchi/editing';
import { type Scene, type Point } from '@webarchi/notation';
import type { DockviewPanelApi, IDockviewPanelProps } from 'dockview-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';

import { metamodelQuery, readView, treeQuery } from '../../api/queries.ts';
import { useEditingActions } from '../../editing/EditingContext.tsx';
import { focusPressed, markPressedFocus } from '../../focusMoves.ts';
import { ConfirmDialog } from '../../dialog/ConfirmDialog.tsx';
import { ClassIcon, MenuIcon } from '../../icons.tsx';
import { ContextMenu, type MenuEntry } from '../../menu/ContextMenu.tsx';
import { useRevealInTree } from '../properties/sections.tsx';
import { addressable } from '../../model/idRepair.ts';
import { useDelete } from '../../model/removeAndDuplicate.tsx';
import { useHeldCopy } from '../../views/clipboard.ts';
import { openFindReplace } from '../../model/findReplace.ts';
import { isBusy, userWentOn } from '../../model/wentOn.ts';
import { useWorkbench, type Selected } from '../WorkbenchContext.tsx';
import type { ActiveDiagram } from '../diagrams.ts';
import { titleView } from '../layout.ts';
import { menuProfiles, type MenuProfile } from '../tree/treeMenu.ts';
import { useInSight } from '../../shells/inSight.tsx';
import { ArmDialog } from '../../views/ArmDialog.tsx';
import { storedGrid, storeGrid } from '../../views/grid.ts';
import { LabelEditor } from '../../views/LabelEditor.tsx';
import { magicChoiceOf, type MagicChoice } from '../../views/magicConnector.ts';
import { ExportMenu } from './ExportMenu.tsx';
import { canCopyImage, copyPngToClipboard } from '../../views/exportView.ts';
import { useGenerateView, type GenerateElement } from '../../views/generateView.tsx';
import { Palette, SELECT_TOOL, type PaletteTool } from './Palette.tsx';
import { lastPasteSpecial, rememberPasteSpecial } from '../../views/pasteSpecial.ts';
import { QuickAdd } from './QuickAdd.tsx';
import styles from './ViewEditor.module.css';
import { findSourceOf, useViewFind } from '../../views/viewFind.ts';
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
  /** Whether the view shows, and is not behind another tab. */
  const inSight = useInSight();
  const workbench = useWorkbench();
  const editing = useEditingActions();
  const queries = useQueryClient();
  const { modelId, selected, selection, linked } = workbench;
  const { ask: askDelete, dialog: deleteDialog } = useDelete({
    modelId,
    closeViews: workbench.closeViews,
  });
  const generate = useGenerateView({ openView: workbench.openView });
  // The view and its scene, as both shells read and draw them (viewScene.ts).
  const read = useViewScene(modelId, viewId);
  const { content, started, model, concepts, views, scene } = read;
  // The top-level folders, for the folder of a new element, and the model's specializations.
  const tree = useQuery(treeQuery(modelId));
  const profiles: readonly MenuProfile[] = menuProfiles(modelId, model.data?.profiles);
  /** The copy that the clipboard holds, in this tab or another (clipboard.ts). */
  const held = useHeldCopy();
  /**
   * The point last pressed in the view, in the view's coordinates, where the next paste puts the
   * top left of the copy (PasteAction's mouse listener); a copy and a paste forget it. A press with
   * the space bar held is none, as it only moves the view (#686).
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
  const [scale, setScale] = useState(1);
  const [tool, setTool] = useState<PaletteTool>(SELECT_TOOL);
  const [keepTool, setKeepTool] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const [menuState, setMenuState] = useState<ViewMenuState | undefined>(undefined);
  const [exportFailure, setExportFailure] = useState<string | undefined>(undefined);
  const [grid, setGrid] = useState<GridSettings>(storedGrid);
  /** The label under direct edit. */
  const [labelEdit, setLabelEdit] = useState<Rename | undefined>(undefined);
  /** Changes with the viewport while a label is under edit, so that its editor follows it. */
  const [, setViewportTick] = useState(0);
  // Its editor goes when the user may only read by now, as that of the touch shell does, whose view is
  // mounted anew: what was typed is dropped with the notice of `model/leaving.ts` (#663).
  if (labelEdit !== undefined && !workbench.canEdit) {
    setLabelEdit(undefined);
  }
  const editingLabel = useRef(false);
  editingLabel.current = labelEdit !== undefined;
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
          // A scroll goes on over a label's editor, which moves with the view, and not over the palette.
          area: element.parentElement ?? element,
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
          onSelectionChange: (chosen, kept) => {
            if (kept) {
              applyKept(chosen);
            } else {
              apply.current(chosen);
            }
          },
          onChosenAgain: (chosen) => {
            again.current(chosen);
          },
          // A move, a resize, and bendpoints; the scene shown; a gesture under way; and `readOnly`
          // for a reader, whose engine keeps the selection tool and changes nothing (#300).
          ...viewEdits,
          // A scene shown also shows in the outline, while this view is the active one: the view's
          // activation no longer follows its scenes (performance plan D3).
          onSceneShown: (taken) => {
            viewEdits.onSceneShown(taken);
            if (latest.current.workbench.diagrams.active()?.viewId === viewId) {
              latest.current.workbench.diagrams.changed();
            }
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
      mounted.setMode(modeOf(tool));
      return mounted;
    },
    applySelection: (chosen) => {
      apply.current(chosen, true);
    },
    selectionKnown: (chosen) => {
      applyKept(chosen);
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
  const { runEdit, versionOf } = edits;
  /**
   * Archi's question when a relationship of the type exists already between the concepts
   * (CreateDiagramArchimateConnectionWithDialogCommand): show one of them, or create another.
   */
  const [existingChoice, setExistingChoice] = useState<
    | (ExistingQuestion & { readonly choose: (relationshipId: string | undefined) => void })
    | undefined
  >(undefined);
  const [chosenRelationship, setChosenRelationship] = useState<string | undefined>(undefined);
  /** Archi's warning before a reconnect that affects other views, with the answer. */
  const [reconnectQuestion, setReconnectQuestion] = useState<{
    readonly answer: (proceed: boolean) => void;
  }>();
  /** A menu of the Magic Connector, at the pointer, with what its items make. */
  const [magicMenu, setMagicMenu] = useState<
    | {
        readonly at: { readonly x: number; readonly y: number };
        readonly entries: readonly MenuEntry[];
        readonly choose: (choice: MagicChoice) => void;
      }
    | undefined
  >(undefined);
  /**
   * Ends the Magic Connector's question with no choice: when its menu closes without one, or when
   * the editor unmounts (#424).
   */
  const magicClosed = useRef<() => void>(() => undefined);
  // What the menus leave for the next task: the rename that the view's menu starts, and the close
  // of the Magic Connector's menu. When the editor goes first, in the task in which its menu
  // closed, the rename is dropped, and the Magic Connector's question ends at once with no choice,
  // as a close ends it; so also a question whose menu is still open (#424).
  const renameTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const magicCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const nextTask = (
    timer: { current: ReturnType<typeof setTimeout> | undefined },
    run: () => void,
  ) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      run();
    }, 0);
  };
  useEffect(
    () => () => {
      clearTimeout(renameTimer.current);
      renameTimer.current = undefined;
      clearTimeout(magicCloseTimer.current);
      magicCloseTimer.current = undefined;
      magicClosed.current();
    },
    [],
  );
  // The view shows the ring of the focus for the keys only (#686).
  useEffect(() => (host.current === null ? undefined : markPressedFocus(host.current)), []);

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
    scene,
  });
  latest.current = {
    workbench,
    revealInTree,
    concepts,
    viewSelection,
    versions,
    view,
    views,
    scene,
  };
  // The connections' edits as both shells make them (connectionEdits.ts), with this editor's
  // dialogs and menu for their questions.
  const connections = useConnectionEdits({
    modelId,
    viewId,
    edits,
    diagram,
    matrix,
    tree: tree.data,
    editing,
    queries,
    t,
    state: () => ({
      concepts: latest.current.concepts,
      viewpoint: latest.current.viewSelection?.viewpoint,
    }),
    // A refusal that drops the gesture closes its question (#457).
    askExisting: (question, dropped) =>
      new Promise<string | undefined>((resolve) => {
        setChosenRelationship(question.relationships[0]?.id);
        setExistingChoice({ ...question, choose: resolve });
        whenDropped(dropped, () => {
          setExistingChoice((open) => (open?.choose === resolve ? undefined : open));
          resolve(undefined);
        });
      }),
    askChoice: (entries, client, dropped) =>
      new Promise<MagicChoice | undefined>((resolve) => {
        setMagicMenu({ at: client, entries, choose: resolve });
        magicClosed.current = () => {
          resolve(undefined);
        };
        whenDropped(dropped, () => {
          setMagicMenu((open) => (open?.choose === resolve ? undefined : open));
          resolve(undefined);
        });
      }),
    askReconnect: (dropped) =>
      new Promise<boolean>((resolve) => {
        setReconnectQuestion({ answer: resolve });
        whenDropped(dropped, () => {
          setReconnectQuestion((open) => (open?.answer === resolve ? undefined : open));
          resolve(false);
        });
      }),
  });

  // The tab's title is the view's name; it says too that the view asks something behind another tab
  // (#573), in words, as the title is what a screen reader names the tab by. That is of the moment: the
  // kept layout has the name alone.
  const { asksUnseen } = edits;
  useEffect(() => {
    if (viewSelection !== undefined) {
      const name = viewSelection.label;
      titleView(panel, name, asksUnseen ? t('views.asksTitle', { name }) : name);
    }
  }, [panel, viewSelection, asksUnseen, t]);

  /**
   * The workbench's selection for the engine's: the concept of each object or connection that
   * shows one, the component itself otherwise, and the view when nothing is selected. `kept` when the
   * user did not make it: components left it, their concepts are known by now, or a new one shows.
   * Answers the first concept of it.
   */
  const tellSelection = (chosenIds: Selection, kept = false): Selected | undefined => {
    const current = diagram.current;
    if (current === undefined) {
      return undefined;
    }
    const { workbench: now, concepts: known, viewSelection: own } = latest.current;
    const figure = current.scene();
    for (const id of chosenIds.ids) {
      const selectedConnection = figure.connections.find((each) => each.id === id);
      if (selectedConnection !== undefined) {
        connections.readRelationsOf(selectedConnection.sourceId);
        connections.readRelationsOf(selectedConnection.targetId);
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
        now.select(own, kept, viewId);
      }
      return undefined;
    }
    now.select(chosen.length === 1 ? first : chosen, kept, viewId);
    return chosen.find((each) => each.kind !== 'component');
  };
  const tell = useRef(tellSelection);
  tell.current = tellSelection;
  /** The same, which the linked tree follows. */
  const applySelection = (chosenIds: Selection, kept = false) => {
    const concept = tellSelection(chosenIds, kept);
    const { workbench: now, revealInTree: showInTree } = latest.current;
    if (now.linked && concept !== undefined) {
      void showInTree(concept.id, true).catch(() => undefined);
    }
  };
  const apply = useRef(applySelection);
  apply.current = applySelection;
  /**
   * Whether the workbench shows something else than what is selected in this view: another panel may have
   * selected since. The view itself shows as well when the model tree has it.
   */
  const isElsewhere = (chosenIds: Selection) => {
    const { ofView: shown, selection: ofWorkbench } = latest.current.workbench;
    const isView = ofWorkbench.length === 1 && ofWorkbench[0]?.id === viewId;
    return shown() !== viewId && !(chosenIds.ids.length === 0 && isView);
  };
  const elsewhere = useRef(isElsewhere);
  elsewhere.current = isElsewhere;
  /**
   * The user pressed on what is selected here already. The workbench takes it again, as the active editor
   * of Archi has the selection of its workbench (#623).
   */
  const chosenAgain = (chosenIds: Selection) => {
    if (isElsewhere(chosenIds)) {
      applySelection(chosenIds);
    }
  };
  const again = useRef(chosenAgain);
  again.current = chosenAgain;
  /**
   * The same for a selection that changed by itself: components left it, or are known by their concepts by
   * now. Only while the workbench's is the one of this view, also when the linked tree followed it: the
   * user may have selected something in another panel since, the same concept in the model tree or a figure
   * of this view in the Validator too, and be typing there (#623).
   */
  const applyKept = (chosen: Selection) => {
    if (latest.current.workbench.ofView() === viewId) {
      apply.current(chosen, true);
    }
  };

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
    refusedForStep: () => edits.refusedForStep(),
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
    run: (label, make, refused) => runEdit(label, make, undefined, refused),
  });

  /**
   * What Select in Model Tree selects for the view's selection (SelectElementInTreeAction): the
   * view itself when nothing is selected, as its background is then.
   */
  const inTreeOf = (ids: readonly string[]): string[] =>
    inModelOf(latest.current.view, viewId, ids);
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
    // Only a creation that was asked for puts the tool away; a frozen view keeps it in hand.
    if (edits.createAt(used, creation) === 'asked' && used === tool && !keepTool) {
      setTool(SELECT_TOOL);
    }
  };
  const create = useRef(createAt);
  create.current = createAt;

  /**
   * Where the connection tool in hand may start and end (ArchimateDiagramConnectionPolicy), as the
   * connection edits give the rules of what it draws.
   */
  const rulesOfTool = (): ConnectRules =>
    connections.connectRules(
      tool.kind === 'connection' || tool.kind === 'magic' ? tool : undefined,
    );
  const connectRules = useRef(rulesOfTool);
  connectRules.current = rulesOfTool;

  /**
   * A connection drawn with the tool in hand, as the connection edits write it or carry out the
   * Magic Connector's choice; the tool returns to selection unless it is kept on.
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
      await connections.magicAt(drawn);
    } else if (used.kind === 'connection' && drawn.targetId !== undefined) {
      await connections.writeConnection(used.connectionType, used.profile?.id, {
        sourceId: drawn.sourceId,
        targetId: drawn.targetId,
      });
    }
  };
  const connect = useRef(connectAt);
  connect.current = connectAt;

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
    return generateElementsOf(current.scene(), current.selection().ids, concepts);
  };

  // Cut, Copy, and Paste as both shells make them (clipboardEdits.ts), at the point pressed last.
  const clipboard = clipboardEdits({
    modelId,
    viewId,
    edits,
    diagram,
    view: () => latest.current.view,
    pressed: lastPress,
    onCopyFailure: setClipboardFailure,
    t,
  });
  const copySelection = clipboard.copy;
  const cutSelection = clipboard.cut;
  const pasteHeld = clipboard.paste;

  // An end of a selected connection dragged to another component, as the connection edits allow
  // and make it.
  const canReconnect = useRef(connections.reconnectAllowed);
  canReconnect.current = connections.reconnectAllowed;
  const reconnectEnd = useRef(connections.reconnectAt);
  reconnectEnd.current = connections.reconnectAt;

  // Order, Align, Match, Default Size, Reset Image Aspect Ratio, and the Connection Router as both
  // shells make them (arrangeEdits.ts).
  const arrange = arrangeEdits({ viewId, edits, diagram, t });
  const setConnectionRouter = arrange.setConnectionRouter;
  const deleteKeepChildren = arrange.deleteKeepChildren;

  /**
   * Delete from Model (Archi: DeleteFromModelAction): the concepts that the view's selection shows leave
   * the model, with their relationships and every component that shows them in any view; with the
   * question and the impact of the dry run, as the model tree asks them. Not what the workbench has
   * selected, which may be another panel's (#623).
   */
  const deleteFromModel = () => {
    const current = diagram.current;
    if (current !== undefined) {
      edits.deleteFromModel(conceptsOf(current.scene(), current.selection().ids), askDelete);
    }
  };

  const reorder = arrange.reorder;
  const align = arrange.align;
  const match = arrange.match;
  const aspectRatioChanges = arrange.aspectRatioChanges;
  const applyDefaultSize = arrange.defaultSize;

  /**
   * Direct editing (Archi: the edit parts' performRequest with REQ_DIRECT_EDIT, and the Rename
   * action): the label of an object or connection in an editor over it; Enter commits a name,
   * Ctrl+Enter the content of a note (Enter is a new line there), Escape cancels, and the editor
   * commits at a press outside it and when it loses the focus. A name is one line; the edit is one
   * rename or setContent.
   */
  const startLabelEdit = (id: string) => {
    if (diagram.current === undefined || !workbench.canEdit) {
      return;
    }
    const edit = edits.startRename(id);
    if (edit !== undefined) {
      setLabelEdit(edit);
    }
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

  /** Whether a drag over the canvas is a tree's, of any model, by its format. */
  const isTreeDrag = (event: DragEvent) => event.dataTransfer.types.includes(TREE_DRAG_FORMAT);
  /**
   * Whether the view takes a drag of the tree: only of this model's tree, by the type that names
   * the drag's model, which a dragover reads as the drop does, so that a drag of another model's
   * tree is refused while it is over the view, as Archi's AbstractDiagramTransferDropTargetListener
   * refuses it in `isEnabled` (#414); and only from a user who may edit the model, by the app-api's
   * `access` answer. A reader's view takes none and reads nothing for one (#357). At the drop,
   * `dropAt` compares the model in the drag's data as well.
   */
  const acceptsDrag = (event: DragEvent) =>
    workbench.canEdit && isTreeDragOf(event.dataTransfer.types, modelId);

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

  // The engine takes the tool in the commit that shows it in the palette (#521). In an effect after
  // the commit, a press that comes first is still taken by the tool that was put away: right after
  // a connection drawn, a drag of a figure would start another connection.
  useLayoutEffect(() => {
    diagram.current?.setMode(modeOf(tool));
  }, [tool]);

  /**
   * The Format Painter (FormatPainterTool): with the tool in hand, a click on an object or a
   * connection takes its format when the painter is empty, and paints it on the component
   * otherwise, as one "Format Painter" with the formats that core's `paintedFormats` gives; a
   * junction and an image object take part in neither. A double click on the background clears
   * the painter. The clicks do not reach the engine, so they select nothing. With the space bar
   * held they do, as they then move the view and paint nothing (#686). A user who may not
   * edit paints nothing: with the painter in hand when the role becomes reader, the clicks are
   * the engine's, which selects (#300), and the painter is in hand again once the user may edit.
   */
  const paintAt = useRef<(client: Point) => void>(() => undefined);
  paintAt.current = (client) => {
    const target = diagram.current?.targetAt(client);
    const painted =
      target === undefined
        ? undefined
        : paintableComponent(
            latest.current.view ?? {},
            target.id,
            (conceptId) => latest.current.concepts.get(conceptId)?.type,
          );
    if (target === undefined || painted === undefined) {
      return;
    }
    const source = painterSource();
    if (source === undefined) {
      setPainterSource(painterSourceOf(modelId, painted.component, painted.kind));
      return;
    }
    const operation = paintOperation(
      source,
      { ...painted, id: target.id },
      modelId,
      versionOf(target.id),
    );
    if (operation !== undefined) {
      void runEdit(t('editing.labels.formatPainter'), operation);
    }
  };
  useEffect(() => {
    const element = host.current;
    if (element === null || tool.kind !== 'formatPainter' || !workbench.canEdit) {
      return undefined;
    }
    let pressed = false;
    const swallow = (event: Event) => {
      event.stopImmediatePropagation();
      event.stopPropagation();
    };
    /** Whether a press or a click is the painter's: one of the main button that moves no view. */
    const paints = (event: MouseEvent) =>
      event.button === 0 && diagram.current?.spaceHeld() !== true;
    const down = (event: PointerEvent) => {
      pressed = paints(event);
      if (pressed) {
        swallow(event);
        focusPressed(element);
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
      if (paints(event)) {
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
  }, [tool, workbench.canEdit]);
  // The cursor of the Format Painter, in the colour of what it holds (FormatPainterInfo).
  const painter = usePainterSource();
  const [painterCursorStyle, setPainterCursorStyle] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (tool.kind !== 'formatPainter' || !workbench.canEdit) {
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
  }, [tool, painter, workbench.canEdit]);
  // So does the grid: a drag right after a change snaps as the view shows it (#521).
  useLayoutEffect(() => {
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
    // A view that has the selection of the workbench tells it of every change.
    if (handedOver || latest.current.workbench.ofView() === viewId) {
      apply.current(current.selection(), true);
    }
  }, [scene, select, request, viewId]);

  // The active view: when this tab becomes active, the workbench follows it. It follows the view's
  // viewpoint, not every read of the view: a new scene neither activates the view again nor shows it
  // in the tree again (performance plan D3, #212); the controller reads the latest scene.
  const shown = view !== undefined && scene !== undefined;
  const viewpoint =
    view !== undefined && textOf(view, 'eClass') === 'ArchimateDiagramModel'
      ? textOf(view, 'viewpoint')
      : undefined;
  useEffect(() => {
    const first = latest.current.scene;
    if (!shown || first === undefined) {
      return;
    }
    const controller: ActiveDiagram = {
      viewId,
      scene: () => diagram.current?.scene() ?? latest.current.scene ?? first,
      viewport: () => diagram.current?.viewport() ?? { x: 0, y: 0, k: 1 },
      size: () => diagram.current?.size() ?? { width: 0, height: 0 },
      panTo: (centre) => {
        diagram.current?.panTo(centre);
      },
    };
    let arrival: number | undefined;
    const isInView = () => host.current?.contains(document.activeElement) === true;
    const activate = () => {
      const { workbench: now } = latest.current;
      now.setActiveView({ id: viewId, viewpoint });
      now.diagrams.setActive(controller);
      // With the link, what is selected in the view that comes to the front is the workbench's selection
      // too, and the tree shows the view (TreeSelectionSynchroniser's `partActivated`). It comes to the
      // front as a press begins. So this follows once the press took the focus out of a field, which then
      // applies what is typed there, and has selected in the view what it was on. A user who is in a field
      // still pressed nothing: the view came by itself, as the one in front of it closed (#623).
      window.clearTimeout(arrival);
      if (!now.linked) {
        return;
      }
      const before = diagram.current?.selection();
      if (before !== undefined && elsewhere.current(before) && isInView()) {
        // At once: what the press asks for, such as a new object, is asked for after it.
        userWentOn();
      }
      arrival = window.setTimeout(() => {
        const { workbench: then, revealInTree: showInTree } = latest.current;
        const own = diagram.current?.selection();
        const isPressed = own !== undefined && own.ids.length > 0 && then.ofView() === viewId;
        if (own === undefined || isPressed || !then.linked || isBusy()) {
          return;
        }
        if (elsewhere.current(own)) {
          tell.current(own, true);
        }
        void showInTree(viewId, true).catch(() => undefined);
      });
    };
    /** This view is no longer the active one, when it was. */
    const deactivate = () => {
      window.clearTimeout(arrival);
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
    // The view's identity and viewpoint decide; the rest is read through `latest`.
  }, [shown, viewId, viewpoint, panel]);

  // What was selected here stays when the view closes, and is no view's own then.
  const { ofView, viewClosed } = workbench;
  useEffect(
    () => () => {
      viewClosed(viewId);
    },
    [viewClosed, viewId],
  );

  // A selection elsewhere, not one of this view, selects the figures of its concepts here, when the tree
  // is linked (TreeSelectionSynchroniser selects the figures of every selected concept).
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || !linked || ofView() === viewId) {
      return;
    }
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
  }, [selection, selected, linked, ofView, viewId]);

  const zoomStep = (direction: 1 | -1) => {
    const current = diagram.current;
    if (current !== undefined) {
      zoomBy(current, direction);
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
      // The labels of Undo and Redo as the menu opens: the view does not render for the stack.
      undo: editing.current().undo,
      redo: editing.current().redo,
      grid,
      copy: canCopySelection(latest.current.view, chosen.ids),
      copyImage: canCopyImage(),
      inTree: inTreeOf(chosen.ids).length > 0,
      generate: generateElements().some((element) => isElementType(element.type)),
      paste: canPasteInto(held, latest.current.view, modelId),
      invertible: connections.mayInvert(chosen.ids),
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
        void clipboard.pasteSpecial(() => {
          setPasteSpecial(lastPasteSpecial());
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
        connections.deleteBendpoints(current?.selection().ids ?? []);
        break;
      case 'invertConnection':
        void connections.invertConnections(current?.selection().ids ?? []);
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
        arrange.resetAspectRatio();
        break;
      case 'rename': {
        // Once the menu has closed and given the focus back, so that the editor keeps it.
        const primary = current?.selection().primary;
        if (primary !== undefined) {
          nextTask(renameTimer, () => {
            editLabel.current(primary);
          });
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
          {addressable(viewId)
            ? t('views.failed', { message: content.error.message })
            : t('views.unaddressable')}
        </p>
      ) : content.isPending || !started ? (
        <p role="status" className={styles.message}>
          {t('views.loading')}
        </p>
      ) : null}
      <div className={styles.body}>
        <div className={styles.stage}>
          <div
            ref={host}
            className={styles.canvas}
            style={painterCursorStyle === undefined ? undefined : { cursor: painterCursorStyle }}
            role="img"
            aria-label={viewSelection?.label ?? t('views.loading')}
            data-view={viewId}
            tabIndex={0}
            onPointerDown={(event) => {
              focusPressed(event.currentTarget);
              if (event.button !== 0 || diagram.current?.spaceHeld() !== true) {
                lastPress.current = diagram.current?.pointAt({
                  x: event.clientX,
                  y: event.clientY,
                });
              }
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
              } else if (isTreeDrag(event)) {
                // A reader's view, or a drag of another model's tree. The dock around the view takes
                // every drag over its panels; `none` refuses this one, so the browser shows that it
                // does not drop here and sends no drop.
                event.dataTransfer.dropEffect = 'none';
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
              } else {
                again.current(chosen);
              }
              openMenu({ x: event.clientX, y: event.clientY });
            }}
          />
          {labelEdit === undefined || diagram.current === undefined ? null : (
            <LabelEditor
              edit={labelEdit}
              viewport={diagram.current.viewport()}
              onEnd={(text) => {
                setLabelEdit((now) => (now === labelEdit ? undefined : now));
                host.current?.focus({ preventScroll: true });
                if (text !== undefined) {
                  edits.rename(labelEdit, text);
                }
              }}
            />
          )}
        </div>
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
      {/* A menu is drawn over the page: that of a view behind another tab waits until the view shows (#573). */}
      {magicMenu === undefined || !inSight ? null : (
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
            // The menu closes before it reports a choice: the choice wins, a close alone ends it. By
            // then the next question's menu may be open, which stays (#510).
            nextTask(magicCloseTimer, magicClosed.current);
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
            reconnectQuestion.answer(true);
          }}
          onCancel={() => {
            setReconnectQuestion(undefined);
            reconnectQuestion.answer(false);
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
          entries={viewMenu(
            // A menu that opened before the rules were read offers by them once they are (#575).
            menuState.invertible === 'unread'
              ? {
                  ...menuState,
                  invertible: connections.mayInvert(menuState.selected.map(({ id }) => id)),
                }
              : menuState,
            t,
            { canEdit: workbench.canEdit },
          )}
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
