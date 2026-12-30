// The dialogs of exchange (iteration 17), which Archi has in its File menu's Import and Export: one
// of them is open at a time, as a modal dialog over the library or the workbench; the library's
// Export menu and the model tree's Export ▸ open them. The dialog that is open names a model, by
// its ID and its name, so it closes when the user's session ends (#301, browserStorage.ts): a
// session that ends under an open dialog, by a sign-out in another tab or by its expiry, leaves
// none for the next user of the page.

import { useSyncExternalStore } from 'react';

import { forgetAtSessionEnd } from '../browserStorage.ts';

export type ExchangeDialogState =
  | { readonly open: 'none' }
  | {
      /** Archi's "Export Model To Open Exchange File" (ExportToXMLWizard). */
      readonly open: 'exportExchange';
      readonly modelId: string;
      readonly modelName: string;
    }
  | {
      /** Archi's "Export Model to CSV". */
      readonly open: 'exportCsv';
      readonly modelId: string;
      readonly modelName: string;
    }
  | {
      /** Archi's "Import ▸ CSV Data Into Selected Model", into the open model. */
      readonly open: 'importCsv';
      readonly modelId: string;
      readonly modelName: string;
    }
  | {
      /** Archi's "Import ▸ Another Model Into Selected Model", into the open model. */
      readonly open: 'importModel';
      readonly modelId: string;
      readonly modelName: string;
    }
  | {
      /** Archi's "Save As Template..." of the open model (templates/…/SaveAsTemplateHandler). */
      readonly open: 'saveAsTemplate';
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

/** Opens Archi's export to CSV for a model. */
export function openCsvExport(modelId: string, modelName: string): void {
  set({ open: 'exportCsv', modelId, modelName });
}

/** Opens Archi's import of CSV data into the open model. */
export function openCsvImport(modelId: string, modelName: string): void {
  set({ open: 'importCsv', modelId, modelName });
}

/** Opens Archi's import of another model into the open model. */
export function openModelImport(modelId: string, modelName: string): void {
  set({ open: 'importModel', modelId, modelName });
}

/** Opens Archi's Save As Template for the open model. */
export function openSaveAsTemplate(modelId: string, modelName: string): void {
  set({ open: 'saveAsTemplate', modelId, modelName });
}

/**
 * Closes the dialog, or only `which` when that is given: an import that is answered after the user left its
 * model leaves the dialog that they opened since (#678).
 */
export function closeExchangeDialog(which = state): void {
  if (which === state) {
    set({ open: 'none' });
  }
}

forgetAtSessionEnd(closeExchangeDialog);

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
