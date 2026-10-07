// The first two describe blocks translate the relationship cases of Archi's ArchimateModelUtilsTests
// (archi-master/tests/com.archimatetool.model.tests/src/com/archimatetool/model/util/ArchimateModelUtilsTests.java).
// The other blocks cover the junction rules of ArchimateModelUtils.isValidRelationship and
// isValidRelationshipStart beyond Archi's own tests.

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  createRelationshipGraph,
  getAllRelationshipsForConcept,
  getValidRelationshipTypes,
  getValidRelationships,
  hasDirectRelationship,
  RelationshipsMatrix,
  isValidRelationship,
  isValidRelationshipStart,
  relationshipsMatrix,
  sortConceptTypes,
  type ElementType,
} from '../src/index.ts';
import { TestModel } from './test-model.ts';

function categoryTypes(id: string): readonly ElementType[] {
  return ELEMENT_CATEGORIES.find((category) => category.id === id)?.elementTypes ?? [];
}

describe('ArchimateModelUtils (Archi ArchimateModelUtilsTests)', () => {
  it('hasDirectRelationship', () => {
    const model = new TestModel();
    const sourceConcept = model.concept('BusinessActor');
    const someTarget = model.concept('BusinessRole');
    const unconnected = model.concept('AssociationRelationship');

    expect(hasDirectRelationship(model.graph, sourceConcept, unconnected)).toBe(false);
    expect(hasDirectRelationship(model.graph, unconnected, sourceConcept)).toBe(false);

    let relationship = model.connect('AssociationRelationship', sourceConcept, someTarget);
    expect(hasDirectRelationship(model.graph, sourceConcept, relationship)).toBe(true);
    expect(hasDirectRelationship(model.graph, relationship, sourceConcept)).toBe(true);

    relationship = model.reconnect(relationship, someTarget, sourceConcept);
    expect(hasDirectRelationship(model.graph, sourceConcept, relationship)).toBe(true);
    expect(hasDirectRelationship(model.graph, relationship, sourceConcept)).toBe(true);
  });

  it('getRelationshipDerivation, getDerivedRelationships, and getDirectRelationships', () => {
    // Archi's relationships.xml has no uppercase (direct) letters yet.
    expect(
      relationshipsMatrix.getRelationshipDerivation(
        'BusinessActor',
        'BusinessActor',
        'FlowRelationship',
      ),
    ).toBe('derived');
    expect(
      relationshipsMatrix.getRelationshipsByDerivation('BusinessActor', 'BusinessActor', true).size,
    ).toBe(7);
    expect(
      relationshipsMatrix.getRelationshipsByDerivation('BusinessActor', 'BusinessActor', false)
        .size,
    ).toBe(0);
  });

  it('getValidRelationships in the order of getRelationsClasses()', () => {
    expect(getValidRelationshipTypes('BusinessActor', 'BusinessRole')).toEqual([
      'AssignmentRelationship',
      'ServingRelationship',
      'TriggeringRelationship',
      'FlowRelationship',
      'AssociationRelationship',
    ]);
    const model = new TestModel();
    expect(
      getValidRelationships(
        model.graph,
        model.concept('BusinessActor'),
        model.concept('BusinessRole'),
      ),
    ).toEqual(getValidRelationshipTypes('BusinessActor', 'BusinessRole'));
  });

  it('getAllRelationshipsForConcept without relationships', () => {
    const model = new TestModel();
    expect(getAllRelationshipsForConcept(model.graph, model.concept('BusinessActor'))).toEqual([]);
  });

  it('getAllRelationshipsForConcept', () => {
    const model = new TestModel();
    const element1 = model.concept('BusinessActor');
    const element2 = model.concept('BusinessRole');

    model.connect('AssociationRelationship', element1, element2);
    expect(getAllRelationshipsForConcept(model.graph, element1)).toHaveLength(1);
    expect(getAllRelationshipsForConcept(model.graph, element2)).toHaveLength(1);

    model.connect('AssociationRelationship', element1, element2);
    expect(getAllRelationshipsForConcept(model.graph, element1)).toHaveLength(2);
    expect(getAllRelationshipsForConcept(model.graph, element2)).toHaveLength(2);
  });

  it('sortClasses with the business classes', () => {
    const classes = categoryTypes('business');
    expect(sortConceptTypes([...classes].reverse())).toEqual(classes);
  });

  it('sortClasses with mixed classes', () => {
    const [strategy0, strategy1] = categoryTypes('strategy');
    const [business0, business1] = categoryTypes('business');
    const [application0] = categoryTypes('application');
    const sorted = sortConceptTypes(
      [application0, business1, business0, strategy1, strategy0].filter(
        (type): type is ElementType => type !== undefined,
      ),
    );
    expect(sorted).toEqual([strategy0, strategy1, business0, business1, application0]);
  });

  it('the category classes have the right abstract type', () => {
    expect(categoryTypes('strategy')).toHaveLength(4);
    expect(categoryTypes('business')).toHaveLength(13);
    expect(categoryTypes('application')).toHaveLength(9);
    expect(categoryTypes('technology')).toHaveLength(13);
    expect(categoryTypes('physical')).toHaveLength(4);
    expect(categoryTypes('motivation')).toHaveLength(10);
    expect(categoryTypes('implementationMigration')).toHaveLength(5);
    expect(categoryTypes('other')).toEqual(['Location', 'Grouping']);
    expect(categoryTypes('connector')).toEqual(['Junction']);
    expect(RELATIONSHIP_TYPES).toHaveLength(11);
    expect(ELEMENT_TYPES).toHaveLength(61);
  });
});

describe('junctions with Grouping and Location (Archi issue #1229 tests)', () => {
  it('allows aggregation from a Grouping to a junction with other relationships', () => {
    const model = new TestModel();
    const grouping = model.concept('Grouping');
    const junction = model.concept('Junction');
    model.connect('TriggeringRelationship', junction, model.concept('BusinessActor'));

    expect(isValidRelationship(model.graph, grouping, junction, 'AggregationRelationship')).toBe(
      true,
    );
  });

  it('allows composition from a Grouping to a junction with other relationships', () => {
    const model = new TestModel();
    const grouping = model.concept('Grouping');
    const junction = model.concept('Junction');
    model.connect('TriggeringRelationship', junction, model.concept('BusinessActor'));

    expect(isValidRelationship(model.graph, grouping, junction, 'CompositionRelationship')).toBe(
      true,
    );
  });

  it('is independent of the order of a Grouping composition and an actor assignment', () => {
    let model = new TestModel();
    let businessActor = model.concept('BusinessActor');
    let grouping = model.concept('Grouping');
    let junction = model.concept('Junction');
    model.connect('AssignmentRelationship', businessActor, junction);
    expect(isValidRelationship(model.graph, grouping, junction, 'CompositionRelationship')).toBe(
      true,
    );

    model = new TestModel();
    businessActor = model.concept('BusinessActor');
    grouping = model.concept('Grouping');
    junction = model.concept('Junction');
    model.connect('CompositionRelationship', grouping, junction);
    expect(
      isValidRelationship(model.graph, businessActor, junction, 'AssignmentRelationship'),
    ).toBe(true);
  });

  it('allows aggregation from a Location to a junction with other relationships', () => {
    const model = new TestModel();
    const location = model.concept('Location');
    const junction = model.concept('Junction');
    model.connect('TriggeringRelationship', junction, model.concept('BusinessActor'));

    expect(isValidRelationship(model.graph, location, junction, 'AggregationRelationship')).toBe(
      true,
    );
  });

  it('still blocks aggregation from another element to a junction with mixed types', () => {
    const model = new TestModel();
    const businessActor = model.concept('BusinessActor');
    const junction = model.concept('Junction');
    model.connect('TriggeringRelationship', junction, model.concept('BusinessActor'));

    expect(
      isValidRelationship(model.graph, businessActor, junction, 'AggregationRelationship'),
    ).toBe(false);
  });

  it('still blocks a junction to a junction with a different relationship type', () => {
    const model = new TestModel();
    const sourceJunction = model.concept('Junction');
    const targetJunction = model.concept('Junction');
    model.connect('AssociationRelationship', targetJunction, model.concept('BusinessActor'));

    expect(
      isValidRelationship(model.graph, sourceJunction, targetJunction, 'TriggeringRelationship'),
    ).toBe(false);
  });
});

describe('junction rules', () => {
  // relationships.xml: BusinessActor -> BusinessRole "fiotv", BusinessActor -> BusinessActor
  // "cfgostv", BusinessObject -> BusinessRole "o", Junction -> BusinessActor "fiortv".

  it('checks every concept that leads into a source junction against the target', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const junction = model.concept('Junction');
    model.connect('AssignmentRelationship', actor, junction);

    // BusinessActor -> BusinessRole allows assignment
    expect(
      isValidRelationship(
        model.graph,
        junction,
        model.concept('BusinessRole'),
        'AssignmentRelationship',
      ),
    ).toBe(true);
    // BusinessActor -> BusinessActor does not, although Junction -> BusinessActor does
    expect(
      relationshipsMatrix.isValidRelationship(
        'Junction',
        'BusinessActor',
        'AssignmentRelationship',
      ),
    ).toBe(true);
    expect(
      isValidRelationship(
        model.graph,
        junction,
        model.concept('BusinessActor'),
        'AssignmentRelationship',
      ),
    ).toBe(false);
  });

  it('checks the source against every concept a target junction leads to', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    model.connect('AssignmentRelationship', junction, model.concept('BusinessRole'));

    expect(
      isValidRelationship(
        model.graph,
        model.concept('BusinessActor'),
        junction,
        'AssignmentRelationship',
      ),
    ).toBe(true);
    // BusinessObject -> BusinessRole only allows association
    expect(
      isValidRelationship(
        model.graph,
        model.concept('BusinessObject'),
        junction,
        'AssignmentRelationship',
      ),
    ).toBe(false);
  });

  it('requires one relationship type on a source junction', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    model.connect('FlowRelationship', model.concept('BusinessActor'), junction);
    const role = model.concept('BusinessRole');

    expect(isValidRelationship(model.graph, junction, role, 'FlowRelationship')).toBe(true);
    expect(isValidRelationship(model.graph, junction, role, 'TriggeringRelationship')).toBe(false);
  });

  it('lets a Grouping composition skip the checks of a target junction', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    model.connect('AccessRelationship', junction, model.concept('BusinessObject'));

    expect(
      isValidRelationship(
        model.graph,
        model.concept('Grouping'),
        junction,
        'AggregationRelationship',
      ),
    ).toBe(true);
    expect(
      isValidRelationship(
        model.graph,
        model.concept('BusinessActor'),
        junction,
        'AggregationRelationship',
      ),
    ).toBe(false);
  });

  it('ignores Grouping and Location compositions for the type of a junction', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    model.connect('CompositionRelationship', model.concept('Location'), junction);
    model.connect('FlowRelationship', model.concept('BusinessActor'), junction);

    expect(isValidRelationshipStart(model.graph, junction, 'FlowRelationship')).toBe(true);
    expect(
      isValidRelationship(model.graph, junction, model.concept('BusinessRole'), 'FlowRelationship'),
    ).toBe(true);
  });

  it('still checks a Grouping or Location that leads into a source junction, as Archi does', () => {
    // Archi exempts these compositions from the single-type rule, but not from the check of
    // the concepts that lead into the junction: Location -> BusinessObject is "acgo" (no
    // realization), while Junction -> BusinessObject is "aor".
    const model = new TestModel();
    const junction = model.concept('Junction');
    const object = model.concept('BusinessObject');
    expect(isValidRelationship(model.graph, junction, object, 'RealizationRelationship')).toBe(
      true,
    );

    model.connect('CompositionRelationship', model.concept('Location'), junction);
    expect(isValidRelationship(model.graph, junction, object, 'RealizationRelationship')).toBe(
      false,
    );
  });

  it('limits the start of a relationship from a junction to its relationship type', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    expect(isValidRelationshipStart(model.graph, junction, 'TriggeringRelationship')).toBe(true);

    model.connect('FlowRelationship', model.concept('BusinessActor'), junction);
    expect(isValidRelationshipStart(model.graph, junction, 'FlowRelationship')).toBe(true);
    expect(isValidRelationshipStart(model.graph, junction, 'TriggeringRelationship')).toBe(false);
  });

  it('uses the matrix for the start of a relationship from other concepts', () => {
    const model = new TestModel();
    for (const type of RELATIONSHIP_TYPES) {
      expect(isValidRelationshipStart(model.graph, model.concept('BusinessActor'), type)).toBe(
        relationshipsMatrix.isValidRelationshipStart('BusinessActor', type),
      );
    }
  });
});

describe('rules with another relationship matrix', () => {
  // The app-api passes the matrix of the rules installed in OneDB (ADR-0003).
  const servingOnly = new RelationshipsMatrix(
    { BusinessActor: { BusinessRole: 'v' }, Junction: { BusinessRole: 'v' } },
    { v: 'ServingRelationship' },
  );

  it('uses the given matrix instead of the generated one', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    expect(isValidRelationship(model.graph, actor, role, 'ServingRelationship', servingOnly)).toBe(
      true,
    );
    expect(
      isValidRelationship(model.graph, actor, role, 'AssignmentRelationship', servingOnly),
    ).toBe(false);
    expect(getValidRelationships(model.graph, actor, role, servingOnly)).toEqual([
      'ServingRelationship',
    ]);
    expect(getValidRelationshipTypes('BusinessActor', 'BusinessRole', servingOnly)).toEqual([
      'ServingRelationship',
    ]);
    expect(isValidRelationshipStart(model.graph, role, 'ServingRelationship', servingOnly)).toBe(
      false,
    );
  });

  it('applies the junction rules with the given matrix', () => {
    const model = new TestModel();
    const junction = model.concept('Junction');
    model.connect('ServingRelationship', model.concept('BusinessObject'), junction);
    // BusinessObject -> BusinessRole is not in this matrix, so the junction cannot lead there.
    expect(
      isValidRelationship(
        model.graph,
        junction,
        model.concept('BusinessRole'),
        'ServingRelationship',
        servingOnly,
      ),
    ).toBe(false);
  });
});

describe('relationships to relationships', () => {
  it('rejects a relationship between a relationship and its own end', () => {
    const model = new TestModel();
    const actor = model.concept('BusinessActor');
    const role = model.concept('BusinessRole');
    const assignment = model.connect('AssignmentRelationship', actor, role);

    expect(isValidRelationship(model.graph, actor, assignment, 'AssociationRelationship')).toBe(
      false,
    );
    expect(isValidRelationship(model.graph, assignment, role, 'AssociationRelationship')).toBe(
      false,
    );
    const other = model.concept('BusinessActor');
    expect(isValidRelationship(model.graph, other, assignment, 'AssociationRelationship')).toBe(
      relationshipsMatrix.isValidRelationship(
        'BusinessActor',
        'AssignmentRelationship',
        'AssociationRelationship',
      ),
    );
  });

  it('counts a relationship to itself once', () => {
    const actor = { id: 'actor', type: 'BusinessActor' } as const;
    const loop = { id: 'loop', type: 'FlowRelationship', source: actor, target: actor } as const;
    expect(getAllRelationshipsForConcept(createRelationshipGraph([loop]), actor)).toEqual([loop]);
  });
});
