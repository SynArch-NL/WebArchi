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
