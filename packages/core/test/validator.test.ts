// The validator, with the cases of Archi's hammer tests (archi-master/tests/
// com.archimatetool.hammer.tests): the eight checker tests, the adapter cases of
// AbstractIssueTypeTests, and the categories of the Validator. ValidatorTests, which loads
// Archisurance, is in packages/archimate-io/test/validator.test.ts.

import { describe, expect, it } from 'vitest';

import {
  CHECK_LEVELS,
  RELATIONSHIP_KEY_LETTERS,
  RelationshipsMatrix,
  VALIDATION_CHECKS,
  createModel,
  createObject,
  defaultFolderType,
  isValidationCheck,
  issueCategories,
  validateModel,
  validationTargets,
  type AnyArchimateConcept,
  type AnyDiagramModel,
  type AnyDiagramModelObject,
  type ArchimateDiagramModel,
  type ArchimateModel,
  type DiagramModelArchimateConnection,
  type DiagramModelArchimateObject,
  type ElementType,
  type RelationshipType,
  type ValidationCheck,
} from '../src/index.ts';

let next = 0;
const newId = () => `id-${String(++next)}`;

function element(type: ElementType, name = ''): AnyArchimateConcept {
  return createObject(type, { name }, { newId });
}

function relationship(
  type: RelationshipType,
  source: { readonly id: string },
  target: { readonly id: string },
  name = '',
): AnyArchimateConcept {
  return createObject(type, { name, source: source.id, target: target.id }, { newId });
}

interface ObjectOptions {
  readonly id?: string;
  readonly children?: readonly AnyDiagramModelObject[];
  readonly sourceConnections?: readonly DiagramModelArchimateConnection[];
  readonly targetConnections?: readonly string[];
}

/** A diagram object of the element. */
function objectOf(
  concept: { readonly id: string },
  options: ObjectOptions = {},
): DiagramModelArchimateObject {
  return createObject(
    'DiagramModelArchimateObject',
    {
      ...(options.id === undefined ? {} : { id: options.id }),
      archimateElement: concept.id,
      children: options.children ?? [],
      sourceConnections: options.sourceConnections ?? [],
      targetConnections: options.targetConnections ?? [],
    },
    { newId },
  );
}

/** A drawn connection of the relationship from one diagram object to another, by their IDs. */
function connectionOf(
  concept: { readonly id: string },
  source: string,
  target: string,
  id = newId(),
): DiagramModelArchimateConnection {
  return createObject(
    'DiagramModelArchimateConnection',
    { id, archimateRelationship: concept.id, source, target },
    { newId },
  );
}

function view(
  name: string,
  children: readonly AnyDiagramModelObject[] = [],
  viewpoint = '',
): ArchimateDiagramModel {
  return createObject('ArchimateDiagramModel', { name, viewpoint, children }, { newId });
}

/** A model with the concepts in their default folders and the views in the Views folder. */
function modelOf(
  concepts: readonly AnyArchimateConcept[],
  views: readonly AnyDiagramModel[] = [],
): ArchimateModel {
  const model = createModel('Test', { newId });
  return {
    ...model,
    folders: model.folders.map((folder) => ({
      ...folder,
      elements: [
        ...concepts.filter((concept) => defaultFolderType(concept.eClass) === folder.type),
        ...(folder.type === 'diagrams' ? views : []),
      ],
    })),
  };
}

function issuesOf(model: ArchimateModel, check: ValidationCheck) {
  return validateModel(model, { checks: [check] });
}

const objectIds = (model: ArchimateModel, check: ValidationCheck) =>
  issuesOf(model, check).map((issue) => issue.object.id);

describe('the checks', () => {
  it('runs in the order of Archi with the levels of its issue types', () => {
    expect(VALIDATION_CHECKS).toEqual([
      'invalidRelations',
      'unusedElements',
      'unusedRelations',
      'emptyViews',
      'viewpoint',
      'nesting',
      'duplicateElements',
      'junctions',
    ]);
    expect(CHECK_LEVELS).toEqual({
      invalidRelations: 'error',
      unusedElements: 'warning',
      unusedRelations: 'warning',
      emptyViews: 'advice',
      viewpoint: 'warning',
      nesting: 'advice',
      duplicateElements: 'warning',
      junctions: 'error',
    });
    expect(isValidationCheck('nesting')).toBe(true);
    expect(isValidationCheck('nested')).toBe(false);
  });
});

describe('Possible duplicate (DuplicateElementCheckerTests)', () => {
  it('finds two elements of one class with the same name', () => {
    const e1 = element('BusinessActor', 'fido1');
    const e2 = element('BusinessActor', 'fido2');
    expect(issuesOf(modelOf([e1, e2]), 'duplicateElements')).toEqual([]);

    const same = { ...e2, name: 'fido1' };
    const issues = issuesOf(modelOf([e1, same]), 'duplicateElements');
    expect(issues.map((issue) => issue.level)).toEqual(['warning', 'warning']);
    expect(issues.map((issue) => issue.object.id)).toEqual([e1.id, same.id]);
  });

  it('allows Junctions with the same names (testJunctionsAllowedSameNames)', () => {
    const j1 = element('Junction');
    const j2 = element('Junction');
    expect(issuesOf(modelOf([j1, j2]), 'duplicateElements')).toEqual([]);
    const and1 = { ...j1, name: 'And' };
    const and2 = { ...j2, name: 'And' };
    expect(issuesOf(modelOf([and1, and2]), 'duplicateElements')).toEqual([]);
  });

  it('compares the exact name, within one class', () => {
    const model = modelOf([
      element('BusinessActor', 'fido'),
      element('BusinessActor', 'Fido'),
      element('BusinessActor', 'fido '),
      element('BusinessRole', 'fido'),
    ]);
    expect(issuesOf(model, 'duplicateElements')).toEqual([]);
  });

  it('counts unnamed elements of one class as duplicates', () => {
    const a = element('BusinessActor');
    const b = element('BusinessActor');
    expect(objectIds(modelOf([a, b]), 'duplicateElements')).toEqual([a.id, b.id]);
  });

  it('lists every group at the place of its first element, each element once', () => {
    const a1 = element('BusinessActor', 'a');
    const b1 = element('BusinessActor', 'b');
    const b2 = element('BusinessActor', 'b');
    const a2 = element('BusinessActor', 'a');
    const a3 = element('BusinessActor', 'a');
    const issues = issuesOf(modelOf([a1, b1, b2, a2, a3]), 'duplicateElements');
    // Archi's loop over the pairs (a1, a2), (a1, a3), (a2, a3), then (b1, b2).
    expect(issues.map((issue) => issue.object.id)).toEqual([a1.id, a2.id, a3.id, b1.id, b2.id]);
    expect(issues[0]?.object).toMatchObject({
      kind: 'element',
      type: 'BusinessActor',
      name: 'a',
      label: 'a',
    });
  });
});

describe('Empty View (EmptyViewsCheckerTests)', () => {
  it('advises on a view without children', () => {
    const empty = view('view');
    const issues = issuesOf(modelOf([], [empty]), 'emptyViews');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'advice',
      object: { id: empty.id, kind: 'view', type: 'ArchimateDiagramModel', label: 'view' },
    });

    const withGroup = { ...empty, children: [createObject('DiagramModelGroup', {}, { newId })] };
    expect(issuesOf(modelOf([], [withGroup]), 'emptyViews')).toEqual([]);
  });

  it('counts a note as content, and labels an unnamed view by its class', () => {
    const note = view('', [createObject('DiagramModelNote', {}, { newId })]);
    const unnamed = view('');
    const issues = issuesOf(modelOf([], [note, unnamed]), 'emptyViews');
    expect(issues.map((issue) => issue.object.id)).toEqual([unnamed.id]);
    expect(issues[0]?.object).toMatchObject({ name: '', label: 'View' });
  });

  it('leaves sketch views out', () => {
    const sketch = createObject('SketchModel', { name: 'sketch' }, { newId });
    expect(issuesOf(modelOf([], [sketch]), 'emptyViews')).toEqual([]);
  });
});

describe('Illegal relation (InvalidRelationsCheckerTests)', () => {
  it('finds a relationship that the rules do not allow between its ends', () => {
    const actor = element('BusinessActor');
    const role = element('BusinessRole');
    const node = element('Node');
    const assignment = relationship('AssignmentRelationship', actor, role, 'relation');
    expect(issuesOf(modelOf([actor, role, node, assignment]), 'invalidRelations')).toEqual([]);

    const bogus = { ...assignment, target: node.id };
    const issues = issuesOf(modelOf([actor, role, node, bogus]), 'invalidRelations');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'error',
      object: { id: bogus.id, kind: 'relationship', type: 'AssignmentRelationship' },
      source: { id: actor.id, type: 'BusinessActor', label: 'Business Actor' },
      target: { id: node.id, type: 'Node', label: 'Node' },
    });
  });

  it('applies the Junction rules: what leads into a Junction must fit what it leads to', () => {
    const actor = element('BusinessActor');
    const junction = element('Junction');
    const node = element('Node');
    const into = relationship('AssignmentRelationship', actor, junction);
    const out = relationship('AssignmentRelationship', junction, node);
    // An assignment from a Business Actor to a Node is not allowed, so the second one is not.
    expect(objectIds(modelOf([actor, junction, node, into, out]), 'invalidRelations')).toEqual([
      into.id,
      out.id,
    ]);
  });

  it('refuses a relationship to its own end', () => {
    const a = element('BusinessActor');
    const b = element('BusinessActor');
    const association = relationship('AssociationRelationship', a, b);
    const toItsEnd = relationship('AssociationRelationship', association, a);
    expect(objectIds(modelOf([a, b, association, toItsEnd]), 'invalidRelations')).toEqual([
      toItsEnd.id,
    ]);
  });

  it('uses the given relationship matrix', () => {
    const actor = element('BusinessActor');
    const role = element('BusinessRole');
    const assignment = relationship('AssignmentRelationship', actor, role);
    const empty = new RelationshipsMatrix({}, RELATIONSHIP_KEY_LETTERS);
    const issues = validateModel(modelOf([actor, role, assignment]), {
      checks: ['invalidRelations'],
      matrix: empty,
    });
    expect(issues.map((issue) => issue.object.id)).toEqual([assignment.id]);
  });
});

describe('Junction relationships (JunctionsCheckerTests)', () => {
  it('finds a Junction with relationships of different types, once', () => {
    const e1 = element('BusinessActor');
    const junction = element('Junction');
    const e2 = element('BusinessActor');
    const rel1 = relationship('AssignmentRelationship', e1, junction);
    const rel2 = relationship('AssignmentRelationship', junction, e2);
    expect(issuesOf(modelOf([e1, junction, e2, rel1, rel2]), 'junctions')).toEqual([]);

    const rel3 = relationship('TriggeringRelationship', junction, e2);
    const rel4 = relationship('ServingRelationship', junction, e2);
    const issues = issuesOf(modelOf([e1, junction, e2, rel1, rel2, rel3, rel4]), 'junctions');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'error',
      object: { id: junction.id, kind: 'element', type: 'Junction', label: 'Junction' },
    });
  });

  it("counts a Grouping's aggregation, which the relationship rules allow", () => {
    const grouping = element('Grouping');
    const actor = element('BusinessActor');
    const junction = element('Junction');
    const role = element('BusinessRole');
    const model = modelOf([
      grouping,
      actor,
      junction,
      role,
      relationship('AggregationRelationship', grouping, junction),
      relationship('AssignmentRelationship', actor, junction),
      relationship('AssignmentRelationship', junction, role),
    ]);
    expect(objectIds(model, 'invalidRelations')).toEqual([]);
    expect(objectIds(model, 'junctions')).toEqual([junction.id]);
  });
});

describe('Unused Element (UnusedElementsCheckerTests)', () => {
  it('warns of an element that no view shows', () => {
    const actor = element('BusinessActor');
    const issues = issuesOf(modelOf([actor], [view('Default View')]), 'unusedElements');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ level: 'warning', object: { id: actor.id } });

    const shown = view('Default View', [objectOf(actor)]);
    expect(issuesOf(modelOf([actor], [shown]), 'unusedElements')).toEqual([]);
  });

  it('counts an object nested at any depth, and Junctions too', () => {
    const actor = element('BusinessActor');
    const junction = element('Junction');
    const group = createObject('DiagramModelGroup', { children: [objectOf(actor)] }, { newId });
    const model = modelOf([actor, junction], [view('v', [group])]);
    expect(objectIds(model, 'unusedElements')).toEqual([junction.id]);
  });
});

describe('Unused Relation (UnusedRelationsCheckerTests)', () => {
  it('warns of a relationship that no view shows', () => {
    const e1 = element('BusinessActor');
    const e2 = element('BusinessActor');
    const association = relationship('AssociationRelationship', e1, e2);
    const notDrawn = view('Default View', [objectOf(e1), objectOf(e2)]);
    const issues = issuesOf(modelOf([association, e1, e2], [notDrawn]), 'unusedRelations');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'warning',
      object: { id: association.id, kind: 'relationship', label: 'Association relation' },
    });

    const connection = connectionOf(association, 'dmo1', 'dmo2');
    const drawn = view('Default View', [
      objectOf(e1, { id: 'dmo1', sourceConnections: [connection] }),
      objectOf(e2, { id: 'dmo2', targetConnections: [connection.id] }),
    ]);
    expect(issuesOf(modelOf([association, e1, e2], [drawn]), 'unusedRelations')).toEqual([]);
  });
});

describe('Concept in Viewpoint (ViewpointCheckerTests)', () => {
  it("warns of an object whose element the view's viewpoint does not allow", () => {
    const node = element('Node');
    const dmo = objectOf(node);
    const noViewpoint = view('view', [dmo]);
    expect(issuesOf(modelOf([node], [noViewpoint]), 'viewpoint')).toEqual([]);

    const organization = { ...noViewpoint, viewpoint: 'organization' };
    const issues = issuesOf(modelOf([node], [organization]), 'viewpoint');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'warning',
      object: { id: dmo.id, kind: 'component', type: 'Node', label: 'Node', conceptId: node.id },
      view: { id: organization.id, name: 'view' },
      viewpoint: { id: 'organization', name: 'Organization' },
    });
  });

  it('allows Junction and Grouping everywhere, and checks objects nested at any depth', () => {
    const junction = element('Junction');
    const grouping = element('Grouping');
    const node = element('Node');
    const nested = objectOf(node);
    const group = createObject('DiagramModelGroup', { children: [nested] }, { newId });
    const model = modelOf(
      [junction, grouping, node],
      [
        view(
          'view',
          [objectOf(junction), objectOf(grouping, { children: [group] })],
          'organization',
        ),
      ],
    );
    expect(objectIds(model, 'viewpoint')).toEqual([nested.id]);
  });

  it('does not check connections', () => {
    const actor = element('BusinessActor');
    const flow = relationship('FlowRelationship', actor, actor);
    const connection = connectionOf(flow, 'dmo1', 'dmo1');
    const model = modelOf(
      [actor, flow],
      [
        view(
          'view',
          [objectOf(actor, { id: 'dmo1', sourceConnections: [connection] })],
          'organization',
        ),
      ],
    );
    // The Organization viewpoint has no Flow relationship.
    expect(objectIds(model, 'viewpoint')).toEqual([]);
  });
});

describe('Visual Nesting (NestedElementsCheckerTests)', () => {
  it('advises on an object nested without a nesting relationship', () => {
    const grouping = element('Grouping');
    const location = element('Location');
    const child = objectOf(location);
    const parent = objectOf(grouping, { children: [child] });
    const nested = view('view', [parent]);

    // No relationship.
    const issues = issuesOf(modelOf([grouping, location], [nested]), 'nesting');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      level: 'advice',
      object: { id: child.id, kind: 'component', conceptId: location.id },
      parent: { id: parent.id, conceptId: grouping.id },
      view: { id: nested.id },
    });

    // An Association in the model, not drawn.
    const association = relationship('AssociationRelationship', grouping, location);
    expect(objectIds(modelOf([grouping, location, association], [nested]), 'nesting')).toEqual([
      child.id,
    ]);

    // A Composition in the model makes it right.
    const composition = relationship('CompositionRelationship', grouping, location);
    expect(
      objectIds(modelOf([grouping, location, association, composition], [nested]), 'nesting'),
    ).toEqual([]);

    // And the Association disconnected.
    expect(objectIds(modelOf([grouping, location, composition], [nested]), 'nesting')).toEqual([]);
  });

  /** A view with `child` nested in `parent`, and the relationship drawn between them. */
  function drawnNesting(
    relationshipType: RelationshipType,
    from: 'parent' | 'child',
    extra: readonly AnyArchimateConcept[] = [],
  ) {
    const parentElement = element('BusinessActor', 'parent');
    const childElement = element('BusinessRole', 'child');
    const [source, target] =
      from === 'parent' ? [parentElement, childElement] : [childElement, parentElement];
    const drawn = relationship(relationshipType, source, target);
    const [sourceId, targetId] = from === 'parent' ? ['parent', 'child'] : ['child', 'parent'];
    const connection = connectionOf(drawn, sourceId, targetId);
    const outgoing = { sourceConnections: [connection] };
    const incoming = { targetConnections: [connection.id] };
    const child = objectOf(childElement, {
      id: 'child',
      ...(from === 'child' ? outgoing : incoming),
    });
    const parent = objectOf(parentElement, {
      id: 'parent',
      children: [child],
      ...(from === 'parent' ? outgoing : incoming),
    });
    return modelOf([parentElement, childElement, drawn, ...extra], [view('view', [parent])]);
  }

  it('accepts a drawn nesting relationship from the parent', () => {
    expect(objectIds(drawnNesting('AssignmentRelationship', 'parent'), 'nesting')).toEqual([]);
    expect(objectIds(drawnNesting('CompositionRelationship', 'parent'), 'nesting')).toEqual([]);
  });

  it('advises on a drawn nesting relationship from the child', () => {
    expect(objectIds(drawnNesting('AssignmentRelationship', 'child'), 'nesting')).toEqual([
      'child',
    ]);
  });

  it('wants a specialization from the child', () => {
    expect(objectIds(drawnNesting('SpecializationRelationship', 'child'), 'nesting')).toEqual([]);
    expect(objectIds(drawnNesting('SpecializationRelationship', 'parent'), 'nesting')).toEqual([
      'child',
    ]);
  });

  it('advises on a drawn non-nesting relationship, whatever else the model has', () => {
    const model = drawnNesting('AssociationRelationship', 'parent');
    expect(objectIds(model, 'nesting')).toEqual(['child']);
  });

  it('skips nested Junctions, and objects in a visual group', () => {
    const actor = element('BusinessActor');
    const junction = element('Junction');
    const role = element('BusinessRole');
    const group = createObject('DiagramModelGroup', { children: [objectOf(role)] }, { newId });
    const model = modelOf(
      [actor, junction, role],
      [view('view', [objectOf(actor, { children: [objectOf(junction), group] })])],
    );
    expect(objectIds(model, 'nesting')).toEqual([]);
  });
});

describe('the issues (AbstractIssueTypeTests)', () => {
  it("gives an element's issue the element, and a component's issue its element too", () => {
    const actor = element('BusinessActor', 'actor');
    const dmo = objectOf(actor);
    const model = modelOf([actor], [view('view', [dmo], 'organization')]);
    expect(issuesOf(model, 'duplicateElements')).toEqual([]);
    expect(issuesOf(model, 'viewpoint')).toEqual([]);

    const node = element('Node', 'node');
    const nodeObject = objectOf(node);
    const withNode = modelOf([node], [view('view', [nodeObject], 'organization')]);
    const [issue] = issuesOf(withNode, 'viewpoint');
    // Archi's adapter answers the element of a diagram object as its concept.
    expect(issue?.object).toEqual({
      id: nodeObject.id,
      kind: 'component',
      type: 'Node',
      name: 'node',
      label: 'node',
      conceptId: node.id,
    });
  });
});

describe('the validator (Validator)', () => {
  /** A model with one issue of every check. */
  function everyIssue() {
    const actor = element('BusinessActor', 'twin');
    const twin = element('BusinessActor', 'twin');
    const node = element('Node');
    const junction = element('Junction');
    const bogus = relationship('AssignmentRelationship', actor, node);
    const mixed1 = relationship('AssignmentRelationship', actor, junction);
    const mixed2 = relationship('TriggeringRelationship', junction, twin);
    const nested = objectOf(twin);
    const shown = view(
      'shown',
      [objectOf(actor, { children: [nested] }), objectOf(node)],
      'organization',
    );
    const empty = view('empty');
    return {
      model: modelOf([actor, twin, node, junction, bogus, mixed1, mixed2], [shown, empty]),
      actor,
      twin,
      node,
      junction,
      bogus,
      mixed1,
      mixed2,
      nested,
      empty,
    };
  }

  it('collects the errors, then the warnings, then the advice, each in the order of the checks', () => {
    const { model } = everyIssue();
    const issues = validateModel(model);
    expect(issues.map((issue) => `${issue.level} ${issue.check}`)).toEqual([
      'error invalidRelations',
      'error invalidRelations',
      'error invalidRelations',
      'error junctions',
      'warning unusedElements',
      'warning unusedRelations',
      'warning unusedRelations',
      'warning unusedRelations',
      'warning viewpoint',
      'warning duplicateElements',
      'warning duplicateElements',
      'advice emptyViews',
      'advice nesting',
    ]);
  });

  it('runs only the asked checks', () => {
    const { model, empty } = everyIssue();
    const issues = validateModel(model, { checks: ['emptyViews'] });
    expect(issues.map((issue) => issue.object.id)).toEqual([empty.id]);
    expect(validateModel(model, { checks: [] })).toEqual([]);
  });

  it('groups the issues into categories, none when everything is OK', () => {
    const { model } = everyIssue();
    const categories = issueCategories(validateModel(model));
    expect(categories.map((category) => [category.level, category.issues.length])).toEqual([
      ['error', 4],
      ['warning', 7],
      ['advice', 2],
    ]);
    expect(
      issueCategories(validateModel(model, { checks: ['emptyViews'] })).map((c) => c.level),
    ).toEqual(['advice']);
    expect(issueCategories(validateModel(modelOf([])))).toEqual([]);
  });

  it('collects its targets in model order, sketch views left out', () => {
    const { model, actor, twin, node, junction, bogus, mixed1, mixed2 } = everyIssue();
    const withSketch = modelOf(
      [actor, twin, node, junction, bogus, mixed1, mixed2],
      [createObject('SketchModel', { name: 'sketch' }, { newId })],
    );
    const targets = validationTargets(model);
    expect(targets.elements.map((object) => object.id)).toEqual([
      actor.id,
      twin.id,
      node.id,
      junction.id,
    ]);
    expect(targets.relationships.map((object) => object.id)).toEqual([
      bogus.id,
      mixed1.id,
      mixed2.id,
    ]);
    expect(targets.views.map((object) => object.name)).toEqual(['shown', 'empty']);
    expect(validationTargets(withSketch).views).toEqual([]);
  });
});
