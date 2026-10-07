// Opens a .archimate file as Archi does: read it, run the compatibility handlers, and add the
// default folders that the model misses.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): EditorModelManager.loadModel
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/impl/
// EditorModelManager.java). The model checker joins in workset 7 of iteration 3.

import { addDefaultFolders } from '@webarchi/core';

import { fixCompatibility } from './compatibility.ts';
import { readArchimateFile, type ArchimateFile, type ReadOptions } from './read.ts';

export interface LoadedArchimateFile extends ArchimateFile {
  /** The compatibility handlers that changed the model, in the order they ran. */
  readonly compatibilityHandlers: readonly string[];
}

/**
 * Opens a .archimate file from its bytes. Throws {@link ArchimateParseError} when the file cannot
 * be read or Archi would reject it.
 */
export function loadArchimateFile(
  bytes: Uint8Array,
  options: ReadOptions = {},
): LoadedArchimateFile {
  const file = readArchimateFile(bytes, options);
  const createOptions = options.newId === undefined ? {} : { newId: options.newId };
  const { model, applied } = fixCompatibility(file.model, createOptions);
  return {
    ...file,
    model: addDefaultFolders(model, createOptions),
    compatibilityHandlers: applied,
  };
}
