import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildMetamodel, readArchiSources } from './archi-metamodel.mjs';
import { buildRdfMapping } from './rdf-mapping.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const METAMODEL = buildMetamodel(readArchiSources(REPO_ROOT));

/** A copy of the metamodel of archi-master to change for one test. */
function metamodel() {
  return structuredClone(METAMODEL);
}

/** @param {ReturnType<typeof metamodel>} input @param {string} name */
function eClass(input, name) {
  const result = input.classes.find((item) => item.name === name);
  if (result === undefined) {
    throw new Error(`archimate.ecore has no class ${name}`);
  }
  return result;
}

/**
 * Adds an attribute to a class.
 * @param {ReturnType<typeof metamodel>} input
 * @param {string} className
 * @param {string} name
 * @param {string} type
 */
function addAttribute(input, className, name, type) {
  const target = eClass(input, className);
  target.attributes.push({
    name,
    type,
    many: false,
    required: false,
    defaultValue: null,
    id: false,
    transient: false,
    xmlName: undefined,
    xmlKind: undefined,
  });
  target.featureOrder.push(name);
}

describe('the RDF mapping', () => {
  it('maps archi-master without clashes', () => {
    const mapping = buildRdfMapping(METAMODEL);
    expect(mapping.predicates.map((predicate) => predicate.term)).toEqual(
      expect.arrayContaining([
        'mdl:model',
        'mdl:archiId',
        'mdl:container',
        'mdl:position',
        'mdl:targetPosition',
        'mdl:folderType',
        'mdl:figure',
        'mdl:connectionStyle',
        'mdl:connectionSource',
        'mdl:connectionTarget',
        'mdl:profile',
        'mdl:x',
        'mdl:imageData',
      ]),
    );
    expect(mapping.predicates.find((predicate) => predicate.term === 'mdl:value')?.keys).toEqual([
      'Property.value',
      'Feature.value',
    ]);
  });

  it('fails on a predicate that two features would share', () => {
    const input = metamodel();
    addAttribute(input, 'DiagramModelConnection', 'alpha', 'EInt');
    expect(() => buildRdfMapping(input)).toThrow(
      'mdl:alpha would store both DiagramModelObject.alpha and DiagramModelConnection.alpha',
    );
  });

  it('fails on a new feature with the name of a structure term', () => {
    const input = metamodel();
    addAttribute(input, 'Folder', 'position', 'EInt');
    expect(() => buildRdfMapping(input)).toThrow(/mdl:position would store both/);
  });

  it('fails on a shared predicate whose features disagree on the datatype', () => {
    const input = metamodel();
    const value = eClass(input, 'Feature').attributes.find((item) => item.name === 'value');
    if (value === undefined) {
      throw new Error('Feature has no value');
    }
    value.type = 'EInt';
    expect(() => buildRdfMapping(input)).toThrow(/mdl:value would store both/);
  });

  it('fails on a hand-made name that archimate.ecore does not have', () => {
    const input = metamodel();
    const diagramObject = eClass(input, 'DiagramModelObject');
    diagramObject.references = diagramObject.references.filter((item) => item.name !== 'bounds');
    diagramObject.featureOrder = diagramObject.featureOrder.filter((name) => name !== 'bounds');
    expect(() => buildRdfMapping(input)).toThrow(
      'The RDF mapping names DiagramModelObject.bounds, which archimate.ecore does not have',
    );
  });

  it('fails on a type that it cannot store', () => {
    const input = metamodel();
    addAttribute(input, 'Folder', 'created', 'EDate');
    expect(() => buildRdfMapping(input)).toThrow(
      'Folder.created has the type EDate, which the RDF mapping cannot store',
    );
  });

  it('fails on contained objects without an Archi ID and without an IRI segment', () => {
    const input = metamodel();
    const folder = eClass(input, 'Folder');
    folder.references.push({
      name: 'notes',
      type: 'Property',
      many: true,
      required: false,
      containment: true,
      transient: false,
      volatile: false,
      xmlName: undefined,
      xmlKind: undefined,
      allowedTypes: undefined,
    });
    folder.featureOrder.push('notes');
    expect(() => buildRdfMapping(input)).toThrow(
      'Folder.notes holds objects without an Archi ID, but has no IRI segment',
    );
  });

  it('fails on a class with an Archi ID but no kind for its IRI', () => {
    const input = metamodel();
    input.classes.push({
      name: 'Bookmark',
      abstract: false,
      interface: false,
      superTypes: ['Identifier'],
      featureOrder: [],
      xmlName: undefined,
      attributes: [],
      references: [],
    });
    expect(() => buildRdfMapping(input)).toThrow(
      'Bookmark has an Archi ID but no kind for its IRI',
    );
  });

  it('fails when a left-out Java interface gets features', () => {
    const input = metamodel();
    addAttribute(input, 'Cloneable', 'origin', 'EString');
    expect(() => buildRdfMapping(input)).toThrow(
      'Cloneable declares features, so it cannot be left out of the mdl: vocabulary',
    );
  });
});
