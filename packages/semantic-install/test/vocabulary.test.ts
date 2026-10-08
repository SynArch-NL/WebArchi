// The generated Turtle must say the same as the generated tables of packages/core, which in turn
// are tested against the Archi sources: the am: language (ADR-0006) and the mdl: tool structure
// with its shapes (ADR-0007).

import type { Quad } from '@rdfjs/types';
import { describe, expect, it } from 'vitest';

import {
  ACCESS_TYPES,
  AM_NAMESPACE,
  DEFAULT_NAMES,
  ELEMENT_TYPES,
  FOLDER_TYPES,
  JUNCTION_TYPES,
  MDL_NAMESPACE,
  METAMODEL_CLASSES,
  PURL_ARCHIMATE_NAMESPACE,
  RDF_CLASSES,
  RDF_FEATURES,
  RDF_TERMS,
  RELATIONSHIP_KEY_LETTERS,
  RELATIONSHIP_MATRIX,
  RELATIONSHIP_TYPES,
  VIEWPOINTS,
  isSubtypeOf,
} from '@webarchi/core';

import { SEMANTIC_ASSETS, parseAsset } from '../src/index.ts';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';
const OWL = 'http://www.w3.org/2002/07/owl#';
const OWL_CLASS = `${OWL}Class`;
const SH = 'http://www.w3.org/ns/shacl#';

const quads: Quad[] = SEMANTIC_ASSETS.flatMap((asset) => parseAsset(asset));

/** The am: names that differ from the archimate.ecore names (ADR-0006). */
const RENAMED: Readonly<Record<string, string>> = {
  ArchimateConcept: 'Concept',
  ArchimateElement: 'Element',
  ArchimateRelationship: 'Relationship',
  DependendencyRelationship: 'DependencyRelationship',
};
const am = (name: string) => AM_NAMESPACE + (RENAMED[name] ?? name);

/** Objects per subject and predicate, indexed once: the rules alone have 15,375 triples. */
const objectIndex = new Map<string, string[]>();
for (const quad of quads) {
  const key = `${quad.subject.value} ${quad.predicate.value}`;
  objectIndex.set(key, [...(objectIndex.get(key) ?? []), quad.object.value]);
}

function objects(subject: string, predicate: string): string[] {
  return objectIndex.get(`${subject} ${predicate}`) ?? [];
}

function subjectsOfType(type: string): string[] {
  return quads
    .filter((quad) => quad.predicate.value === RDF_TYPE && quad.object.value === type)
    .map((quad) => quad.subject.value);
}

describe('the am: vocabulary', () => {
  it('has a class with Archi’s default name and an alignment for every concept type', () => {
    for (const type of [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES]) {
      expect(objects(am(type), RDF_TYPE), type).toEqual([OWL_CLASS]);
      expect(objects(am(type), `${RDFS}label`), type).toEqual([DEFAULT_NAMES[type]]);
    }
    expect(objects(am('BusinessActor'), `${SKOS}exactMatch`)).toEqual([
      `${PURL_ARCHIMATE_NAMESPACE}BusinessActor`,
    ]);
    expect(objects(am('ServingRelationship'), `${SKOS}exactMatch`)).toEqual([
      `${PURL_ARCHIMATE_NAMESPACE}serving`,
    ]);
    expect(objects(am('AccessRelationship'), `${SKOS}exactMatch`)).toEqual([
      `${PURL_ARCHIMATE_NAMESPACE}access`,
    ]);
  });

  it('has the class hierarchy of archimate.ecore below the concept root', () => {
    const languageClasses = METAMODEL_CLASSES.map((item) => item.name).filter((name) =>
      isSubtypeOf(name, 'ArchimateConcept'),
    );
    const dataClasses = new Set([`${AM_NAMESPACE}RelationshipRule`, `${AM_NAMESPACE}Viewpoint`]);
    const conceptClasses = subjectsOfType(OWL_CLASS).filter(
      (iri) => iri.startsWith(AM_NAMESPACE) && !dataClasses.has(iri),
    );
    expect(conceptClasses.sort()).toEqual(languageClasses.map(am).sort());
    for (const name of languageClasses) {
      const superTypes =
        METAMODEL_CLASSES.find((item) => item.name === name)?.superTypes.filter((superType) =>
          languageClasses.includes(superType),
        ) ?? [];
      expect(objects(am(name), `${RDFS}subClassOf`).sort(), name).toEqual(
        superTypes.map(am).sort(),
      );
    }
  });

  it('has the value lists of access and junction types', () => {
    for (const { name, value } of ACCESS_TYPES) {
      expect(objects(`${AM_NAMESPACE}AccessType-${name}`, `${SKOS}notation`)).toEqual([
        String(value),
      ]);
    }
    for (const { name, value } of JUNCTION_TYPES) {
      expect(objects(`${AM_NAMESPACE}JunctionType-${name}`, `${SKOS}notation`)).toEqual([value]);
    }
  });
});

describe('the relationship rules as data', () => {
  it('have the key letter of every relationship class', () => {
    for (const [letter, type] of Object.entries(RELATIONSHIP_KEY_LETTERS)) {
      expect(objects(am(type), `${AM_NAMESPACE}relationshipKey`)).toEqual([letter]);
    }
  });

  it('equal the relationship matrix, without the pairs that allow nothing', () => {
    const fromTurtle = new Map(
      subjectsOfType(`${AM_NAMESPACE}RelationshipRule`).map((rule) => [
        `${objects(rule, `${AM_NAMESPACE}ruleSource`).join()}>${objects(rule, `${AM_NAMESPACE}ruleTarget`).join()}`,
        objects(rule, `${AM_NAMESPACE}relationshipKeys`).join(),
      ]),
    );
    const fromMatrix = new Map(
      Object.entries(RELATIONSHIP_MATRIX).flatMap(([source, targets]) =>
        Object.entries(targets)
          .filter(([, keys]) => keys !== '')
          .map(([target, keys]) => [`${am(source)}>${am(target)}`, keys] as const),
      ),
    );
    expect(fromTurtle.size).toBe(fromMatrix.size);
    expect(fromTurtle).toEqual(fromMatrix);
  });
});

describe('the viewpoints as data', () => {
  it('equal the viewpoints of packages/core', () => {
    for (const viewpoint of VIEWPOINTS) {
      const iri = `${AM_NAMESPACE}Viewpoint-${viewpoint.id}`;
      expect(objects(iri, `${AM_NAMESPACE}viewpointId`)).toEqual([viewpoint.id]);
      expect(objects(iri, `${RDFS}label`)).toEqual([viewpoint.name]);
      expect(objects(iri, `${AM_NAMESPACE}allowedConcept`).sort()).toEqual(
        [...viewpoint.elementTypes, ...viewpoint.relationshipTypes].map(am).sort(),
      );
    }
    expect(subjectsOfType(`${AM_NAMESPACE}Viewpoint`)).toHaveLength(VIEWPOINTS.length);
  });
});

describe('the mdl: vocabulary', () => {
  it('has a class for every class that the mapping stores', () => {
    for (const [name, { iri }] of Object.entries(RDF_CLASSES)) {
      expect(objects(iri, RDF_TYPE), name).toEqual([OWL_CLASS]);
    }
    expect(objects(RDF_TERMS.modelClass, RDF_TYPE)).toEqual([OWL_CLASS]);
    expect(objects(RDF_TERMS.imageClass, RDF_TYPE)).toEqual([OWL_CLASS]);
  });

  it('keeps the tool hierarchy of archimate.ecore, without Java interfaces', () => {
    expect(objects(`${MDL_NAMESPACE}DiagramModelArchimateObject`, `${RDFS}subClassOf`)).toEqual([
      `${MDL_NAMESPACE}DiagramModelObject`,
      `${MDL_NAMESPACE}DiagramModelContainer`,
      `${MDL_NAMESPACE}DiagramModelArchimateComponent`,
      `${MDL_NAMESPACE}TextPosition`,
      `${MDL_NAMESPACE}Iconic`,
    ]);
    expect(objects(`${MDL_NAMESPACE}Profile`, `${RDFS}subClassOf`)).toEqual([
      `${MDL_NAMESPACE}ArchimateModelObject`,
      `${MDL_NAMESPACE}DiagramModelImageProvider`,
    ]);
    expect(subjectsOfType(OWL_CLASS)).not.toContain(`${MDL_NAMESPACE}Cloneable`);
    expect(subjectsOfType(OWL_CLASS)).not.toContain(`${MDL_NAMESPACE}ArchimateModel`);
  });

  it('declares every mdl: predicate of the mapping with its range', () => {
    for (const [key, mapping] of Object.entries(RDF_FEATURES)) {
      if (!('predicate' in mapping) || !mapping.predicate.startsWith(MDL_NAMESPACE)) {
        continue;
      }
      const literal = mapping.kind === 'literal';
      expect(objects(mapping.predicate, RDF_TYPE), key).toEqual([
        `${OWL}${literal ? 'DatatypeProperty' : 'ObjectProperty'}`,
      ]);
      if (literal) {
        expect(objects(mapping.predicate, `${RDFS}range`), key).toEqual([mapping.datatype]);
      }
    }
    for (const term of [
      RDF_TERMS.model,
      RDF_TERMS.container,
      RDF_TERMS.position,
      RDF_TERMS.targetPosition,
      RDF_TERMS.imagePath,
      RDF_TERMS.imageData,
    ]) {
      expect(objects(term, RDF_TYPE), term).toHaveLength(1);
    }
    expect(objects(RDF_TERMS.imageData, `${RDFS}range`)).toEqual([
      'http://www.w3.org/2001/XMLSchema#hexBinary',
    ]);
  });

  it('has the folder types as a value list with Archi’s labels', () => {
    const folderType = RDF_FEATURES['Folder.type'];
    for (const { name, label } of FOLDER_TYPES) {
      const iri = `${MDL_NAMESPACE}FolderType-${name}`;
      expect(objects(iri, `${SKOS}inScheme`)).toEqual([`${MDL_NAMESPACE}FolderTypes`]);
      expect(objects(iri, `${SKOS}prefLabel`)).toEqual([label]);
      expect(objects(iri, `${SKOS}notation`)).toEqual([name]);
      expect(folderType).toMatchObject({ values: { [name]: iri } });
    }
  });
});

describe('the shapes on predicates', () => {
  it('target the subjects of their own path, so they see only stored values', () => {
    const shapes = quads
      .filter((quad) => quad.predicate.value === `${SH}targetSubjectsOf`)
      .map((quad) => quad.subject.value);
    expect(shapes.length).toBeGreaterThan(20);
    for (const shape of shapes) {
      expect(objects(shape, `${SH}path`), shape).toEqual(objects(shape, `${SH}targetSubjectsOf`));
      expect(objects(shape, `${SH}minCount`), shape).toEqual([]);
    }
  });
});
