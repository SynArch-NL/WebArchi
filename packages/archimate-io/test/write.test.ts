import { readFileSync } from 'node:fs';

import { createModel, createObject, indexModel, type ArchimateModel } from '@webarchi/core';
import { strToU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  ArchimateWriteError,
  loadArchimateFile,
  readArchimateFile,
  serializeArchimateXml,
  writeArchimateFile,
} from '../src/index.ts';
import { parseArchimateXml } from '../src/parse.ts';
import { readArchiTestData, readArchiTestModel, type ArchiTestModel } from './archi-test-models.ts';

const FIXTURES = new URL('fixtures/archi-5.5/', import.meta.url);

/** A file as text with LF line ends (Archi writes the line ends of its platform). */
const lf = (text: string) => text.replace(/\r\n/g, '\n');

function fixture(name: string): string {
  return lf(readFileSync(new URL(name, FIXTURES), 'utf8'));
}

/** Leaves out the random IDs of the default folders that Archi and WebArchi add. */
const withoutNewIds = (text: string) => text.replace(/id="id-[0-9a-f]{32}"/g, 'id="(new)"');

function firstDifference(expected: string, actual: string): string | undefined {
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const index = expectedLines.findIndex((line, position) => line !== actualLines[position]);
  return index < 0 && expectedLines.length === actualLines.length
    ? undefined
    : `line ${String(index + 1)}: expected ${JSON.stringify(expectedLines[index])}, got ${JSON.stringify(actualLines[index])}`;
}

const READABLE_MODELS: readonly ArchiTestModel[] = [
  'archisurance',
  'copySnapshot',
  'deleteHandler',
  'findReplace',
  'testModel1',
  'importer',
];

const NAMESPACES =
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate"';

describe('serializeArchimateXml', () => {
  it.each(READABLE_MODELS)('writes %s byte for byte as Archi saved it', (name) => {
    const text = lf(readArchiTestModel(name));
    const written = serializeArchimateXml(parseArchimateXml(text).model);
    expect(firstDifference(text, written)).toBeUndefined();
  });

  it.each(['edge-cases', 'legacy-names', 'text-escaping', 'archimate2', 'version-4.4'])(
    'writes what Archi 5.5 saved for the %s fixture',
    (name) => {
      const saved = fixture(`${name}.saved.archimate`);
      // Reading Archi's file and writing it again gives the same bytes.
      expect(
        firstDifference(saved, serializeArchimateXml(parseArchimateXml(saved).model)),
      ).toBeUndefined();
      // Opening the input as Archi does and writing it gives what Archi saved.
      const loaded = loadArchimateFile(strToU8(fixture(`${name}.archimate`)));
      expect(
        firstDifference(withoutNewIds(saved), withoutNewIds(serializeArchimateXml(loaded.model))),
      ).toBeUndefined();
    },
  );

  it('writes the line separator that is asked for', () => {
    const text = lf(readArchiTestModel('testModel1'));
    const model = parseArchimateXml(text).model;
    expect(serializeArchimateXml(model, { lineSeparator: '\r\n' })).toBe(
      text.replace(/\n/g, '\r\n'),
    );
  });

  it('writes the model version of Archi and the xsi namespace only when it is used', () => {
    const model = { ...createModel('Empty', { newId: () => 'id' }), version: '4.0.0' };
    const xml = serializeArchimateXml(model);
    expect(xml.split('\n')[1]).toBe(
      '<archimate:model xmlns:archimate="http://www.archimatetool.com/archimate" name="Empty" id="id" version="5.0.0">',
    );
  });

  it('leaves out values equal to their default and keeps empty strings of unset attributes', () => {
    const model = parseArchimateXml(
      `<archimate:model ${NAMESPACES} name="M" id="m" version="5.0.0">
        <folder name="Views" id="f" type="diagrams">
          <element xsi:type="archimate:ArchimateDiagramModel" id="v" name="">
            <child xsi:type="archimate:Note" id="n" alpha="255" fillColor="" textAlignment="1"><bounds x="0" width="-1"/></child>
          </element>
        </folder>
      </archimate:model>`,
    ).model;
    expect(serializeArchimateXml(model)).toContain(
      [
        '    <element xsi:type="archimate:ArchimateDiagramModel" id="v">',
        '      <child xsi:type="archimate:Note" id="n" textAlignment="1" fillColor="">',
        '        <bounds/>',
        '      </child>',
      ].join('\n'),
    );
  });

  it('escapes attributes and text as Archi does and leaves out characters that XML forbids', () => {
    const model: ArchimateModel = {
      ...createModel('Name', { newId: () => 'id' }),
      name: 'a&b<c>d"e\'f\ng\rh\ti]]>j\u0001k\uD800l😀',
      purpose: 'a&b<c>d"e\'f\ng\rh\ti]]>j]>k\u000Bl😀',
    };
    const xml = serializeArchimateXml(model);
    expect(xml).toContain('name="a&amp;b&lt;c>d&quot;e\'f&#xA;g&#xD;h&#x9;i]]>jkl😀"');
    expect(xml).toContain("<purpose>a&amp;b&lt;c>d&quot;e'f\ng&#xD;h\ti]]&gt;j]>kl😀</purpose>");
    // What is written reads back, apart from the forbidden characters.
    const read = parseArchimateXml(xml).model;
    expect(read.name).toBe('a&b<c>d"e\'f\ng\rh\ti]]>jkl😀');
    expect(read.purpose).toBe('a&b<c>d"e\'f\ng\rh\ti]]>j]>kl😀');
  });

  it("uses the default of Archi's Java code for the text position of connections", () => {
    const xml = readArchiTestModel('archisurance');
    const connections = [...indexModel(parseArchimateXml(xml).model).byId.values()].filter(
      (object) => object.eClass === 'DiagramModelArchimateConnection',
    );
    // Connections without textPosition are in the middle (1), not at the source (0).
    expect(
      connections.some(
        (connection) => 'textPosition' in connection && connection.textPosition === 1,
      ),
    ).toBe(true);
    const zero = createObject('DiagramModelConnection', { id: 'c', textPosition: 0 });
    const one = createObject('DiagramModelConnection', { id: 'c' });
    expect(one.textPosition).toBe(1);
    expect(zero.textPosition).toBe(0);
  });
});

describe('large models', () => {
  // 150,000 objects: more than the default 5 seconds on a loaded machine.
  it('writes a folder with more objects than a function call takes arguments', () => {
    const base = createModel('Big', { newId: () => 'unused' });
    const elements = Array.from({ length: 150_000 }, (_, index) =>
      createObject('BusinessActor', { id: `a${String(index)}` }),
    );
    const model: ArchimateModel = {
      ...base,
      folders: base.folders.map((folder) =>
        folder.type === 'business' ? { ...folder, elements } : folder,
      ),
    };
    const xml = serializeArchimateXml(model);
    // The declaration, the model, nine folders (Business with a start and an end tag), the
    // elements, and the empty text after the last line end.
    expect(xml.split('\n')).toHaveLength(150_000 + 14);
    expect(parseArchimateXml(xml).model.folders[1]?.elements).toHaveLength(150_000);
  }, 30_000);
});

describe('writeArchimateFile', () => {
  it('writes plain XML when the model uses none of the images', () => {
    const text = lf(readArchiTestModel('archisurance'));
    const model = parseArchimateXml(text).model;
    const bytes = writeArchimateFile(model, new Map([['images/unused.png', new Uint8Array(4)]]));
    expect(new TextDecoder().decode(bytes)).toBe(text);
  });

  it('writes an archive with the model and the images it uses, the same for the same model', () => {
    const zipped = readArchiTestData('models/model_zipped.archimate');
    const file = readArchimateFile(zipped);
    const images = new Map([...file.images, ['images/unused.png', new Uint8Array([1, 2, 3])]]);
    const bytes = writeArchimateFile(file.model, images);
    expect(Object.keys(unzipSync(bytes))).toEqual([
      'model.xml',
      'images/_Mpy0QJbjEeOMRJdWZYcr1g.png',
      'images/_F9Ip0Jb1EeOiBL92y1mEug.jpg',
    ]);
    expect(Buffer.compare(writeArchimateFile(file.model, images), bytes)).toBe(0);

    const again = readArchimateFile(bytes);
    expect(again.model).toEqual({ ...file.model, version: '5.0.0' });
    for (const [path, image] of file.images) {
      expect(Buffer.compare(again.images.get(path) ?? new Uint8Array(0), image)).toBe(0);
    }
  });

  it('puts only images of the images folder in an archive', () => {
    const model = parseArchimateXml(
      `<archimate:model ${NAMESPACES} name="M" id="m" version="5.0.0">
        <folder name="Views" id="f" type="diagrams">
          <element xsi:type="archimate:ArchimateDiagramModel" id="v">
            <child xsi:type="archimate:DiagramModelImage" id="i1" imagePath="model.xml"/>
            <child xsi:type="archimate:DiagramModelImage" id="i2" imagePath="other/x.png"/>
            <child xsi:type="archimate:DiagramModelImage" id="i3" imagePath="images/a.png"/>
          </element>
        </folder>
      </archimate:model>`,
    ).model;
    const image = new Uint8Array([1, 2, 3]);
    const images = new Map([
      ['model.xml', image],
      ['other/x.png', image],
      ['images/a.png', image],
    ]);
    expect(Object.keys(unzipSync(writeArchimateFile(model, images)))).toEqual([
      'model.xml',
      'images/a.png',
    ]);
  });

  it('refuses a model with problems, as Archi refuses to save it', () => {
    const model = createModel('Broken', { newId: () => 'id' });
    let error: unknown;
    try {
      writeArchimateFile(model);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ArchimateWriteError);
    expect((error as ArchimateWriteError).issues[0]?.code).toBe('DuplicateIdentifier');
  });

  it('writes an ID that only an address cannot hold, and the reading names it (issue #326)', () => {
    // A model that exists holds the ID; the rule is asked where an ID comes in (ADR-0007).
    for (const id of ['.', '..', 'a'.repeat(201)]) {
      const empty = createModel('Stored', {
        newId: (() => {
          let n = 0;
          return () => `id-${String(++n)}`;
        })(),
      });
      const model: ArchimateModel = {
        ...empty,
        folders: empty.folders.map((folder) =>
          folder.type === 'business'
            ? { ...folder, elements: [createObject('BusinessActor', { id, name: 'Actor' })] }
            : folder,
        ),
      };
      const loaded = loadArchimateFile(writeArchimateFile(model));
      expect(indexModel(loaded.model).byId.has(id), id).toBe(true);
      expect(loaded.modelCheck.map((issue) => [issue.code, issue.objectId])).toEqual([
        ['InvalidIdentifier', id],
      ]);
    }
  });

  it('refuses an ID that no file can hold (issue #326)', () => {
    const empty = createModel('Stored', {
      newId: (() => {
        let n = 0;
        return () => `id-${String(++n)}`;
      })(),
    });
    const model: ArchimateModel = {
      ...empty,
      folders: empty.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [createObject('BusinessActor', { id: 'a b', name: 'Actor' })] }
          : folder,
      ),
    };
    expect(() => writeArchimateFile(model)).toThrow(ArchimateWriteError);
  });
});
