// The options of Archi's import of a model into the open model (ImportModelPage), kept per
// browser as Archi keeps them in its preferences: "Update existing objects and folders" and
// "Update model information and top-level folders" off, "Show Status Dialog after importing" on.

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';

export interface ModelImportOptions {
  readonly update: boolean;
  readonly updateAll: boolean;
  readonly showStatus: boolean;
}

const DEFAULTS: ModelImportOptions = { update: false, updateAll: false, showStatus: true };

export function modelImportOptions(): ModelImportOptions {
  const stored = readStoredJson('modelImport');
  if (typeof stored !== 'object' || stored === null) {
    return DEFAULTS;
  }
  const value = stored as Partial<Record<keyof ModelImportOptions, unknown>>;
  const update = typeof value.update === 'boolean' ? value.update : DEFAULTS.update;
  return {
    update,
    // "Update model information" is on only with "Update existing objects".
    updateAll: update && value.updateAll === true,
    showStatus: typeof value.showStatus === 'boolean' ? value.showStatus : DEFAULTS.showStatus,
  };
}

export function setModelImportOptions(options: ModelImportOptions): void {
  // A browser without storage forgets them.
  writeStoredJson('modelImport', options);
}

/** The bytes of a file as base64, as an operation carries a file. */
export async function base64OfFile(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  // In chunks: a spread of a whole file exceeds the arguments that a call takes.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(text);
}
