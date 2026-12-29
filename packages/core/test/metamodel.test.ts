import { describe, expect, it } from 'vitest';

import {
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  METAMODEL_CLASSES,
  METAMODEL_ENUMS,
  RELATIONSHIP_TYPES,
  getElementCategory,
  getMetamodelClass,
  isConceptType,
  isElementType,
  isRelationshipType,
  isSubtypeOf,
} from '../src/index.ts';
import { readArchiModelFile } from './archi-sources.ts';

function attribute(className: string, name: string) {
  return getMetamodelClass(className)?.attributes.find((item) => item.name === name);
}

describe('concept types', () => {
  it('has the 61 element types in the categories and order of ArchimateModelUtils', () => {
    expect(ELEMENT_CATEGORIES.map((category) => category.id)).toEqual([
      'strategy',
      'business',
      'application',
      'technology',
      'physical',
      'motivation',
      'implementationMigration',
      'other',
      'connector',
    ]);
    expect(ELEMENT_CATEGORIES.map((category) => category.elementTypes.length)).toEqual([
      4, 13, 9, 13, 4, 10, 5, 2, 1,
    ]);
    expect(ELEMENT_TYPES).toHaveLength(61);
    expect(ELEMENT_TYPES[0]).toBe('Resource');
    expect(ELEMENT_TYPES.at(-1)).toBe('Junction');
    expect(ELEMENT_CATEGORIES.flatMap((category) => category.elementTypes)).toEqual(ELEMENT_TYPES);
  });

  it('has the 11 relationship types in the order of getRelationsClasses()', () => {
    expect(RELATIONSHIP_TYPES).toEqual([
      'CompositionRelationship',
      'AggregationRelationship',
      'AssignmentRelationship',
      'RealizationRelationship',
      'ServingRelationship',
      'AccessRelationship',
      'InfluenceRelationship',
      'TriggeringRelationship',
      'FlowRelationship',
      'SpecializationRelationship',
      'AssociationRelationship',
    ]);
  });

  it('has a concrete metamodel class for every concept type', () => {
    for (const type of ELEMENT_TYPES) {
      const metamodelClass = getMetamodelClass(type);
      expect(metamodelClass?.abstract, type).toBe(false);
      expect(isSubtypeOf(type, 'ArchimateElement'), type).toBe(true);
    }
    for (const type of RELATIONSHIP_TYPES) {
      expect(getMetamodelClass(type)?.abstract, type).toBe(false);
      expect(isSubtypeOf(type, 'ArchimateRelationship'), type).toBe(true);
    }
  });

  it('recognises concept types', () => {
    expect(isElementType('BusinessActor')).toBe(true);
    expect(isElementType('ServingRelationship')).toBe(false);
    expect(isRelationshipType('ServingRelationship')).toBe(true);
    expect(isConceptType('Junction')).toBe(true);
    expect(isConceptType('Relationship')).toBe(false);
    expect(isConceptType('ArchimateElement')).toBe(false);
    expect(isConceptType('DiagramModelNote')).toBe(false);
  });

  it('returns the category of an element type', () => {
    expect(getElementCategory('ValueStream')).toBe('strategy');
    expect(getElementCategory('Material')).toBe('physical');
    expect(getElementCategory('Grouping')).toBe('other');
    expect(getElementCategory('Junction')).toBe('connector');
  });
});

describe('metamodel classes from archimate.ecore', () => {
  it('has every class of the ecore file in file order', () => {
    const names = [
      ...readArchiModelFile('model/archimate.ecore').matchAll(
        /<eClassifiers xsi:type="ecore:EClass" name="(\w+)"/g,
      ),
    ].map((match) => match[1]);
    expect(METAMODEL_CLASSES.map((metamodelClass) => metamodelClass.name)).toEqual(names);
  });

  it('follows the supertype hierarchy', () => {
    expect(isSubtypeOf('Contract', 'BusinessObject')).toBe(true);
    expect(isSubtypeOf('Contract', 'PassiveStructureElement')).toBe(true);
    expect(isSubtypeOf('Material', 'PhysicalElement')).toBe(true);
    expect(isSubtypeOf('Material', 'PassiveStructureElement')).toBe(true);
    // Physical alone since Archi 5.11, which dropped TechnologyObject.
    expect(isSubtypeOf('Material', 'TechnologyElement')).toBe(false);
    expect(isSubtypeOf('Artifact', 'TechnologyElement')).toBe(true);
    expect(isSubtypeOf('AccessRelationship', 'DependendencyRelationship')).toBe(true);
    expect(isSubtypeOf('Capability', 'BehaviorElement')).toBe(true);
    expect(isSubtypeOf('BusinessActor', 'BusinessActor')).toBe(true);
    expect(isSubtypeOf('BusinessActor', 'ArchimateRelationship')).toBe(false);
    expect(isSubtypeOf('Unknown', 'ArchimateElement')).toBe(false);
  });

  it('keeps the concept attributes and their defaults', () => {
    expect(attribute('Junction', 'type')).toMatchObject({ type: 'EString', defaultValue: '' });
    expect(attribute('AccessRelationship', 'accessType')).toMatchObject({
      type: 'EInt',
      defaultValue: 0,
    });
    expect(attribute('AssociationRelationship', 'directed')).toMatchObject({
      type: 'EBoolean',
      defaultValue: false,
    });
    expect(attribute('InfluenceRelationship', 'strength')).toMatchObject({ defaultValue: '' });
    expect(attribute('Identifier', 'id')).toMatchObject({ id: true, defaultValue: null });
  });

  it('keeps the defaults that decide how diagrams are stored', () => {
    expect(attribute('Bounds', 'width')?.defaultValue).toBe(-1);
    expect(attribute('Bounds', 'height')?.defaultValue).toBe(-1);
    expect(attribute('DiagramModelObject', 'alpha')?.defaultValue).toBe(255);
    expect(attribute('TextAlignment', 'textAlignment')?.defaultValue).toBe(2);
    expect(attribute('LineObject', 'lineWidth')?.defaultValue).toBe(1);
    expect(attribute('Iconic', 'imagePosition')?.defaultValue).toBe(2);
    expect(attribute('SketchModel', 'background')?.defaultValue).toBe(1);
    expect(attribute('Profile', 'specialization')).toMatchObject({
      required: true,
      defaultValue: true,
    });
    expect(attribute('Folder', 'type')).toMatchObject({ type: 'FolderType', defaultValue: 'user' });
    expect(attribute('ArchimateModel', 'file')).toMatchObject({ transient: true });
  });

  it('keeps the XML names used by the .archimate format', () => {
    expect(getMetamodelClass('ArchimateModel')?.xmlName).toBe('model');
    expect(getMetamodelClass('DiagramModelArchimateObject')?.xmlName).toBe('DiagramObject');
    const children = getMetamodelClass('DiagramModelContainer')?.references.find(
      (reference) => reference.name === 'children',
    );
    expect(children).toMatchObject({ many: true, containment: true, xmlName: 'child' });
    expect(attribute('Documentable', 'documentation')?.xmlKind).toBe('element');
  });

  it('has the folder types', () => {
    expect(METAMODEL_ENUMS.find((item) => item.name === 'FolderType')?.literals).toEqual([
      { name: 'user', value: 0, literal: 'user' },
      { name: 'strategy', value: 1, literal: 'strategy' },
      { name: 'business', value: 2, literal: 'business' },
      { name: 'application', value: 3, literal: 'application' },
      { name: 'technology', value: 4, literal: 'technology' },
      { name: 'relations', value: 5, literal: 'relations' },
      { name: 'other', value: 6, literal: 'other' },
      { name: 'diagrams', value: 7, literal: 'diagrams' },
      { name: 'motivation', value: 8, literal: 'motivation' },
      { name: 'implementation_migration', value: 9, literal: 'implementation_migration' },
    ]);
  });
});
