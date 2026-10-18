// Archi's tests of its CSV exporter, translated (MIT, see THIRD_PARTY_NOTICES.md):
//   tests/com.archimatetool.csv.tests/src/com/archimatetool/csv/export/CSVExporterTests.java

import { describe, expect, it } from 'vitest';

import { createModel, createObject, type ArchimateModel } from '@webarchi/core';

import {
  CsvWriter,
  ELEMENTS_FILENAME,
  PROPERTIES_FILENAME,
  RELATIONS_FILENAME,
  csvFileName,
  sortConcepts,
} from '../src/index.ts';

const model: ArchimateModel = {
  ...createModel('The Main Model'),
  id: '0a9d34ab',
  purpose: 'This is the Documentation',
};

describe('CSVExporterTests', () => {
  it('testCreateHeader, with semicolon, with tab', () => {
    expect(new CsvWriter().header(['One', 'Two', 'Three'])).toBe('"One","Two","Three"');
    expect(new CsvWriter({ delimiter: ';' }).header(['One', 'Two', 'Three'])).toBe(
      '"One";"Two";"Three"',
    );
    expect(new CsvWriter({ delimiter: '\t' }).header(['One', 'Two', 'Three'])).toBe(
      '"One"\t"Two"\t"Three"',
    );
  });

  it('testNormalise', () => {
    const writer = new CsvWriter();
    expect(writer.normalise('Hello\nWorld\r\nWith\rSome\tThings')).toBe(
      'Hello\nWorld\r\nWith\rSome Things',
    );
    expect(writer.normalise('Hello World With Some Things')).toBe('Hello World With Some Things');
    expect(writer.normalise('"Hello World"')).toBe('""Hello World""');
  });

  it('testNormalise_StripNewLinesTrue', () => {
    const writer = new CsvWriter({ stripNewlines: true });
    expect(writer.normalise('Hello\nWorld\r\nWith\rSome\tThings')).toBe(
      'Hello World With Some Things',
    );
    expect(writer.normalise('Hello World With Some Things')).toBe('Hello World With Some Things');
  });

  it('testSurroundWithQuotes', () => {
    expect(new CsvWriter().quote('Hello World')).toBe('"Hello World"');
    const excel = new CsvWriter({ excelCompatible: true });
    expect(excel.quote(' Hello World')).toBe('"="" Hello World"""');
    expect(excel.quote('0123')).toBe('"=""0123"""');
  });

  it('testNeedsLeadingCharHack', () => {
    const writer = new CsvWriter();
    for (const value of [undefined, '', 'Hello World', '   Hello World', '0123']) {
      expect(writer.needsLeadingCharHack(value)).toBe(false);
    }
    const excel = new CsvWriter({ excelCompatible: true });
    expect(excel.needsLeadingCharHack(undefined)).toBe(false);
    expect(excel.needsLeadingCharHack('')).toBe(false);
    expect(excel.needsLeadingCharHack('Hello World')).toBe(false);
    expect(excel.needsLeadingCharHack('   Hello World')).toBe(true);
    expect(excel.needsLeadingCharHack('0123')).toBe(true);
  });

  it('testNeedsLeadingCharFormulaHack', () => {
    const writer = new CsvWriter();
    for (const value of [undefined, '', 'Hello World', '   Hello World', '0123']) {
      expect(writer.needsLeadingCharFormulaHack(value)).toBe(false);
    }
    const excel = new CsvWriter({ excelCompatible: true });
    expect(excel.needsLeadingCharFormulaHack(undefined)).toBe(false);
    expect(excel.needsLeadingCharFormulaHack('')).toBe(false);
    expect(excel.needsLeadingCharFormulaHack('Hello World')).toBe(false);
    for (const value of ['=cmd', '+0123', '-0123', '@0123']) {
      expect(excel.needsLeadingCharFormulaHack(value)).toBe(true);
    }
  });

  it('testCreateModelRow, with semicolon, with tab', () => {
    expect(new CsvWriter().modelRow(model)).toBe(
      '"0a9d34ab","ArchimateModel","The Main Model","This is the Documentation",""',
    );
    expect(new CsvWriter({ delimiter: ';' }).modelRow(model)).toBe(
      '"0a9d34ab";"ArchimateModel";"The Main Model";"This is the Documentation";""',
    );
    expect(new CsvWriter({ delimiter: '\t' }).modelRow(model)).toBe(
      '"0a9d34ab"\t"ArchimateModel"\t"The Main Model"\t"This is the Documentation"\t""',
    );
  });

  it('testCreateElementRow', () => {
    const element = createObject('BusinessActor', {
      id: 'a1234567',
      name: 'The Main Man',
      documentation: 'This is the Documentation',
    });
    expect(new CsvWriter().elementRow(element, 'Profile')).toBe(
      '"a1234567","BusinessActor","The Main Man","This is the Documentation","Profile"',
    );
  });

  it('testCreateElementRow_WithNewLinesStripped', () => {
    const element = createObject('BusinessActor', {
      id: 'd452fda',
      name: 'The Main Man',
      documentation: 'This is the\r\nDocumentation',
    });
    expect(new CsvWriter({ stripNewlines: true }).elementRow(element, '')).toBe(
      '"d452fda","BusinessActor","The Main Man","This is the Documentation",""',
    );
  });

  it('testCreateElementRow_WithLeadingCharsHack', () => {
    const element = createObject('BusinessActor', {
      id: '087dfa23',
      name: '  The Main Man',
      documentation: '0123',
    });
    expect(new CsvWriter({ excelCompatible: true }).elementRow(element, '')).toBe(
      '"=""087dfa23""","BusinessActor","=""  The Main Man""","=""0123""",""',
    );
  });

  it('testCreateRelationshipRow', () => {
    const relation = createObject('AccessRelationship', {
      id: '56435fd6',
      name: 'My relation',
      documentation: 'This is the Documentation',
      source: 'cfde5463e',
      target: 'b1234dff',
    });
    expect(new CsvWriter().relationshipRow(relation, 'Profile')).toBe(
      '"56435fd6","AccessRelationship","My relation","This is the Documentation","cfde5463e","b1234dff","Profile"',
    );
  });

  it('testCreatePropertyRow_Property and _String', () => {
    expect(new CsvWriter().propertyRow('1234567a', 'Some key', 'Some value')).toBe(
      '"1234567a","Some key","Some value"',
    );
    expect(new CsvWriter().propertyRow('1234567a', 'strength', '12')).toBe(
      '"1234567a","strength","12"',
    );
  });

  it('testSort', () => {
    const element1 = createObject('Device', { name: 'AA' });
    const element2 = createObject('BusinessActor', { name: 'ZZ' });
    const element3 = createObject('BusinessActor', { name: 'AA' });
    const element4 = createObject('ApplicationCollaboration', { name: 'ZZ' });
    const sorted = sortConcepts([element1, element2, element3, element4]);
    expect(sorted).toEqual([element4, element3, element2, element1]);
  });

  it('testCreateElementsFileName, RelationsFileName, PropertiesFileName', () => {
    expect(csvFileName('', ELEMENTS_FILENAME)).toBe('elements.csv');
    expect(csvFileName('12345-', ELEMENTS_FILENAME)).toBe('12345-elements.csv');
    expect(csvFileName('', RELATIONS_FILENAME)).toBe('relations.csv');
    expect(csvFileName('12345-', RELATIONS_FILENAME)).toBe('12345-relations.csv');
    expect(csvFileName('', PROPERTIES_FILENAME)).toBe('properties.csv');
    expect(csvFileName('12345-', PROPERTIES_FILENAME)).toBe('12345-properties.csv');
  });
});
