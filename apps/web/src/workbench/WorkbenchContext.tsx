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
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';

import type { ModelSummary } from '@webarchi/app-api-client';

import { EditingFor } from '../editing/EditingContext.tsx';
import { canEditWith } from '../model/access.ts';
import { createDiagramHub, type DiagramHub } from './diagrams.ts';

/** An object of the model as the tree shows it: enough to read its details. */
export interface Selected {
  readonly id: string;
  /** A diagram component without a concept is a `component`; one with a concept is its concept. */
  readonly kind: 'model' | 'folder' | 'element' | 'relationship' | 'view' | 'component';
  readonly type: string;
  readonly label: string;
  /** The viewpoint of an ArchiMate view, for its hint. */
  readonly viewpoint?: string;
  /** The type of a folder, such as user or business: a top-level folder keeps its name. */
  readonly folderType?: string;
  /** The diagram component selected in a view, whose own properties show too. */
  readonly component?: SelectedComponent;
  /**
   * The hint that the Hints panel shows instead of the object's, as Archi's Hints view shows the
   * explanation of a Validator issue (IHelpHintProvider); HTML of simple tags, values escaped.
   */
  readonly hint?: { readonly title: string; readonly html: string; readonly icon: string };
}

/** A diagram component selected in a view. */
export interface SelectedComponent {
  readonly viewId: string;
  readonly id: string;
}

/** The view of the active editor, whose viewpoint the model tree follows. */
export interface ActiveView {
  readonly id: string;
  /** The viewpoint of an ArchiMate view; none for a sketch or canvas. */
  readonly viewpoint: string | undefined;
}

/** An item that the model tree opens its folders for, selects, and scrolls to. */
export interface Revealed {
  readonly id: string;
  /** The folders above the item, from the top-level folder down. */
  readonly path: readonly string[];
  /** More items selected with it, as Find All and Select in Model Tree select several. */
  readonly others?: readonly { readonly id: string; readonly path: readonly string[] }[];
  /** A new number for every request, so that the same item can be shown again. */
  readonly serial: number;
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
   * follow it; the command stack takes no edit without it. Everything until the access is read.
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
  readonly select: (selection: Selected | readonly Selected[] | undefined) => void;
  readonly activeView: ActiveView | undefined;
  readonly setActiveView: Dispatch<SetStateAction<ActiveView | undefined>>;
  readonly revealed: Revealed | undefined;
  readonly reveal: (
    id: string,
    path: readonly string[],
    others?: readonly { readonly id: string; readonly path: readonly string[] }[],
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

const LINKED_KEY = 'webarchi.tree.linked';

function savedLinked(): boolean {
  try {
    return window.localStorage.getItem(LINKED_KEY) === 'true';
  } catch {
    return false;
  }
}

const WorkbenchContext = createContext<Workbench | undefined>(undefined);

const NO_EDITOR_AREA = () => undefined;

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
  /** The user's standing on the model; without it (a test of a panel) everything is allowed. */
  access?: ModelAccess;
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
  const [selection, setSelection] = useState<readonly Selected[]>([]);
  const select = useCallback((next: Selected | readonly Selected[] | undefined) => {
    setSelection(next === undefined ? [] : Array.isArray(next) ? next : [next as Selected]);
  }, []);
  const selected = selection[0];
  const [activeView, setActiveView] = useState<ActiveView | undefined>(initialView);
  const [revealed, setRevealed] = useState<Revealed | undefined>(undefined);
  const [linked, setLinkedState] = useState(savedLinked);
  const [diagrams] = useState(createDiagramHub);
  const canEdit = canEditWith(access);
  const isOwner = access === undefined || access.role === 'owner';
  const reveal = useCallback(
    (
      id: string,
      path: readonly string[],
      others?: readonly { readonly id: string; readonly path: readonly string[] }[],
    ) => {
      setRevealed((previous) => ({
        id,
        path,
        ...(others === undefined || others.length === 0 ? {} : { others }),
        serial: (previous?.serial ?? 0) + 1,
      }));
    },
    [],
  );
  const setLinked = useCallback((next: boolean) => {
    setLinkedState(next);
    try {
      window.localStorage.setItem(LINKED_KEY, String(next));
    } catch {
      // Without storage the choice holds for this workbench only.
    }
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
        {children}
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
