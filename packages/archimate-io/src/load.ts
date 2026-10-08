// Opens a .archimate file as Archi does: read it, run the compatibility handlers, and add the
// default folders that the model misses. The result also holds the report of the model checker,
// which Archi runs before it saves a model.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): EditorModelManager.loadModel
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/model/impl/
// EditorModelManager.java).

import { addDefaultFolders, checkModel, type ModelCheckIssue } from '@webarchi/core';

import { fixCompatibility } from './compatibility.ts';
import { readArchimateFile, type ArchimateFile, type ReadOptions } from './read.ts';

export interface LoadedArchimateFile extends ArchimateFile {
  /** The compatibility handlers that changed the model, in the order they ran. */
  readonly compatibilityHandlers: readonly string[];
  /** The problems that the model checker finds; Archi refuses to save a model with any of them. */
  readonly modelCheck: readonly ModelCheckIssue[];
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
  const loaded = addDefaultFolders(model, createOptions);
  return {
    ...file,
    model: loaded,
    compatibilityHandlers: applied,
    modelCheck: checkModel(loaded),
  };
}
