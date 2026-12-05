// Copy and paste, with the cases of Archi's CopySnapshotTests (archi-master/tests/
// com.archimatetool.editor.tests/src/com/archimatetool/editor/diagram/actions/). Their model
// testCopySnapshot.archimate is rebuilt here; the cases on Archisurance's Layered View and on
// the model file itself run in the app-api's tests (copy-snapshot.test.ts), which read Archi's
// models.
// testBidiHashtable tests a helper class of Archi's, which this port does not need.

import { describe, expect, it } from 'vitest';

import {
  canCopy,
  canPaste,
  copyName,
  copySnapshot,
  matchingProfile,
  nextPasteOffset,
  pasteMakesCopies,
  pastePlan,
  snapshotComponents,
  snapshotConceptIds,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type CopySnapshot,
  type PasteOptions,
  type Profile,
} from '../src/index.ts';

type Fields = Record<string, unknown>;

const bounds = (x: number, y: number, width = 120, height = 55) => ({
  eClass: 'Bounds',
  x,
  y,
  width,
  height,
});

function object(
  eClass: string,
  id: string,
  place: ReturnType<typeof bounds>,
  extra: Fields = {},
  children: Fields[] = [],
  sourceConnections: Fields[] = [],
): Fields {
  return {
    eClass,
    id,
    bounds: place,
    children,
    sourceConnections,
    targetConnections: [],
    ...extra,
  };
}

function connection(
  id: string,
  source: string,
  target: string,
  relationship?: string,
  sourceConnections: Fields[] = [],
): Fields {
  return {
    eClass:
      relationship === undefined ? 'DiagramModelConnection' : 'DiagramModelArchimateConnection',
    id,
    source,
    target,
    sourceConnections,
    targetConnections: [],
    ...(relationship === undefined ? {} : { archimateRelationship: relationship }),
  };
}

const view = (id: string, children: Fields[]): AnyDiagramModel =>
  ({
    eClass: 'ArchimateDiagramModel',
    id,
    name: 'View',
    children,
  }) as unknown as AnyDiagramModel;

// The concepts and the view "Default View" (fc8a98df) of testCopySnapshot.archimate.
const CONCEPTS: readonly Fields[] = [
  { eClass: 'BusinessActor', id: '440788c3', name: 'BA1' },
  { eClass: 'BusinessRole', id: 'fd6f50fa', name: 'Business Role' },
  { eClass: 'BusinessActor', id: 'b21c42e2', name: 'BA2' },
  { eClass: 'ApplicationComponent', id: '4249d0d9', name: 'Application Component' },
  { eClass: 'AssignmentRelationship', id: 'cf6fb437', source: '440788c3', target: 'fd6f50fa' },
  { eClass: 'AssociationRelationship', id: 'e7e61f82', source: 'b21c42e2', target: 'cf6fb437' },
  { eClass: 'AssociationRelationship', id: 'fae6df8d', source: 'b21c42e2', target: 'fd6f50fa' },
  { eClass: 'AssociationRelationship', id: '16de4a0c', source: 'e7e61f82', target: '4249d0d9' },
  { eClass: 'AssociationRelationship', id: 'b0d2a000', source: 'cf6fb437', target: '4249d0d9' },
].map((concept) => ({ name: '', documentation: '', properties: [], profiles: [], ...concept }));
const conceptOf = (id: string) =>
  CONCEPTS.find((concept) => concept.id === id) as AnyArchimateConcept | undefined;

const element = (id: string, concept: string, place: ReturnType<typeof bounds>, more = {}) =>
  object('DiagramModelArchimateObject', id, place, { archimateElement: concept, ...more });

function testCopySnapshotView(): AnyDiagramModel {
  return view('fc8a98df', [
    element('1245569a', 'fd6f50fa', bounds(456, 48), {
      sourceConnections: [connection('01707f8e', '1245569a', 'e249378c')],
    }),
    element('bdb0dd69', '440788c3', bounds(120, 48), {
      sourceConnections: [
        connection('9f83beb6', 'bdb0dd69', '1245569a', 'cf6fb437', [
          connection('49ca207a', '9f83beb6', 'e059ecf9', 'b0d2a000'),
        ]),
      ],
    }),
    object(
      'DiagramModelNote',
      'e249378c',
      bounds(732, 48, 185, 80),
      {},
      [],
      [connection('807d8f49', 'e249378c', '70635c80')],
    ),
    object(
      'DiagramModelGroup',
      'fc474050',
      bounds(696, 372, 400, 140),
      { name: 'Group' },
      [element('e059ecf9', '4249d0d9', bounds(29, 42), { type: 1 })],
      [connection('b0b06ebb', 'fc474050', 'e249378c')],
    ),
    object(
      'DiagramModelNote',
      '079ed756',
      bounds(528, 216, 185, 80),
      {},
      [],
      [
        connection('80ce8eea', '079ed756', 'fc474050'),
        connection('b5266c15', '079ed756', '1245569a'),
        connection('8faa57ef', '079ed756', 'f2a84554'),
      ],
    ),
    object('DiagramModelGroup', 'e40ac9f1', bounds(36, 312, 457, 140), { name: 'Group' }, [
      element('f74dc890', 'b21c42e2', bounds(252, 60), {
        sourceConnections: [
          connection('70635c80', 'f74dc890', '9f83beb6', 'e7e61f82', [
            connection('095aa391', '70635c80', 'e059ecf9', '16de4a0c'),
          ]),
          connection('f2a84554', 'f74dc890', '1245569a', 'fae6df8d'),
        ],
      }),
    ]),
  ]);
}

/** Every component of a view, as Archi's getAllDiagramComponents (eAllContents) lists them. */
function allComponents(container: Fields): Fields[] {
  const result: Fields[] = [];
  const visit = (item: Fields) => {
    result.push(item);
    for (const nested of (item.sourceConnections as Fields[] | undefined) ?? []) {
      visit(nested);
    }
    for (const child of (item.children as Fields[] | undefined) ?? []) {
      visit(child);
    }
  };
  for (const child of (container.children as Fields[] | undefined) ?? []) {
    visit(child);
  }
  return result;
}

const idsOf = (items: readonly Fields[]) => items.map((item) => item.id as string);
const isConnection = (item: Fields) => String(item.eClass).endsWith('Connection');

function counter(prefix = 'new'): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

const SAME_MODEL_TARGET = { viewClass: 'ArchimateDiagramModel', hasView: () => true };

function options(overrides: Partial<PasteOptions> = {}): PasteOptions {
  return {
    ...SAME_MODEL_TARGET,
    copies: false,
    sameModel: true,
    offset: { x: 10, y: 10 },
    newId: counter(),
    ...overrides,
  };
}

/** The objects and connections of a paste, counted as Archi's countAllObjects and countAll... */
function counts(plan: ReturnType<typeof pastePlan>) {
  const objects = allComponents({ children: plan.objects });
  return { objects: objects.length, connections: plan.connections.length };
}

describe('the copy snapshot (Archi CopySnapshotTests)', () => {
  it('testCanPasteToDiagram: nothing selected, some selected, another class of view', () => {
    const source = testCopySnapshotView();
    expect(canPaste(copySnapshot(source, [], conceptOf), SAME_MODEL_TARGET)).toBe(false);

    const snapshot = copySnapshot(source, idsOf(source.children as unknown as Fields[]), conceptOf);
    expect(canPaste(snapshot, SAME_MODEL_TARGET)).toBe(true);
    expect(canPaste(snapshot, { ...SAME_MODEL_TARGET, viewClass: 'SketchModel' })).toBe(false);
  });

  it('testCanPasteToDiagram_DifferentModelDiagramReference: a view reference needs its view', () => {
    const source = testCopySnapshotView();
    const withReference = view('fc8a98df', [
      ...(source.children as unknown as Fields[]),
      object('DiagramModelReference', 'reference', bounds(0, 0), { referencedModel: 'fc8a98df' }),
    ]);
    const otherModel = { viewClass: 'ArchimateDiagramModel', hasView: () => false };

    expect(canPaste(copySnapshot(withReference, ['reference'], conceptOf), otherModel)).toBe(false);
    const all = idsOf(withReference.children as unknown as Fields[]);
    expect(canPaste(copySnapshot(withReference, all, conceptOf), otherModel)).toBe(true);
  });

  it('refuses a paste of which no top-level object can be pasted, unlike Archi (#361)', () => {
    // Two view references with a connection between them, into a model without their view:
    // Archi counts the connection, then pastes nothing, since a connection comes with its ends.
    const references = view('v', [
      object(
        'DiagramModelReference',
        'r1',
        bounds(0, 0),
        { referencedModel: 'w' },
        [],
        [connection('c', 'r1', 'r2')],
      ),
      object('DiagramModelReference', 'r2', bounds(200, 0), { referencedModel: 'w' }),
    ]);
    const snapshot = copySnapshot(references, ['r1', 'r2'], conceptOf);
    expect([snapshot.objects.length, snapshot.connections.length]).toEqual([2, 1]);
    const otherModel = { viewClass: 'ArchimateDiagramModel', hasView: () => false };
    expect(canPaste(snapshot, otherModel)).toBe(false);
    expect(counts(pastePlan(snapshot, options(otherModel)))).toEqual({
      objects: 0,
      connections: 0,
    });
    expect(canPaste(snapshot, SAME_MODEL_TARGET)).toBe(true);

    // A reference nested in a group comes with the group, which can be pasted, without it.
    const grouped = view('v', [
      object('DiagramModelGroup', 'g', bounds(0, 0, 400, 200), {}, [
        object('DiagramModelReference', 'r', bounds(10, 10), { referencedModel: 'w' }),
      ]),
    ]);
    const group = copySnapshot(grouped, ['g'], conceptOf);
    expect(canPaste(group, otherModel)).toBe(true);
    expect(counts(pastePlan(group, options(otherModel)))).toEqual({ objects: 1, connections: 0 });
  });

  it('testNestedConnectionIsCopied: a connection to a nested child comes with its parent', () => {
    const source = view('v', [
      element('parent', 'actor', bounds(0, 0, 200, 200), {
        children: [element('child', 'role', bounds(0, 0, 100, 100))],
        sourceConnections: [connection('assignment', 'parent', 'child', 'relationship')],
      }),
    ]);
    const concepts: Fields[] = [
      { eClass: 'BusinessActor', id: 'actor', name: '' },
      { eClass: 'BusinessRole', id: 'role', name: '' },
      { eClass: 'AssignmentRelationship', id: 'relationship', source: 'actor', target: 'role' },
    ];
    const snapshot = copySnapshot(
      source,
      ['parent'],
      (id) => concepts.find((concept) => concept.id === id) as AnyArchimateConcept | undefined,
    );
    // In Archi's test the concepts are in no model, so the paste copies them.
    const plan = pastePlan(snapshot, options({ copies: true }));

    expect(plan.connections).toHaveLength(1);
    expect(counts(plan)).toEqual({ objects: 2, connections: 1 });
  });

  it('testDiagramCopyContainsAllConnectionsAndObjects: 8 objects and 11 connections', () => {
    const source = testCopySnapshotView();
    const all = allComponents(source as unknown as Fields);
    expect(all.filter((item) => !isConnection(item))).toHaveLength(8);
    expect(all.filter(isConnection)).toHaveLength(11);

    const snapshot = copySnapshot(source, idsOf(all), conceptOf);
    expect(canPaste(snapshot, SAME_MODEL_TARGET)).toBe(true);
    // A new view of the same model shows none of the concepts: the paste refers to them.
    const copies = pasteMakesCopies({
      sameModel: true,
      conceptMissing: false,
      conceptInTargetView: false,
    });
    expect(copies).toBe(false);
    expect(counts(pastePlan(snapshot, options({ copies })))).toEqual({
      objects: 8,
      connections: 11,
    });
  });

  // testCopiedObjectsHaveIdentifiersAndParents: into the same view, a new view, and a new model.
  for (const [where, sameModel, inTargetView] of [
    ['the same view', true, true],
    ['a new view', true, false],
    ['a new model', false, false],
  ] as const) {
    it(`testCopiedObjectsHaveIdentifiersAndParents: pasted into ${where}`, () => {
      const source = testCopySnapshotView();
      const all = allComponents(source as unknown as Fields);
      const snapshot = copySnapshot(source, idsOf(all), conceptOf);
      const copies = pasteMakesCopies({
        sameModel,
        conceptMissing: false,
        conceptInTargetView: inTargetView,
      });
      const plan = pastePlan(snapshot, options({ copies, sameModel }));
      const pasted = [
        ...allComponents({ children: plan.objects }),
        ...(plan.connections as unknown as Fields[]),
      ];
      const originals = new Set(idsOf(all));
      const concepts = new Set([
        ...(copies ? [] : CONCEPTS.map((concept) => concept.id)),
        ...plan.concepts.map((concept) => concept.id),
      ]);

      expect(pasted).toHaveLength(19);
      for (const component of pasted) {
        expect(typeof component.id).toBe('string');
        expect(originals.has(component.id as string)).toBe(false);
        const concept = component.archimateElement ?? component.archimateRelationship;
        if (String(component.eClass).startsWith('DiagramModelArchimate')) {
          expect(concepts.has(concept as string)).toBe(true);
        }
      }
      expect(plan.concepts).toHaveLength(copies ? 9 : 0);
    });
  }
});

describe('the snapshot', () => {
  it('copies only when a diagram object is selected (CopyAction)', () => {
    const source = testCopySnapshotView();
    expect(canCopy(source, [])).toBe(false);
    expect(canCopy(source, ['9f83beb6'])).toBe(false);
    expect(canCopy(source, ['e059ecf9'])).toBe(true);
  });

  it('takes the top-level selected objects in the view order, each with its children', () => {
    const source = testCopySnapshotView();
    const snapshot = copySnapshot(
      source,
      ['e059ecf9', 'e40ac9f1', 'f74dc890', 'bdb0dd69'],
      conceptOf,
    );

    expect(idsOf(snapshot.objects as unknown as Fields[])).toEqual([
      'bdb0dd69',
      'e059ecf9',
      'e40ac9f1',
    ]);
    const group = snapshot.objects[2] as unknown as Fields;
    expect(idsOf(group.children as Fields[])).toEqual(['f74dc890']);
  });

  it('gives a top-level object its absolute place, and its children their own', () => {
    const source = testCopySnapshotView();
    const snapshot = copySnapshot(source, ['e059ecf9', 'e40ac9f1'], conceptOf);
    const [nested, group] = snapshot.objects as unknown as Fields[];

    expect(nested?.bounds).toMatchObject({ x: 696 + 29, y: 372 + 42 });
    expect(group?.bounds).toMatchObject({ x: 36, y: 312 });
    expect((group?.children as Fields[])[0]?.bounds).toMatchObject({ x: 252, y: 60 });
  });

  it('copies every connection between copied objects, selected or not, and none to others', () => {
    const source = testCopySnapshotView();
    // BA1 and the role: the assignment between them; the note's connection to the role is not.
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a'], conceptOf);

    expect(idsOf(snapshot.connections as unknown as Fields[])).toEqual(['9f83beb6']);
  });

  it('copies a connection to a connection only with the connection it ends at', () => {
    const source = testCopySnapshotView();
    // BA2 in its group, BA1, and the role: the assignment, the association to it, and BA2's
    // association to the role; the associations to the application component need it too.
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a', 'e40ac9f1'], conceptOf);

    expect(idsOf(snapshot.connections as unknown as Fields[]).sort()).toEqual(
      ['9f83beb6', '70635c80', 'f2a84554'].sort(),
    );
  });

  it('leaves out a selected connection with an end outside the copy', () => {
    const source = testCopySnapshotView();
    const snapshot = copySnapshot(source, ['bdb0dd69', '9f83beb6'], conceptOf);

    expect(snapshot.connections).toEqual([]);
  });

  it('holds no connections in its objects, and the concepts as they were', () => {
    const source = testCopySnapshotView();
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a'], conceptOf);

    for (const component of snapshotComponents(snapshot)) {
      expect(component.sourceConnections ?? []).toEqual([]);
      expect(component.targetConnections ?? []).toEqual([]);
    }
    expect(snapshotConceptIds(snapshot)).toEqual(['fd6f50fa', '440788c3', 'cf6fb437']);
    expect(snapshot.concepts.map((concept) => concept.name)).toEqual(['Business Role', 'BA1', '']);
    expect(snapshot.viewClass).toBe('ArchimateDiagramModel');
    expect(snapshot.profiles).toEqual([]);
  });

  it('holds the specializations of its concepts, each once', () => {
    const special = (id: string) =>
      ({
        ...conceptOf(id),
        profiles: id === 'fd6f50fa' || id === '440788c3' ? ['p1'] : [],
      }) as AnyArchimateConcept;
    const profiles: Record<string, Profile> = {
      p1: { eClass: 'Profile', id: 'p1', name: 'Special', conceptType: 'BusinessRole' } as Profile,
      p2: { eClass: 'Profile', id: 'p2', name: 'Other', conceptType: 'BusinessActor' } as Profile,
    };
    const snapshot = copySnapshot(
      testCopySnapshotView(),
      ['bdb0dd69', '1245569a'],
      special,
      (id) => profiles[id],
    );

    expect(snapshot.profiles.map((profile) => profile.id)).toEqual(['p1']);
  });
});

describe('references or copies (needsNewArchimateConcepts, Paste Special)', () => {
  const facts = { sameModel: true, conceptMissing: false, conceptInTargetView: false };

  it('refers within the model to concepts that the view does not show yet', () => {
    expect(pasteMakesCopies(facts)).toBe(false);
  });

  it('copies into another model, for a missing concept, or one that the view shows', () => {
    expect(pasteMakesCopies({ ...facts, sameModel: false })).toBe(true);
    expect(pasteMakesCopies({ ...facts, conceptMissing: true })).toBe(true);
    expect(pasteMakesCopies({ ...facts, conceptInTargetView: true })).toBe(true);
  });

  it('Paste Special: "reference" refers within the model, also to concepts the view shows', () => {
    expect(pasteMakesCopies({ ...facts, conceptInTargetView: true, special: 'reference' })).toBe(
      false,
    );
    expect(pasteMakesCopies({ ...facts, sameModel: false, special: 'reference' })).toBe(true);
  });

  it('Paste Special: "reference" copies a concept that no longer exists (a deviation)', () => {
    expect(pasteMakesCopies({ ...facts, conceptMissing: true, special: 'reference' })).toBe(true);
  });

  it('Paste Special: "duplicate" always copies', () => {
    expect(pasteMakesCopies({ ...facts, special: 'duplicate' })).toBe(true);
  });
});

describe('the place of a paste (calculateXYOffset, getMinimumPoint)', () => {
  const snapshot = copySnapshot(testCopySnapshotView(), ['1245569a', 'e40ac9f1'], conceptOf);

  it('moves every paste without a point by another 10', () => {
    const first = nextPasteOffset({ x: 0, y: 0 }, snapshot);
    const second = nextPasteOffset(first, snapshot);

    expect(first).toEqual({ x: 10, y: 10 });
    expect(second).toEqual({ x: 20, y: 20 });
  });

  it('puts the top left of the copy at the point pressed, and steps on from there', () => {
    const pressed = nextPasteOffset({ x: 20, y: 20 }, snapshot, { x: 100, y: 100 });

    // The top left of the role (456, 48) and the group (36, 312) is 36, 48.
    expect(pressed).toEqual({ x: 64, y: 52 });
    expect(nextPasteOffset(pressed, snapshot)).toEqual({ x: 74, y: 62 });
  });

  it('moves the top-level objects only', () => {
    const plan = pastePlan(snapshot, options({ offset: { x: 64, y: 52 } }));
    const [role, group] = plan.objects as unknown as Fields[];

    expect(role?.bounds).toMatchObject({ x: 456 + 64, y: 100 });
    expect(group?.bounds).toMatchObject({ x: 100, y: 364 });
    expect((group?.children as Fields[])[0]?.bounds).toMatchObject({ x: 252, y: 60 });
  });
});

describe('the paste (createPasteObjects, createPasteConnections)', () => {
  const source = testCopySnapshotView();

  it('refers to the original concepts, with new IDs for the components', () => {
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a'], conceptOf);
    const plan = pastePlan(snapshot, options());
    const [role, actor] = plan.objects as unknown as Fields[];

    expect(plan.concepts).toEqual([]);
    expect(role).toMatchObject({ id: 'new-1', archimateElement: 'fd6f50fa' });
    expect(actor).toMatchObject({ id: 'new-2', archimateElement: '440788c3' });
    expect(plan.connections[0]).toMatchObject({
      id: 'new-3',
      source: 'new-2',
      target: 'new-1',
      archimateRelationship: 'cf6fb437',
    });
  });

  it('copies the concepts, names the elements "(copy)" within the model, and reconnects', () => {
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a'], conceptOf);
    const plan = pastePlan(snapshot, options({ copies: true }));
    const [role, actor] = plan.objects as unknown as Fields[];
    const [roleCopy, actorCopy, assignmentCopy] = plan.concepts as unknown as Fields[];

    expect(actorCopy).toMatchObject({ eClass: 'BusinessActor', name: 'BA1 (copy)' });
    expect(roleCopy).toMatchObject({ eClass: 'BusinessRole', name: 'Business Role (copy)' });
    expect(actor?.archimateElement).toBe(actorCopy?.id);
    expect(role?.archimateElement).toBe(roleCopy?.id);
    expect(assignmentCopy).toMatchObject({
      eClass: 'AssignmentRelationship',
      name: '',
      source: actorCopy?.id,
      target: roleCopy?.id,
    });
    expect((plan.connections[0] as unknown as Fields).archimateRelationship).toBe(
      assignmentCopy?.id,
    );
    const ids = plan.concepts.map((concept) => concept.id);
    expect(ids.some((id) => CONCEPTS.some((concept) => concept.id === id))).toBe(false);
  });

  it('keeps the names of copies in another model, and of relationships', () => {
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a'], conceptOf);
    const plan = pastePlan(snapshot, options({ copies: true, sameModel: false }));

    expect(plan.concepts.map((concept) => concept.name)).toEqual(['Business Role', 'BA1', '']);
  });

  it('connects a copied relationship to a copied relationship', () => {
    const snapshot = copySnapshot(source, ['bdb0dd69', '1245569a', 'e40ac9f1'], conceptOf);
    const plan = pastePlan(snapshot, options({ copies: true }));
    const relationships = plan.concepts.filter((concept) =>
      concept.eClass.endsWith('Relationship'),
    );
    const assignment = relationships.find((concept) => concept.eClass.startsWith('Assignment'));
    const toAssignment = relationships.find(
      (concept) => (concept as unknown as Fields).target === assignment?.id,
    );

    expect(relationships).toHaveLength(3);
    expect(toAssignment).toBeDefined();
  });

  it('gives every object of the same concept its own copy, as Archi does', () => {
    const twice = view('v', [
      element('a', '440788c3', bounds(0, 0)),
      element('b', '440788c3', bounds(200, 0)),
    ]);
    const plan = pastePlan(copySnapshot(twice, ['a', 'b'], conceptOf), options({ copies: true }));

    expect(plan.concepts).toHaveLength(2);
    expect(
      new Set(plan.objects.map((item) => (item as unknown as Fields).archimateElement)).size,
    ).toBe(2);
  });

  it('copies the concepts as they were at the time of the copy', () => {
    const concepts = new Map(CONCEPTS.map((concept) => [concept.id as string, { ...concept }]));
    const snapshot = copySnapshot(
      source,
      ['bdb0dd69'],
      (id) => concepts.get(id) as AnyArchimateConcept | undefined,
    );
    concepts.set('440788c3', { ...concepts.get('440788c3'), name: 'Renamed' });

    const plan = pastePlan(snapshot, options({ copies: true, sameModel: false }));
    expect(plan.concepts[0]?.name).toBe('BA1');
  });

  it('leaves out a view reference to a view outside the model, with its connections', () => {
    const withReference = view('v', [
      object(
        'DiagramModelReference',
        'reference',
        bounds(0, 0),
        { referencedModel: 'other' },
        [],
        [connection('to-note', 'reference', 'note')],
      ),
      object(
        'DiagramModelNote',
        'note',
        bounds(200, 0),
        {},
        [],
        [connection('note-to-note', 'note', 'note2')],
      ),
      object('DiagramModelNote', 'note2', bounds(400, 0)),
    ]);
    const snapshot = copySnapshot(withReference, ['reference', 'note', 'note2'], conceptOf);
    expect(snapshot.connections).toHaveLength(2);

    const plan = pastePlan(snapshot, options({ hasView: () => false, sameModel: false }));
    expect(plan.objects.map((item) => item.eClass)).toEqual([
      'DiagramModelNote',
      'DiagramModelNote',
    ]);
    expect(plan.connections).toHaveLength(1);
    expect(plan.connections[0]).toMatchObject({ source: plan.objects[0]?.id });
  });

  it('names a copy within its model', () => {
    expect(copyName('Customer')).toBe('Customer (copy)');
    expect(copyName('')).toBe(' (copy)');
  });
});

describe('the specialization of a paste into another model (getProfileByNameAndType)', () => {
  const profile = (id: string, name: string, conceptType: string): Profile =>
    ({
      eClass: 'Profile',
      id,
      name,
      conceptType,
      specialization: true,
      features: [],
    }) as unknown as Profile;
  const profiles = [profile('p1', 'Server', 'Node'), profile('p2', 'Server', 'Device')];

  it('matches the name without case and the concept type exactly', () => {
    expect(matchingProfile(profiles, 'server', 'Device')?.id).toBe('p2');
    expect(matchingProfile(profiles, 'SERVER', 'Node')?.id).toBe('p1');
    expect(matchingProfile(profiles, 'Server', 'Equipment')).toBeUndefined();
    expect(matchingProfile(profiles, 'Servers', 'Node')).toBeUndefined();
  });
});

// A snapshot is plain data, which the web keeps between a copy and a paste.
describe('the snapshot as data', () => {
  it('survives JSON', () => {
    const snapshot = copySnapshot(testCopySnapshotView(), ['e40ac9f1'], conceptOf);
    const kept = JSON.parse(JSON.stringify(snapshot)) as CopySnapshot;

    expect(kept).toEqual(snapshot);
  });
});
