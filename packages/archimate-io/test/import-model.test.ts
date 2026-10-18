// Archi's tests of its model importer, translated (MIT, see THIRD_PARTY_NOTICES.md):
//   tests/com.archimatetool.modelimporter.tests/src/com/archimatetool/modelimporter/
//     ModelImporterTests.java   importModel_Initialised, doImport_Update, doImport_UpdateAll,
//                               doImport_NoUpdate
// with Archi's test model test.archimate, read from the submodule. The target of the first two is
// a new model with one view (ArchimateTestModel.createNewModel); that of the third is the test
// model itself, edited.

import { describe, expect, it } from 'vitest';

import {
  createModel,
  createObject,
  importModel,
  type ArchimateModel,
  type Folder,
} from '@webarchi/core';

import { loadArchimateFile } from '../src/index.ts';
import { readArchiTestModel } from './archi-test-models.ts';

function testModel(): ArchimateModel {
  return loadArchimateFile(new TextEncoder().encode(readArchiTestModel('importer'))).model;
}

/** ArchimateTestModel.createNewModel: the default folders and one view. */
function newModel(name: string, purpose: string): ArchimateModel {
  const model = createModel(name);
  return {
    ...model,
    purpose,
    folders: model.folders.map((folder) =>
      folder.type === 'diagrams'
        ? { ...folder, elements: [createObject('ArchimateDiagramModel', { name: 'View' })] }
        : folder,
    ),
  };
}

function folder(model: ArchimateModel, type: string): Folder {
  const found = model.folders.find((candidate) => candidate.type === type);
  if (found === undefined) {
    throw new Error(`no ${type} folder`);
  }
  return found;
}

function concept(container: Folder, index: number) {
  const found = container.elements[index];
  if (found === undefined || !('documentation' in found) || !('properties' in found)) {
    throw new Error(`no concept at ${String(index)}`);
  }
  return found;
}

describe('ModelImporterTests', () => {
  it('importModel_Initialised: an import neither updates nor updates all by default', () => {
    const target = testModel();
    const edited = { ...target, name: 'My Model' };
    const result = importModel(
      { model: edited, images: new Map() },
      { model: testModel(), images: new Map() },
    );
    expect(result.model.name).toBe('My Model');
  });

  it('doImport_Update', () => {
    const result = importModel(
      { model: newModel('My Model', 'My Purpose'), images: new Map() },
      { model: testModel(), images: new Map() },
      { update: true },
    );
    const model = result.model;

    // The model root stays as it was.
    expect(model.name).toBe('My Model');
    expect(model.purpose).toBe('My Purpose');
    expect(model.properties).toHaveLength(0);

    // The top-level folder stays as it was.
    const business = folder(model, 'business');
    expect(business.documentation).toBe('');
    expect(business.properties).toHaveLength(0);

    // A concept in the top folder.
    const element1 = concept(business, 0);
    expect(element1.name).toBe('BR2');
    expect(element1.documentation).toBe('BR2 Documentation');
    expect(element1.properties).toHaveLength(1);

    // The sub-folder is added with its documentation and properties.
    const sub = business.folders[0];
    expect(sub?.name).toBe('Folder1');
    expect(sub?.documentation).toBe('Folder1 Documentation');
    expect(sub?.properties).toHaveLength(1);
    expect(sub?.elements).toHaveLength(2);

    // The concepts in the sub-folder.
    if (sub === undefined) {
      throw new Error('no sub-folder');
    }
    const element2 = concept(sub, 0);
    expect(element2.name).toBe('BA1');
    expect(element2.documentation).toBe('BA1 Documentation');
    expect(element2.properties).toHaveLength(1);
    const element3 = concept(sub, 1);
    expect(element3.name).toBe('BR1');
    expect(element3.documentation).toBe('BR1 Documentation');
    expect(element3.properties).toHaveLength(1);

    // The relationship.
    const relation1 = concept(folder(model, 'relations'), 0);
    expect(relation1.name).toBe('Rel1');
    expect(relation1.documentation).toBe('Rel1 Documentation');
    expect(relation1.properties).toHaveLength(1);

    // The views: the new model's and the two of the test model.
    expect(folder(model, 'diagrams').elements).toHaveLength(3);
  });

  it('doImport_UpdateAll', () => {
    const result = importModel(
      { model: newModel('My Model', 'My Purpose'), images: new Map() },
      { model: testModel(), images: new Map() },
      { update: true, updateAll: true },
    );
    const model = result.model;

    // The model root is updated.
    expect(model.name).toBe('Test Model');
    expect(model.purpose).toBe('Test Purpose');
    expect(model.properties).toHaveLength(1);

    // The top-level folder is updated.
    const business = folder(model, 'business');
    expect(business.documentation).toBe('Business Documentation');
    expect(business.properties).toHaveLength(1);
  });

  it('doImport_NoUpdate', () => {
    const original = testModel();
    const rename = (container: Folder, index: number): Folder['elements'][number] => {
      const found = container.elements[index];
      if (found === undefined) {
        throw new Error('missing');
      }
      return {
        ...found,
        name: `My ${found.name}`,
        documentation: 'My Documentation',
      };
    };
    const business = folder(original, 'business');
    const sub = business.folders[0];
    if (sub === undefined) {
      throw new Error('no sub-folder');
    }
    const editedSub: Folder = {
      ...sub,
      name: 'My Folder',
      documentation: 'My Documentation',
      elements: [rename(sub, 0), rename(sub, 1)],
    };
    const editedBusiness: Folder = {
      ...business,
      documentation: 'My Documentation',
      folders: [editedSub],
      elements: [rename(business, 0)],
    };
    const relations = folder(original, 'relations');
    const target: ArchimateModel = {
      ...original,
      name: 'My Model',
      purpose: 'My Purpose',
      folders: original.folders.map((each) =>
        each.type === 'business'
          ? editedBusiness
          : each.type === 'relations'
            ? { ...relations, elements: [rename(relations, 0)] }
            : each,
      ),
    };

    const model = importModel(
      { model: target, images: new Map() },
      { model: testModel(), images: new Map() },
    ).model;

    // The model root stays as it was.
    expect(model.name).toBe('My Model');
    expect(model.purpose).toBe('My Purpose');
    expect(model.properties).toHaveLength(1);

    // The business folder.
    const businessAfter = folder(model, 'business');
    expect(businessAfter.documentation).toBe('My Documentation');
    expect(businessAfter.properties).toHaveLength(1);

    // Element 1.
    const element1 = concept(businessAfter, 0);
    expect(element1.name).toBe('My BR2');
    expect(element1.documentation).toBe('My Documentation');
    expect(element1.properties).toHaveLength(1);

    // The sub-folder.
    const subAfter = businessAfter.folders[0];
    expect(subAfter?.name).toBe('My Folder');
    expect(subAfter?.documentation).toBe('My Documentation');
    expect(subAfter?.properties).toHaveLength(1);
    expect(subAfter?.elements).toHaveLength(2);
    if (subAfter === undefined) {
      throw new Error('no sub-folder');
    }
    expect(concept(subAfter, 0)).toMatchObject({
      name: 'My BA1',
      documentation: 'My Documentation',
    });
    expect(concept(subAfter, 0).properties).toHaveLength(1);
    expect(concept(subAfter, 1)).toMatchObject({
      name: 'My BR1',
      documentation: 'My Documentation',
    });
    expect(concept(subAfter, 1).properties).toHaveLength(1);

    // The relationship.
    const relation1 = concept(folder(model, 'relations'), 0);
    expect(relation1).toMatchObject({ name: 'My Rel1', documentation: 'My Documentation' });
    expect(relation1.properties).toHaveLength(1);

    // The views.
    expect(folder(model, 'diagrams').elements).toHaveLength(2);
  });
});
