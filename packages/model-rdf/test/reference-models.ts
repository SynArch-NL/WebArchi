// The reference models for the round trips: the models of Archi's tests that Archi opens, the
// frozen fixtures that Archi 5.5 saved, and the kitchen sink model (packages/archimate-io/test).

import { readFileSync } from 'node:fs';

import { imagePathsOf, loadArchimateFile, type LoadedArchimateFile } from '@webarchi/archimate-io';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const FIXTURES = new URL('../../archimate-io/test/fixtures/', import.meta.url);

export const REFERENCE_FILES: readonly (readonly [string, URL])[] = [
  ['Archisurance', 'com.archimatetool.testsupport/testdata/models/Archisurance.archimate'],
  [
    'compatibility_test1',
    'com.archimatetool.editor.tests/testdata/models/compatibility_test1.archimate',
  ],
  ['testCopySnapshot', 'com.archimatetool.editor.tests/testdata/models/testCopySnapshot.archimate'],
  [
    'testDeleteHandler',
    'com.archimatetool.editor.tests/testdata/models/testDeleteHandler.archimate',
  ],
  ['testFindReplace', 'com.archimatetool.editor.tests/testdata/models/testFindReplace.archimate'],
  ['testmodel1', 'com.archimatetool.editor.tests/testdata/models/testmodel1.archimate'],
  ['model_zipped', 'com.archimatetool.editor.tests/testdata/models/model_zipped.archimate'],
  ['importer', 'com.archimatetool.modelimporter.tests/testdata/test.archimate'],
]
  .map(([name, path]): readonly [string, URL] => [name ?? '', new URL(path ?? '', ARCHI_TESTS)])
  .concat(
    ['edge-cases', 'legacy-names', 'text-escaping', 'archimate2', 'version-4.4'].map(
      (name): readonly [string, URL] => [
        `${name} (saved by Archi)`,
        new URL(`archi-5.5/${name}.saved.archimate`, FIXTURES),
      ],
    ),
    [['kitchen sink', new URL('kitchen-sink/kitchen-sink.saved.archimate', FIXTURES)]],
  );

export interface ReferenceModel extends LoadedArchimateFile {
  /** The images that the model uses, as Archi keeps them when it saves the model. */
  readonly usedImages: ReadonlyMap<string, Uint8Array>;
}

export function loadReferenceModel(url: URL): ReferenceModel {
  const file = loadArchimateFile(new Uint8Array(readFileSync(url)));
  const usedImages = new Map(
    imagePathsOf(file.model).flatMap((path) => {
      const bytes = file.images.get(path);
      return bytes === undefined ? [] : [[path, bytes] as const];
    }),
  );
  return { ...file, usedImages };
}
