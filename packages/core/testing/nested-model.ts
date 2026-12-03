// A model that nests as deep as asked, for the tests of the readers' limit on the nesting of a
// model file (issue #290).

import { createModel, createObject, topFolder } from '../src/model.ts';
import type { ArchimateModel, Folder } from '../src/generated/model-types.ts';

/**
 * A model whose "Other" folder holds `folders` folders, each inside the one before. Its model
 * file nests `folders + 2` elements deep: the model, the top-level folder, and the folders. Built
 * from the innermost folder outwards, without recursion, so that any depth can be asked for.
 */
export function nestedFoldersModel(folders: number): ArchimateModel {
  let inner: Folder | undefined;
  for (let level = folders; level >= 1; level -= 1) {
    inner = createObject('Folder', {
      id: `nested-${String(level)}`,
      name: `Level ${String(level)}`,
      folders: inner === undefined ? [] : [inner],
    });
  }
  const model = createModel('Nested', { newId: sequence() });
  const other = topFolder(model, 'other');
  if (other === undefined) {
    throw new Error('A new model has the folder Other');
  }
  return {
    ...model,
    folders: model.folders.map((folder) =>
      folder === other && inner !== undefined ? { ...other, folders: [inner] } : folder,
    ),
  };
}

function sequence(): () => string {
  let next = 0;
  return () => `id-${String(++next)}`;
}
