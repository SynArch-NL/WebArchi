// The check of a read of several calls against the model's last change (ADR-0011, ADR-0014): a
// write between the calls of a read makes the read repeat once, so that it answers one state; a
// read that writes keep interrupting answers after its second attempt.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  RDF_FEATURES,
  RDF_TERMS,
  createObject,
  addDefaultFolders,
  visitModel,
  type ModelObject,
} from '@webarchi/core';
import { XSD_STRING, literal, modelIri, modelToTriples, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { READ_ATTEMPTS, READ_CHECK_CALLS, createModelReader } from '../src/models/reader.ts';
import { memoryHealthyData } from '@webarchi/healthydata-client/testing';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const BASE_IRI = 'https://synarch.nl/id/';
const MODEL = modelIri(BASE_IRI, 'm1');
const NAME = (RDF_FEATURES['Nameable.name'] as { predicate: string }).predicate;

let actorId = '';
visitModel(archisurance, (object: ModelObject) => {
  if (actorId === '' && object.eClass === 'BusinessActor') {
    actorId = (object as unknown as { id: string }).id;
  }
});
const ACTOR = resourceIri(MODEL, 'concept', actorId);

/**
 * A reader and a store over Archisurance in memory, with a writer that renames the actor and
 * replaces the model's last change, as an edit does, before the calls that `writeBefore` picks.
 */
function setUp(writeBefore: (call: number) => boolean) {
  const healthyData = memoryHealthyData(
    modelToTriples(archisurance, { baseIri: BASE_IRI, modelId: 'm1' }),
  );
  let calls = 0;
  let writes = 0;
  const write = () => {
    writes++;
    healthyData.remove(
      ({ subject, predicate }) =>
        (subject === ACTOR && predicate === NAME) ||
        (subject === MODEL && predicate === RDF_TERMS.lastOperation),
    );
    healthyData.insert([
      { subject: ACTOR, predicate: NAME, object: literal(`Write ${String(writes)}`, XSD_STRING) },
      {
        subject: MODEL,
        predicate: RDF_TERMS.lastOperation,
        object: literal(`rename ${String(writes)}`, XSD_STRING),
      },
    ]);
  };
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: async (input) => {
      calls++;
      if (writeBefore(calls)) {
        write();
      }
      return healthyData.fetch(input);
    },
  });
  return {
    reader: createModelReader({ client, baseIri: BASE_IRI }),
    store: createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 64 * 1024 * 1024,
      tripleBudget: 200_000,
    }),
    calls: () => calls,
  };
}

/** The calls of one read of the actor without a write: the read's own and those of its check. */
async function cleanCalls(): Promise<number> {
  const clean = setUp(() => false);
  await clean.reader.concept('m1', actorId);
  return clean.calls();
}

describe('the check of a read against the last change', { timeout: 20_000 }, () => {
  it('repeats a read whose missing endpoint was caused by a concurrent delete', async () => {
    const empty = addDefaultFolders(createObject('ArchimateModel'));
    const model = {
      ...empty,
      folders: empty.folders.map((folder) => ({
        ...folder,
        elements:
          folder.type === 'business'
            ? [
                createObject('BusinessActor', { id: 'id-a' }),
                createObject('BusinessRole', { id: 'id-b' }),
              ]
            : folder.type === 'relations'
              ? [
                  createObject('AssignmentRelationship', {
                    id: 'id-r',
                    source: 'id-a',
                    target: 'id-b',
                  }),
                ]
              : folder.elements,
      })),
    };
    const healthyData = memoryHealthyData(
      modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
    });
    let deleted = false;
    const reader = createModelReader({
      baseIri: BASE_IRI,
      client: {
        ...client,
        async subjectGraphsMatching(patterns, options) {
          if (
            !deleted &&
            patterns.some(
              (pattern) =>
                pattern.predicate ===
                  (RDF_FEATURES['Identifier.id'] as { predicate: string }).predicate &&
                pattern.objects.some((object) => object.value === 'id-b'),
            )
          ) {
            deleted = true;
            healthyData.remove(({ subject }) =>
              [
                resourceIri(MODEL, 'concept', 'id-b'),
                resourceIri(MODEL, 'concept', 'id-r'),
              ].includes(subject),
            );
            healthyData.insert([
              {
                subject: MODEL,
                predicate: RDF_TERMS.lastOperation,
                object: literal('delete', XSD_STRING),
              },
            ]);
          }
          return client.subjectGraphsMatching(patterns, options);
        },
      },
    });
    expect(await reader.relations('m1', 'id-a')).toEqual({ items: [] });
    expect(deleted).toBe(true);

    // A genuinely invalid, unchanged graph still reports its error after the fingerprint check.
    healthyData.insert(
      modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }).filter(
        ({ subject }) => subject === resourceIri(MODEL, 'concept', 'id-r'),
      ),
    );
    await expect(reader.relations('m1', 'id-a')).rejects.toMatchObject({
      code: 'StoredModelInvalid',
    });
  });
  it('reads the last change before and after a read', async () => {
    const clean = setUp(() => false);
    const details = await clean.reader.concept('m1', actorId);
    expect(details.name).not.toMatch(/^Write/);
    expect(clean.calls()).toBeGreaterThan(READ_CHECK_CALLS);
  });

  it('repeats a read once when a write came between its calls, and answers the new state', async () => {
    const own = (await cleanCalls()) - READ_CHECK_CALLS;
    // The write comes after the first check, before the read's own calls.
    const interrupted = setUp((call) => call === 2);
    const details = await interrupted.reader.concept('m1', actorId);
    expect(details.name).toBe('Write 1');
    // The check before, the read, the check after, and the read and its check once more.
    expect(interrupted.calls()).toBe(READ_CHECK_CALLS + 1 + 2 * own);
  });

  it('answers after its second attempt when writes keep coming', async () => {
    const own = (await cleanCalls()) - READ_CHECK_CALLS;
    const busy = setUp((call) => call > 1);
    await busy.reader.concept('m1', actorId);
    expect(busy.calls()).toBe(1 + READ_ATTEMPTS * (own + 1));
  });

  it('checks the read of a whole model for the export the same way', async () => {
    const clean = setUp(() => false);
    await clean.store.read(MODEL);
    const once = clean.calls();
    // The model's own triples, the pages of its other resources, and its own triples again.
    const pages = once - 2;
    expect(pages).toBeGreaterThan(0);
    const interrupted = setUp((call) => call === 2);
    const triples = await interrupted.store.read(MODEL);
    // Once more the pages and the own triples, after the write.
    expect(interrupted.calls()).toBe(once + pages + 1);
    expect(
      triples.some(
        ({ subject, predicate, object }) =>
          subject === ACTOR && predicate === NAME && object.value === 'Write 1',
      ),
    ).toBe(true);
  });
});
