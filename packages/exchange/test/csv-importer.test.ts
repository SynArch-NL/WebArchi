// Archi's tests of its CSV importer, translated (MIT, see THIRD_PARTY_NOTICES.md):
//   tests/com.archimatetool.csv.tests/src/com/archimatetool/csv/importer/CSVImporterTests.java
// with the 13 files of its test data, read from the submodule. Archi's doImport takes one file
// and finds the other two beside it by their names; here the test finds them the same way
// (matchingCsvFileName). Archi's undo of the import is the target, which importCsv leaves
// unchanged. Archi's tests of the class checks of EClasses have no counterpart: WebArchi checks
// class names with the metamodel of core.

import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createModel,
  createObject,
  visitModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';

import {
  CsvImporter,
  CsvParseError,
  EXPECTED_ERROR_MESSAGE,
  checkCsvId,
  csvFileKind,
  getProperty,
  importCsv,
  matchingCsvFileName,
  normaliseCsvText,
  parseCsv,
  parseCsvWith,
  type CsvFiles,
} from '../src/index.ts';
import { sequentialIds } from './support.ts';

const TEST_DATA = new URL(
  '../../../archi-master/tests/com.archimatetool.csv.tests/testdata/',
  import.meta.url,
);

function read(name: string): string | undefined {
  const url = new URL(name, TEST_DATA);
  return existsSync(url) ? readFileSync(url, 'utf8') : undefined;
}

/** The files that Archi's doImport takes from one file: the three beside it with its prefix. */
function filesBeside(name: string): CsvFiles {
  const files: Record<string, string> = {};
  for (const kind of ['elements', 'relations', 'properties'] as const) {
    const text = read(matchingCsvFileName(name, kind) ?? '');
    if (text !== undefined) {
      files[kind] = text;
    }
  }
  return files;
}

function emptyModel(): ArchimateModel {
  return createModel('', { newId: sequentialIds('target-') });
}

function doImport(model: ArchimateModel, name: string): ArchimateModel {
  return importCsv({ model, images: new Map() }, filesBeside(name), {
    newId: sequentialIds('csv-'),
  }).model;
}

function byId(model: ArchimateModel, id: string): Record<string, unknown> | undefined {
  let found: Record<string, unknown> | undefined;
  visitModel(model, (object: ModelObject) => {
    if ((object as { id?: string }).id === id) {
      found ??= object as unknown as Record<string, unknown>;
    }
  });
  return found;
}

function folder(model: ArchimateModel, type: string) {
  const found = model.folders.find((each) => each.type === type);
  if (found === undefined) {
    throw new Error(`no ${type} folder`);
  }
  return found;
}

function importer(): CsvImporter {
  return new CsvImporter(emptyModel(), { newId: sequentialIds('csv-') });
}

function text(name: string): string {
  const found = read(name);
  if (found === undefined) {
    throw new Error(`no ${name}`);
  }
  return found;
}

/** testDoImportPart1: what the first files give. */
function expectPart1(model: ArchimateModel, id: string) {
  // The model keeps its ID.
  expect(model.id).toBe(id);
  expect(model.name).toBe('Test Model');
  expect(model.purpose).toBe(
    'This is the Purpose of the Model.\r\nIt has a line break and "some" quotes.\r\n',
  );
  expect(model.properties).toHaveLength(2);
  expect(folder(model, 'business').elements).toHaveLength(3);
  expect(folder(model, 'relations').elements).toHaveLength(2);
}

describe('CSVImporterTests', () => {
  it('testDoImport', () => {
    const target = emptyModel();
    const model = doImport(target, 'test1-elements.csv');
    expectPart1(model, target.id);
    const csv = new CsvImporter(target);
    csv.importElements(text('test1-elements.csv'));
    csv.importRelations(text('test1-relations.csv'));
    csv.importProperties(text('test1-properties.csv'));
    expect(csv.newProperties.size).toBe(3);
    for (const properties of csv.newProperties.values()) {
      expect(properties.length).toBeGreaterThan(0);
    }
    // Archi's undo: the target as it was.
    expect(target.name).toBe('');
    expect(folder(target, 'business').elements).toHaveLength(0);
  });

  it('testDoImportWithUpdatedElements', () => {
    const target = emptyModel();
    const first = doImport(target, 'test1-elements.csv');
    expectPart1(first, target.id);
    const second = new CsvImporter(first);
    const files = filesBeside('test2-elements.csv');
    second.importElements(files.elements ?? '');
    second.importRelations(files.relations ?? '');
    second.importProperties(files.properties ?? '');
    expect(second.newRelations.size).toBe(0);
    expect(second.newProperties.size).toBe(0);

    const model = doImport(first, 'test2-elements.csv');
    expect(model.name).toBe('Test Model changed');
    expect(model.purpose).toBe('Model Documentation Changed');
    expect(model.properties).toHaveLength(2);
    expect(byId(model, 'f00aa5b4')).toMatchObject({
      eClass: 'BusinessActor',
      name: 'Name changed',
      documentation: 'This is the Business Actor\r\nDocumentation\r\nHere ""\r\n',
    });
    expect(byId(model, 'f00aa5b4')?.properties).toHaveLength(4);
    expect(byId(model, 'd9fe8c17')).toMatchObject({
      eClass: 'BusinessInterface',
      name: 'Business Interface',
      documentation: '',
      properties: [],
    });
    expect(byId(model, 'cdbfc933')).toMatchObject({
      eClass: 'AssignmentRelationship',
      name: 'Assignment relation changed',
      documentation: 'Assignment documentation changed',
      properties: [],
    });
    expect(byId(model, '5854f8a3')).toMatchObject({
      eClass: 'CompositionRelationship',
      id: '5854f8a3',
      name: 'Compo',
      documentation: 'Here it is\r\nagain\r\n\r\n\r\n',
      properties: [{ key: 'This', value: 'value changes' }],
    });
  });

  it('testImagePathInProfile', () => {
    const base = emptyModel();
    const target = {
      ...base,
      profiles: [createObject('Profile', { name: 'With image', imagePath: 'imagePath' })],
    };
    const model = doImport(doImport(target, 'test1-elements.csv'), 'test2-elements.csv');
    expect(model.name).toBe('Test Model changed');
    expect(model.profiles.find((profile) => profile.name === 'With image')?.imagePath).toBe(
      'imagePath',
    );
  });

  it('testImportModelElements', () => {
    const csv = importer();
    csv.importElements(text('test1-elements.csv'));
    expect(folder(csv.model, 'business').elements).toHaveLength(3);
    expect(csv.lookup.get('f00aa5b4')).toMatchObject({
      eClass: 'BusinessActor',
      id: 'f00aa5b4',
      name: 'Business Actor',
      documentation: 'This is the Business Actor\r\nDocumentation\r\nHere ""\r\n',
    });
    expect(csv.lookup.get('d9fe8c17')).toMatchObject({
      eClass: 'BusinessInterface',
      name: 'Business Interface',
      documentation: '',
    });
    expect(csv.lookup.get('f6a18059')).toMatchObject({
      eClass: 'BusinessRole',
      name: 'Business Role',
      documentation: 'Some more docs\r\nHere\r\n',
    });
  });

  it('testImportElementsAndRelationsWithNoIDsHaveIDsGenerated', () => {
    const csv = importer();
    csv.importElements(text('test3-elements.csv'));
    csv.importRelations(text('test3-relations.csv'));
    for (const id of csv.lookup.keys()) {
      expect(id).not.toBe('');
    }
  });

  it('testImportRelations', () => {
    const csv = importer();
    csv.importElements(text('test1-elements.csv'));
    csv.importRelations(text('test1-relations.csv'));
    expect(csv.newRelations.size).toBe(2);
    expect(csv.newRelations.get('cdbfc933')).toMatchObject({
      eClass: 'AssignmentRelationship',
      name: 'Assignment relation',
      documentation: 'Assignment documentation\r\nIs here "hello"',
      source: 'f00aa5b4',
      target: 'f6a18059',
    });
    expect(csv.newRelations.get('5854f8a3')).toMatchObject({
      eClass: 'CompositionRelationship',
      name: 'Compo',
      documentation: 'Here it is\r\nagain\r\n\r\n\r\n',
      source: 'f00aa5b4',
      target: 'd9fe8c17',
    });
  });

  it('testImportRelationsWithChangedIds', () => {
    const first = doImport(emptyModel(), 'test4-elements.csv');
    expect(byId(first, 'r1')).toMatchObject({ source: 'e1', target: 'e3' });
    expect(byId(first, 'r2')).toMatchObject({ source: 'e2', target: 'e4' });
    const second = doImport(first, 'test4a-relations.csv');
    expect(byId(second, 'r1')).toMatchObject({ source: 'e2', target: 'e4' });
    expect(byId(second, 'r2')).toMatchObject({ source: 'e1', target: 'e3' });
    // The same relationships, re-pointed, not new ones.
    expect(folder(second, 'relations').elements).toHaveLength(2);
  });

  it('testImportProperties', () => {
    const csv = importer();
    csv.importElements(text('test1-elements.csv'));
    csv.importRelations(text('test1-relations.csv'));
    csv.importProperties(text('test1-properties.csv'));
    expect(csv.newProperties.size).toBe(3);
  });

  it('testImportWithComments', () => {
    const model = doImport(emptyModel(), 'test5-elements.csv');
    expect(byId(model, 'id1')).toBeDefined();
    expect(byId(model, 'id2')).toBeDefined();
  });

  it('testIsElementsFileName, testIsRelationsFileName, testIsPropertiesFileName', () => {
    for (const kind of ['elements', 'relations', 'properties'] as const) {
      const other = kind === 'elements' ? 'relations' : 'elements';
      expect(csvFileKind(`${other}.csv`)).not.toBe(kind);
      expect(csvFileKind(`${kind}-suffix.csv`)).toBeUndefined();
      expect(csvFileKind(`${kind}.csv`)).toBe(kind);
      expect(csvFileKind(kind)).toBe(kind);
      expect(csvFileKind(`prefix-${kind}`)).toBe(kind);
    }
  });

  it('testGetMatchingFileElements, Relations, Properties', () => {
    for (const target of ['elements', 'relations', 'properties'] as const) {
      for (const from of ['elements', 'relations', 'properties']) {
        expect(matchingCsvFileName(`parentFolder/prefix-${from}`, target)).toBe(
          `parentFolder/prefix-${target}`,
        );
      }
      expect(matchingCsvFileName('parentFolder/zoob', target)).toBeUndefined();
    }
  });

  it('testNormalise', () => {
    expect(normaliseCsvText(undefined)).toBe('');
    expect(normaliseCsvText('ok here')).toBe('ok here');
    expect(normaliseCsvText('tab\there')).toBe('tab here');
    expect(normaliseCsvText('line\rfeed')).toBe('line feed');
    expect(normaliseCsvText('line\nfeed')).toBe('line feed');
    expect(normaliseCsvText('line\r\nfeed')).toBe('line feed');
  });

  it('testCheckIDForInvalidCharacters_Fail and _Pass', () => {
    for (const id of ['&', ' ', '*', '$', '#']) {
      expect(() => {
        checkCsvId(id);
      }).toThrow(CsvParseError);
    }
    for (const id of ['f00aa5b4', '123Za', '_-123uioP09..-_']) {
      expect(() => {
        checkCsvId(id);
      }).not.toThrow();
    }
  });

  it('testFindObjectInModel and _DifferentClass', () => {
    const csv = importer();
    csv.importElements(text('test1-elements.csv'));
    expect(csv.findObjectInModel('f00aa5b4', 'BusinessActor')).toBeDefined();
    expect(() => csv.findObjectInModel('f6a18059', 'BusinessActor')).toThrow(
      'Found concept with same id but different class: f6a18059',
    );
  });

  it('testFindReferencedConcept, _IsRelationship, _NotFound, _Null', () => {
    const csv = importer();
    csv.importElements(text('test1-elements.csv'));
    csv.importRelations(text('test1-relations.csv'));
    expect(csv.findReferencedConcept('f6a18059')).toBeDefined();
    expect(csv.findReferencedConcept('5854f8a3').eClass).toBe('CompositionRelationship');
    expect(() => csv.findReferencedConcept('someid')).toThrow(CsvParseError);
    expect(() => csv.findReferencedConcept(undefined)).toThrow(CsvParseError);
  });

  it('testGetProperty', () => {
    const element = createObject('BusinessActor', {
      properties: [createObject('Property', { key: 'key', value: 'value' })],
    });
    expect(getProperty(element, 'key')).toMatchObject({ key: 'key', value: 'value' });
    expect(getProperty(element, 'key2')).toBeUndefined();
  });

  it('testGetRecordsWithDelimiters', () => {
    for (const delimiter of [',', ';', '\t']) {
      const records = parseCsv('"Field 1","Field 2","Field 3"'.replaceAll(',', delimiter));
      expect(records).toEqual([{ number: 1, values: ['Field 1', 'Field 2', 'Field 3'] }]);
    }
  });

  it('testGetRecordsWithWrongDelimiterShouldThrowException', () => {
    expect(() => parseCsvWith('"Field 1" "Field 2" "Field 3"', ',')).toThrow(
      EXPECTED_ERROR_MESSAGE,
    );
    expect(() => parseCsv('"Field 1" "Field 2" "Field 3"')).toThrow(EXPECTED_ERROR_MESSAGE);
  });

  it('testDuplicateRelationThrowsException', () => {
    expect(() => {
      importer().importRelations(text('test6-relations.csv'));
    }).toThrow('Duplicate relation declared with Id: r1');
  });
});
