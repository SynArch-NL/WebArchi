// WebArchi's tests of the CSV files beyond Archi's own: the whole files of an export, the
// encodings, the round trip of Archisurance, and the refusals with Archi's messages.

import { describe, expect, it } from 'vitest';

import {
  checkModel,
  createModel,
  createObject,
  visitModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';

import {
  CsvParseError,
  applyCsv,
  csvTexts,
  encodeCsv,
  importCsv,
  parseCsv,
  sortConcepts,
  writeCsv,
} from '../src/index.ts';
import { archisurance, sequentialIds } from './support.ts';

function small(): ArchimateModel {
  const base = createModel('Small "M"', { newId: sequentialIds('f-') });
  const actor = createObject('BusinessActor', {
    id: 'a',
    name: 'Zed',
    documentation: 'Two\r\nlines',
    profiles: ['p'],
    properties: [createObject('Property', { key: 'k', value: 'v\t1' })],
  });
  const role = createObject('BusinessRole', { id: 'b', name: 'Role' });
  const actor2 = createObject('BusinessActor', { id: 'c', name: ' alpha ' });
  const junction = createObject('Junction', { id: 'j', type: 'or' });
  const access = createObject('AccessRelationship', {
    id: 'r1',
    source: 'a',
    target: 'b',
    accessType: 3,
  });
  const association = createObject('AssociationRelationship', {
    id: 'r2',
    source: 'b',
    target: 'j',
  });
  const influence = createObject('InfluenceRelationship', {
    id: 'r3',
    source: 'b',
    target: 'j',
    strength: '+',
  });
  const sub = createObject('Folder', { id: 'sub', name: 'Sub', elements: [actor2] });
  return {
    ...base,
    id: 'm',
    purpose: 'Why',
    properties: [createObject('Property', { key: 'mk', value: 'mv' })],
    profiles: [
      createObject('Profile', { id: 'p', name: 'Customer', conceptType: 'BusinessActor' }),
    ],
    folders: base.folders.map((folder) => {
      switch (folder.type) {
        case 'business':
          return { ...folder, elements: [actor, role], folders: [sub] };
        case 'other':
          return { ...folder, elements: [junction] };
        case 'relations':
          return { ...folder, elements: [access, association, influence] };
        default:
          return folder;
      }
    }),
  };
}

function ids(model: ArchimateModel, test: (object: Record<string, unknown>) => boolean) {
  const found: Record<string, unknown>[] = [];
  visitModel(model, (object: ModelObject) => {
    const fields = object as unknown as Record<string, unknown>;
    if (test(fields)) {
      found.push(fields);
    }
  });
  return found;
}

describe('writeCsv', () => {
  it("writes Archi's three files: sorted rows, special properties, CRLF, no final line end", () => {
    const texts = csvTexts(small());
    expect(texts.elements).toBe(
      [
        '"ID","Type","Name","Documentation","Specialization"',
        '"m","ArchimateModel","Small ""M""","Why",""',
        '"c","BusinessActor"," alpha ","",""',
        '"a","BusinessActor","Zed","Two\r\nlines","Customer"',
        '"b","BusinessRole","Role","",""',
        '"j","Junction","","",""',
      ].join('\r\n'),
    );
    expect(texts.relations).toBe(
      [
        '"ID","Type","Name","Documentation","Source","Target","Specialization"',
        '"r1","AccessRelationship","","","a","b",""',
        '"r2","AssociationRelationship","","","b","j",""',
        '"r3","InfluenceRelationship","","","b","j",""',
      ].join('\r\n'),
    );
    expect(texts.properties).toBe(
      [
        '"ID","Key","Value"',
        '"m","mk","mv"',
        '"a","k","v 1"',
        '"j","Junction_Type","Or"',
        '"r1","Access_Type","ReadWrite"',
        '"r2","Directed","false"',
        '"r3","Influence_Strength","+"',
      ].join('\r\n'),
    );
  });

  it('names the files with the prefix, and writes the delimiter and the options', () => {
    const files = writeCsv(small(), { prefix: 'x-', delimiter: ';', stripNewlines: true });
    expect(files.map((file) => file.name)).toEqual([
      'x-elements.csv',
      'x-relations.csv',
      'x-properties.csv',
    ]);
    const elements = new TextDecoder().decode(files[0]?.bytes);
    expect(elements).toContain('"a";"BusinessActor";"Zed";"Two lines";"Customer"');
  });

  it("encodes as UTF-8, with a byte order mark, or as ANSI, which is UTF-8 in Archi's Java", () => {
    expect([...encodeCsv('é€')]).toEqual([0xc3, 0xa9, 0xe2, 0x82, 0xac]);
    expect([...encodeCsv('é', 'UTF-8 BOM')]).toEqual([0xef, 0xbb, 0xbf, 0xc3, 0xa9]);
    expect([...encodeCsv('é€', 'ANSI')]).toEqual([0xc3, 0xa9, 0xe2, 0x82, 0xac]);
  });

  it("sorts names as Java's trim leaves them: a no-break space stays", () => {
    const sorted = sortConcepts([
      createObject('BusinessActor', { name: '\u00a0Beta' }),
      createObject('BusinessActor', { name: 'Alpha2' }),
      createObject('BusinessActor', { name: ' Alpha1' }),
    ]);
    expect(sorted.map((each) => each.name)).toEqual([' Alpha1', 'Alpha2', '\u00a0Beta']);
  });
});

describe('importCsv', () => {
  it("brings Archisurance's concepts and properties into an empty model", () => {
    const original = archisurance();
    const texts = csvTexts(original);
    const target = createModel('', { newId: sequentialIds('t-') });
    const result = importCsv({ model: target, images: new Map() }, texts, {
      newId: sequentialIds('n-'),
    });
    expect(checkModel(result.model)).toEqual([]);
    expect(result.model.name).toBe(original.name);
    const concepts = (model: ArchimateModel) =>
      ids(model, (object) =>
        /Relationship$|^Business|^Application|^Technology|^Junction/.test(String(object.eClass)),
      )
        .filter(
          (object) => typeof object.id === 'string' && !String(object.eClass).startsWith('Diagram'),
        )
        .map((object) => [
          object.id,
          object.eClass,
          object.name,
          object.source ?? null,
          object.target ?? null,
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(concepts(result.model)).toEqual(concepts(original));
    // Nothing of the views.
    expect(result.model.folders.find((folder) => folder.type === 'diagrams')?.elements).toEqual([]);
    // The status log names what it added.
    expect(result.messages.some((message) => message.code === 'ElementAdded')).toBe(true);
  });

  it("refuses files with Archi's messages", () => {
    const model = createModel('');
    const refuse = (files: Parameters<typeof applyCsv>[1]) => {
      try {
        applyCsv(model, files);
      } catch (error: unknown) {
        if (error instanceof CsvParseError) {
          return error.message;
        }
        throw error;
      }
      return 'accepted';
    };
    const header = '"ID","Type","Name","Documentation","Specialization"\r\n';
    expect(refuse({ elements: '' })).toBe('No element records in file.');
    expect(refuse({ elements: '"Id","Kind"\r\n' })).toBe('Incorrect Header in Elements file');
    expect(refuse({ elements: `${header}"x","Thing","","",""` })).toBe(
      'Type should be of ArchiMate element type',
    );
    expect(refuse({ elements: `${header}"x y","BusinessActor","","",""` })).toBe(
      'Invalid character found in ID: x y',
    );
    expect(refuse({ elements: `${header}"x","BusinessActor",""` })).toContain(
      "Incorrect record size - CSVRecord [comment='null', recordNumber=2, values=[x, BusinessActor, ]]",
    );
    const relations = '"ID","Type","Name","Documentation","Source","Target"\r\n';
    expect(
      refuse({
        elements: `${header}"a","BusinessActor","","",""\r\n"b","BusinessRole","","",""`,
        relations: `${relations}"r","CompositionRelationship","","","b","a"`,
      }),
    ).toBe('Invalid relationship: r');
    expect(refuse({ relations: `${relations}"r","AssignmentRelationship","","","a","z"` })).toBe(
      'Could not find concept: a',
    );
    expect(refuse({ relations: '' })).toBe('Incorrect Header in Relations file');
    expect(refuse({ properties: '"ID","Key","Value"\r\n"nowhere","k","v"' })).toBe(
      'Could not locate concept from Property id: nowhere',
    );
    expect(refuse({ properties: '"ID","Key"' })).toBe('Incorrect record size - {0}');
  });

  it('reads quoted fields across lines, doubled quotes, comments, and white space after a quote', () => {
    expect(parseCsv('# c\r\n"a ""b""","x\ny" ,z\r\n\r\n# d\n"1"\r')).toEqual([
      { number: 1, values: ['a "b"', 'x\ny', 'z'] },
      { number: 2, values: ['1'] },
    ]);
    expect(() => parseCsv('"open')).toThrow('EOF reached before encapsulated token finished');
  });
});
