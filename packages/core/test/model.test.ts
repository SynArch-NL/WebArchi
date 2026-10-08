import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  addDefaultFolders,
  allFeatures,
  allSuperTypes,
  containedObjects,
  createModel,
  createObject,
  defaultFolderType,
  folderTypeLabel,
  indexModel,
  isValidRelationship,
  mapModel,
  relationshipGraphOf,
  topFolder,
  visitModel,
  type ArchimateModel,
  type ModelObject,
} from '../src/index.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

/** Names of the features of a class in the order of allFeatures. */
function featureNames(className: string): string[] {
  return allFeatures(className).map((feature) => feature.name);
}

/** XML names of the features of a class in the order of allFeatures. */
function xmlFeatureNames(className: string): string[] {
  return allFeatures(className).map((feature) => feature.xmlName ?? feature.name);
}

describe('feature order', () => {
  it('lists the supertypes in EMF order', () => {
    expect(allSuperTypes('BusinessEvent')).toEqual([
      'Adapter',
      'Nameable',
      'Identifier',
      'Features',
      'ArchimateModelObject',
      'Cloneable',
      'Documentable',
      'Properties',
      'Profiles',
      'ArchimateConcept',
      'ArchimateElement',
      'BusinessElement',
      'BehaviorElement',
    ]);
  });

  it('lists inherited features before the own ones', () => {
    expect(featureNames('BusinessEvent')).toEqual([
      'name',
      'id',
      'features',
      'documentation',
      'properties',
      'profiles',
    ]);
    expect(featureNames('AccessRelationship')).toEqual([
      'name',
      'id',
      'features',
      'documentation',
      'properties',
      'profiles',
      'source',
      'target',
      'accessType',
    ]);
  });

  it('matches the attribute order of a model saved by Archi', () => {
    // Every XML attribute list in Archisurance must follow the feature order of its class.
    const xml = readFileSync(ARCHISURANCE, 'utf8');
    const xmlNames = new Map([
      ['DiagramObject', 'DiagramModelArchimateObject'],
      ['Connection', 'DiagramModelArchimateConnection'],
      ['Group', 'DiagramModelGroup'],
      ['Note', 'DiagramModelNote'],
      ['DiagramModelReference', 'DiagramModelReference'],
    ]);
    const mismatches: string[] = [];
    let checked = 0;
    for (const match of xml.matchAll(/<\w+ xsi:type="archimate:(\w+)"([^>]*?)\/?>/g)) {
      const xmlType = match[1] ?? '';
      const className = xmlNames.get(xmlType) ?? xmlType;
      const order = xmlFeatureNames(className);
      const attributes = [...(match[2] ?? '').matchAll(/ (\w+)="/g)].map((item) => item[1] ?? '');
      const positions = attributes.map((name) => order.indexOf(name));
      if (
        positions.some((position, index) => position < 0 || position < (positions[index - 1] ?? -1))
      ) {
        mismatches.push(`${className}: ${attributes.join(', ')}`);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
    expect(mismatches).toEqual([]);
  });
});

describe('createObject', () => {
  it('gives a concept a new ID, an empty name, and empty lists', () => {
    const actor = createObject('BusinessActor', { name: 'Customer' });
    expect(actor).toEqual({
      eClass: 'BusinessActor',
      name: 'Customer',
      id: expect.stringMatching(/^id-[0-9a-f]{32}$/) as unknown,
      features: [],
      documentation: '',
      properties: [],
      profiles: [],
    });
  });

  it('applies the EMF defaults of diagram objects, bounds, folders, and profiles', () => {
    expect(createObject('DiagramModelArchimateObject', {}, { newId: () => 'o1' })).toMatchObject({
      id: 'o1',
      alpha: 255,
      lineWidth: 1,
      textAlignment: 2,
      textPosition: 0,
      imagePosition: 2,
      type: 0,
      children: [],
      sourceConnections: [],
      targetConnections: [],
    });
    expect(createObject('Bounds')).toEqual({ eClass: 'Bounds', x: 0, y: 0, width: -1, height: -1 });
    expect(createObject('Folder', {}, { newId: () => 'f1' })).toMatchObject({ type: 'user' });
    expect(createObject('Profile', {}, { newId: () => 'p1' })).toMatchObject({
      specialization: true,
    });
  });

  it('leaves attributes without a default unset', () => {
    const object = createObject('DiagramModelArchimateObject', {}, { newId: () => 'o1' });
    expect('fillColor' in object).toBe(false);
    expect('bounds' in object).toBe(false);
  });

  it('refuses abstract classes', () => {
    expect(() => createObject('ArchimateConcept' as 'BusinessActor')).toThrow(
      'ArchimateConcept is abstract',
    );
  });
});

describe('folders', () => {
  it('creates a model with Archi’s default folders', () => {
    let next = 0;
    const model = createModel('Test', { newId: () => `id-${String(++next)}` });
    expect(model).toMatchObject({ eClass: 'ArchimateModel', name: 'Test', version: '5.0.0' });
    expect(model.folders.map((folder) => [folder.type, folder.name])).toEqual([
      ['strategy', 'Strategy'],
      ['business', 'Business'],
      ['application', 'Application'],
      ['technology', 'Technology & Physical'],
      ['motivation', 'Motivation'],
      ['implementation_migration', 'Implementation & Migration'],
      ['other', 'Other'],
      ['relations', 'Relations'],
      ['diagrams', 'Views'],
    ]);
    expect(topFolder(model, 'diagrams')?.name).toBe(folderTypeLabel('diagrams'));
  });

  it('places every concept and view in a top folder as Archi does', () => {
    expect(defaultFolderType('BusinessActor')).toBe('business');
    expect(defaultFolderType('Product')).toBe('business');
    expect(defaultFolderType('Equipment')).toBe('technology');
    expect(defaultFolderType('Junction')).toBe('other');
    expect(defaultFolderType('Location')).toBe('other');
    expect(defaultFolderType('Grouping')).toBe('other');
    expect(defaultFolderType('ServingRelationship')).toBe('relations');
    expect(defaultFolderType('ArchimateDiagramModel')).toBe('diagrams');
    expect(defaultFolderType('SketchModel')).toBe('diagrams');
    expect(defaultFolderType('Folder')).toBeUndefined();
    const withoutFolder = [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES].filter(
      (type) => defaultFolderType(type) === undefined,
    );
    expect(withoutFolder).toEqual([]);
  });
});

describe('addDefaultFolders (ArchimateModel.setDefaults)', () => {
  it('inserts the missing default folders at their place and keeps the others', () => {
    let next = 0;
    const options = { newId: () => `id-${String(++next)}` };
    const model = createObject('ArchimateModel', {
      folders: [
        createObject('Folder', { name: 'Mine', id: 'f1' }),
        createObject('Folder', { name: 'Views', id: 'f2', type: 'diagrams' }),
        createObject('Folder', { name: 'Business', id: 'f3', type: 'business' }),
      ],
    });
    const result = addDefaultFolders(model, options);
    expect(result.folders.map((folder) => [folder.type, folder.name, folder.id])).toEqual([
      ['strategy', 'Strategy', 'id-1'],
      ['user', 'Mine', 'f1'],
      ['application', 'Application', 'id-2'],
      ['technology', 'Technology & Physical', 'id-3'],
      ['motivation', 'Motivation', 'id-4'],
      ['implementation_migration', 'Implementation & Migration', 'id-5'],
      ['other', 'Other', 'id-6'],
      ['relations', 'Relations', 'id-7'],
      ['diagrams', 'Views', 'f2'],
      ['business', 'Business', 'f3'],
    ]);
  });

  it('leaves a model with all default folders as it is', () => {
    const model = createModel('Complete');
    expect(addDefaultFolders(model)).toBe(model);
  });
});

describe('containedObjects', () => {
  // 150,000 objects: more than the default 5 seconds on a loaded machine.
  it('handles a folder with more objects than a function call takes arguments', () => {
    const elements = Array.from({ length: 150_000 }, (_, index) =>
      createObject('BusinessActor', { id: `a${String(index)}` }),
    );
    const folder = createObject('Folder', { id: 'big', elements });
    expect(containedObjects(folder)).toHaveLength(150_000);
  }, 30_000);
});

describe('mapModel', () => {
  it('transforms children before their container and keeps unchanged parts', () => {
    const model = createModel('Test', { newId: () => 'x' });
    const visited: string[] = [];
    const same = mapModel(model, (object) => {
      visited.push(object.eClass);
      return object;
    });
    expect(same).toBe(model);
    expect(visited).toEqual([...Array<string>(9).fill('Folder'), 'ArchimateModel']);

    const renamed = mapModel(model, (object) =>
      object.eClass === 'Folder' && object.type === 'other' ? { ...object, name: 'Rest' } : object,
    ) as ArchimateModel;
    expect(renamed).not.toBe(model);
    expect(renamed.folders.map((folder) => folder.name)).toContain('Rest');
    expect(renamed.folders[0]).toBe(model.folders[0]);
  });
});

describe('model index', () => {
  function sampleModel(): ArchimateModel {
    let next = 0;
    const newId = () => `id-${String(++next)}`;
    const model = createModel('Sample', { newId });
    const actor = createObject('BusinessActor', { id: 'actor', name: 'Customer' });
    const role = createObject('BusinessRole', { id: 'role', name: 'Insurant' });
    const assignment = createObject('AssignmentRelationship', {
      id: 'assignment',
      source: 'actor',
      target: 'role',
    });
    const dangling = createObject('ServingRelationship', { id: 'dangling', source: 'actor' });
    const view = createObject('ArchimateDiagramModel', {
      id: 'view',
      name: 'View',
      children: [
        createObject('DiagramModelArchimateObject', {
          id: 'actor-object',
          archimateElement: 'actor',
          bounds: createObject('Bounds', { x: 10, y: 20, width: 120, height: 55 }),
        }),
      ],
    });
    return {
      ...model,
      folders: model.folders.map((folder) => {
        switch (folder.type) {
          case 'business':
            return { ...folder, elements: [actor, role] };
          case 'relations':
            return { ...folder, elements: [assignment, dangling] };
          case 'diagrams':
            return { ...folder, elements: [view] };
          default:
            return folder;
        }
      }),
    };
  }

  it('finds every identifiable object and its container', () => {
    const index = indexModel(sampleModel());
    expect(index.byId.get('actor')?.eClass).toBe('BusinessActor');
    expect(index.byId.get('actor-object')?.eClass).toBe('DiagramModelArchimateObject');
    expect(index.parentId.get('actor-object')).toBe('view');
    const business = index.parentId.get('actor');
    expect(business === undefined ? undefined : index.byId.get(business)?.name).toBe('Business');
    expect(index.duplicateIds).toEqual([]);
  });

  it('reports duplicate IDs', () => {
    const model = sampleModel();
    const duplicate = createObject('BusinessActor', { id: 'actor' });
    const withDuplicate = {
      ...model,
      folders: [...model.folders, createObject('Folder', { id: 'extra', elements: [duplicate] })],
    };
    expect(indexModel(withDuplicate).duplicateIds).toEqual(['actor']);
  });

  it('visits the model in file order', () => {
    const visited: string[] = [];
    visitModel(sampleModel(), (object: ModelObject) => {
      if (object.eClass === 'BusinessActor' || object.eClass === 'Bounds') {
        visited.push(object.eClass);
      }
    });
    expect(visited).toEqual(['BusinessActor', 'Bounds']);
  });

  it('gives the relationship rules the relationships of the model', () => {
    const index = indexModel(sampleModel());
    const graph = relationshipGraphOf(index);
    expect([...graph.outgoing('actor')].map((relationship) => relationship.id)).toEqual([
      'assignment',
    ]);
    const actor = { id: 'actor', type: 'BusinessActor' } as const;
    const assignment = { id: 'assignment', type: 'AssignmentRelationship' } as const;
    // A relationship cannot be connected to its own end.
    expect(isValidRelationship(graph, actor, assignment, 'AssociationRelationship')).toBe(false);
  });
});
