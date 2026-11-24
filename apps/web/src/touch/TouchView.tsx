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
// - A reader reads: the engine is read-only, and the menus hold no edits.
// `⤢` fits the view to the screen, as it opens. The details sheet beside it reads what is selected
// (`DetailsSheet.tsx`).

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { matrixOf, nameText, type Addressable } from '@webarchi/editing';
import {
  mountDiagram,
  toScreen,
  type Diagram,
  type DiagramPress,
  type TouchOptions,
} from '@webarchi/diagram';
import { defaultName } from '@webarchi/core';
import type { Point } from '@webarchi/notation';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { metamodelQuery, treeQuery } from '../api/queries.ts';
import { DeleteDialog } from '../editing/DeleteDialog.tsx';
import type { DeleteQuestion } from '../editing/deletes.ts';
import { isTextField, useEditing } from '../editing/EditingContext.tsx';
import { menuProfiles } from '../model/profiles.ts';
import { navigate } from '../routing.ts';
import { ArmDialog } from '../views/ArmDialog.tsx';
import { findComponent } from '../views/componentEdits.ts';
import { exportPng, exportSvg, PNG_SCALES } from '../views/exportView.ts';
import { useConnectionEdits, type ConnectionEdits } from '../views/connectionEdits.ts';
import { storedGrid } from '../views/grid.ts';
import { LabelEditor } from '../views/LabelEditor.tsx';
import { useViewEdits, type Rename } from '../views/viewEdits.ts';
import { timed, useViewScene } from '../views/viewScene.ts';
import { ActionBar, type ScreenBounds } from './ActionBar.tsx';
import { AddPicker } from './AddPicker.tsx';
import { useConnectQuestions } from './connectQuestions.tsx';
import { useTouchConnect, type TouchConnect } from './touchConnect.ts';
import { cls } from './classes.ts';
import { useCompact, useExpanded } from './compact.ts';
import { DetailsSheet } from './DetailsSheet.tsx';
import type { ModelObject } from './ObjectDetails.tsx';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';
import styles from './Touch.module.css';

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => b[index] === id);

/** The width of the details panel at the right from 1024 pixels (`Touch.module.css`, `.sheet`). */
const DETAILS_PANEL_WIDTH = 360;

/** The smallest font of the label editor, in pixels: a phone zooms the page into a smaller one. */
const LABEL_FONT_MIN = 16;
/**
 * How long after a finger's or pen's release its click is awaited, in milliseconds: the browser
 * sends it at once, as the page asks for no delay of a double tap.
 */
const CLICK_AFTER_RELEASE_MS = 400;

/**
 * Swallows the click that the browser sends after the release of a finger or pen whose gesture
 * opened something under it, such as the picker after a double tap or a menu after a long press:
 * the click would land on a row of what opened. A pen sends no `touchend` to cancel, so the click
 * itself is taken, before the page's handlers see it.
 */
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.setTimeout(() => {
    window.removeEventListener('click', swallow, { capture: true });
  }, CLICK_AFTER_RELEASE_MS);
}

/**
 * Swallows what the browser sends for the finger or pen that is down now, whose long press opened
 * the view's menu under it: the browser's own context menu while it is held and just after its
 * release, wherever it lands (Firefox opens one at a finger's long press, also over the view's menu,
 * which then lies under the finger, outside the view), and the click after the release.
 */
function swallowAfterLongPress(): void {
  const browserMenu = (event: MouseEvent) => {
    event.preventDefault();
  };
  window.addEventListener('contextmenu', browserMenu, { capture: true });
  const released = (event: PointerEvent) => {
    window.removeEventListener('pointerup', released, { capture: true });
    window.removeEventListener('pointercancel', released, { capture: true });
    if (event.type === 'pointerup') {
      swallowNextClick();
    }
    window.setTimeout(() => {
      window.removeEventListener('contextmenu', browserMenu, { capture: true });
    }, CLICK_AFTER_RELEASE_MS);
  };
  window.addEventListener('pointerup', released, { capture: true });
  window.addEventListener('pointercancel', released, { capture: true });
}

/** Where the picker opens: in the window, and the model's point and container of the new object. */
interface PickAt {
  readonly client: { readonly x: number; readonly y: number };
  readonly at: Point;
  readonly containerId: string | undefined;
}

/** A menu that is open: where, of what, and whether a press on an object asked for it there. */
interface OpenMenu {
  readonly client: { readonly x: number; readonly y: number };
  readonly of: 'canvas' | 'selection';
  /** A long press or a right click on the selection, where `Add…` puts a new object in it. */
  readonly pressed?: boolean;
}

export function TouchView({
  modelId,
  viewId,
  canEdit,
  selection,
  onSelect,
  detailsOpen,
  onDetailsOpenChange,
  adding,
  onAdded,
  onChoose,
}: {
  modelId: string;
  viewId: string;
  /** Whether the user may edit the model; a reader's view is read-only. */
  canEdit: boolean;
  /** The components selected in the view. */
  selection: readonly string[];
  onSelect: (selection: readonly string[]) => void;
  /**
   * Whether the details sheet is expanded: the open model's, which also places the message after
   * an edit, which outlives a view (#186).
   */
  detailsOpen: boolean;
  onDetailsOpenChange: (open: boolean) => void;
  /**
   * An element of the model to add in the middle of the view, as "Add to Current View" of an
   * object that the search chose asks (#173); `onAdded` once it is asked for.
   */
  adding?: { readonly id: string; readonly type: string } | undefined;
  onAdded?: () => void;
  /** Shows the sheet of an object of the model, such as a relation in the details sheet. */
  onChoose: (object: ModelObject) => void;
}) {
  const { t } = useTranslation();
  const editing = useEditing();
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
  /** The pointer over the view, in the window, for Shift+A. */
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);

  const [picking, setPicking] = useState<PickAt | undefined>(undefined);
  const [menu, setMenu] = useState<OpenMenu | undefined>(undefined);
  const [several, setSeveral] = useState(false);
  const setDetailsOpen = onDetailsOpenChange;
  /** The sheet's button, which takes the focus when `Details` of a bar or menu expands it. */
  const sheetToggle = useRef<HTMLButtonElement>(null);
  // The expanded sheet, shown once the view is read (#186): below 1024 pixels it rises from the
  // bottom over the view, and the action bar, `⤢`, and the message after an edit give way to it
  // until it folds; from 1024 pixels it is a panel at the right, beside which they stay.
  const expanded = useExpanded();
  const sheetShown = detailsOpen && scene !== undefined && content.data !== undefined;
  const sheetCovers = sheetShown && !expanded;
  const sheetBeside = sheetShown && expanded;
  const [labelEdit, setLabelEdit] = useState<(Rename & { value: string }) | undefined>(undefined);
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
      setLabelEdit({ ...edit, value: edit.text });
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
          ...viewEdits,
          readOnly: !canEdit,
          // The grid and snapping of this browser, as the classic shell keeps them.
          grid: storedGrid(),
          // A reader's tap: the engine reports it, and the selection comes back as the prop.
          onSelect: (target) => {
            const next = target === undefined ? [] : [target.id];
            tapped.current = next;
            select.current(next);
          },
          onSelectionChange: (chosen) => {
            select.current(chosen.ids);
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
      select.current(chosen.ids);
    },
    editName: (id) => {
      editLabel.current(id);
    },
    // The read of a view that is gone answers 404, which leaves the view below.
    leaveGone: () => undefined,
    closeViews: (ids) => {
      if (ids.includes(viewId)) {
        navigate({ screen: 'workbench', modelId });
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
    state: () => ({ view: content.data?.view, concepts, viewpoint }),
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
  useEffect(
    () => () => {
      if (tick.current !== undefined) {
        window.cancelAnimationFrame(tick.current);
      }
    },
    [],
  );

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

  // Selecting several: the engine's taps add and remove, and a drag on an empty spot marquees.
  useEffect(() => {
    diagram.current?.setTouch(touchOptions.current(several));
  }, [several]);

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

  // "Add to Current View" of an object that the search chose: in the middle of the view, with its
  // connections to what the view shows, as a drop from the model tree adds it. A reader's view
  // adds nothing, and the request ends; a change of the view ends it too (TouchModel).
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
    const middle = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    void edits.addFromModel(
      { modelId, items: [{ id: adding.id, kind: 'element', type: adding.type }] },
      { at: engine.pointAt(middle), containerId: engine.containerAt(middle), copy: false },
    );
    added.current?.();
    // The element asked for decides; the edits and the engine are read as they are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, scene]);

  // A view that left the model, as another user's deletion that the event stream told of, is
  // left with a message, and the picker opens, as the classic shell closes its tab.
  const gone = content.error instanceof AppApiError && content.error.status === 404;
  useEffect(() => {
    if (gone) {
      editing.notice(t('touch.view.gone'));
      navigate({ screen: 'workbench', modelId });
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
    // The engine reports it at the release's `pointerup`; its click follows at once.
    swallowNextClick();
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
    // A finger or pen is still down: the browser's own menu while it is held, and the click after
    // its release, are not the page's.
    if (finger) {
      swallowAfterLongPress();
    }
    if (target === undefined) {
      setMenu({ client, of: 'canvas' });
      return;
    }
    const ids = current.selection().ids;
    // A reader's menu of several objects holds nothing to do.
    if (!canEdit && ids.length > 1 && ids.includes(target.id)) {
      return;
    }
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
  const selectedObjects = figure?.objects.filter((object) => selectedIds.includes(object.id)) ?? [];
  const selectedConnections =
    figure?.connections.filter((connection) => selectedIds.includes(connection.id)) ?? [];
  /** The concepts that the selection shows, for Delete from Model. */
  const selectedConcepts: Addressable[] = [
    ...selectedObjects.flatMap((object) =>
      object.elementId === undefined ? [] : [{ id: object.elementId, kind: 'element' }],
    ),
    ...selectedConnections.flatMap((connection) =>
      connection.relationshipId === undefined
        ? []
        : [{ id: connection.relationshipId, kind: 'relationship' }],
    ),
  ].filter((each, index, all) => all.findIndex((other) => other.id === each.id) === index);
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
    if (one) {
      entries.push({ id: 'details', label: t('touch.edit.details') });
    }
    // `⊕`'s picker, from the menu, where a connection may start (§2.5).
    const first = selectedIds[0];
    if (canEdit && one && first !== undefined && connect.rules.canStart(first)) {
      entries.push({ id: 'connect', label: t('touch.edit.connect'), separated: true });
    }
    if (canEdit && selectedConnections.length > 0) {
      if (connections.invertibleRelationships(selectedIds).length > 0) {
        entries.push({ id: 'invertConnection', label: t('touch.edit.invertConnection') });
      }
      if (selectedConnections.some((connection) => connection.bendpoints.length > 0)) {
        entries.push({ id: 'deleteBendpoints', label: t('touch.edit.deleteBendpoints') });
      }
    }
    if (canEdit) {
      // A reader's view is read-only, where a tap selects one.
      if (!several) {
        entries.push({ id: 'select', label: t('touch.edit.select'), separated: true });
      }
      entries.push({
        id: 'deleteFromView',
        label: t('touch.edit.deleteFromView'),
        separated: true,
      });
      if (selectedConcepts.length > 0) {
        entries.push({ id: 'deleteFromModel', label: t('touch.edit.deleteFromModel') });
      }
    }
    return entries;
  };
  const canvasEntries = (): MenuEntry[] => [
    ...(canEdit
      ? [
          { id: 'add', label: t('touch.edit.add') },
          ...(several ? [] : [{ id: 'select', label: t('touch.edit.select'), separated: true }]),
        ]
      : []),
    { id: 'selectAll', label: t('touch.edit.selectAll') },
    { id: 'fit', label: t('touch.edit.fit'), separated: true },
    // The view's own (§2.5, #174): its properties, and Export View As Image.
    { id: 'viewProperties', label: t('touch.edit.viewProperties'), separated: true },
    { id: 'exportSvg', label: t('touch.edit.exportSvg') },
    ...PNG_SCALES.map((scale) => ({
      id: `exportPng${String(scale)}`,
      label: t('touch.edit.exportPng', { percent: scale * 100 }),
    })),
  ];
  /** The actions of the action bar: the first of the menu (§2.5). */
  const barEntries = (): MenuEntry[] =>
    selectedIds.length > 1
      ? canEdit
        ? [{ id: 'deleteFromView', label: t('touch.edit.deleteFromView') }]
        : []
      : selectionEntries()
          .filter(
            (entry) =>
              entry.id === 'openReference' || entry.id === 'rename' || entry.id === 'details',
          )
          .map(({ id, label }) => ({ id, label }));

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
    switch (id) {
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
        setDetailsOpen(true);
        // The bar that held the focus may give way to the sheet: the focus goes to the sheet.
        window.requestAnimationFrame(() => {
          sheetToggle.current?.focus();
        });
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
    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (key === 'a' && event.shiftKey && !command) {
      event.preventDefault();
      pickHere();
    } else if (key === 'a' && command) {
      event.preventDefault();
      act('selectAll');
    } else if (event.key === 'F2') {
      event.preventDefault();
      act('rename');
    } else if (event.key === 'Delete' && canEdit && selectedIds.length > 0) {
      event.preventDefault();
      act('deleteFromView');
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
  /** Whether the selection's menu holds anything, which `⋯` shows. */
  const hasMenu = selectionEntries().length > 0;
  const showsBar =
    !sheetCovers &&
    current !== undefined &&
    selectedIds.length > 0 &&
    labelEdit === undefined &&
    picking === undefined &&
    menu === undefined &&
    (hasMenu || barEntries().length > 0);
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
            lastPointer.current = event.pointerType;
          }}
          onPointerMove={(event) => {
            pointer.current = { x: event.clientX, y: event.clientY };
          }}
          onContextMenu={(event) => {
            event.preventDefault();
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
            {t('touch.view.failed', { message: content.error.message })}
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
            onChange={(value) => {
              // A name is one line, as the classic shell's editor keeps it.
              setLabelEdit((now) =>
                now === undefined
                  ? undefined
                  : { ...now, value: now.multiLine ? value : nameText(value) },
              );
            }}
            onCommit={() => {
              const edit = labelEdit;
              setLabelEdit(undefined);
              if (edit.value !== edit.text) {
                edits.rename(edit, edit.value);
              }
            }}
            onCancel={() => {
              setLabelEdit(undefined);
            }}
          />
        )}
        {showsBar ? (
          <ActionBar
            label={
              one
                ? t('touch.edit.actionsOf', { name: selectionName })
                : t('touch.edit.actionsOfSeveral', { count: selectedIds.length })
            }
            actions={barEntries()}
            onAction={(id) => {
              act(id);
            }}
            onMore={
              hasMenu
                ? (client) => {
                    setMenu({ client, of: 'selection' });
                  }
                : undefined
            }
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
          menu?.of === 'canvas'
            ? t('touch.edit.canvas')
            : one
              ? selectionName
              : t('touch.edit.actionsOfSeveral', { count: selectedIds.length })
        }
        entries={menu?.of === 'canvas' ? canvasEntries() : selectionEntries(menu?.pressed)}
        onAction={(id) => {
          act(id, menu?.of === 'canvas' || menu?.pressed === true ? menu.client : undefined);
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
              // The model's folders are still read; a frozen view said why already.
              editing.notice(t('touch.add.notCreated'));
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
          view={content.data.view}
          scene={scene}
          concepts={concepts}
          selection={selection}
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
