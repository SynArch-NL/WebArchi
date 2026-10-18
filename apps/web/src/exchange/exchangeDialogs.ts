// The dialogs of exchange (iteration 17), which Archi has in its File menu's Import and Export: one
// of them is open at a time, as a modal dialog over the library or the workbench; the library's
// Export menu and the model tree's Export ▸ open them.

import { useSyncExternalStore } from 'react';

export type ExchangeDialogState =
  | { readonly open: 'none' }
  | {
      /** Archi's "Export Model To Open Exchange File" (ExportToXMLWizard). */
      readonly open: 'exportExchange';
      readonly modelId: string;
      readonly modelName: string;
    }
  | {
      /** Archi's "Import ▸ Another Model Into Selected Model", into the open model. */
      readonly open: 'importModel';
      readonly modelId: string;
      readonly modelName: string;
    };

const listeners = new Set<() => void>();
let state: ExchangeDialogState = { open: 'none' };

function set(next: ExchangeDialogState): void {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

/** Opens Archi's export to an Open Exchange file for a model. */
export function openExchangeExport(modelId: string, modelName: string): void {
  set({ open: 'exportExchange', modelId, modelName });
}

/** Opens Archi's import of another model into the open model. */
export function openModelImport(modelId: string, modelName: string): void {
  set({ open: 'importModel', modelId, modelName });
}

export function closeExchangeDialog(): void {
  set({ open: 'none' });
}

export function useExchangeDialog(): ExchangeDialogState {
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
