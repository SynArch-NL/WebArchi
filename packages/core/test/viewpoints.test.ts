import { describe, expect, it } from 'vitest';

import {
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  NONE_VIEWPOINT,
  RELATIONSHIP_TYPES,
  VIEWPOINTS,
  VIEWPOINTS_VERSION,
  getAllViewpoints,
  getViewpoint,
  isAllowedConcept,
  isAllowedViewComponent,
  isSubtypeOf,
  type ElementCategoryId,
} from '../src/index.ts';
import { readArchiModelFile, readViewpointsXml } from './archi-sources.ts';

// The collections of ViewpointManager.java
// (archi-master/com.archimatetool.model/src/com/archimatetool/model/viewpoints/ViewpointManager.java).
const ELEMENT_COLLECTIONS: Readonly<Record<string, ElementCategoryId>> = {
  $BusinessElements$: 'business',
  $ApplicationElements$: 'application',
  $TechnologyElements$: 'technology',
  $PhysicalElements$: 'physical',
  $StrategyElements$: 'strategy',
  $MotivationElements$: 'motivation',
  $ImplementationMigrationElements$: 'implementationMigration',
};
const RELATIONSHIP_COLLECTIONS: Readonly<Record<string, string>> = {
  $StructuralRelationships$: 'StructuralRelationship',
  $DependencyRelationships$: 'DependendencyRelationship',
  $DynamicRelationships$: 'DynamicRelationship',
  $OtherRelationships$: 'OtherRelationship',
};

function expand(concept: string): readonly string[] {
  const category = ELEMENT_COLLECTIONS[concept];
  if (category !== undefined) {
    return ELEMENT_CATEGORIES.find((item) => item.id === category)?.elementTypes ?? [];
  }
  const supertype = RELATIONSHIP_COLLECTIONS[concept];
  if (supertype !== undefined) {
    return RELATIONSHIP_TYPES.filter((type) => isSubtypeOf(type, supertype));
  }
  return [concept];
}

describe('viewpoints against viewpoints.xml', () => {
  const source = readViewpointsXml();

  it('has the version and all 25 viewpoints in file order', () => {
    expect(readArchiModelFile('model/viewpoints.xml')).toContain(
      `<viewpoints version="${VIEWPOINTS_VERSION}">`,
    );
    expect(source).toHaveLength(25);
    expect(VIEWPOINTS.map(({ id, name }) => ({ id, name }))).toEqual(
      source.map(({ id, name }) => ({ id, name })),
    );
  });

  it('has the concepts of every viewpoint with the collections expanded', () => {
    for (const viewpoint of source) {
      const generated = VIEWPOINTS.find((item) => item.id === viewpoint.id);
      const expected = new Set(viewpoint.concepts.flatMap(expand));
      const actual = new Set([
        ...(generated?.elementTypes ?? []),
        ...(generated?.relationshipTypes ?? []),
      ]);
      expect(actual, viewpoint.id).toEqual(expected);
    }
  });

  it('has the organization viewpoint of Archi ViewpointManagerTests', () => {
    const organization = VIEWPOINTS.find((item) => item.id === 'organization');
    expect(organization?.name).toBe('Organization');
    expect(organization?.elementTypes).toContain('BusinessActor');
    expect(organization?.elementTypes).toContain('BusinessRole');
    expect(organization?.elementTypes).not.toContain('Node');
  });

  it('expands collections into element types', () => {
    const cooperation = VIEWPOINTS.find((item) => item.id === 'application_cooperation');
    expect(cooperation?.elementTypes).toEqual([
      'ApplicationComponent',
      'ApplicationCollaboration',
      'ApplicationInterface',
      'ApplicationFunction',
      'ApplicationInteraction',
      'ApplicationProcess',
      'ApplicationEvent',
      'ApplicationService',
      'DataObject',
      'Location',
    ]);
  });
});

// Translates Archi's ViewpointManagerTests
// (archi-master/tests/com.archimatetool.model.tests/src/com/archimatetool/model/viewpoints/ViewpointManagerTests.java).
describe('viewpoint rules (Archi ViewpointManagerTests)', () => {
  it('the none viewpoint allows every concept', () => {
    for (const type of ELEMENT_TYPES) {
      expect(isAllowedConcept(NONE_VIEWPOINT, type)).toBe(true);
    }
    for (const type of RELATIONSHIP_TYPES) {
      expect(isAllowedConcept(NONE_VIEWPOINT, type)).toBe(true);
    }
    expect(isAllowedConcept(NONE_VIEWPOINT, 'Junction')).toBe(true);
  });

  it('getAllViewpoints puts the none viewpoint first', () => {
    const list = getAllViewpoints();
    expect(list[0]).toBe(NONE_VIEWPOINT);
    expect(list).toHaveLength(26);
  });

  it('getViewpoint returns the none viewpoint for an empty or unknown id', () => {
    expect(getViewpoint(undefined)).toBe(NONE_VIEWPOINT);
    expect(getViewpoint('')).toBe(NONE_VIEWPOINT);
    expect(getViewpoint('some_bogus')).toBe(NONE_VIEWPOINT);
  });

  it('getViewpoint returns a viewpoint', () => {
    const viewpoint = getViewpoint('organization');
    expect(viewpoint.id).toBe('organization');
    expect(viewpoint.name).toBe('Organization');
  });

  it('isAllowedDiagramModelComponent', () => {
    const organization = getViewpoint('organization');
    const actor = { conceptType: 'BusinessActor' } as const;
    const node = { conceptType: 'Node' } as const;
    const role = { conceptType: 'BusinessRole' } as const;

    expect(isAllowedViewComponent(organization, actor)).toBe(true);
    expect(isAllowedViewComponent(organization, node)).toBe(false);
    expect(
      isAllowedViewComponent(organization, {
        conceptType: 'AssociationRelationship',
        source: actor,
        target: node,
      }),
    ).toBe(false);
    expect(
      isAllowedViewComponent(organization, {
        conceptType: 'AssociationRelationship',
        source: actor,
        target: role,
      }),
    ).toBe(true);
  });

  it('isAllowedConceptForDiagramModel', () => {
    const organization = getViewpoint('organization');
    expect(isAllowedConcept(organization, 'BusinessActor')).toBe(true);
    expect(isAllowedConcept(organization, 'Node')).toBe(false);
  });
});

describe('viewpoint rules', () => {
  it('sorts the viewpoints by name as Java String.compareTo does', () => {
    const names = getAllViewpoints()
      .slice(1)
      .map((viewpoint) => viewpoint.name);
    expect(names).toEqual([...names].sort());
  });

  it('allows Junction and Grouping and the listed element types in every viewpoint', () => {
    for (const viewpoint of getAllViewpoints()) {
      for (const type of ELEMENT_TYPES) {
        const expected =
          viewpoint.elementTypes.length === 0 ||
          type === 'Junction' ||
          type === 'Grouping' ||
          viewpoint.elementTypes.includes(type);
        expect(isAllowedConcept(viewpoint, type), `${viewpoint.id} ${type}`).toBe(expected);
      }
    }
  });

  it('allows every relationship type when a viewpoint lists none', () => {
    for (const viewpoint of getAllViewpoints()) {
      expect(viewpoint.relationshipTypes).toEqual([]);
      for (const type of RELATIONSHIP_TYPES) {
        expect(isAllowedConcept(viewpoint, type)).toBe(true);
      }
    }
  });

  it('limits relationships when a viewpoint lists relationship types', () => {
    const structural = {
      id: 'structural',
      name: 'Structural',
      elementTypes: [],
      relationshipTypes: ['CompositionRelationship', 'AggregationRelationship'],
    } as const;
    expect(isAllowedConcept(structural, 'CompositionRelationship')).toBe(true);
    expect(isAllowedConcept(structural, 'FlowRelationship')).toBe(false);
    expect(isAllowedConcept(structural, 'Node')).toBe(true);
  });

  it('checks a connection to a connection recursively', () => {
    const organization = getViewpoint('organization');
    const allowedConnection = {
      conceptType: 'AssignmentRelationship',
      source: { conceptType: 'BusinessActor' },
      target: { conceptType: 'BusinessRole' },
    } as const;
    const disallowedConnection = {
      conceptType: 'ServingRelationship',
      source: { conceptType: 'Node' },
      target: { conceptType: 'BusinessRole' },
    } as const;
    const location = { conceptType: 'Location' } as const;

    expect(
      isAllowedViewComponent(organization, {
        conceptType: 'AssociationRelationship',
        source: location,
        target: allowedConnection,
      }),
    ).toBe(true);
    expect(
      isAllowedViewComponent(organization, {
        conceptType: 'AssociationRelationship',
        source: location,
        target: disallowedConnection,
      }),
    ).toBe(false);
  });
});
