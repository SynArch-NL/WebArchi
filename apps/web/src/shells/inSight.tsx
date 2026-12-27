// Whether a part of a screen is in sight (#573). In the classic shell a panel behind another tab keeps
// its state while dockview takes its elements off the page. What such a panel puts on the page itself
// follows this: a modal dialog cannot open in an element that is not on the page, and the browser refuses
// it with an error (`dialog/useModalDialog.ts`), and a menu, which is drawn over the page, would open over
// the panel in front. Both wait until their panel is in sight. The touch shell shows one view, and closes
// it when another one takes its place, so there, as outside a panel, everything is in sight.

import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

const InSight = createContext(true);

/** Whether the panel that this renders in is in sight; true outside a panel. */
export function useInSight(): boolean {
  return useContext(InSight);
}

/** A panel that another one may hide, as far as this follows it (dockview's panel API). */
export interface HideablePanel {
  readonly isVisible: boolean;
  readonly onDidVisibilityChange: (changed: () => void) => { readonly dispose: () => void };
}

/** Tells what a panel shows whether the panel is in sight. */
export function PanelInSight({ panel, children }: { panel: HideablePanel; children: ReactNode }) {
  const follow = useCallback(
    (changed: () => void) => {
      const listener = panel.onDidVisibilityChange(changed);
      return () => {
        listener.dispose();
      };
    },
    [panel],
  );
  const inSight = useSyncExternalStore(follow, () => panel.isVisible);
  return <InSight.Provider value={inSight}>{children}</InSight.Provider>;
}
