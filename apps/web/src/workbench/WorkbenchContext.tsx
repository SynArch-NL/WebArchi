// What the panels of the workbench share: the open model, what is selected in it, the view that is
// active in the editor area and its diagram, the item that the model tree has to show, opening a
// view, and whether the tree is linked to the views. The panels read the app-api themselves; this
// context only says which objects they are about. The editing of the model (its command stack)
// comes with it, one per model.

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

import { EditingProvider } from '../editing/EditingContext.tsx';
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
  /** The diagram component selected in a view, whose own properties show too. */
  readonly component?: SelectedComponent;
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
  /** A new number for every request, so that the same item can be shown again. */
  readonly serial: number;
}

/** A view to open in the editor area, and the concept to select in it. */
export interface OpenView {
  readonly id: string;
  readonly label: string;
  readonly select?: string;
}

export interface Workbench {
  readonly modelId: string;
  readonly selected: Selected | undefined;
  readonly select: (selected: Selected | undefined) => void;
  readonly activeView: ActiveView | undefined;
  readonly setActiveView: Dispatch<SetStateAction<ActiveView | undefined>>;
  readonly revealed: Revealed | undefined;
  readonly reveal: (id: string, path: readonly string[]) => void;
  /** Opens a view in the editor area, or brings its tab to the front. */
  readonly openView: (view: OpenView) => void;
  /** Archi's "Link to Editor" of the model tree: off by default (`LINK_VIEW`). */
  readonly linked: boolean;
  readonly setLinked: (linked: boolean) => void;
  readonly diagrams: DiagramHub;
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
  activeView: initialView,
  openView = NO_EDITOR_AREA,
  children,
}: {
  modelId: string;
  /** The active view to start with, for tests. */
  activeView?: ActiveView;
  /** How the workbench opens a view; without an editor area, nothing opens. */
  openView?: (view: OpenView) => void;
  children: ReactNode;
}) {
  const [selected, select] = useState<Selected | undefined>(undefined);
  const [activeView, setActiveView] = useState<ActiveView | undefined>(initialView);
  const [revealed, setRevealed] = useState<Revealed | undefined>(undefined);
  const [linked, setLinkedState] = useState(savedLinked);
  const [diagrams] = useState(createDiagramHub);
  const reveal = useCallback((id: string, path: readonly string[]) => {
    setRevealed((previous) => ({ id, path, serial: (previous?.serial ?? 0) + 1 }));
  }, []);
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
      selected,
      select,
      activeView,
      setActiveView,
      revealed,
      reveal,
      openView,
      linked,
      setLinked,
      diagrams,
    }),
    [modelId, selected, activeView, revealed, reveal, openView, linked, setLinked, diagrams],
  );
  return (
    <WorkbenchContext.Provider value={value}>
      <EditingProvider key={modelId} modelId={modelId}>
        {children}
      </EditingProvider>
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
