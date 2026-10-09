// Round trips through the stored form (ADR-0007): a model mapped to triples and read back is
// canonically equal, for every reference model, the kitchen sink, and generated models.

import {
  ACCESS_TYPES,
  ARCHI_MODEL_VERSION,
  JUNCTION_TYPES,
  compareModels,
  mapModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import { archimateModel } from '@webarchi/core/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { modelIri, modelToTriples, triplesToModel } from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL_ID = 'm1';
const MODEL_IRI = modelIri(BASE_IRI, MODEL_ID);

/** Property-based tests run many models; they get more than the default 5 seconds. */
const PROPERTY_TIMEOUT = 60_000;

/** The model as it is stored: the version that Archi writes. */
const asStored = (model: ArchimateModel): ArchimateModel => ({
  ...model,
  version: ARCHI_MODEL_VERSION,
});

function roundTrip(model: ArchimateModel, images?: ReadonlyMap<string, Uint8Array>) {
  const triples = modelToTriples(model, {
    baseIri: BASE_IRI,
    modelId: MODEL_ID,
    ...(images === undefined ? {} : { images }),
  });
  return { triples, stored: triplesToModel(triples, MODEL_IRI) };
}

/**
 * Access and junction types from their value lists. The generated models hold any integer and
 * any text there, which Archi's files allow but its editor never makes; storage refuses them
 * (ADR-0006, ADR-0007), as a test of the errors shows.
 */
function withListedValues(model: ArchimateModel): ArchimateModel {
  return mapModel(model, (object): ModelObject => {
    if (object.eClass === 'AccessRelationship') {
      const values = ACCESS_TYPES.map(({ value }) => value);
      return values.includes(object.accessType as (typeof values)[number])
        ? object
        : { ...object, accessType: Math.abs(object.accessType) % 4 };
    }
    if (object.eClass === 'Junction') {
      const values: readonly string[] = JUNCTION_TYPES.map(({ value }) => value);
      return values.includes(object.type) ? object : { ...object, type: 'or' };
    }
    return object;
  }) as ArchimateModel;
}

describe('round trips of the reference models', () => {
  it.each(REFERENCE_FILES)('%s: stored and read back gives an equal model', (_, url) => {
    const file = loadReferenceModel(url);
    const { triples, stored } = roundTrip(file.model, file.usedImages);
    expect(compareModels(asStored(file.model), stored.model)).toEqual([]);
    expect([...stored.images.keys()]).toEqual([...file.usedImages.keys()].sort());
    for (const [path, bytes] of stored.images) {
      expect(Buffer.compare(bytes, file.usedImages.get(path) ?? new Uint8Array()), path).toBe(0);
    }
    // Storing the model read back gives the same triples in the same order.
    expect(roundTrip(stored.model, stored.images).triples).toEqual(triples);
  });
});

describe('round trips of generated models', () => {
  it(
    'store and read back give an equal model',
    () => {
      fc.assert(
        fc.property(archimateModel, (generated) => {
          const model = withListedValues(generated);
          const { stored } = roundTrip(model);
          expect(compareModels(asStored(model), stored.model)).toEqual([]);
        }),
        { numRuns: 100 },
      );
    },
    PROPERTY_TIMEOUT,
  );
});
