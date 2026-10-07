// The generated Turtle must say the same as the generated tables of packages/core, which in turn
// are tested against the Archi sources.

import type { Quad } from '@rdfjs/types';
import { describe, expect, it } from 'vitest';

import {
  ACCESS_TYPES,
  AM_NAMESPACE,
  DEFAULT_NAMES,
  ELEMENT_TYPES,
  JUNCTION_TYPES,
  METAMODEL_CLASSES,
  PURL_ARCHIMATE_NAMESPACE,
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
const OWL_CLASS = 'http://www.w3.org/2002/07/owl#Class';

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
