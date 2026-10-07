import { describe, expect, it } from 'vitest';

import {
  ELEMENT_CATEGORIES,
  RELATIONSHIP_TYPES,
  VIEWPOINTS,
  VIEWPOINTS_VERSION,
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
