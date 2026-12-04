// The model checker, with the cases of Archi's ModelCheckerTests.

import { describe, expect, it } from 'vitest';

import {
  checkModel,
  createModel,
  createObject,
  type AnyArchimateConcept,
  type AnyDiagramModelObject,
  type ArchimateDiagramModel,
  type ArchimateModel,
  type DiagramModelArchimateConnection,
  type Folder,
  type FolderTypeName,
} from '../src/index.ts';

function newModel(): ArchimateModel {
  let next = 0;
  return createModel('Test', { newId: () => `id-${String(++next)}` });
}

/** The model with `change` applied to its top folder of the given type. */
function changeFolder(
  model: ArchimateModel,
  type: FolderTypeName,
  change: (folder: Folder) => Folder,
): ArchimateModel {
  return {
    ...model,
    folders: model.folders.map((folder) => (folder.type === type ? change(folder) : folder)),
  };
}

function addElements(
  model: ArchimateModel,
  type: FolderTypeName,
  ...elements: (AnyArchimateConcept | ArchimateDiagramModel)[]
): ArchimateModel {
  return changeFolder(model, type, (folder) => ({
    ...folder,
    elements: [...folder.elements, ...elements],
  }));
}

/** A model with a view `dm` that shows `children`. */
function withView(model: ArchimateModel, ...children: AnyDiagramModelObject[]): ArchimateModel {
  return addElements(
    model,
    'diagrams',
    createObject('ArchimateDiagramModel', { id: 'view', name: 'dm', children }),
  );
}

const codes = (model: ArchimateModel) => checkModel(model).map((issue) => issue.code);
const messages = (model: ArchimateModel) => checkModel(model).map((issue) => issue.message);

describe('checkModel (ModelCheckerTests)', () => {
  it('finds no problem in a new model', () => {
    expect(checkModel(newModel())).toEqual([]);
  });

  it('reports a missing identifier (checkModel, checkHasIdentifier)', () => {
    expect(messages({ ...newModel(), id: '' })).toEqual(["No identifier set on 'Test'"]);
    const unnamed = addElements(newModel(), 'business', createObject('BusinessObject', { id: '' }));
    expect(messages(unnamed)).toEqual(["No identifier set on 'Business Object'"]);
  });

  it('reports identifiers with white space, which break the references of a file', () => {
    const model = addElements(
      newModel(),
      'business',
      createObject('BusinessActor', { id: 'an actor', name: 'Actor' }),
    );
    expect(checkModel(model)).toEqual([
      {
        code: 'InvalidIdentifier',
        message: "Identifier 'an actor' of 'Actor' contains white space",
        objectId: 'an actor',
      },
    ]);
  });

  it.each([
    ['.', "Identifier '.' of 'Actor' is a step in a path, which no address can name"],
    ['..', "Identifier '..' of 'Actor' is a step in a path, which no address can name"],
    ['a'.repeat(201), `Identifier '${'a'.repeat(60)}…' of 'Actor' is longer than 200 characters`],
    [
      'a\ud800',
      "Identifier 'a\ud800' of 'Actor' holds half of a surrogate pair, which is no character",
    ],
  ])('reports the identifier %j, which no address or file can hold (issue #326)', (id, message) => {
    const model = addElements(
      newModel(),
      'business',
      createObject('BusinessActor', { id, name: 'Actor' }),
    );
    expect(checkModel(model)).toEqual([{ code: 'InvalidIdentifier', message, objectId: id }]);
  });

  it('accepts identifiers that only need escaping, and 200 characters (issue #326)', () => {
    const model = addElements(
      newModel(),
      'business',
      ...['a/b', '%2E', '...', 'é😀', '<&">', 'a'.repeat(200), '😀'.repeat(200)].map((id) =>
        createObject('BusinessActor', { id }),
      ),
    );
    expect(checkModel(model)).toEqual([]);
  });

  it('accepts a model whose own identifier an address could not hold: no address holds it', () => {
    // The address and the IRI of a stored model hold the ID of its storage (ADR-0007).
    expect(checkModel({ ...newModel(), id: '.' })).toEqual([]);
    expect(checkModel({ ...newModel(), id: 'a'.repeat(201) })).toEqual([]);
    // What a file cannot hold either is refused for the model too.
    expect(codes({ ...newModel(), id: 'a model' })).toEqual(['InvalidIdentifier']);
    expect(codes({ ...newModel(), id: 'a\ud800' })).toEqual(['InvalidIdentifier']);
  });

  it('does not ask the rules of an address of an object that is stored already (issue #326)', () => {
    // The rule is asked where an ID comes in: a stored model stays one that can be written to a
    // file and imported into (ADR-0007).
    const ids = ['.', '..', 'a'.repeat(201)];
    const model = addElements(
      newModel(),
      'business',
      ...ids.map((id) => createObject('BusinessActor', { id, name: 'Actor' })),
    );
    expect(checkModel(model).map((issue) => issue.objectId)).toEqual(ids);
    expect(checkModel(model, { isStoredId: () => true })).toEqual([]);
    // Only the objects that were stored: another object with such an ID comes in.
    expect(
      checkModel(model, { isStoredId: (id) => id === '.' }).map((issue) => issue.objectId),
    ).toEqual(['..', 'a'.repeat(201)]);
    // What no file can hold is a problem of a stored object too, as it was.
    for (const id of ['an actor', 'a\ud800']) {
      const unreadable = addElements(newModel(), 'business', createObject('BusinessActor', { id }));
      expect(checkModel(unreadable, { isStoredId: () => true }).map((issue) => issue.code)).toEqual(
        ['InvalidIdentifier'],
      );
    }
  });

  it('reports identifiers that more than one object uses', () => {
    const model = addElements(
      newModel(),
      'business',
      createObject('BusinessActor', { id: 'same' }),
      createObject('BusinessRole', { id: 'same' }),
    );
    expect(checkModel(model)).toEqual([
      {
        code: 'DuplicateIdentifier',
        message: "Identifier 'same' is used by more than one object",
        objectId: 'same',
      },
    ]);
  });

  it.each([
    ['an element', createObject('BusinessActor', { id: 'x', name: 'Actor' })],
    [
      'a relationship',
      createObject('AssociationRelationship', { id: 'x', source: 'x', target: 'x' }),
    ],
    ['a view', createObject('ArchimateDiagramModel', { id: 'x' })],
  ])('reports %s in the wrong folder (checkObjectInCorrectFolder)', (_, object) => {
    const model = changeFolder(newModel(), 'application', (folder) => ({
      ...folder,
      folders: [createObject('Folder', { id: 'sub', name: 'Sub', elements: [object] })],
    }));
    expect(codes(model)).toEqual(['WrongFolder']);
    expect(messages(model)[0]).toMatch(
      /^Object is in wrong folder type: '.*' \(x\) is in folder 'Sub'$/,
    );
  });

  it('accepts concepts and views in subfolders of their own top folder', () => {
    const model = changeFolder(newModel(), 'business', (folder) => ({
      ...folder,
      folders: [
        createObject('Folder', {
          id: 'sub',
          elements: [createObject('BusinessActor', { id: 'actor' })],
        }),
      ],
    }));
    expect(checkModel(model)).toEqual([]);
  });

  it('reports missing and orphaned relationship ends (checkRelationship)', () => {
    const missing = addElements(
      newModel(),
      'relations',
      createObject('AssociationRelationship', { id: 'r1' }),
    );
    expect(messages(missing)).toEqual([
      'Relationship has missing referenced source element (r1)',
      'Relationship has missing referenced target element (r1)',
    ]);
    const orphaned = addElements(
      newModel(),
      'relations',
      createObject('AssociationRelationship', { id: 'r1', source: 'gone1', target: 'gone2' }),
    );
    expect(messages(orphaned)).toEqual([
      'Relationship has orphaned source element (r1)',
      'Relationship has orphaned target element (r1)',
    ]);
  });

  it('reports missing and orphaned elements of diagram objects (checkDiagramModelArchimateObject)', () => {
    const base = addElements(
      newModel(),
      'business',
      createObject('BusinessActor', { id: 'actor' }),
    );
    const shown = createObject('DiagramModelArchimateObject', {
      id: 'd1',
      archimateElement: 'actor',
    });
    expect(checkModel(withView(base, shown))).toEqual([]);

    const missing = createObject('DiagramModelArchimateObject', { id: 'd1' });
    expect(messages(withView(base, missing))).toEqual([
      "Diagram Element has missing referenced ArchiMate element in 'dm' (d1)",
    ]);
    const orphaned = createObject('DiagramModelArchimateObject', {
      id: 'd1',
      archimateElement: 'gone',
    });
    expect(messages(withView(base, orphaned))).toEqual([
      "Diagram Element has orphaned ArchiMate element in 'dm' (d1)",
    ]);
  });

  /** A model with an actor and a role, an assignment, and a view with both and a connection. */
  function connectionModel(
    change: (connection: DiagramModelArchimateConnection) => DiagramModelArchimateConnection = (
      connection,
    ) => connection,
    relationshipIncluded = true,
  ): ArchimateModel {
    let model = addElements(
      newModel(),
      'business',
      createObject('BusinessActor', { id: 'actor' }),
      createObject('BusinessRole', { id: 'role' }),
    );
    if (relationshipIncluded) {
      model = addElements(
        model,
        'relations',
        createObject('AssignmentRelationship', { id: 'rel', source: 'actor', target: 'role' }),
      );
    }
    return withView(
      model,
      createObject('DiagramModelArchimateObject', {
        id: 'd1',
        archimateElement: 'actor',
        sourceConnections: [
          change(
            createObject('DiagramModelArchimateConnection', {
              id: 'c1',
              source: 'd1',
              target: 'd2',
              archimateRelationship: 'rel',
            }),
          ),
        ],
      }),
      createObject('DiagramModelArchimateObject', {
        id: 'd2',
        archimateElement: 'role',
        targetConnections: ['c1'],
      }),
    );
  }

  it('reports missing ends of connections (checkDiagramModelConnection)', () => {
    expect(checkModel(connectionModel())).toEqual([]);
    const model = connectionModel();
    const withoutEnds = withView(
      model,
      createObject('DiagramModelNote', {
        id: 'n1',
        sourceConnections: [createObject('DiagramModelConnection', { id: 'c2' })],
      }),
    );
    expect(messages(withoutEnds).filter((message) => message.includes('(c2)'))).toEqual([
      "Diagram Connection has missing source end in 'dm' (c2)",
      "Diagram Connection has missing target end in 'dm' (c2)",
    ]);
  });

  it('reports the relationship problems of ArchiMate connections (checkDiagramModelArchimateConnection)', () => {
    const withoutRelationship = connectionModel(
      (connection) =>
        Object.fromEntries(
          Object.entries(connection).filter(([key]) => key !== 'archimateRelationship'),
        ) as unknown as DiagramModelArchimateConnection,
    );
    expect(messages(withoutRelationship)).toEqual([
      "Diagram Connection has missing referenced ArchiMate relation in 'dm' (c1)",
    ]);
    expect(messages(connectionModel(undefined, false))).toEqual([
      "Diagram Connection has orphaned ArchiMate relation in 'dm' (c1)",
    ]);
    expect(
      messages(connectionModel((connection) => ({ ...connection, source: 'd2', target: 'd1' }))),
    ).toEqual([
      "Diagram connection relationship has wrong source end component in 'dm' (c1)",
      "Diagram connection relationship has wrong target end component in 'dm' (c1)",
    ]);

    // The relationship's own ends left the model.
    const model = connectionModel();
    const withoutElements = {
      ...model,
      folders: model.folders.map((folder) =>
        folder.type === 'business' ? { ...folder, elements: [] } : folder,
      ),
    };
    expect(messages(withoutElements)).toEqual([
      'Relationship has orphaned source element (rel)',
      'Relationship has orphaned target element (rel)',
      "Diagram Element has orphaned ArchiMate element in 'dm' (d1)",
      "Diagram Connection has orphaned ArchiMate source element in 'dm' (c1)",
      "Diagram Connection has orphaned ArchiMate target element in 'dm' (c1)",
      "Diagram Element has orphaned ArchiMate element in 'dm' (d2)",
    ]);
  });

  it('reports objects that a folder may not hold (checkFolderContainsCorrectObjects)', () => {
    const folder = createObject('Folder', {
      id: 'f',
      type: 'business',
      elements: [
        createObject('BusinessObject', { id: 'o1' }),
        createObject('Folder', { id: 'wrong' }) as unknown as AnyArchimateConcept,
      ],
    });
    const model = { ...newModel(), folders: [folder] };
    expect(checkModel(model).filter((issue) => issue.code === 'WrongFolderChild')).toEqual([
      {
        code: 'WrongFolderChild',
        message: 'Folder contains wrong child object (Folder: f Object: wrong)',
        objectId: 'f',
      },
    ]);
  });

  it('reports orphaned profiles and profiles of another concept type (checkProfiles)', () => {
    const profile = createObject('Profile', {
      id: 'p1',
      name: 'Specialization',
      conceptType: 'BusinessActor',
    });
    const actor = createObject('BusinessActor', { id: 'actor', profiles: ['p1'] });
    const model = { ...addElements(newModel(), 'business', actor), profiles: [profile] };
    expect(checkModel(model)).toEqual([]);

    expect(messages({ ...model, profiles: [] })).toEqual(['Profile reference is orphaned: p1']);
    expect(messages({ ...model, profiles: [{ ...profile, conceptType: 'Artifact' }] })).toEqual([
      'Profile has wrong concept type: p1',
    ]);
  });

  it('reports more than one profile on a concept (checkMultipleProfiles)', () => {
    const profiles = ['p1', 'p2'].map((id) =>
      createObject('Profile', { id, conceptType: 'BusinessActor' }),
    );
    const actor = createObject('BusinessActor', { id: 'actor', profiles: ['p1', 'p2'] });
    const model = { ...addElements(newModel(), 'business', actor), profiles };
    expect(messages(model)).toEqual(['Concept has more than one Specialization Profile: actor']);
  });
});
