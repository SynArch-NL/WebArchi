// The layout of the workbench's dockable panels, as Archi lays out its workbench (rebuilt after
// `createInitialLayout` of archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// perspectives/MainPerspective.java): the model tree on the left with the outline below it, the
// editor area in the middle with the properties below it. Unlike Archi, which opens its hints on
// request, the hints are visible on the right from the start. The Validator is not in the default
// layout: it opens when the user validates, as a tab next to the properties, where Archi stacks its
// view (plugin.xml of com.archimatetool.hammer). The user's own layout is kept per browser; the
// tabs of the views in it are a model's and are closed in the kept layout when the user's session
// ends (#301, browserStorage.ts), so that the arrangement stays and the views' names do not.

import type { DockviewApi } from 'dockview-react';

import { readStoredJson, removeStored, writeStoredJson } from '../browserStorage.ts';

export const PANEL_IDS = [
  'welcome',
  'tree',
  'outline',
  'properties',
  'hints',
  'validator',
] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export function isPanelId(id: string): id is PanelId {
  return (PANEL_IDS as readonly string[]).includes(id);
}

/** The ID of a view's editor tab. */
export const viewPanelId = (viewId: string) => `view:${viewId}`;

/** A panel of the layout, as far as `viewInFront` reads it. */
interface ShownPanel {
  readonly id: string;
  readonly params?: Parameters<DockviewApi['addPanel']>[0]['params'];
}

/**
 * The view in front of the editor area, also while it is still read and drawn (ADR-0020): the view
 * whose panel was activated last (`lastActivated`, a panel's ID), while it is in front of its
 * group; else the active panel when it is a view; else the first view in front of any group; none
 * when no view is in front, as after its tab was closed or another tab came in front of it.
 */
export function viewInFront(
  api: {
    readonly activePanel?: ShownPanel | undefined;
    readonly groups: readonly { readonly activePanel?: ShownPanel | undefined }[];
  },
  lastActivated?: string,
): string | undefined {
  const isView = (panel: ShownPanel | undefined) => panel?.id.startsWith('view:') === true;
  const fronts = api.groups.flatMap((group) =>
    group.activePanel === undefined ? [] : [group.activePanel],
  );
  const shown =
    fronts.find((panel) => panel.id === lastActivated && isView(panel)) ??
    (isView(api.activePanel) ? api.activePanel : undefined) ??
    fronts.find(isView);
  const viewId = (shown?.params as Record<string, unknown> | undefined)?.viewId;
  return typeof viewId === 'string' ? viewId : undefined;
}

export function defaultLayout(api: DockviewApi, title: (id: PanelId) => string): void {
  api.addPanel({ id: 'welcome', component: 'welcome', title: title('welcome') });
  api.addPanel({
    id: 'tree',
    component: 'tree',
    title: title('tree'),
    position: { referencePanel: 'welcome', direction: 'left' },
    initialWidth: 320,
  });
  api.addPanel({
    id: 'outline',
    component: 'outline',
    title: title('outline'),
    position: { referencePanel: 'tree', direction: 'below' },
    initialHeight: 220,
  });
  api.addPanel({
    id: 'properties',
    component: 'properties',
    title: title('properties'),
    position: { referencePanel: 'welcome', direction: 'below' },
    initialHeight: 260,
  });
  api.addPanel({
    id: 'hints',
    component: 'hints',
    title: title('hints'),
    position: { referencePanel: 'welcome', direction: 'right' },
    initialWidth: 300,
  });
}

/**
 * Brings back a closed panel where the default layout has it, next to the panel it is placed by
 * there, or as a tab of the editor area when that panel is closed too.
 */
export function restorePanel(api: DockviewApi, id: PanelId, title: (id: PanelId) => string): void {
  const placement: Readonly<
    Record<
      PanelId,
      | {
          readonly by: PanelId;
          readonly direction: 'left' | 'right' | 'below' | 'within';
          /** Where it goes when `by` is closed. */
          readonly otherwise?: { readonly by: PanelId; readonly direction: 'below' };
        }
      | undefined
    >
  > = {
    welcome: undefined,
    tree: { by: 'welcome', direction: 'left' },
    outline: { by: 'tree', direction: 'below' },
    properties: { by: 'welcome', direction: 'below' },
    hints: { by: 'welcome', direction: 'right' },
    validator: {
      by: 'properties',
      direction: 'within',
      otherwise: { by: 'welcome', direction: 'below' },
    },
  };
  const wanted = placement[id];
  const place =
    wanted?.otherwise !== undefined && api.getPanel(wanted.by) === undefined
      ? wanted.otherwise
      : wanted;
  const reference =
    place === undefined
      ? undefined
      : (api.getPanel(place.by) ?? api.panels.find((panel) => panel.id.startsWith('view:')));
  api.addPanel({
    id,
    component: id,
    title: title(id),
    ...(reference === undefined || place === undefined
      ? {}
      : { position: { referencePanel: reference.id, direction: place.direction } }),
  });
}

/** The saved layout, if this browser has one that still fits the panels. */
export function savedLayout(): ReturnType<DockviewApi['toJSON']> | undefined {
  const saved = readStoredJson('layout');
  return typeof saved === 'object' && saved !== null
    ? (saved as ReturnType<DockviewApi['toJSON']>)
    : undefined;
}

/** The parameters of a view's tab that belong to the moment it opened, not to the layout. */
const MOMENTARY_PARAMS: ReadonlySet<string> = new Set(['select', 'request']);

export function saveLayout(api: DockviewApi): void {
  try {
    const layout = api.toJSON();
    const panels = Object.fromEntries(
      Object.entries(layout.panels).map(([id, panel]) => [
        id,
        panel.params === undefined
          ? panel
          : {
              ...panel,
              params: Object.fromEntries(
                Object.entries(panel.params).filter(([key]) => !MOMENTARY_PARAMS.has(key)),
              ),
            },
      ]),
    );
    writeStoredJson('layout', { ...layout, panels });
  } catch {
    // Without storage the layout is simply not kept.
  }
}

export function forgetLayout(): void {
  removeStored('layout');
}
