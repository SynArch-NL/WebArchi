// What the panels of the workbench share: the open model, what is selected in it, the view that is
// active in the editor area, and the item that the model tree has to show. The panels read the
// app-api themselves; this context only says which objects they are about.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/** An object of the model as the tree shows it: enough to read its details. */
export interface Selected {
  readonly id: string;
  readonly kind: 'model' | 'folder' | 'element' | 'relationship' | 'view';
  readonly type: string;
  readonly label: string;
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

export interface Workbench {
  readonly modelId: string;
  readonly selected: Selected | undefined;
  readonly select: (selected: Selected | undefined) => void;
  readonly activeView: ActiveView | undefined;
  readonly setActiveView: (view: ActiveView | undefined) => void;
  readonly revealed: Revealed | undefined;
  readonly reveal: (id: string, path: readonly string[]) => void;
}

const WorkbenchContext = createContext<Workbench | undefined>(undefined);

export function WorkbenchProvider({
  modelId,
  activeView: initialView,
  children,
}: {
  modelId: string;
  /** The active view to start with, for tests until the editor area sets it. */
  activeView?: ActiveView;
  children: ReactNode;
}) {
  const [selected, select] = useState<Selected | undefined>(undefined);
  const [activeView, setActiveView] = useState<ActiveView | undefined>(initialView);
  const [revealed, setRevealed] = useState<Revealed | undefined>(undefined);
  const reveal = useCallback((id: string, path: readonly string[]) => {
    setRevealed((previous) => ({ id, path, serial: (previous?.serial ?? 0) + 1 }));
  }, []);
  const value = useMemo(
    () => ({ modelId, selected, select, activeView, setActiveView, revealed, reveal }),
    [modelId, selected, activeView, revealed, reveal],
  );
  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): Workbench {
  const workbench = useContext(WorkbenchContext);
  if (workbench === undefined) {
    throw new Error('useWorkbench is used outside the workbench');
  }
  return workbench;
}
