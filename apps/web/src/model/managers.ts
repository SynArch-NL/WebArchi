// The managers of a model's shared parts, which Archi has in its Tools menu: the Specializations
// Manager (ProfilesManagerDialog) and the Properties Manager (UserPropertiesManagerDialog). One of
// them is open at a time, as a modal dialog of the workbench; the model tree's menu, the
// specialization's " ... " button, and the Properties tab's Manage... open them.

import { useSyncExternalStore } from 'react';

export type ManagerState =
  | { readonly open: 'none' }
  | {
      readonly open: 'specializations';
      /** The concept type of a new specialization: Business Actor, or the selected concept's. */
      readonly conceptType: string;
    }
  | { readonly open: 'properties' };

const listeners = new Set<() => void>();
let state: ManagerState = { open: 'none' };

function set(next: ManagerState): void {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

/** Opens the Specializations Manager, with the concept type of new specializations. */
export function openSpecializationsManager(conceptType = 'BusinessActor'): void {
  set({ open: 'specializations', conceptType });
}

/** Opens the Properties Manager. */
export function openPropertiesManager(): void {
  set({ open: 'properties' });
}

export function closeManager(): void {
  set({ open: 'none' });
}

export function useManager(): ManagerState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
  );
}
