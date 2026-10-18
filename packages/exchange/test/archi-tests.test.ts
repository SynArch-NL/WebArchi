// Archi's tests of the exchange format, translated (MIT, see THIRD_PARTY_NOTICES.md):
//   tests/org.opengroup.archimate.xmlexchange.tests/src/org/opengroup/archimate/xmlexchange/
//     XMLExchangeUtilsTests.java   testGetNegativeOffsetForDiagram
//     XMLModelExporterTests.java   testExportModel
//     XMLModelImporterTests.java   testArchimateModelExists, testArchimateModelHasCorrectElementsAndRelations,
//                                  testImportValid, testArchimateModelHasConnectionWithBendpoints
// with the fixtures Sample1.xml and bendpoint.test.xml of Archi's test data. Archi's test of the
// export also asserts that the XSD files were copied next to the file, an option that WebArchi
// does not have.

import { describe, expect, it } from 'vitest';

import { checkModel, createObject, type ArchimateDiagramModel } from '@webarchi/core';

import {
  negativeOffsetForDiagram,
  parseExchangeXml,
  validateExchangeXml,
  writeExchangeXml,
} from '../src/index.ts';
import { archisurance, readArchiExchangeTestData } from './support.ts';

function view(children: ArchimateDiagramModel['children']): ArchimateDiagramModel {
  return createObject('ArchimateDiagramModel', { children });
}

function group(x: number, y: number) {
  return createObject('DiagramModelGroup', {
    bounds: createObject('Bounds', { x, y, width: 100, height: 100 }),
  });
}

function note(x: number, y: number) {
  return createObject('DiagramModelNote', {
    bounds: createObject('Bounds', { x, y, width: 100, height: 100 }),
  });
}

describe('XMLExchangeUtilsTests', () => {
  it('testGetNegativeOffsetForDiagram', () => {
    expect(negativeOffsetForDiagram(view([group(10, 10)]))).toEqual({ x: 0, y: 0 });
    expect(negativeOffsetForDiagram(view([group(10, 10), note(0, 0)]))).toEqual({ x: 0, y: 0 });
    expect(negativeOffsetForDiagram(view([group(-10, -300), note(-100, -200)]))).toEqual({
      x: -100,
      y: -300,
    });
  });
});

describe('XMLModelExporterTests', () => {
  it('testExportModel', async () => {
    const xml = writeExchangeXml(archisurance(), {
      language: 'en',
      organizations: true,
      metadata: {
        creator: 'Phil Beauvoir',
        date: '2015-01-21 17:50',
        description: 'Test the Archisurance Exchange Model',
        language: 'en',
        subject: 'ArchiMate, Testing',
        title: 'Archisurance Test Exchange Model',
      },
    });
    const validation = await validateExchangeXml(xml);
    expect(validation.issues).toEqual([]);
    expect(validation.valid).toBe(true);
  });
});

describe('XMLModelImporterTests', () => {
  it('testArchimateModelExists', () => {
    const model = parseExchangeXml(readArchiExchangeTestData('Sample1.xml'));
    expect(checkModel(model)).toEqual([]);
    expect(model.folders.length).toBeGreaterThan(0);
    expect(model.name).toBe('Test');
  });

  it('testArchimateModelHasCorrectElementsAndRelations', () => {
    const model = parseExchangeXml(readArchiExchangeTestData('Sample1.xml'));
    const business = model.folders.find((folder) => folder.type === 'business');
    const relations = model.folders.find((folder) => folder.type === 'relations');
    expect(business?.elements).toHaveLength(2);
    expect(relations?.elements).toHaveLength(1);
    const [element1, element2] = business?.elements ?? [];
    expect(element1?.eClass).toBe('BusinessRole');
    expect(element2?.eClass).toBe('BusinessProcess');
    const relation = relations?.elements[0];
    expect(relation?.eClass).toBe('AssignmentRelationship');
    expect(relation).toMatchObject({ source: element1?.id, target: element2?.id });
  });

  it('testImportValid', () => {
    const xml = writeExchangeXml(archisurance(), { language: 'en', organizations: true });
    const model = parseExchangeXml(xml);
    expect(checkModel(model)).toEqual([]);
  });

  it('testArchimateModelHasConnectionWithBendpoints', () => {
    const model = parseExchangeXml(readArchiExchangeTestData('bendpoint.test.xml'));
    const views = model.folders.find((folder) => folder.type === 'diagrams')?.elements ?? [];
    expect(views).toHaveLength(1);
    const dm = views[0] as ArchimateDiagramModel;
    expect(dm.name).toBe('View');
    const connections = dm.children.flatMap((child) =>
      'sourceConnections' in child ? child.sourceConnections : [],
    );
    expect(connections).toHaveLength(2);
    for (const connection of connections) {
      expect(connection.bendpoints).toHaveLength(1);
    }
  });
});
