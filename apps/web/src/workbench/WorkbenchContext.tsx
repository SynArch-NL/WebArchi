// What the panels of the workbench share: the open model and what is selected in it. The panels
// read the app-api themselves; this context only says which object they are about.

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/** An object of the model as the tree shows it: enough to read its details. */
export interface Selected {
  readonly id: string;
  readonly kind: 'model' | 'folder' | 'element' | 'relationship' | 'view';
  readonly type: string;
  readonly label: string;
}

export interface Workbench {
  readonly modelId: string;
  readonly selected: Selected | undefined;
  readonly select: (selected: Selected | undefined) => void;
}

const WorkbenchContext = createContext<Workbench | undefined>(undefined);

export function WorkbenchProvider({ modelId, children }: { modelId: string; children: ReactNode }) {
  const [selected, select] = useState<Selected | undefined>(undefined);
  const value = useMemo(() => ({ modelId, selected, select }), [modelId, selected]);
  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench(): Workbench {
  const workbench = useContext(WorkbenchContext);
  if (workbench === undefined) {
    throw new Error('useWorkbench is used outside the workbench');
  }
  return workbench;
}
