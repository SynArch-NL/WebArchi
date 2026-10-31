// The context menu of a view for its selection, in the order and with the groups of Archi's
// diagram editor (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// AbstractDiagramEditorContextMenuProvider and ArchimateDiagramEditorContextMenuProvider):
// Undo and Redo; Cut, Copy, Copy As Image to Clipboard, Paste, and Paste Special; Delete (from the
// view), Delete from Model, Delete from View (keep children), and Delete Bendpoints, each of the
// last three only when it applies; Invert Connection Direction when it applies, Rename, and Select
// in Model Tree and Select Objects of Same Type, each when it applies; Generate View For... when it
// applies; Order ▸; Position ▸; Connection Router ▸ (Manual, Manhattan); Find/Replace...;
// Properties. Archi has Find/Replace... in its Edit menu only; WebArchi has no menu bar
// (refinement of iteration 14). Copy As Image to Clipboard is disabled where the browser gives the
// page no clipboard for images.

import type { GridSettings } from '@webarchi/diagram';
import type { TFunction } from 'i18next';

import type { MenuEntry } from '../../menu/ContextMenu.tsx';

/** What the menu can do; the view carries it out. */
export type ViewActionId =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'copyAsImage'
  | 'paste'
  | 'pasteSpecial'
  | 'delete'
  | 'deleteKeepChildren'
  | 'deleteFromModel'
  | 'deleteBendpoints'
  | 'invertConnection'
  | 'rename'
  | 'selectInTree'
  | 'selectSameType'
  | 'generateView'
  | 'bringToFront'
  | 'bringForward'
  | 'sendToBack'
  | 'sendBackward'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'alignTop'
  | 'alignMiddle'
  | 'alignBottom'
  | 'matchWidth'
  | 'matchHeight'
  | 'matchSize'
  | 'defaultSize'
  | 'resetAspectRatio'
  | 'snapToGrid'
  | 'gridVisible'
  | 'snapToGuides'
  | 'routerManual'
  | 'routerManhattan'
  | 'findReplace'
  | 'properties';

/** The selection of the view, as far as the menu's enablement needs it. */
export interface ViewMenuState {
  /** The selected objects and connections; nothing for the view itself. */
  readonly selected: readonly {
    readonly id: string;
    readonly kind: 'object' | 'connection';
    /** Whether it shows a concept (an element or a relationship). */
    readonly concept: boolean;
    /** Whether it is an object with objects nested in it. */
    readonly container: boolean;
    /** Whether it is a connection with bendpoints (DeleteBendpointsAction). */
    readonly bendpoints?: boolean;
    /** Whether it is the first or the last among the children of its container (an object). */
    readonly first?: boolean;
    readonly last?: boolean;
  }[];
  /** Whether Copy and Cut can copy the selection: it holds an object (CopyAction). */
  readonly copy?: boolean;
  /** Whether a selected object shows an element, for Generate View For... (GenerateViewAction). */
  readonly generate?: boolean;
  /** Whether the clipboard holds a copy that this view can take (PasteAction). */
  readonly paste?: boolean;
  /** Whether the browser lets the page put an image on its clipboard (a secure context). */
  readonly copyImage?: boolean;
  /**
   * Whether Select in Model Tree has something to select (SelectElementInTreeAction): a concept,
   * the view of a view reference, or the view itself from its background.
   */
  readonly inTree?: boolean;
  /** The labels of the commands that Undo and Redo apply to, if any. */
  readonly undo: string | undefined;
  readonly redo: string | undefined;
  /** The grid and snapping, for the toggles of Position ▸ (Archi's ToggleGrid* actions). */
  readonly grid: GridSettings;
  /**
   * Whether a selected connection's relationship may be turned round (InvertConnectionAction,
   * shown only then, before Rename).
   */
  readonly invertible?: boolean;
  /** The router of the view's connections (ConnectionRouterAction); Manual when not given. */
  readonly router?: 'manual' | 'manhattan';
  /**
   * Whether Reset Image Aspect Ratio changes a selected object (ResetAspectRatioAction): an image
   * object, or one that its image fills, whose size is not of the image's ratio.
   */
  readonly aspectRatio?: boolean;
}

/** The actions that the view carries out; another would be shown disabled. */
const AVAILABLE: ReadonlySet<ViewActionId> = new Set<ViewActionId>([
  'undo',
  'redo',
  'cut',
  'copy',
  'copyAsImage',
  'paste',
  'pasteSpecial',
  'generateView',
  'delete',
  'deleteKeepChildren',
  'deleteFromModel',
  'deleteBendpoints',
  'invertConnection',
  'rename',
  'selectInTree',
  'selectSameType',
  'bringToFront',
  'bringForward',
  'sendToBack',
  'sendBackward',
  'alignLeft',
  'alignCenter',
  'alignRight',
  'alignTop',
  'alignMiddle',
  'alignBottom',
  'matchWidth',
  'matchHeight',
  'matchSize',
  'defaultSize',
  'resetAspectRatio',
  'snapToGrid',
  'gridVisible',
  'snapToGuides',
  'routerManual',
  'routerManhattan',
  'findReplace',
  'properties',
]);

/** The entries of the menu, without separators at the ends or next to each other. */
export function viewMenu(
  state: ViewMenuState,
  t: TFunction,
  options: { readonly canEdit?: boolean } = {},
): MenuEntry[] {
  const { selected } = state;
  const any = selected.length > 0;
  const concepts = selected.some((item) => item.concept);
  const inTree = state.inTree ?? concepts;
  const objects = selected.filter((item) => item.kind === 'object');
  // ObjectPositionAction: something to move forward, or backward; GEF's AlignmentAction and
  // MatchSizeAction: two or more objects, one of them the primary selection.
  const forward = objects.some((item) => item.last !== true);
  const backward = objects.some((item) => item.first !== true);
  const several = objects.length >= 2;
  const some = objects.length >= 1;
  const action = (
    id: ViewActionId,
    label: string,
    options: { readonly keys?: string; readonly enabled?: boolean } = {},
  ): MenuEntry => ({
    kind: 'action',
    id,
    label,
    ...(options.keys === undefined ? {} : { keys: options.keys }),
    disabled: !AVAILABLE.has(id) || options.enabled === false,
  });
  const groups: MenuEntry[][] = [
    [
      action(
        'undo',
        state.undo === undefined
          ? t('editing.undo')
          : t('editing.undoLabel', { label: state.undo }),
        {
          keys: 'Ctrl+Z',
          enabled: state.undo !== undefined,
        },
      ),
      action(
        'redo',
        state.redo === undefined
          ? t('editing.redo')
          : t('editing.redoLabel', { label: state.redo }),
        {
          keys: 'Ctrl+Y',
          enabled: state.redo !== undefined,
        },
      ),
    ],
    [
      action('cut', t('views.menu.cut'), { keys: 'Ctrl+X', enabled: state.copy === true }),
      action('copy', t('views.menu.copy'), { keys: 'Ctrl+C', enabled: state.copy === true }),
      action('copyAsImage', t('views.menu.copyAsImage'), {
        keys: 'Ctrl+Shift+C',
        enabled: state.copyImage === true,
      }),
      action('paste', t('views.menu.paste'), { keys: 'Ctrl+V', enabled: state.paste === true }),
      action('pasteSpecial', t('views.menu.pasteSpecial'), {
        keys: 'Ctrl+Shift+V',
        enabled: state.paste === true,
      }),
    ],
    [
      action('delete', t('views.menu.delete'), { keys: 'Delete', enabled: any }),
      // DeleteFromModelAction applies when a selected component shows a concept; Archi inserts it
      // after Delete once DeleteContainerAction is there, so it comes first.
      ...(concepts
        ? [action('deleteFromModel', t('views.menu.deleteFromModel'), { keys: 'Shift+Delete' })]
        : []),
      // DeleteContainerAction applies to a selected container with children.
      ...(objects.some((item) => item.container)
        ? [action('deleteKeepChildren', t('views.menu.deleteKeepChildren'))]
        : []),
      // DeleteBendpointsAction applies to a selected connection with bendpoints.
      ...(selected.some((item) => item.bendpoints === true)
        ? [action('deleteBendpoints', t('views.menu.deleteBendpoints'))]
        : []),
    ],
    [
      ...(state.invertible === true
        ? [action('invertConnection', t('views.menu.invertConnection'))]
        : []),
      action('rename', t('views.menu.rename'), { keys: 'F2', enabled: selected.length === 1 }),
      // SelectElementInTreeAction and SelectSameObjectTypeAction, each shown when it applies.
      ...(inTree ? [action('selectInTree', t('views.menu.selectInTree'))] : []),
      ...(any ? [action('selectSameType', t('views.menu.selectSameType'))] : []),
    ],
    // GenerateViewAction, shown when it applies: a selected object shows an element.
    state.generate === true
      ? [action('generateView', t('views.menu.generateView'), { keys: 'Ctrl+G' })]
      : [],
    [
      ...(any
        ? [
            {
              kind: 'submenu' as const,
              id: 'order',
              label: t('views.menu.order'),
              entries: [
                action('bringToFront', t('views.menu.bringToFront'), { enabled: forward }),
                action('bringForward', t('views.menu.bringForward'), { enabled: forward }),
                action('sendToBack', t('views.menu.sendToBack'), { enabled: backward }),
                action('sendBackward', t('views.menu.sendBackward'), { enabled: backward }),
              ],
            },
          ]
        : []),
      // Position ▸ holds the grid and snapping of the view too (Archi's View ▸ Position menu),
      // so it is there also without a selection.
      {
        kind: 'submenu',
        id: 'position',
        label: t('views.menu.position'),
        entries: [
          {
            kind: 'action',
            id: 'snapToGrid',
            label: t('views.menu.snapToGrid'),
            checked: state.grid.snap,
          },
          {
            kind: 'action',
            id: 'gridVisible',
            label: t('views.menu.gridVisible'),
            checked: state.grid.visible,
          },
          {
            kind: 'action',
            id: 'snapToGuides',
            label: t('views.menu.snapToGuides'),
            checked: state.grid.guides,
          },
          { kind: 'separator' },
          action('alignLeft', t('views.menu.alignLeft'), { enabled: several }),
          action('alignCenter', t('views.menu.alignCenter'), { enabled: several }),
          action('alignRight', t('views.menu.alignRight'), { enabled: several }),
          { kind: 'separator' },
          action('alignTop', t('views.menu.alignTop'), { enabled: several }),
          action('alignMiddle', t('views.menu.alignMiddle'), { enabled: several }),
          action('alignBottom', t('views.menu.alignBottom'), { enabled: several }),
          { kind: 'separator' },
          action('matchWidth', t('views.menu.matchWidth'), { enabled: several }),
          action('matchHeight', t('views.menu.matchHeight'), { enabled: several }),
          action('matchSize', t('views.menu.matchSize'), { enabled: several }),
          { kind: 'separator' },
          action('defaultSize', t('views.menu.defaultSize'), { keys: 'Ctrl+/', enabled: some }),
          action('resetAspectRatio', t('views.menu.resetAspectRatio'), {
            enabled: state.aspectRatio === true,
          }),
        ],
      },
    ],
    // Connection Router ▸, there also without a selection (GROUP_CONNECTIONS): the router of the
    // view as radio items; Archi no longer offers the shortest path router.
    [
      {
        kind: 'submenu',
        id: 'connectionRouter',
        label: t('views.menu.connectionRouter'),
        entries: [
          {
            kind: 'action',
            id: 'routerManual',
            label: t('views.menu.routerManual'),
            radio: true,
            checked: state.router !== 'manhattan',
          },
          {
            kind: 'action',
            id: 'routerManhattan',
            label: t('views.menu.routerManhattan'),
            radio: true,
            checked: state.router === 'manhattan',
          },
        ],
      },
    ],
    [action('findReplace', t('findReplace.menu'), { keys: 'Ctrl+F' })],
    [action('properties', t('views.menu.properties'), { keys: 'Alt+Enter' })],
  ];
  const entries: MenuEntry[] = [];
  for (const group of groups) {
    if (group.length === 0) {
      continue;
    }
    if (entries.length > 0) {
      entries.push({ kind: 'separator' });
    }
    entries.push(...group);
  }
  return options.canEdit === false ? readOnlyEntries(entries) : entries;
}

/** What a reader's menu keeps: the reads of the view and its own settings (ADR-0016). */
const READ_ACTIONS: ReadonlySet<string> = new Set([
  'copy',
  'copyAsImage',
  'selectInTree',
  'selectSameType',
  'snapToGrid',
  'gridVisible',
  'snapToGuides',
  'findReplace',
  'properties',
]);

/**
 * Whether an action of a view reads only, so that a reader may take it (ADR-0016): the menu keeps
 * these entries, and the editor asks the same of an action a key or a menu reaches (ViewEditor).
 */
export function isReadAction(id: string): boolean {
  return READ_ACTIONS.has(id);
}

function readOnlyEntries(entries: readonly MenuEntry[]): MenuEntry[] {
  const kept = entries.flatMap((entry): MenuEntry[] => {
    if (entry.kind === 'separator') {
      return [entry];
    }
    if (entry.kind === 'submenu') {
      const inner = readOnlyEntries(entry.entries);
      return inner.length === 0 ? [] : [{ ...entry, entries: inner }];
    }
    return READ_ACTIONS.has(entry.id) ? [entry] : [];
  });
  // No separator at the ends or next to another.
  return kept.filter(
    (entry, index) =>
      entry.kind !== 'separator' ||
      (index > 0 && index < kept.length - 1 && kept[index - 1]?.kind !== 'separator'),
  );
}
