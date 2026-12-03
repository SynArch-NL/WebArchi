import { nestedFoldersXml } from '@webarchi/core/testing';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { ArchimateParseError, loadArchimateFile, readArchimateFile } from '../src/index.ts';
import { readArchiTestData, readArchiTestModel } from './archi-test-models.ts';

const NAMESPACES =
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate"';

describe('loadArchimateFile (EditorModelManager.loadModel)', () => {
  it('opens a current model as it was read', () => {
    const bytes = strToU8(readArchiTestModel('archisurance'));
    const loaded = loadArchimateFile(bytes);
    expect(loaded.compatibilityHandlers).toEqual([]);
    expect(loaded.model).toEqual(readArchimateFile(bytes).model);
  });

  it('adds the default folders that a model misses', () => {
    let next = 0;
    const loaded = loadArchimateFile(strToU8(readArchiTestModel('compatibility1')), {
      newId: () => `new-${String(++next)}`,
    });
    expect(loaded.model.folders.map((folder) => folder.type)).toEqual([
      'strategy',
      'business',
      'application',
      'technology',
      'motivation',
      'implementation_migration',
      'other',
      'relations',
      'diagrams',
    ]);
    expect(loaded.warnings.map((warning) => warning.code)).toEqual([
      'UnknownFeature',
      'UnknownFeature',
      'LaterModelVersion',
    ]);
  });

  it('runs the compatibility handlers on an older model', () => {
    const xml = `<archimate:model ${NAMESPACES} name="Old" id="m1" version="2.6.0">
      <folder name="Business" id="b" type="business">
        <element xsi:type="archimate:Location" id="l1"/>
      </folder>
    </archimate:model>`;
    const loaded = loadArchimateFile(strToU8(xml));
    expect(loaded.compatibilityHandlers).toEqual([
      'FixDefaultSizesHandler',
      'Archimate2To3Handler',
      'DefaultTextAlignmentHandler',
      'Archimate32Handler',
    ]);
    expect(loaded.model.version).toBe('2.6.0');
    expect(loaded.model.folders.find((folder) => folder.type === 'other')?.elements).toMatchObject([
      { id: 'l1' },
    ]);
  });

  it.each([
    'archisurance',
    'copySnapshot',
    'deleteHandler',
    'findReplace',
    'testModel1',
    'importer',
  ] as const)(
    'finds no problem with the model checker in %s (ModelCheckerTests.checkAll)',
    (name) => {
      expect(loadArchimateFile(strToU8(readArchiTestModel(name))).modelCheck).toEqual([]);
    },
  );

  it('reports the problems that the model checker finds', () => {
    const xml = `<archimate:model ${NAMESPACES} name="Checked" id="m1" version="5.0.0">
      <folder name="Business" id="b" type="business">
        <element xsi:type="archimate:BusinessActor" id="a1"/>
        <element xsi:type="archimate:AssociationRelationship" id="r1" source="a1" target="a1"/>
      </folder>
    </archimate:model>`;
    expect(loadArchimateFile(strToU8(xml)).modelCheck).toEqual([
      {
        code: 'WrongFolder',
        message: "Object is in wrong folder type: '' (r1) is in folder 'Business'",
        objectId: 'r1',
      },
    ]);
  });

  it('rejects an archive whose model nests deeper than the limit, small as the archive is', () => {
    // The file of issue #290: a hundred thousand nested folders are some kilobytes as an archive.
    const archive = zipSync({ 'model.xml': strToU8(nestedFoldersXml(100_000)) }, { level: 9 });
    expect(archive.length).toBeLessThan(20_000);
    let failure: unknown;
    try {
      loadArchimateFile(archive);
    } catch (error: unknown) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(ArchimateParseError);
    const refused = failure as ArchimateParseError;
    expect(refused.issues.map((issue) => issue.code)).toEqual(['NestingTooDeep']);
    // The one refusal that is WebArchi's own: the answer is its sentence.
    expect(refused.ownLimitMessage).toBe('The file nests its elements deeper than 256 levels.');
    // A file that Archi refuses too has no such sentence, also when it nests too deep as well.
    const failureOf = (text: string): ArchimateParseError => {
      try {
        loadArchimateFile(strToU8(text));
      } catch (error: unknown) {
        if (error instanceof ArchimateParseError) {
          return error;
        }
      }
      throw new Error('The file was read');
    };
    expect(failureOf('<not a model/>').ownLimitMessage).toBeUndefined();
    const canvas = failureOf(
      `<canvas:model xmlns:canvas="http://www.archimatetool.com/canvas">${'<a>'.repeat(300)}${'</a>'.repeat(300)}</canvas:model>`,
    );
    expect(canvas.issues.map((issue) => issue.code)).toEqual([
      'UnknownPackage',
      'UnknownClass',
      'NestingTooDeep',
    ]);
    expect(canvas.ownLimitMessage).toBeUndefined();
  }, 60_000);

  it('keeps the images and the archive flag of the file', () => {
    const loaded = loadArchimateFile(readArchiTestData('models/model_zipped.archimate'));
    expect(loaded.archive).toBe(true);
    expect(loaded.images.size).toBe(2);
    expect(loaded.compatibilityHandlers).toEqual([]);
  });
});
