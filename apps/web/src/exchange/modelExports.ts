// The exports of a whole model, as the library's Export menu offers them (Archi's File ▸ Export):
// the .archimate file, which the browser saves at once, and the Open Exchange file and the CSV
// files, whose dialogs ask for their options first (`exchangeDialogs.ts`). Both shells offer them.

import { exportUrl } from '../api/queries.ts';
import { openCsvExport, openExchangeExport } from './exchangeDialogs.ts';

/** An export of a whole model. */
export type ModelExport = 'archimate' | 'exchange' | 'csv';

/** The exports in the order of the library's menu, with the keys of their labels. */
export const MODEL_EXPORTS = [
  { id: 'archimate', label: 'exchange.menu.exportArchimate' },
  { id: 'exchange', label: 'exchange.menu.exportExchange' },
  { id: 'csv', label: 'exchange.menu.exportCsv' },
] as const satisfies readonly { readonly id: ModelExport; readonly label: string }[];

/** Whether an ID is one of the exports. */
export function isModelExport(id: string): id is ModelExport {
  return MODEL_EXPORTS.some((each) => each.id === id);
}

/** Saves the .archimate file of a model, as the library's export link did. */
export function downloadArchimate(modelId: string): void {
  const link = document.createElement('a');
  link.href = exportUrl(modelId);
  link.download = '';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}

/** Exports a model: the .archimate file at once, or the dialog of the other formats. */
export function exportModel(kind: ModelExport, modelId: string, modelName: string): void {
  if (kind === 'archimate') {
    downloadArchimate(modelId);
  } else if (kind === 'csv') {
    openCsvExport(modelId, modelName);
  } else {
    openExchangeExport(modelId, modelName);
  }
}
