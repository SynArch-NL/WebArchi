// What the panels of the workbench share: the open model, what is selected in it, the view that is
// active in the editor area and its diagram, the item that the model tree has to show, opening a
// view, and whether the tree is linked to the views. The panels read the app-api themselves; this
// context only says which objects they are about. The editing of the model (its command stack)
// comes from the open model above both shells (ADR-0020), or with this context where there is none,
// as in a test of a panel.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';

import type { ModelSummary } from '@webarchi/app-api-client';

import { readStored, writeStored } from '../browserStorage.ts';
import { EditingFor } from '../editing/EditingContext.tsx';
import { canEditWith, isOwnerWith } from '../model/access.ts';
import { Place, useUserSelection } from '../model/leaving.ts';
import type { SelectedObject } from '../model/selected.ts';
import { createDiagramHub, type DiagramHub } from './diagrams.ts';

export type { SelectedComponent } from '../model/selected.ts';

/**
 * An object of the model as the tree shows it, as both shells select it (`SelectedObject`), with
 * what the workbench's own panels add.
 */
export interface Selected extends SelectedObject {
  /**
   * The hint that the Hints panel shows instead of the object's, as Archi's Hints view shows the
   * explanation of a Validator issue (IHelpHintProvider); HTML of simple tags, values escaped.
   */
  readonly hint?: { readonly title: string; readonly html: string; readonly icon: string };
}

/** The view of the active editor, whose viewpoint the model tree follows. */
export interface ActiveView {
  readonly id: string;
  /** The viewpoint of an ArchiMate view; none for a sketch or canvas. */
  readonly viewpoint: string | undefined;
}

/**
 * Whether the user did not make a selection: the app did, as of a new object; or `linked`, when the model
 * tree follows a view that told the workbench of its selection itself.
 */
export type Kept = boolean | 'linked';

/** An item that the model tree opens its folders for, selects, and scrolls to. */
export interface Revealed {
  readonly id: string;
  /** The folders above the item, from the top-level folder down. */
  readonly path: readonly string[];
  /** More items selected with it, as Find All and Select in Model Tree select several. */
  readonly others?: readonly { readonly id: string; readonly path: readonly string[] }[];
  /** A new number for every request, so that the same item can be shown again. */
  readonly serial: number;
  readonly kept?: Kept | undefined;
}

/**
 * A view to open in the editor area, and the concept or component to select in it; or the
 * components selected in the touch shell, which a switch hands over and which then become the
 * workbench's selection too (ADR-0020).
 */
export interface OpenView {
  readonly id: string;
  readonly label: string;
  readonly select?: string | readonly string[];
  /** Opens the view behind the active tab, as Archi opens a new view without activating it. */
  readonly inactive?: boolean;
}

/** The panels of the workbench that an action can show. */
export type ShownPanel = 'properties' | 'tree' | 'hints' | 'validator';

/** The caller's standing on the model, as `GET /api/models/:id` answers it (ADR-0016). */
export type ModelAccess = ModelSummary['access'];

export interface Workbench {
  readonly modelId: string;
  /** The user's standing on the model; `undefined` until it is read. */
  readonly access: ModelAccess | undefined;
  /**
   * Whether the user may change the model: an editor or an owner (the plan's section 2.2). The
   * palette, the edits of the menus and the keys, direct editing, and the Properties panel's edits
   * follow it; the command stack takes no edit without it. Nothing until the access is read (#328).
   */
  readonly canEdit: boolean;
  /** Whether the user owns the model: Save As Template... (decision 5.16). */
  readonly isOwner: boolean;
  /**
   * What is selected, in the order of the panel that selected it. Archi's properties and hints
   * show the first; an action applies to all of them.
   */
  readonly selection: readonly Selected[];
  /** The first of the selection. */
  readonly selected: Selected | undefined;
  /**
   * Selects objects, or none; `kept` when the user did not choose them: they are what is left of the
   * user's selection, or takes its place, as when another tab deletes what is selected, or a view comes
   * to the front of the linked tree. `ofView` is the view whose own selection it is, for as long as that
   * view is open: the view tells of what it loses, and the others leave it to it (#623).
   */
  readonly select: (
    selection: Selected | readonly Selected[] | undefined,
    kept?: boolean,
    ofView?: string,
  ) => void;
  /**
   * The open view whose own selection the workbench has, as the last `select` left it. The figure of a
   * row of the Validator is none, and nor is what the tree selected, also when a view shows it.
   */
  readonly ofView: () => string | undefined;
  /** A view closes: what was selected in it stays, and is no view's own any more. */
  readonly viewClosed: (viewId: string) => void;
  /** The key of the selection as the user made it, for the fields of the Properties panel. */
  readonly selectionMade: string;
  readonly activeView: ActiveView | undefined;
  readonly setActiveView: Dispatch<SetStateAction<ActiveView | undefined>>;
  readonly revealed: Revealed | undefined;
  readonly reveal: (
    id: string,
    path: readonly string[],
    others?: readonly { readonly id: string; readonly path: readonly string[] }[],
    kept?: Kept,
  ) => void;
  /** Opens a view in the editor area, or brings its tab to the front. */
  readonly openView: (view: OpenView) => void;
  /** Shows a panel, as Archi's Properties action shows the Properties view. */
  readonly showPanel: (panel: ShownPanel) => void;
  /** Closes the tabs of views, as Archi closes the editor of a view that leaves the model. */
  readonly closeViews: (ids: readonly string[]) => void;
  /** Archi's "Link to Editor" of the model tree: off by default (`LINK_VIEW`). */
  readonly linked: boolean;
  readonly setLinked: (linked: boolean) => void;
  readonly diagrams: DiagramHub;
  /**
   * Whether the workbench opened with a selection that a switch from the touch shell handed over
   * (ADR-0020): the model tree then selects nothing at the start, where it selects the model.
   */
  readonly selectionHandedOver: boolean;
}

function savedLinked(): boolean {
  return readStored('treeLinked') === 'true';
}

const WorkbenchContext = createContext<Workbench | undefined>(undefined);

const NO_EDITOR_AREA = () => undefined;

/** The key of a selected object: its component where it was selected in a view, or else its own. */
const selectedKey = ({ kind, id, component }: Selected): string =>
  component === undefined ? `${kind}:${id}` : `${component.viewId}:${component.id}`;

export function WorkbenchProvider({
  modelId,
  access,
  activeView: initialView,
  openView = NO_EDITOR_AREA,
  showPanel = NO_EDITOR_AREA,
  closeViews = NO_EDITOR_AREA,
  selectionHandedOver = false,
  children,
}: {
  modelId: string;
  /** The user's standing on the model; `undefined` until it is read, and nothing is allowed then. */
  access: ModelAccess | undefined;
  /** The active view to start with, for tests. */
  activeView?: ActiveView;
  /** How the workbench opens a view; without an editor area, nothing opens. */
  openView?: (view: OpenView) => void;
  /** How the workbench shows a panel; without a dock, nothing shows. */
  showPanel?: (panel: ShownPanel) => void;
  /** How the workbench closes the tabs of views; without an editor area, nothing closes. */
  closeViews?: (ids: readonly string[]) => void;
  /** Whether a switch handed a selection over to the workbench as it opens. */
  selectionHandedOver?: boolean;
  children: ReactNode;
}) {
  const {
    selection,
    made: selectionMade,
    select: setSelection,
  } = useUserSelection<Selected>(selectedKey);
  // Known at once: a press selects in a view, and then makes it the active one before a render.
  const ofViewNow = useRef<string | undefined>(undefined);
  const ofView = useCallback(() => ofViewNow.current, []);
  const viewClosed = useCallback((viewId: string) => {
    if (ofViewNow.current === viewId) {
      ofViewNow.current = undefined;
    }
  }, []);
  const select = useCallback(
    (next: Selected | readonly Selected[] | undefined, kept?: boolean, view?: string) => {
      ofViewNow.current = view;
      setSelection(next === undefined ? [] : Array.isArray(next) ? next : [next as Selected], kept);
    },
    [setSelection],
  );
  const selected = selection[0];
  const [activeView, setActiveView] = useState<ActiveView | undefined>(initialView);
  const [revealed, setRevealed] = useState<Revealed | undefined>(undefined);
  const [linked, setLinkedState] = useState(savedLinked);
  const [diagrams] = useState(createDiagramHub);
  const canEdit = canEditWith(access);
  const isOwner = isOwnerWith(access);
  const reveal = useCallback(
    (
      id: string,
      path: readonly string[],
      others?: readonly { readonly id: string; readonly path: readonly string[] }[],
      kept?: Kept,
    ) => {
      setRevealed((previous) => ({
        id,
        path,
        ...(others === undefined || others.length === 0 ? {} : { others }),
        serial: (previous?.serial ?? 0) + 1,
        kept,
      }));
    },
    [],
  );
  const setLinked = useCallback((next: boolean) => {
    setLinkedState(next);
    // Without storage the choice holds for this workbench only.
    writeStored('treeLinked', String(next));
  }, []);
  const value = useMemo(
    () => ({
      modelId,
      access,
      canEdit,
      isOwner,
      selection,
      selected,
      select,
      ofView,
      viewClosed,
      selectionMade,
      activeView,
      setActiveView,
      revealed,
      reveal,
      openView,
      showPanel,
      closeViews,
      linked,
      setLinked,
      diagrams,
      selectionHandedOver,
    }),
    [
      modelId,
      access,
      canEdit,
      isOwner,
      selection,
      selected,
      select,
      ofView,
      viewClosed,
      selectionMade,
      activeView,
      revealed,
      reveal,
      openView,
      showPanel,
      closeViews,
      linked,
      setLinked,
      diagrams,
      selectionHandedOver,
    ],
  );
  return (
    <WorkbenchContext.Provider value={value}>
      <EditingFor modelId={modelId} canEdit={canEdit}>
        <Place at={selectionMade}>{children}</Place>
      </EditingFor>
    </WorkbenchContext.Provider>
  );
}

export function useWorkbench(): Workbench {
  const workbench = useContext(WorkbenchContext);
  if (workbench === undefined) {
    throw new Error('useWorkbench is used outside the workbench');
  }
  return workbench;
}
