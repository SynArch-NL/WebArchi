// A view in the touch shell (touch-shell-plan §2.2 to §2.5, #170 and #171): the scene of
// `useViewScene` on the whole stage, with the engine's touch gestures (§2.9), and the view's edits
// as both shells make them (`useViewEdits`).
// - Two fingers pinch and move the view; a finger moves it from the background and from what is
//   not selected, and drags only what is selected (the user's decision); a tap selects.
// - A double tap or double click on an empty spot, `Add…` in the canvas's menu, or Shift+A opens
//   the picker there (`AddPicker.tsx`), which adds an element of the model or a new one; a new one
//   placed in an element's object is nested, and ARM asks for the relationship.
// - A double tap or double click on an object, `Rename`, or F2 renames it in place.
// - The action bar shows the first actions of the selection and `⋯`; a long press, a right click,
//   or `⋯` shows its whole menu (`PointMenu.tsx`): Delete from View, Delete from Model with the
//   impact that the classic shell shows, and `Select Several`, in which taps add and remove and a
//   drag on an empty spot draws a marquee.
// - `⊕` on a selected element or connection connects it (#172, `touchConnect.ts`): the target
//   first, from the picker or by a drag onto an object, then the relationship. A selected
//   connection's ends move to other objects, and its bendpoints are added, moved, and removed by
//   their handles; its menu inverts it and deletes its bendpoints.
// - `Style` in the action bar and the menus opens the details sheet at its Style tab
//   (`StyleFields.tsx`, #175); Copy Style and Paste Style take the Format Painter's place.
// - Order, Align, Match, Default Size, and Reset Image Aspect Ratio, Cut, Copy, Paste, Paste
//   Special, Copy As Image, Select Objects of Same Type, the grid and snapping, and the view's
//   router are in the menus, as both shells make them (`views/arrangeEdits.ts`,
//   `views/clipboardEdits.ts`), with the classic shell's keys.
// - A reader reads: the engine is read-only, and the menus hold no edits but Copy, Copy As Image,
//   Select Objects of Same Type, and the grid's settings.
// `⤢` fits the view to the screen, as it opens. The details sheet beside it reads what is selected
// (`DetailsSheet.tsx`).

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { canCopySelection, canPasteInto, matrixOf, nameText } from '@webarchi/editing';
import {
  mountDiagram,
  toScreen,
  type Diagram,
  type DiagramPress,
  type TouchOptions,
} from '@webarchi/diagram';
import {
  defaultName,
  isElementType,
  sameTypeSelection,
  type AnyDiagramModel,
} from '@webarchi/core';
import type { Point } from '@webarchi/notation';
import { keyForCount } from '@webarchi/texts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { metamodelQuery, readView, treeQuery } from '../api/queries.ts';
import { DeleteDialog } from '../editing/DeleteDialog.tsx';
import type { DeleteQuestion } from '../editing/deletes.ts';
import { isTextField, useEditingActions } from '../editing/EditingContext.tsx';
import { ClassIcon } from '../icons.tsx';
import { addressable, useIdChanges } from '../model/idRepair.ts';
import { openFindReplace } from '../model/findReplace.ts';
import { LEVEL_ICONS, type IssueLevel } from '../model/validation.ts';
import { menuProfiles } from '../model/profiles.ts';
import { navigate } from '../routing.ts';
import { ConfirmDialog } from '../dialog/ConfirmDialog.tsx';
import { arrangeEdits, type OrderKind } from '../views/arrangeEdits.ts';
import { ArmDialog } from '../views/ArmDialog.tsx';
import { useHeldCopy } from '../views/clipboard.ts';
import { clipboardEdits } from '../views/clipboardEdits.ts';
import { findComponent } from '../views/componentEdits.ts';
import {
  canCopyImage,
  copyPngToClipboard,
  exportPng,
  exportSvg,
  PNG_SCALES,
} from '../views/exportView.ts';
import {
  useConnectionEdits,
  type ConnectionEdits,
  type RulesSay,
} from '../views/connectionEdits.ts';
import {
  paintableComponent,
  paintOperation,
  painterSource,
  painterSourceOf,
  setPainterSource,
  usePainterSource,
} from '../views/formatPainter.ts';
import { storedGrid, storeGrid } from '../views/grid.ts';
import { lastPasteSpecial, rememberPasteSpecial } from '../views/pasteSpecial.ts';
import { LabelEditor } from '../views/LabelEditor.tsx';
import { useViewEdits, type Rename } from '../views/viewEdits.ts';
import { findSourceOf, useViewFind } from '../views/viewFind.ts';
import type { GenerateElement } from '../views/generateView.tsx';
import { conceptsOf, generateElementsOf, inModelOf } from '../views/viewSelection.ts';
import { zoomStep } from '../views/zoom.ts';
import { timed, useViewScene } from '../views/viewScene.ts';
import { focusIsFree, focusNow, focusPressed, markPressedFocus } from '../focusMoves.ts';
import { ActionBar, type ScreenBounds } from './ActionBar.tsx';
import { AddPicker } from './AddPicker.tsx';
import { useConnectQuestions } from './connectQuestions.tsx';
import { useTouchConnect, type TouchConnect } from './touchConnect.ts';
import { keepBrowserMenuAway } from './browserMenu.ts';
import { cls } from './classes.ts';
import { useCompact, useExpanded } from './compact.ts';
import { DetailsSheet, type SheetTab } from './DetailsSheet.tsx';
import type { ModelObject } from './ObjectDetails.tsx';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';
import styles from './Touch.module.css';

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => b[index] === id);

/** The width of the details panel at the right from 1024 pixels (`Touch.module.css`, `.sheet`). */
const DETAILS_PANEL_WIDTH = 360;

/** The smallest font of the label editor, in pixels: a phone zooms the page into a smaller one. */
const LABEL_FONT_MIN = 16;

/** An object of the model to add to the view, and where, if not in its middle. */
export interface AddingObject {
  readonly id: string;
  readonly kind: 'element' | 'relationship' | 'view';
  readonly type: string;
  /** The point of the window where it goes, in the container there. */
  readonly client?: { readonly x: number; readonly y: number } | undefined;
}
/** The owner of a view's Find/Replace, which `⋯` opens for the open view (#176). */
export const viewFindOwner = (viewId: string) => `touch-view:${viewId}`;

/** Where the picker opens: in the window, and the model's point and container of the new object. */
interface PickAt {
  readonly client: { readonly x: number; readonly y: number };
  readonly at: Point;
  readonly containerId: string | undefined;
}

/** The menus that an entry of another menu opens, at the same point. */
const SUBMENUS = ['order', 'align', 'grid', 'router', 'zoom'] as const;
type Submenu = (typeof SUBMENUS)[number];
const isSubmenu = (id: string): id is Submenu => (SUBMENUS as readonly string[]).includes(id);
/** The menus of what is selected; the others are of the view. */
const OF_SELECTION: readonly OpenMenu['of'][] = ['selection', 'order', 'align'];

const ORDER: readonly OrderKind[] = ['bringToFront', 'bringForward', 'sendToBack', 'sendBackward'];
const ALIGNMENTS = [
  'alignLeft',
  'alignCenter',
  'alignRight',
  'alignTop',
  'alignMiddle',
  'alignBottom',
] as const;
const MATCHES = ['matchWidth', 'matchHeight', 'matchSize'] as const;
const GRID = ['snapToGrid', 'gridVisible', 'snapToGuides'] as const;

/** A menu that is open: where, of what, and whether a press on an object asked for it there. */
interface OpenMenu {
  readonly client: { readonly x: number; readonly y: number };
  readonly of: 'canvas' | 'selection' | Submenu;
  /** A long press or a right click on the selection, where `Add…` puts a new object in it. */
  readonly pressed?: boolean;
}

export function TouchView({
  modelId,
  viewId,
  canEdit,
  selection,
  selectionMade,
  selectionFields,
  onSelect,
  detailsOpen,
  onDetailsOpenChange,
  adding,
  onAdded,
  onChoose,
  validatorCount,
  onValidator,
  onShowInModel,
  onGenerateView,
}: {
  modelId: string;
  viewId: string;
  /** Whether the user may edit the model; a reader's view is read-only. */
  canEdit: boolean;
  /** The components selected in the view. */
  selection: readonly string[];
  /** The keys of the selection for the fields of the details sheet (`useUserSelection`). */
  selectionMade: string;
  selectionFields: string;
  /** Another selection; `kept` when the user did not make it, as when another tab deletes one. */
  onSelect: (selection: readonly string[], kept?: boolean) => void;
  /**
   * Whether the details sheet is expanded: the open model's, which also places the message after
   * an edit, which outlives a view (#186).
   */
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
  /**
   * An object of the model to add to the view, as "Add to Current View" of an object that the
   * search chose asks (#173), in the middle of the view; or as a drop from the folder view
   * (#194), at its point of the window. `onAdded` once it is asked for.
   */
  adding?: AddingObject | undefined;
  onAdded?: () => void;
  /** Shows the sheet of an object of the model, such as a relation in the details sheet. */
  onChoose: (object: ModelObject) => void;
  /**
   * The count of the last validation's issues, with their highest level, shown beside `⤢`; nothing
   * before one (#176).
   */
  validatorCount?: { readonly count: number; readonly level: IssueLevel | undefined } | undefined;
  /** Opens the Validator's sheet from its count. */
  onValidator?: () => void;
  /** Shows objects of the model in the folder view, at their folder (Show in Model, #200). */
  onShowInModel?: (ids: readonly string[]) => void;
  /** Generates a view for elements (Generate View For…, #200). */
  onGenerateView?: (elements: readonly GenerateElement[]) => void;
}) {
  const { t } = useTranslation();
  const editing = useEditingActions();
  const queries = useQueryClient();
  const compact = useCompact();
  const read = useViewScene(modelId, viewId);
  const { content, model, concepts, scene } = read;
  // The top-level folders, for the folder of a new element, and the installed rules, for ARM.
  const tree = useQuery({ ...treeQuery(modelId), enabled: canEdit });
  const metamodel = useQuery({ ...metamodelQuery(), enabled: canEdit });
  const matrix = useMemo(
    () => (metamodel.data === undefined ? undefined : matrixOf(metamodel.data)),
    [metamodel.data],
  );
  const profiles = useMemo(
    () => menuProfiles(modelId, model.data?.profiles),
    [modelId, model.data?.profiles],
  );
  const host = useRef<HTMLDivElement>(null);
  const diagram = useRef<Diagram | undefined>(undefined);
  const select = useRef(onSelect);
  select.current = onSelect;
  /** The selection that the last tap gave a reader, which shows where the user tapped. */
  const tapped = useRef<readonly string[] | undefined>(undefined);
  /** The kind of pointer that pressed last, to tell a long press's context menu from a mouse's. */
  const lastPointer = useRef<string>('mouse');
  /**
   * Whether Shift+F10 or the menu key opened the menu, so that the browser's `contextmenu` after it
   * does not open it again at the key's point; a press of a pointer forgets it, as a browser that
   * keeps the event back for the key sends none.
   */
  const keyedMenu = useRef(false);
  /** The pointer over the view, in the window, for Shift+A. */
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);

  const [picking, setPicking] = useState<PickAt | undefined>(undefined);
  const [menu, setMenu] = useState<OpenMenu | undefined>(undefined);
  const [several, setSeveral] = useState(false);
  const setDetailsOpen = onDetailsOpenChange;
  /** The tab of the details sheet: what is selected, or its style (#175). */
  const [sheetTab, setSheetTab] = useState<SheetTab>('details');
  /** The grid and snapping of this browser, as the classic shell keeps them (`views/grid.ts`). */
  const [grid, setGrid] = useState(storedGrid);
  /**
   * The point of the view pressed last, where a paste goes (PasteAction). A press with the space bar
   * held is none, as it only moves the view (#686).
   */
  const lastPress = useRef<Point | undefined>(undefined);
  /** Paste Special's question while it is open, with the answer chosen. */
  const [pasteSpecial, setPasteSpecial] = useState<'reference' | 'duplicate' | undefined>(
    undefined,
  );
  /** The copy that the clipboard holds, in this tab or another, for Paste. */
  const held = useHeldCopy();
  /** The style that Copy Style took, for Paste Style. */
  const painter = usePainterSource();
  /** The sheet's button, which takes the focus when `Details` of a bar or menu expands it. */
  const sheetToggle = useRef<HTMLButtonElement>(null);
  // The expanded sheet, shown once the view is read (#186): below 1024 pixels it rises from the
  // bottom over the view, and the action bar, `⤢`, and the message after an edit give way to it
  // until it folds; from 1024 pixels it is a panel at the right, beside which they stay.
  const expanded = useExpanded();
  const sheetShown = detailsOpen && scene !== undefined && content.data !== undefined;
  const sheetCovers = sheetShown && !expanded;
  const sheetBeside = sheetShown && expanded;
  const [labelEdit, setLabelEdit] = useState<Rename | undefined>(undefined);
  const [deleteQuestion, setDeleteQuestion] = useState<DeleteQuestion | undefined>(undefined);
  /** Grows with the viewport, so that the action bar and the label editor follow it. */
  const [, setViewportTick] = useState(0);
  const tick = useRef<number | undefined>(undefined);
  /** Whether something on the screen follows the viewport: a selection's bar or a label's editor. */
  const followsViewport = useRef(false);
  followsViewport.current = selection.length > 0 || labelEdit !== undefined;

  /** The connections' edits and `⊕`, which the engine's callbacks reach through these. */
  const connectionsRef = useRef<ConnectionEdits | undefined>(undefined);
  const connectRef = useRef<TouchConnect | undefined>(undefined);

  /** The touch gestures with the shell's handlers; `several` selects several. */
  const touchOptions = useRef<(several: boolean) => TouchOptions>(() => ({}));
  touchOptions.current = (selectingSeveral) => ({
    pinch: true,
    largeTargets: true,
    panOnDrag: true,
    multiSelect: selectingSeveral,
    onLongPress: (press) => {
      menuAt.current(press, true);
    },
    onDoubleTap: (press) => {
      doubleTap.current(press);
    },
    onConnectHandle: (gesture) => {
      connectRef.current?.gesture(gesture);
    },
  });

  const startLabelEdit = (id: string) => {
    if (!canEdit || diagram.current === undefined) {
      return;
    }
    const edit = edits.startRename(id);
    if (edit !== undefined) {
      setMenu(undefined);
      setLabelEdit(edit);
    }
  };
  const editLabel = useRef(startLabelEdit);
  editLabel.current = startLabelEdit;
  /** The view that a view reference refers to, or nothing for another component (#174). */
  const referencedView = (id: string): string | undefined => {
    const read = content.data?.view;
    const component = read === undefined ? undefined : findComponent(read, id);
    const referenced = component?.referencedModel;
    return component?.eClass === 'DiagramModelReference' && typeof referenced === 'string'
      ? referenced
      : undefined;
  };
  /** A double tap opens a view reference's view, and renames anything else in place. */
  const openTarget = useRef((id: string) => {
    editLabel.current(id);
  });
  openTarget.current = (id) => {
    const referenced = referencedView(id);
    if (referenced === undefined) {
      editLabel.current(id);
    } else {
      navigate({ screen: 'workbench', modelId, viewId: referenced });
    }
  };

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
          // The edits of the view, and `readOnly` for a reader, as the view's edits give them to
          // both shells (#300).
          ...viewEdits,
          // A scroll goes on over the action bar, which moves with the view and comes under the pointer.
          area: element.parentElement ?? element,
          // The grid and snapping of this browser, as the classic shell keeps them.
          grid: storedGrid(),
          // A reader's tap: the engine reports it, and the selection comes back as the prop. With
          // it, a read-only engine is a viewer, whose drag on an empty spot moves the view.
          onSelect: (target) => {
            const next = target === undefined ? [] : [target.id];
            tapped.current = next;
            select.current(next);
          },
          onSelectionChange: (chosen, kept) => {
            select.current(chosen.ids, kept);
            // A selected connection's ends may move: their rules want the relations read.
            const shownScene = diagram.current?.scene();
            for (const id of chosen.ids) {
              const connection = shownScene?.connections.find((each) => each.id === id);
              if (connection !== undefined) {
                connectionsRef.current?.readRelationsOf(connection.sourceId);
                connectionsRef.current?.readRelationsOf(connection.targetId);
              }
            }
          },
          // Where `⊕` may start and end, read at each use.
          connectRules: {
            canStart: (id) => connectRef.current?.rules.canStart(id) ?? false,
            canConnect: (sourceId, targetId) =>
              connectRef.current?.rules.canConnect(sourceId, targetId) ?? false,
            endsAnywhere: true,
          },
          canReconnect: (connectionId, end, componentId) =>
            connectionsRef.current?.reconnectAllowed(connectionId, end, componentId) ?? false,
          onReconnect: (moved) => {
            void connectionsRef.current?.reconnectAt(moved);
          },
          onEdit: (target) => {
            editLabel.current(target.id);
          },
          // A double click elsewhere on an object renames it too (§2.3); a view reference opens
          // its view, as the classic shell's double click does (#174).
          onOpen: (target) => {
            openTarget.current(target.id);
          },
          onOpenBackground: (press) => {
            openPicker.current(press);
          },
          // Once a frame, and only for what follows the viewport (the action bar beside the
          // selection and the label editor), so that a pinch or a pan renders nothing else.
          onViewport: () => {
            if (!followsViewport.current) {
              return;
            }
            tick.current ??= window.requestAnimationFrame(() => {
              tick.current = undefined;
              setViewportTick((value) => value + 1);
            });
          },
          touch: touchOptions.current(false),
        }),
      );
      mounted.fit();
      return mounted;
    },
    applySelection: (chosen) => {
      select.current(chosen.ids, true);
    },
    editName: (id) => {
      editLabel.current(id);
    },
    // The read of a view that is gone answers 404, which leaves the view below.
    leaveGone: () => undefined,
    closeViews: (ids) => {
      if (ids.includes(viewId)) {
        navigate({ screen: 'workbench', modelId }, true);
      }
    },
  });
  const viewpoint =
    typeof content.data?.view.viewpoint === 'string' ? content.data.view.viewpoint : undefined;
  const questions = useConnectQuestions();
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
    state: () => ({ concepts, viewpoint }),
    askExisting: questions.askExisting,
    // The Magic Connector's menus are the classic shell's; `⊕` asks its own questions.
    askChoice: () => Promise.resolve(undefined),
    askReconnect: questions.askReconnect,
  });
  connectionsRef.current = connections;
  const connect = useTouchConnect({
    viewId,
    diagram,
    edits,
    connections,
    questions,
    matrix,
    tree: tree.data,
    editing,
    t,
    canEdit,
    viewpoint,
    nameOf: (conceptId) => concepts.get(conceptId)?.label,
  });
  connectRef.current = connect;
  // Find/Replace in this view (DiagramEditorFindReplaceProvider), as the classic shell's view finds:
  // a match is selected and shown (#176).
  const hiddenConnection = (id: string) =>
    diagram.current?.scene().connections.find((each) => each.id === id)?.hidden === true;
  useViewFind(viewFindOwner(viewId), {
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
      const engine = diagram.current;
      if (engine === undefined) {
        return;
      }
      engine.select(ids);
      if (ids[0] !== undefined) {
        engine.reveal(ids[0]);
      }
      select.current(engine.selection().ids);
    },
    modelId,
    run: (label, make, refused) => edits.runEdit(label, make, undefined, refused),
  });
  // Order, Align, Match, Default Size, the router; Cut, Copy, and Paste: both shells' edits.
  // The view as read last, which an edit after a wait, such as a paste after its copy, reads.
  const latestView = useRef(content.data?.view);
  latestView.current = content.data?.view;
  const arrange = arrangeEdits({ viewId, edits, diagram, t });
  const clipboard = clipboardEdits({
    modelId,
    viewId,
    edits,
    diagram,
    view: () => latestView.current,
    pressed: lastPress,
    onCopyFailure: (message) => {
      if (message !== undefined) {
        editing.notice(t('views.copyFailed', { message }));
      }
    },
    t,
  });
  useEffect(
    () => () => {
      if (tick.current !== undefined) {
        window.cancelAnimationFrame(tick.current);
      }
    },
    [],
  );

  // The view shows the ring of the focus for the keys only (#686).
  useEffect(() => (host.current === null ? undefined : markPressedFocus(host.current)), []);

  // A stage that changes its size, as a device turned or a window resized, moves what follows the
  // viewport too, without a change of the viewport or a render of its own.
  useEffect(() => {
    const element = host.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (followsViewport.current) {
        setViewportTick((value) => value + 1);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Selecting several: the engine's taps add and remove, and a drag on an empty spot marquees. The
  // engine takes it, as the grid below, in the commit that shows it (#521): in an effect after the
  // commit, a tap that comes first would be taken by the options before.
  useLayoutEffect(() => {
    diagram.current?.setTouch(touchOptions.current(several));
  }, [several]);

  // The grid and snapping, kept for this browser as the classic shell keeps them.
  useLayoutEffect(() => {
    diagram.current?.setGrid(grid);
    storeGrid(grid);
  }, [grid]);

  // The selection shows: from a reader's tap, where the user tapped, or from a switch of the
  // shell, which also brings it in view. Only a selection that changed is shown, once the engine is
  // there: a new scene alone keeps what the engine selected, such as the new objects of an edit,
  // whose selection reaches the prop a render later.
  const shownSelection = useRef<readonly string[] | undefined>(undefined);
  useEffect(() => {
    const current = diagram.current;
    if (current === undefined || shownSelection.current === selection) {
      return;
    }
    shownSelection.current = selection;
    if (sameIds(current.selection().ids, selection)) {
      return;
    }
    current.select(selection);
    const first = selection[0];
    if (first !== undefined && selection !== tapped.current) {
      current.reveal(first);
    }
  }, [selection, scene]);

  // "Add to Current View" of an object that the search chose, in the middle of the view, or a drop
  // from the folder view, at its point: with its connections to what the view shows, as a drop
  // from the model tree adds it (a relationship with its ends, a view as a reference). A reader's
  // view adds nothing, and the request ends; a change of the view ends it too (TouchModel).
  const added = useRef(onAdded);
  added.current = onAdded;
  useEffect(() => {
    const engine = diagram.current;
    const element = host.current;
    if (adding !== undefined && !canEdit) {
      added.current?.();
      return;
    }
    if (adding === undefined || engine === undefined || element === null) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const at = adding.client ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    void edits.addFromModel(
      { modelId, items: [{ id: adding.id, kind: adding.kind, type: adding.type }] },
      { at: engine.pointAt(at), containerId: engine.containerAt(at), copy: false },
    );
    added.current?.();
    // The element asked for decides; the edits and the engine are read as they are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, scene]);

  // A view that left the model, as another user's deletion that the event stream told of, is
  // left with a message, and the picker opens, as the classic shell closes its tab. A view that
  // this client gives a new ID is not gone while the route follows it to the new ID (`TouchModel`,
  // issue #459): this view is mounted for its ID, so the view that the route then shows, and the
  // old address opened again, as by Back, start without it and leave a view not found. Nor is one
  // gone whose read of before failed while it is read again, as when an Undo gave its ID back.
  const [leaving, setLeaving] = useState(false);
  useIdChanges(modelId, (change) => {
    if (change.kind === 'view' && change.from === viewId) {
      setLeaving(true);
    }
  });
  const gone =
    content.error instanceof AppApiError &&
    content.error.status === 404 &&
    !content.isFetching &&
    !leaving;
  useEffect(() => {
    if (gone) {
      editing.notice(t('touch.view.gone'));
      navigate({ screen: 'workbench', modelId }, true);
    }
    // Once, when the read says so; the notice and the route need nothing else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  /** The picker at a press or a point of the window, with the container there. */
  const openPicker = useRef<(press: Pick<DiagramPress, 'client'>) => void>(() => undefined);
  openPicker.current = ({ client }) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    if (!canEdit) {
      editing.notice(t('workbench.readOnly'));
      return;
    }
    setMenu(undefined);
    setPicking({ client, at: current.pointAt(client), containerId: current.containerAt(client) });
  };
  /** The picker at the pointer over the view, or in the middle of it. */
  const pickHere = () => {
    const element = host.current;
    if (element === null) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const at = pointer.current;
    openPicker.current({
      client:
        at !== undefined &&
        at.x >= rect.left &&
        at.x <= rect.right &&
        at.y >= rect.top &&
        at.y <= rect.bottom
          ? at
          : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    });
  };

  /** A double tap: an object's name in place, or the picker on an empty spot. */
  const doubleTap = useRef<(press: DiagramPress) => void>(() => undefined);
  doubleTap.current = (press) => {
    if (several) {
      return;
    }
    if (press.target === undefined) {
      openPicker.current(press);
    } else {
      // A view reference opens its view; anything else is renamed in place (#174).
      openTarget.current(press.target.id);
    }
  };

  /** A long press or a right click: the menu of what lies under it, selected first. */
  const menuAt = useRef<(press: DiagramPress, finger?: boolean) => void>(() => undefined);
  // `finger`: a finger's or pen's long press, whose pointer is still down.
  menuAt.current = ({ target, client }, finger = false) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    if (finger) {
      keepBrowserMenuAway();
    }
    if (target === undefined) {
      setMenu({ client, of: 'canvas' });
      return;
    }
    const ids = current.selection().ids;
    if (!ids.includes(target.id)) {
      // Selecting several, the press adds it; otherwise it is the selection.
      const next = several ? [...ids, target.id] : [target.id];
      current.select(next);
      tapped.current = next;
      select.current(next);
    }
    setMenu({ client, of: 'selection', pressed: true });
  };

  const current = diagram.current;
  const figure = current?.scene() ?? scene;
  const selectedIds = selection.filter(
    (id) =>
      figure?.objects.some((object) => object.id === id) === true ||
      figure?.connections.some((connection) => connection.id === id) === true,
  );
  // A menu of what is selected goes with that, as when the answer to a question over the menu deletes
  // it (#618). It remembers whether it opened before the rules were read (`byRules`).
  const menuOf = useRef<{
    readonly menu: OpenMenu;
    readonly ids: readonly string[];
    readonly beforeRules: boolean;
  }>(undefined);
  if (menu !== undefined && OF_SELECTION.includes(menu.of)) {
    if (menuOf.current?.menu !== menu) {
      menuOf.current = { menu, ids: selectedIds, beforeRules: matrix === undefined };
    }
    const { ids } = menuOf.current;
    if (!selectedIds.some((id) => ids.includes(id))) {
      setMenu(undefined);
    }
  }
  const selectedObjects = figure?.objects.filter((object) => selectedIds.includes(object.id)) ?? [];
  const selectedConnections =
    figure?.connections.filter((connection) => selectedIds.includes(connection.id)) ?? [];
  /** The concepts that the selection shows, for Delete from Model. */
  const selectedConcepts = figure === undefined ? [] : conceptsOf(figure, selectedIds);
  const one = selectedIds.length === 1;
  const oneObject = one ? selectedObjects[0] : undefined;
  const oneConnection = one ? selectedConnections[0] : undefined;
  const oneConcept = oneObject?.elementId ?? oneConnection?.relationshipId;
  /** The name of the one selected component, for the names of its bar and menu. */
  const selectionName =
    (oneConcept === undefined ? undefined : concepts.get(oneConcept)?.label) ??
    oneObject?.text ??
    oneConnection?.text ??
    '';

  /** The view that the one selected object refers to, when it is a view reference. */
  const selectedReference = useMemo(
    () => (oneObject === undefined ? undefined : referencedView(oneObject.id)),
    // The view's read and the selection decide; `referencedView` reads the read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [oneObject?.id, content.data],
  );

  /** The view as read, for what the menus can copy, paste, and paint. */
  const storedView = content.data?.view;
  /**
   * What Show in Model shows for components, or for the view when none is given (Select in Model
   * Tree, `views/viewSelection.ts`); the selection's is kept per selection and read of the view, as
   * the bar asks for it on every render while a selection shows.
   */
  const inModel = (ids: readonly string[]) => inModelOf(storedView, viewId, ids);
  const selectionInModel = useMemo(
    () => inModel(selection),
    // The selection and the view's read decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, storedView],
  );
  /** The elements that the selected objects show, for Generate View For… (GenerateViewAction). */
  const generatable = () =>
    figure === undefined
      ? []
      : generateElementsOf(figure, selectedIds, concepts).filter((element) =>
          isElementType(element.type),
        );
  /** A selected component that takes part in Copy Style and Paste Style, with what it is. */
  const paintable = (id: string) =>
    storedView === undefined
      ? undefined
      : paintableComponent(storedView, id, (conceptId) => concepts.get(conceptId)?.type);
  /**
   * Whether Order has something to move forward, and backward (ObjectPositionAction); asked only
   * by an open menu, as it looks at the siblings of every selected object.
   */
  const orderable = () => {
    const siblingsOf = (object: (typeof selectedObjects)[number]) =>
      figure?.objects.filter((each) => each.parentId === object.parentId) ?? [];
    return {
      forward: selectedObjects.some((object) => siblingsOf(object).at(-1)?.id !== object.id),
      backward: selectedObjects.some((object) => siblingsOf(object)[0]?.id !== object.id),
    };
  };

  /**
   * An entry that the relationship rules decide. While they are not read it is there, disabled. A menu
   * that opened then keeps it in its place, also when the rules refuse it, so that they move nothing
   * under the finger when they come (#575).
   */
  const byRules = (entry: MenuEntry, say: RulesSay | undefined): MenuEntry[] => {
    const opened = menuOf.current;
    const keeps = opened !== undefined && opened.menu === menu && opened.beforeRules;
    return say === undefined || (say === 'refused' && !keeps)
      ? []
      : [{ ...entry, disabled: say !== 'allowed' }];
  };
  /** The entries of the selection's menu, in the order of use (§2.5). */
  const selectionEntries = (pressed = false): MenuEntry[] => {
    const entries: MenuEntry[] = [];
    // A view reference opens its view, first (#174).
    if (selectedReference !== undefined) {
      entries.push({ id: 'openReference', label: t('touch.edit.openReference') });
    }
    if (canEdit && oneObject !== undefined) {
      entries.push({ id: 'rename', label: t('touch.edit.rename') });
    }
    // At the press on an object, the picker puts a new object in it, as the classic palette does
    // with a click there.
    if (canEdit && oneObject !== undefined && pressed) {
      entries.push({ id: 'add', label: t('touch.edit.add') });
    }
    if (canEdit) {
      entries.push({ id: 'style', label: t('touch.edit.style') });
    }
    if (one) {
      entries.push({ id: 'details', label: t('touch.edit.details') });
    }
    // `⊕`'s picker, from the menu, where a connection may start (§2.5).
    const first = selectedIds[0];
    if (canEdit && one && first !== undefined) {
      entries.push(
        ...byRules(
          { id: 'connect', label: t('touch.edit.connect'), separated: true },
          connect.mayStart(first),
        ),
      );
    }
    // Cut and Copy copy objects (CopyAction); a reader copies.
    const copyable = canCopySelection(storedView, selectedIds);
    entries.push(
      ...(canEdit
        ? [{ id: 'cut', label: t('views.menu.cut'), disabled: !copyable, separated: true }]
        : []),
      {
        id: 'copy',
        label: t('views.menu.copy'),
        disabled: !copyable,
        separated: !canEdit,
      },
    );
    if (canEdit && selectedConnections.length > 0) {
      entries.push(
        ...byRules(
          {
            id: 'invertConnection',
            label: t('touch.edit.invertConnection'),
            separated: true,
          },
          connections.mayInvert(selectedIds),
        ),
      );
      if (selectedConnections.some((connection) => connection.bendpoints.length > 0)) {
        entries.push({ id: 'deleteBendpoints', label: t('touch.edit.deleteBendpoints') });
      }
    }
    // A reader's view is read-only, where a tap selects one; Select Objects of Same Type selects.
    if (canEdit && !several) {
      entries.push({ id: 'select', label: t('touch.edit.select'), separated: true });
    }
    entries.push({
      id: 'selectSameType',
      label: t('views.menu.selectSameType'),
      separated: !canEdit || several,
    });
    // Show in Model (Select in Model Tree): the concepts, or the view that a reference refers to.
    if (selectionInModel.length > 0) {
      entries.push({ id: 'showInModel', label: t('touch.edit.showInModel') });
    }
    if (canEdit && generatable().length > 0) {
      entries.push({ id: 'generateView', label: t('touch.edit.generateView') });
    }
    if (canEdit && selectedObjects.length > 0) {
      // Two or more objects line up with, and match, the primary selection.
      if (selectedObjects.length >= 2) {
        entries.push(
          { id: 'align', label: t('touch.edit.align'), separated: true },
          ...MATCHES.map((id) => ({ id, label: t(`views.menu.${id}`) })),
        );
      }
      const { forward, backward } = orderable();
      entries.push(
        {
          id: 'order',
          label: t('touch.edit.order'),
          disabled: !forward && !backward,
          separated: true,
        },
        { id: 'defaultSize', label: t('views.menu.defaultSize') },
      );
      if (arrange.aspectRatioChanges().length > 0) {
        entries.push({ id: 'resetAspectRatio', label: t('views.menu.resetAspectRatio') });
      }
    }
    // Copy Style of one component, Paste Style on every selected one that takes part.
    if (canEdit) {
      const takesPart = selectedIds.some((id) => paintable(id) !== undefined);
      entries.push(
        {
          id: 'copyStyle',
          label: t('touch.edit.copyStyle'),
          disabled: !one || !takesPart,
          separated: true,
        },
        {
          id: 'pasteStyle',
          label: t('touch.edit.pasteStyle'),
          disabled: painter === undefined || !takesPart,
        },
      );
      entries.push({
        id: 'deleteFromView',
        label: t('touch.edit.deleteFromView'),
        separated: true,
      });
      // A selected element or group with objects in it (DeleteContainerAction).
      if (
        selectedObjects.some((object) =>
          figure?.objects.some((each) => each.parentId === object.id),
        )
      ) {
        entries.push({ id: 'deleteKeepChildren', label: t('views.menu.deleteKeepChildren') });
      }
      if (selectedConcepts.length > 0) {
        entries.push({ id: 'deleteFromModel', label: t('touch.edit.deleteFromModel') });
      }
    }
    return entries;
  };
  const pastable = canPasteInto(held, storedView, modelId);
  const canvasEntries = (): MenuEntry[] => [
    ...(canEdit
      ? [
          { id: 'add', label: t('touch.edit.add') },
          { id: 'paste', label: t('views.menu.paste'), disabled: !pastable },
          { id: 'pasteSpecial', label: t('touch.edit.pasteSpecial'), disabled: !pastable },
          ...(several ? [] : [{ id: 'select', label: t('touch.edit.select'), separated: true }]),
        ]
      : []),
    { id: 'selectAll', label: t('touch.edit.selectAll'), separated: !canEdit },
    { id: 'fit', label: t('touch.edit.fit'), separated: true },
    { id: 'zoom', label: t('touch.edit.zoom') },
    // The view's own (§2.5, #174): its properties, where it is in the model, Find/Replace in it, its
    // router, the grid, and the image of it.
    { id: 'viewProperties', label: t('touch.edit.viewProperties'), separated: true },
    { id: 'showViewInModel', label: t('touch.edit.showInModel') },
    { id: 'findReplace', label: t('touch.edit.findReplace') },
    ...(canEdit ? [{ id: 'router', label: t('touch.edit.router') }] : []),
    { id: 'grid', label: t('touch.edit.grid') },
    { id: 'exportSvg', label: t('touch.edit.exportSvg'), separated: true },
    ...PNG_SCALES.map((scale) => ({
      id: `exportPng${String(scale)}`,
      label: t('touch.edit.exportPng', { percent: scale * 100 }),
    })),
    { id: 'copyAsImage', label: t('touch.edit.copyAsImage'), disabled: !canCopyImage() },
  ];
  /** The entries of a menu that an entry of another opened. */
  const submenuEntries = (of: Submenu): MenuEntry[] => {
    switch (of) {
      case 'order': {
        const { forward, backward } = orderable();
        return ORDER.map((id) => ({
          id,
          label: t(`views.menu.${id}`),
          disabled: id === 'bringToFront' || id === 'bringForward' ? !forward : !backward,
        }));
      }
      case 'align':
        return ALIGNMENTS.map((id, index) => ({
          id,
          label: t(`views.menu.${id}`),
          separated: index === 3,
        }));
      case 'grid':
        return GRID.map((id) => ({ id, label: t(`views.menu.${id}`) }));
      case 'router':
        return [
          { id: 'routerManual', label: t('views.menu.routerManual') },
          { id: 'routerManhattan', label: t('views.menu.routerManhattan') },
        ];
      case 'zoom':
        return [
          { id: 'zoomIn', label: t('views.zoomIn') },
          { id: 'zoomOut', label: t('views.zoomOut') },
          { id: 'zoomActual', label: t('views.actualSize') },
        ];
    }
  };
  /** The checked entries of a menu of choices: the grid's settings, and the view's router. */
  const submenuChecked = (of: Submenu) => {
    if (of === 'grid') {
      return {
        mode: 'multiple' as const,
        keys: GRID.filter(
          (id) =>
            (id === 'snapToGrid' && grid.snap) ||
            (id === 'gridVisible' && grid.visible) ||
            (id === 'snapToGuides' && grid.guides),
        ),
      };
    }
    if (of === 'router') {
      // As stored after the own edits that the view shows at once (#448).
      const router = edits.storedRouter() === 2 ? 'routerManhattan' : 'routerManual';
      return { mode: 'single' as const, keys: [router] };
    }
    return undefined;
  };
  /** The actions of the action bar: the first of the menu (§2.5). */
  const barEntries = (): MenuEntry[] =>
    selectedIds.length > 1
      ? canEdit
        ? [
            ...(selectedObjects.length >= 2 ? [{ id: 'align', label: t('touch.edit.align') }] : []),
            { id: 'style', label: t('touch.edit.style') },
            { id: 'deleteFromView', label: t('touch.edit.deleteFromView') },
          ]
        : []
      : selectionEntries()
          .filter(
            (entry) =>
              entry.id === 'openReference' ||
              entry.id === 'rename' ||
              entry.id === 'style' ||
              entry.id === 'details',
          )
          .map(({ id, label }) => ({ id, label }));

  /**
   * Expands the details sheet; the bar that held the focus may give way to it, so it takes it, a
   * frame later, unless a field took the focus meanwhile (#262).
   */
  const openSheet = () => {
    const from = focusNow();
    setDetailsOpen(true);
    window.requestAnimationFrame(() => {
      if (focusIsFree(from)) {
        sheetToggle.current?.focus();
      }
    });
  };
  const act = (id: string, client?: { x: number; y: number }) => {
    const engine = diagram.current;
    if (engine === undefined) {
      return;
    }
    const viewName =
      typeof content.data?.view.name === 'string' && content.data.view.name !== ''
        ? content.data.view.name
        : defaultName(content.data?.view.eClass ?? 'ArchimateDiagramModel');
    /** An export that fails says so, as the classic shell's does. */
    const exported = (made: Promise<void>) => {
      made.catch((error: unknown) => {
        editing.notice(
          t('views.exportFailed', {
            message: error instanceof Error ? error.message : String(error),
          }),
        );
      });
    };
    if (id.startsWith('exportPng')) {
      exported(exportPng(engine.scene(), viewName, Number(id.slice('exportPng'.length))));
      return;
    }
    if (isSubmenu(id)) {
      // At the point of the menu or the bar's button that asked for it.
      setMenu({ client: client ?? { x: 0, y: 0 }, of: id });
      return;
    }
    if ((ORDER as readonly string[]).includes(id)) {
      arrange.reorder(id as OrderKind);
      return;
    }
    if ((ALIGNMENTS as readonly string[]).includes(id)) {
      arrange.align(id as (typeof ALIGNMENTS)[number]);
      return;
    }
    if ((MATCHES as readonly string[]).includes(id)) {
      arrange.match(id as (typeof MATCHES)[number]);
      return;
    }
    /** Paste and Paste Special at the point of the menu, or where the view was pressed last. */
    const pasteAt = () => {
      if (client !== undefined) {
        lastPress.current = engine.pointAt(client);
      }
    };
    switch (id) {
      case 'zoomIn':
        zoomStep(engine, 1);
        return;
      case 'zoomOut':
        zoomStep(engine, -1);
        return;
      case 'zoomActual':
        engine.zoomTo(1);
        return;
      case 'showInModel':
        onShowInModel?.(selectionInModel);
        return;
      case 'showViewInModel':
        onShowInModel?.(inModel([]));
        return;
      case 'findReplace':
        openFindReplace(viewFindOwner(viewId));
        return;
      case 'generateView': {
        const elements = generatable();
        if (elements.length > 0) {
          onGenerateView?.(elements);
        }
        return;
      }
      case 'deleteKeepChildren':
        arrange.deleteKeepChildren();
        return;
      case 'style':
        setSheetTab('style');
        openSheet();
        return;
      case 'cut':
        void clipboard.cut();
        return;
      case 'copy':
        void clipboard.copy();
        return;
      case 'paste':
        pasteAt();
        void clipboard.paste();
        return;
      case 'pasteSpecial':
        pasteAt();
        void clipboard.pasteSpecial(() => {
          setPasteSpecial(lastPasteSpecial());
        });
        return;
      case 'copyAsImage':
        exported(copyPngToClipboard(engine.scene()));
        return;
      case 'selectSameType': {
        const stored = content.data?.view;
        if (stored === undefined) {
          return;
        }
        const same = sameTypeSelection(
          stored as unknown as AnyDiagramModel,
          selectedIds,
          (conceptId) => concepts.get(conceptId)?.type,
          (connectionId) =>
            engine.scene().connections.find((each) => each.id === connectionId)?.hidden === true,
        );
        if (same.length > 0) {
          engine.select(same, engine.selection().primary);
          select.current(engine.selection().ids);
        }
        return;
      }
      case 'defaultSize':
        arrange.defaultSize();
        return;
      case 'resetAspectRatio':
        arrange.resetAspectRatio();
        return;
      case 'routerManual':
        arrange.setConnectionRouter(0);
        return;
      case 'routerManhattan':
        arrange.setConnectionRouter(2);
        return;
      case 'snapToGrid':
        setGrid((now) => ({ ...now, snap: !now.snap }));
        return;
      case 'gridVisible':
        setGrid((now) => ({ ...now, visible: !now.visible }));
        return;
      case 'snapToGuides':
        setGrid((now) => ({ ...now, guides: !now.guides }));
        return;
      case 'copyStyle': {
        const first = selectedIds[0];
        const painted = first === undefined ? undefined : paintable(first);
        if (painted !== undefined) {
          setPainterSource(painterSourceOf(modelId, painted.component, painted.kind));
          editing.notice(t('touch.edit.styleCopied'));
        }
        return;
      }
      case 'pasteStyle': {
        const source = painterSource();
        if (source === undefined) {
          return;
        }
        const operations = selectedIds.flatMap((each) => {
          const painted = paintable(each);
          const operation =
            painted === undefined
              ? undefined
              : paintOperation(source, { ...painted, id: each }, modelId, edits.versionOf(each));
          return operation === undefined ? [] : [operation];
        });
        const [only] = operations;
        if (operations.length === 1 && only !== undefined) {
          void edits.runEdit(t('touch.edit.pasteStyle'), only);
        } else if (operations.length > 1) {
          void edits.runEdit(t('touch.edit.pasteStyle'), { type: 'compound', operations });
        }
        return;
      }
      case 'openReference':
        if (selectedReference !== undefined) {
          navigate({ screen: 'workbench', modelId, viewId: selectedReference });
        }
        return;
      case 'viewProperties':
        // Nothing selected, the details sheet shows the view.
        select.current([]);
        act('details');
        return;
      case 'exportSvg':
        exported(exportSvg(engine.scene(), viewName));
        return;
      case 'add':
        if (client === undefined) {
          pickHere();
        } else {
          openPicker.current({ client });
        }
        return;
      case 'rename': {
        const first = selectedIds[0];
        if (first !== undefined) {
          startLabelEdit(first);
        }
        return;
      }
      case 'details':
        setSheetTab('details');
        openSheet();
        return;
      case 'select':
        setSeveral(true);
        return;
      case 'selectAll':
        select.current(engine.selectAll().ids);
        return;
      case 'fit':
        engine.fit();
        return;
      case 'deleteFromView':
        edits.deleteFromView(selectedIds);
        return;
      case 'deleteFromModel':
        edits.deleteFromModel(selectedConcepts, setDeleteQuestion);
        return;
      case 'connect': {
        const first = selectedIds[0];
        if (first !== undefined) {
          connect.pickFrom(first);
        }
        return;
      }
      case 'invertConnection':
        void connections.invertConnections(selectedIds);
        return;
      case 'deleteBendpoints':
        connections.deleteBendpoints(selectedIds);
        return;
    }
  };

  /** The classic shell's keys where the touch shell has their function (§2.1). */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const engine = diagram.current;
    if (engine === undefined || isTextField(event.target)) {
      return;
    }
    // As in the classic shell: Ctrl (Cmd on a Mac) without Alt, which AltGr holds too.
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    const key = event.key.toLowerCase();
    // A reader changes nothing: the keys that edit say so, as in the classic shell (ADR-0016).
    const edits =
      (command && !event.shiftKey && (key === 'x' || key === 'g')) ||
      (command && (key === 'v' || key === '/')) ||
      event.key === 'F2' ||
      event.key === 'Delete' ||
      (event.key.startsWith('Arrow') && !event.altKey && !event.ctrlKey) ||
      (key === 'a' && event.shiftKey && !command);
    if (!canEdit && edits) {
      event.preventDefault();
      editing.notice(t('workbench.readOnly'));
      return;
    }
    if (key === 'a' && event.shiftKey && !command) {
      event.preventDefault();
      pickHere();
    } else if (command && key === 'c' && event.shiftKey) {
      event.preventDefault();
      if (canCopyImage()) {
        act('copyAsImage');
      }
    } else if (command && key === 'c') {
      event.preventDefault();
      act('copy');
    } else if (command && key === 'x' && !event.shiftKey && canEdit) {
      event.preventDefault();
      act('cut');
    } else if (command && key === 'v' && canEdit) {
      event.preventDefault();
      act(event.shiftKey ? 'pasteSpecial' : 'paste');
    } else if (command && key === 'f' && !event.shiftKey) {
      // Find/Replace in this view, as in the classic shell.
      event.preventDefault();
      openFindReplace(viewFindOwner(viewId));
    } else if (command && key === 'g' && !event.shiftKey && canEdit) {
      event.preventDefault();
      act('generateView');
    } else if (event.altKey && event.key === 'Enter') {
      event.preventDefault();
      act('details');
    } else if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      // The menu by the keyboard: at the selection, or at the top left of the view. The browser's
      // `contextmenu` that may follow the key is left out (`keyedMenu`).
      event.preventDefault();
      keyedMenu.current = true;
      const rect = host.current?.getBoundingClientRect();
      const bounds = selectionBounds;
      if (rect === undefined) {
        return;
      }
      setMenu(
        bounds === undefined
          ? { client: { x: rect.left + 24, y: rect.top + 24 }, of: 'canvas' }
          : {
              client: {
                x: rect.left + bounds.x + bounds.width / 2,
                y: rect.top + bounds.y + bounds.height / 2,
              },
              of: 'selection',
            },
      );
    } else if (command && event.key === '/' && canEdit) {
      event.preventDefault();
      act('defaultSize');
    } else if (key === 'a' && command) {
      event.preventDefault();
      act('selectAll');
    } else if (event.key === 'F2') {
      event.preventDefault();
      act('rename');
    } else if (event.key === 'Delete' && canEdit && selectedIds.length > 0) {
      // Shift+Delete deletes from the model, as in the classic shell.
      event.preventDefault();
      act(event.shiftKey ? 'deleteFromModel' : 'deleteFromView');
    } else if (event.key === 'Escape' && several) {
      event.preventDefault();
      setSeveral(false);
    } else if (event.key.startsWith('Arrow') && canEdit && !event.ctrlKey && !event.altKey) {
      // As in the classic shell: a pixel, or a grid step with Shift; one change once the keys
      // rest.
      const step = event.shiftKey ? engine.grid().size : 1;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      if (dx !== 0 || dy !== 0) {
        event.preventDefault();
        engine.nudge(dx, dy);
      }
    }
  };

  // Where the selection is on the stage, for the action bar beside it on wider screens.
  const stage = current?.size() ?? { width: 0, height: 0 };
  const selectionBounds = ((): ScreenBounds | undefined => {
    if (current === undefined || selectedIds.length === 0) {
      return undefined;
    }
    const viewport = current.viewport();
    const points = [
      ...selectedObjects.flatMap((object) => [
        { x: object.bounds.x, y: object.bounds.y },
        { x: object.bounds.x + object.bounds.width, y: object.bounds.y + object.bounds.height },
      ]),
      ...selectedConnections.flatMap((connection) => connection.points),
    ].map((point) => toScreen(viewport, point));
    if (points.length === 0) {
      return undefined;
    }
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  })();

  const name = typeof content.data?.view.name === 'string' ? content.data.view.name : '';
  const inView = useMemo(
    () =>
      new Set(
        (scene?.objects ?? []).flatMap((object) =>
          object.elementId === undefined ? [] : [object.elementId],
        ),
      ),
    [scene],
  );
  // The selection's menu always holds Copy and Select Objects of Same Type, so `⋯` always shows;
  // it is not built on every render, as during a pan or a pinch.
  const showsBar =
    !sheetCovers &&
    current !== undefined &&
    selectedIds.length > 0 &&
    labelEdit === undefined &&
    picking === undefined &&
    menu === undefined;
  return (
    <>
      <section className={styles.canvasArea} aria-label={t('touch.view.label', { name })}>
        <div
          ref={host}
          className={styles.canvas}
          data-view={viewId}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDownCapture={(event) => {
            // The keys are the view's from the press on, as in the classic shell. A field that had the
            // focus applies its text (#663). What a menu, a picker, or `⊕` closes would also give the
            // focus back to that field, and what they made would then find the user in it
            // (`model/wentOn.ts`, #602).
            focusPressed(event.currentTarget);
            lastPointer.current = event.pointerType;
            keyedMenu.current = false;
            if (event.button !== 0 || diagram.current?.spaceHeld() !== true) {
              lastPress.current = diagram.current?.pointAt({ x: event.clientX, y: event.clientY });
            }
          }}
          onPointerMove={(event) => {
            pointer.current = { x: event.clientX, y: event.clientY };
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            if (keyedMenu.current) {
              keyedMenu.current = false;
              return;
            }
            // A finger's long press is the engine's; the browser's menu of it is left out.
            if (lastPointer.current !== 'mouse' || diagram.current === undefined) {
              return;
            }
            const client = { x: event.clientX, y: event.clientY };
            menuAt.current({
              target: diagram.current.targetAt(client),
              at: diagram.current.pointAt(client),
              client,
            });
          }}
        />
        {content.isError ? (
          <p role="alert" className={styles.stageMessage}>
            {addressable(viewId)
              ? t('touch.view.failed', { message: content.error.message })
              : t('touch.view.unaddressable')}
          </p>
        ) : scene === undefined ? (
          <p role="status" className={styles.stageMessage}>
            {t('touch.view.loading')}
          </p>
        ) : null}
        {several ? (
          <div className={cls('selecting')} role="status">
            <span className={cls('rowText')}>{t('touch.edit.selecting')}</span>
            <button
              type="button"
              className={cls('action')}
              onClick={() => {
                setSeveral(false);
              }}
            >
              {t('touch.edit.selectDone')}
            </button>
          </div>
        ) : null}
        {labelEdit === undefined || current === undefined ? null : (
          <LabelEditor
            edit={labelEdit}
            viewport={current.viewport()}
            minFontPixels={LABEL_FONT_MIN}
            onEnd={(text, hadFocus) => {
              setLabelEdit((now) => (now === labelEdit ? undefined : now));
              // The keys are the view's again, as in the classic shell: with them nowhere, a drag with the
              // space bar held would move the object under it (#686). A focus that went on stays there.
              if (hadFocus) {
                host.current?.focus({ preventScroll: true });
              }
              if (text !== undefined) {
                edits.rename(labelEdit, text);
              }
            }}
          />
        )}
        {showsBar ? (
          <ActionBar
            label={
              one
                ? t('touch.edit.actionsOf', { name: selectionName })
                : t('touch.edit.actionsOfSelection', { count: selectedIds.length })
            }
            actions={barEntries()}
            onAction={(id, client) => {
              // `Align…` opens its menu at the button; the rest acts on the selection.
              act(id, isSubmenu(id) ? client : undefined);
            }}
            onMore={(client) => {
              setMenu({ client, of: 'selection' });
            }}
            selection={selectionBounds}
            // Beside the open panel at the right, the bar keeps to the stage left of it.
            stage={
              sheetBeside
                ? { width: Math.max(0, stage.width - DETAILS_PANEL_WIDTH), height: stage.height }
                : stage
            }
            compact={compact}
          />
        ) : null}
        {sheetCovers || validatorCount === undefined ? null : (
          <button
            type="button"
            className={cls('validatorCount', sheetBeside ? 'validatorBeside' : undefined)}
            aria-label={t(keyForCount('touch.validator.count', validatorCount.count), {
              count: validatorCount.count,
            })}
            onClick={onValidator}
          >
            <ClassIcon
              type={
                validatorCount.level === undefined
                  ? 'ValidatorOk'
                  : LEVEL_ICONS[validatorCount.level]
              }
              className={cls('listIcon')}
            />
            <span aria-hidden="true">{validatorCount.count}</span>
          </button>
        )}
        {sheetCovers ? null : (
          <button
            type="button"
            className={cls('fit', sheetBeside ? 'fitBeside' : undefined)}
            aria-label={t('touch.view.fit')}
            onClick={() => {
              diagram.current?.fit();
            }}
          >
            <span aria-hidden="true">⤢</span>
          </button>
        )}
      </section>
      <PointMenu
        at={menu?.client}
        label={
          // A closed menu keeps a name while it goes.
          menu === undefined || menu.of === 'canvas'
            ? t('touch.edit.canvas')
            : menu.of === 'selection'
              ? one
                ? selectionName
                : t('touch.edit.actionsOfSelection', { count: selectedIds.length })
              : t(`touch.edit.${menu.of}`)
        }
        entries={
          menu === undefined
            ? []
            : menu.of === 'canvas'
              ? canvasEntries()
              : menu.of === 'selection'
                ? selectionEntries(menu.pressed)
                : submenuEntries(menu.of)
        }
        checked={menu !== undefined && isSubmenu(menu.of) ? submenuChecked(menu.of) : undefined}
        onAction={(id) => {
          // A menu that an entry opens comes at the same point; the canvas's entries and a press's
          // act there.
          act(
            id,
            isSubmenu(id) || menu?.of === 'canvas' || menu?.pressed === true
              ? menu?.client
              : undefined,
          );
        }}
        onClose={() => {
          setMenu(undefined);
        }}
      />
      {canEdit ? (
        <AddPicker
          modelId={modelId}
          open={picking !== undefined || connect.picking !== undefined}
          client={compact ? undefined : (connect.picking?.client ?? picking?.client)}
          connect={connect.picking?.mode}
          viewpoint={viewpoint}
          profiles={profiles}
          foldersRead={tree.data !== undefined}
          inView={inView}
          viewId={viewId}
          onClose={() => {
            setPicking(undefined);
            connect.closePicker();
            host.current?.focus({ preventScroll: true });
          }}
          onAdd={(item, withConnections) => {
            if (connect.picking !== undefined) {
              // The targets of a connection are elements; the picker offers no views then.
              if (item.kind !== 'view') {
                connect.chooseExisting(item);
              }
              return;
            }
            const place = picking;
            if (place === undefined) {
              return;
            }
            // An element with its connections to what the view shows, or a relationship with its
            // ends, as a drop from the model tree adds them.
            void edits.addFromModel(
              { modelId, items: [{ id: item.id, kind: item.kind, type: item.type }] },
              { at: place.at, containerId: place.containerId, copy: !withConnections },
            );
          }}
          onCreate={(entry, typedName) => {
            // One line, without what XML cannot hold, as a rename in place keeps a name.
            const name = nameText(typedName).trim();
            if (connect.picking !== undefined) {
              return connect.chooseNew(entry, name);
            }
            const place = picking;
            if (place === undefined) {
              return false;
            }
            const asked = edits.createAt(
              // A view's own object takes no typed name; a note or a group is named in place.
              entry.object !== undefined
                ? {
                    kind: 'object',
                    eClass: entry.object.eClass,
                    ...(entry.object.legend === true ? { legend: true } : {}),
                  }
                : {
                    kind: 'element',
                    elementType: entry.elementType,
                    ...(entry.profile === undefined ? {} : { profile: entry.profile }),
                    ...(name === '' ? {} : { name }),
                  },
              {
                containerId: place.containerId,
                bounds: {
                  x: Math.round(place.at.x),
                  y: Math.round(place.at.y),
                  width: 0,
                  height: 0,
                },
              },
            );
            if (asked === 'unready') {
              // The picker opened on the view's engine and waited for the model's folders, so the
              // folder is what is missing; a frozen view said why already.
              editing.notice(t('touch.add.noFolder'));
            }
            return asked === 'asked';
          }}
        />
      ) : null}
      {questions.dialogs}
      {edits.armQuestion === undefined ? null : (
        <ArmDialog
          large
          plan={edits.armQuestion}
          onDone={(chosen) => {
            edits.answerArm(chosen);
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
            void clipboard.paste(pasteSpecial);
          }}
          onCancel={() => {
            setPasteSpecial(undefined);
          }}
        >
          <div role="radiogroup" aria-label={t('views.pasteSpecial.question')}>
            {(['reference', 'duplicate'] as const).map((choice) => (
              <label key={choice} className={cls('row', 'checkRow')}>
                <input
                  type="radio"
                  name="paste-special"
                  checked={pasteSpecial === choice}
                  onChange={() => {
                    setPasteSpecial(choice);
                  }}
                />
                <span className={cls('rowText')}>
                  {t(
                    choice === 'reference'
                      ? 'views.pasteSpecial.reference'
                      : 'views.pasteSpecial.duplicate',
                  )}
                </span>
              </label>
            ))}
          </div>
        </ConfirmDialog>
      )}
      {deleteQuestion === undefined ? null : (
        <DeleteDialog
          impact={deleteQuestion.impact}
          onConfirm={() => {
            const question = deleteQuestion;
            setDeleteQuestion(undefined);
            question.confirm();
          }}
          onCancel={() => {
            setDeleteQuestion(undefined);
          }}
        />
      )}
      {scene === undefined || content.data === undefined ? null : (
        <DetailsSheet
          modelId={modelId}
          content={content.data}
          unanswered={panelReads(content).unanswered}
          tab={canEdit ? sheetTab : 'details'}
          onTabChange={canEdit ? setSheetTab : undefined}
          scene={scene}
          concepts={concepts}
          selection={selection}
          selectionMade={selectionMade}
          selectionFields={selectionFields}
          canEdit={canEdit}
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
          onChoose={onChoose}
          toggleRef={sheetToggle}
        />
      )}
    </>
  );
}
