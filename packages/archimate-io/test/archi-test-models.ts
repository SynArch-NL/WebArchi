// Reads the models of Archi's test suites (archi-master/tests) for the tests.

import { readFileSync } from 'node:fs';

const TESTS_DIR = new URL('../../../archi-master/tests/', import.meta.url);

/** The model files of Archi's tests, relative to archi-master/tests. */
export const ARCHI_TEST_MODELS = {
  archisurance: 'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  archisuranceWithCanvas:
    'org.opengroup.archimate.xmlexchange.tests/testdata/Archisurance.archimate',
  compatibility1: 'com.archimatetool.editor.tests/testdata/models/compatibility_test1.archimate',
  compatibility2: 'com.archimatetool.editor.tests/testdata/models/compatibility_test2.archimate',
  compatibility3: 'com.archimatetool.editor.tests/testdata/models/compatibility_test3.archimate',
  copySnapshot: 'com.archimatetool.editor.tests/testdata/models/testCopySnapshot.archimate',
  deleteHandler: 'com.archimatetool.editor.tests/testdata/models/testDeleteHandler.archimate',
  findReplace: 'com.archimatetool.editor.tests/testdata/models/testFindReplace.archimate',
  testModel1: 'com.archimatetool.editor.tests/testdata/models/testmodel1.archimate',
  importer: 'com.archimatetool.modelimporter.tests/testdata/test.archimate',
  reportsWithCanvas: 'com.archimatetool.reports.tests/testdata/test.archimate',
} as const;

export type ArchiTestModel = keyof typeof ARCHI_TEST_MODELS;

export function readArchiTestModel(name: ArchiTestModel): string {
  return readFileSync(new URL(ARCHI_TEST_MODELS[name], TESTS_DIR), 'utf8');
}

/** Test data of Archi's editor tests (`testdata/` of com.archimatetool.editor.tests) as bytes. */
export function readArchiTestData(path: string): Uint8Array {
  return new Uint8Array(
    readFileSync(new URL(`com.archimatetool.editor.tests/testdata/${path}`, TESTS_DIR)),
  );
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

/** Replaces the predefined entities and character references of XML text. */
export function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|\w+);/g, (match, entity: string) => {
    if (entity.startsWith('#x')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return ENTITIES.get(entity) ?? match;
  });
}

/** The attributes of a start tag, from the text after its name, unescaped. */
export function rawAttributes(text: string): Map<string, string> {
  return new Map(
    [...text.matchAll(/([\w:]+)="([^"]*)"/g)].map((attribute) => [
      attribute[1] ?? '',
      unescapeXml(attribute[2] ?? ''),
    ]),
  );
}
