// Models mapped by packages/model-rdf conform to the shapes (ADR-0007), validated as HealthyData
// does (test/shacl.ts): the reference models with the most variety, and generated models.

import { readFileSync } from 'node:fs';

import { imagePathsOf, loadArchimateFile } from '@webarchi/archimate-io';
import {
  ACCESS_TYPES,
  JUNCTION_TYPES,
  mapModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import { archimateModel } from '@webarchi/core/testing';
import { modelToTriples } from '@webarchi/model-rdf';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { toQuads, validateQuads } from '../testing/shacl.ts';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const FIXTURES = new URL('../../archimate-io/test/fixtures/', import.meta.url);

/** Validating a model against all assets takes a while; generated models get more time. */
const TIMEOUT = 60_000;

const REFERENCE_MODELS: readonly (readonly [string, URL])[] = [
  [
    'Archisurance',
    new URL('com.archimatetool.testsupport/testdata/models/Archisurance.archimate', ARCHI_TESTS),
  ],
  ['kitchen sink', new URL('kitchen-sink/kitchen-sink.saved.archimate', FIXTURES)],
  ['edge cases', new URL('archi-5.5/edge-cases.saved.archimate', FIXTURES)],
  ['ArchiMate 2 model', new URL('archi-5.5/archimate2.saved.archimate', FIXTURES)],
];

function triplesOf(model: ArchimateModel, images?: ReadonlyMap<string, Uint8Array>) {
  return modelToTriples(model, {
    baseIri: 'https://synarch.nl/id/',
    modelId: 'm1',
    ...(images === undefined ? {} : { images }),
  });
}

/** Access and junction types from their value lists; see packages/model-rdf/test. */
function withListedValues(model: ArchimateModel): ArchimateModel {
  const accessTypes: readonly number[] = ACCESS_TYPES.map(({ value }) => value);
  const junctionTypes: readonly string[] = JUNCTION_TYPES.map(({ value }) => value);
  return mapModel(model, (object): ModelObject => {
    if (object.eClass === 'AccessRelationship' && !accessTypes.includes(object.accessType)) {
      return { ...object, accessType: 0 };
    }
    if (object.eClass === 'Junction' && !junctionTypes.includes(object.type)) {
      return { ...object, type: 'or' };
    }
    return object;
  }) as ArchimateModel;
}

describe('mapped models', () => {
  it.each(REFERENCE_MODELS)(
    '%s conforms to the shapes',
    async (_, url) => {
      const file = loadArchimateFile(new Uint8Array(readFileSync(url)));
      const images = new Map(
        imagePathsOf(file.model).flatMap((path) => {
          const bytes = file.images.get(path);
          return bytes === undefined ? [] : [[path, bytes] as const];
        }),
      );
      expect(await validateQuads(toQuads(triplesOf(file.model, images)))).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'generated models conform to the shapes',
    async () => {
      await fc.assert(
        fc.asyncProperty(archimateModel, async (generated) => {
          const triples = triplesOf(withListedValues(generated));
          expect(await validateQuads(toQuads(triples))).toEqual([]);
        }),
        { numRuns: 10 },
      );
    },
    TIMEOUT,
  );
});
