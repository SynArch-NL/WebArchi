// Models that nest as deep as asked, as an object and as the text of a file, for the tests of the
// readers' limit on the nesting of a model file (issue #290).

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

/**
 * The text of a model file whose model holds `levels` folders, each inside the one before, so
 * that it nests `levels + 1` elements deep. Joined as text: a model that nests a hundred thousand
 * deep, the file of issue #290, cannot be built and written by walking it.
 */
export function nestedFoldersXml(levels: number): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:archimate="http://www.archimatetool.com/archimate" name="Deep" id="m" version="5.0.0">' +
    '<folder name="f" id="f" type="other">'.repeat(levels) +
    '</folder>'.repeat(levels) +
    '</archimate:model>\n'
  );
}

function sequence(): () => string {
  let next = 0;
  return () => `id-${String(++next)}`;
}
