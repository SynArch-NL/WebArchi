// The generated RDF mapping table (ADR-0007): complete for every class and feature of the
// metamodel, and with the names that the ADR fixes.

import { describe, expect, it } from 'vitest';

import {
  ACCESS_TYPES,
  AM_NAMESPACE,
  DELEGATED_FEATURES,
  JUNCTION_TYPES,
  MDL_NAMESPACE,
  METAMODEL_CLASSES,
  RDF_CLASSES,
  RDF_FEATURES,
  allFeatures,
  isConceptType,
  isSubtypeOf,
  type ModelClassName,
  type RdfFeatureMapping,
} from '../src/index.ts';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const mdl = (name: string) => MDL_NAMESPACE + name;
const am = (name: string) => AM_NAMESPACE + name;

const concreteClasses = METAMODEL_CLASSES.filter((item) => !item.abstract && !item.interface).map(
  (item) => item.name as ModelClassName,
);

function mappingOf(key: string): RdfFeatureMapping {
  const mapping = RDF_FEATURES[key];
  if (mapping === undefined) {
    throw new Error(`no mapping for ${key}`);
  }
  return mapping;
}

function predicateOf(key: string): string | undefined {
  const mapping = mappingOf(key);
  return 'predicate' in mapping ? mapping.predicate : undefined;
}

describe('the RDF mapping table', () => {
  it('maps every feature of every concrete class', () => {
    for (const className of concreteClasses) {
      for (const feature of allFeatures(className)) {
        const key = `${feature.owner}.${feature.name}`;
        expect(RDF_FEATURES[key], `${className}.${feature.name}`).toBeDefined();
      }
    }
  });

  it('gives every concrete class an RDF class, except the inlined bounds', () => {
    const classes: Readonly<Record<string, { iri: string } | undefined>> = RDF_CLASSES;
    for (const className of concreteClasses) {
      expect(classes[className] === undefined, className).toBe(className === 'Bounds');
    }
    expect(RDF_CLASSES.BusinessActor.iri).toBe(am('BusinessActor'));
    expect(RDF_CLASSES.ArchimateModel.iri).toBe(mdl('Model'));
    expect(RDF_CLASSES.DiagramModelArchimateObject.iri).toBe(mdl('DiagramModelArchimateObject'));
    expect(mappingOf('DiagramModelObject.bounds')).toEqual({ kind: 'inline' });
  });

  it('gives an IRI kind to exactly the classes with an Archi ID', () => {
    const expected = (className: string) => {
      if (!isSubtypeOf(className, 'Identifier')) {
        return undefined;
      }
      if (className === 'ArchimateModel') {
        return 'model';
      }
      if (className === 'Folder') {
        return 'folder';
      }
      if (isConceptType(className)) {
        return 'concept';
      }
      if (className === 'Profile') {
        return 'profile';
      }
      return isSubtypeOf(className, 'DiagramModel') ? 'view' : 'component';
    };
    for (const [className, mapping] of Object.entries(RDF_CLASSES)) {
      expect(mapping.iriKind, className).toBe(expected(className));
    }
    expect(RDF_CLASSES.DiagramModelArchimateConnection.iriKind).toBe('component');
    expect(RDF_CLASSES.SketchModel.iriKind).toBe('view');
  });

  it('uses the generic predicates for names, documentation, and Archi IDs', () => {
    expect(predicateOf('Nameable.name')).toBe('http://www.w3.org/2000/01/rdf-schema#label');
    expect(predicateOf('Feature.name')).toBe('http://www.w3.org/2000/01/rdf-schema#label');
    expect(predicateOf('Documentable.documentation')).toBe('http://purl.org/dc/terms/description');
    expect(mappingOf('Identifier.id')).toEqual({
      kind: 'literal',
      predicate: mdl('archiId'),
      datatype: `${XSD}string`,
    });
  });

  it('qualifies the feature names with several meanings (ADR-0007)', () => {
    expect(mappingOf('Folder.type')).toMatchObject({ kind: 'value', predicate: mdl('folderType') });
    expect(predicateOf('DiagramModelArchimateObject.type')).toBe(mdl('figure'));
    expect(predicateOf('DiagramModelConnection.type')).toBe(mdl('connectionStyle'));
    expect(predicateOf('DiagramModelConnection.source')).toBe(mdl('connectionSource'));
    expect(predicateOf('DiagramModelConnection.target')).toBe(mdl('connectionTarget'));
    expect(predicateOf('Profiles.profiles')).toBe(mdl('profile'));
    expect(predicateOf('ArchimateRelationship.source')).toBe(am('source'));
    expect(predicateOf('Junction.type')).toBe(am('junctionType'));
    expect(predicateOf('Bounds.width')).toBe(mdl('width'));
  });

  it('stores each predicate with one datatype', () => {
    const datatypes = new Map<string, Set<string>>();
    for (const mapping of Object.values(RDF_FEATURES)) {
      if (mapping.kind === 'literal') {
        datatypes.set(
          mapping.predicate,
          (datatypes.get(mapping.predicate) ?? new Set()).add(mapping.datatype),
        );
      }
    }
    for (const [predicate, types] of datatypes) {
      expect(types.size, predicate).toBe(1);
      expect([...types][0], predicate).toMatch(/#(string|int|boolean)$/);
    }
  });

  it('stores contained objects as resources, with a list segment when they have no Archi ID', () => {
    for (const metamodelClass of METAMODEL_CLASSES) {
      for (const reference of metamodelClass.references.filter((item) => item.containment)) {
        const key = `${metamodelClass.name}.${reference.name}`;
        const mapping = mappingOf(key);
        if (mapping.kind === 'inline') {
          continue;
        }
        expect(mapping.kind, key).toBe('contained');
        const identifiable = (reference.allowedTypes ?? [reference.type]).every((type) =>
          isSubtypeOf(type, 'Identifier'),
        );
        expect('segment' in mapping, key).toBe(!identifiable);
      }
    }
    expect(mappingOf('Properties.properties')).toEqual({ kind: 'contained', segment: 'property' });
    expect(mappingOf('Metadata.entries')).toEqual({ kind: 'contained', segment: 'entry' });
    expect(mappingOf('ArchimateModel.metadata')).toEqual({
      kind: 'contained',
      segment: 'metadata',
    });
    expect(mappingOf('Folder.elements')).toEqual({ kind: 'contained' });
  });

  it('stores neither the derived, transient, and version features nor unused ones', () => {
    expect(mappingOf('Connectable.targetConnections')).toEqual({ kind: 'derived' });
    expect(mappingOf('ArchimateModel.file')).toEqual({ kind: 'omitted' });
    expect(mappingOf('ArchimateModel.version')).toEqual({ kind: 'omitted' });
    expect(mappingOf('Lockable.locked')).toEqual({ kind: 'omitted' });
  });

  it('maps the delegated names, which model-rdf leaves out, through the generic name', () => {
    for (const key of DELEGATED_FEATURES) {
      const [className, featureName] = key.split('.');
      const feature = allFeatures(className ?? '').find((item) => item.name === featureName);
      expect(predicateOf(`${feature?.owner}.${featureName}`), key).toBe(
        'http://www.w3.org/2000/01/rdf-schema#label',
      );
    }
  });

  it('maps the values of the value lists as Archi stores them', () => {
    const access = mappingOf('AccessRelationship.accessType');
    const junction = mappingOf('Junction.type');
    if (access.kind !== 'value' || junction.kind !== 'value') {
      throw new Error('access and junction types are value lists');
    }
    expect(Object.keys(access.values).sort()).toEqual(
      ACCESS_TYPES.map(({ value }) => String(value)).sort(),
    );
    expect(access.values['1']).toBe(am('AccessType-read'));
    expect(Object.keys(junction.values).sort()).toEqual(
      JUNCTION_TYPES.map(({ value }) => value).sort(),
    );
    expect(junction.values['']).toBe(am('JunctionType-and'));
  });
});
