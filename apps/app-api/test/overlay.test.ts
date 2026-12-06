// The reads of a compound through its pending change (overlay.ts, ADR-0014), which find the
// pending triples by subject, by predicate, and by predicate and object rather than by a walk over
// the whole pending change (issue #425): a search finds a subject that an insert makes match also
// through its stored triples, also when a change names it as new, takes the known subjects that
// the change alters through its most selective pattern, and the subjects that no read returned
// through an insert that meets any of its patterns; a triple that a later operation takes out
// again, or deletes, is read by none of the reads.

import { RDF_TERMS } from '@webarchi/core';
import type { RdfTriple } from '@webarchi/model-rdf';
import { memoryCertificate, memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { describe, expect, it } from 'vitest';

import {
  createHealthyDataClient,
  type HealthyDataClient,
  type StoredTriple,
  type TripleInput,
} from '../src/healthydata/client.ts';
import { overlayClient } from '../src/models/overlay.ts';
import { APP_API_CLIENT } from './operations-app.ts';

const EX = 'https://example.org/';
const TYPE = `${EX}Type`;
const CONTAINER = `${EX}container`;
const NAME = `${EX}name`;

const iri = (value: string) => ({ termType: 'iri' as const, value });
const stored = (subject: string, predicate: string, object: string): RdfTriple => ({
  subject,
  predicate,
  object: iri(object),
});
const input = (subject: string, predicate: string, object: string): TripleInput => ({
  subject: iri(subject),
  predicate: iri(predicate),
  object: iri(object),
});

/** A HealthyData in memory with `a` and `b` of the type in the folder `f1`. */
function healthyData(): HealthyDataClient {
  const memory = memoryHealthyData(
    [
      stored(`${EX}a`, RDF_TERMS.type, TYPE),
      stored(`${EX}a`, CONTAINER, `${EX}f1`),
      stored(`${EX}b`, RDF_TERMS.type, TYPE),
      stored(`${EX}b`, CONTAINER, `${EX}f1`),
    ],
    { clients: [APP_API_CLIENT] },
  );
  return createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: memory.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
  });
}

const idOf = (triples: readonly StoredTriple[], predicate: string) =>
  triples.find((triple) => triple.predicate === predicate)?.id ?? '';
const subjectsOf = (graphs: readonly { readonly subject: string }[]) =>
  graphs.map((graph) => graph.subject).sort();
const inFolder = (folder: string) => ({ predicate: CONTAINER, objects: [iri(folder)] });
const ofType = { predicate: RDF_TERMS.type, objects: [iri(TYPE)] };

describe('the reads through a pending change', () => {
  it('find a stored subject that an insert moves, by its inserted and its stored triples', async () => {
    const client = healthyData();
    const overlay = overlayClient(client);
    const a = await overlay.client.triplesOfSubject(`${EX}a`);
    overlay.apply({
      deleteTripleIds: [idOf(a, CONTAINER)],
      insert: [input(`${EX}a`, CONTAINER, `${EX}f2`)],
    });

    const moved = await overlay.client.subjectGraphsMatching([inFolder(`${EX}f2`), ofType]);
    const left = await overlay.client.subjectGraphsMatching([inFolder(`${EX}f1`), ofType]);

    expect(moved).toEqual([
      {
        subject: `${EX}a`,
        triples: [
          expect.objectContaining({ predicate: RDF_TERMS.type, object: TYPE }),
          expect.objectContaining({ predicate: CONTAINER, object: `${EX}f2` }),
        ],
      },
    ]);
    expect(subjectsOf(left)).toEqual([`${EX}b`]);
  });

  it('find a new subject by its inserts alone, and read it through each of the reads', async () => {
    const overlay = overlayClient(healthyData());
    overlay.apply(
      {
        deleteTripleIds: [],
        insert: [input(`${EX}c`, RDF_TERMS.type, TYPE), input(`${EX}c`, CONTAINER, `${EX}f1`)],
      },
      [`${EX}c`],
    );

    expect(subjectsOf(await overlay.client.subjectGraphsOfType(TYPE))).toEqual([
      `${EX}a`,
      `${EX}b`,
      `${EX}c`,
    ]);
    expect(subjectsOf(await overlay.client.subjectGraphsWith(CONTAINER, `${EX}f1`))).toEqual([
      `${EX}a`,
      `${EX}b`,
      `${EX}c`,
    ]);
    expect(await overlay.client.triplesOfSubject(`${EX}c`)).toHaveLength(2);
    expect(
      (await overlay.client.triplesWithPredicate(CONTAINER)).map((triple) => triple.subject).sort(),
    ).toEqual([`${EX}a`, `${EX}b`, `${EX}c`]);
  });

  it('read none of the inserts that a later change takes out again', async () => {
    const overlay = overlayClient(healthyData());
    overlay.apply({
      deleteTripleIds: [],
      insert: [input(`${EX}c`, RDF_TERMS.type, TYPE), input(`${EX}c`, NAME, `${EX}first`)],
    });
    const c = await overlay.client.triplesOfSubject(`${EX}c`);
    overlay.apply({
      deleteTripleIds: c.map((triple) => triple.id),
      insert: [input(`${EX}c`, NAME, `${EX}second`)],
    });

    expect(await overlay.client.triplesOfSubject(`${EX}c`)).toEqual([
      expect.objectContaining({ predicate: NAME, object: `${EX}second` }),
    ]);
    expect(subjectsOf(await overlay.client.subjectGraphsOfType(TYPE))).toEqual([
      `${EX}a`,
      `${EX}b`,
    ]);
    expect(
      (await overlay.client.triplesWithPredicate(NAME)).map((triple) => triple.object),
    ).toEqual([`${EX}second`]);
    expect(overlay.change().insert).toEqual([input(`${EX}c`, NAME, `${EX}second`)]);
  });

  it('leave out a deleted triple of a subject that only a later search returns', async () => {
    const client = healthyData();
    // The ID as another read told it, such as that of an overlay that this one reads through.
    const b = await client.triplesOfSubject(`${EX}b`);
    const overlay = overlayClient(client);
    overlay.apply({ deleteTripleIds: [idOf(b, CONTAINER)], insert: [] });

    expect(subjectsOf(await overlay.client.subjectGraphsWith(CONTAINER, `${EX}f1`))).toEqual([
      `${EX}a`,
    ]);
    expect(await overlay.client.triplesOfSubject(`${EX}b`)).toEqual([
      expect.objectContaining({ predicate: RDF_TERMS.type }),
    ]);
  });

  it('find a moved subject by its stored triples also when a change names it as new', async () => {
    const overlay = overlayClient(healthyData());
    const containers = await overlay.client.triplesWithPredicate(CONTAINER);
    const b = containers.find((triple) => triple.subject === `${EX}b`);
    // A read returned stored triples of `b`, so it is not new, whatever the change says.
    overlay.apply(
      { deleteTripleIds: [b?.id ?? ''], insert: [input(`${EX}b`, CONTAINER, `${EX}f2`)] },
      [`${EX}b`],
    );

    expect(
      subjectsOf(await overlay.client.subjectGraphsMatching([inFolder(`${EX}f2`), ofType])),
    ).toEqual([`${EX}b`]);
    expect(await overlay.client.triplesOfSubject(`${EX}b`)).toHaveLength(2);
  });

  it('find a known subject that a change alters through the most selective of the patterns', async () => {
    const overlay = overlayClient(healthyData());
    // `a` and `b` known and altered, `c` new: all three of the type, only `c` in the folder f3.
    await overlay.client.triplesOfSubject(`${EX}a`);
    await overlay.client.triplesOfSubject(`${EX}b`);
    overlay.apply(
      {
        deleteTripleIds: [],
        insert: [
          input(`${EX}a`, NAME, `${EX}first`),
          input(`${EX}b`, NAME, `${EX}first`),
          input(`${EX}c`, RDF_TERMS.type, TYPE),
          input(`${EX}c`, CONTAINER, `${EX}f3`),
        ],
      },
      [`${EX}c`],
    );

    // In either order of the patterns: the folder's one triple and the two of `c`, checked against
    // the two patterns, not the type of `a` and `b`.
    for (const patterns of [
      [ofType, inFolder(`${EX}f3`)],
      [inFolder(`${EX}f3`), ofType],
    ]) {
      const before = overlay.visited();
      expect(subjectsOf(await overlay.client.subjectGraphsMatching(patterns))).toEqual([`${EX}c`]);
      expect(overlay.visited() - before).toBeLessThanOrEqual(1 + 2 + 2 * 2);
    }
  });

  it('find an altered subject that no read returned through an insert that meets any of the patterns', async () => {
    // `b`, of the type in the folder f1, moves to f2 by an insert, unread: HealthyData finds it for
    // neither search, and only its stored type meets the pattern of the type.
    for (const patterns of [
      [ofType, inFolder(`${EX}f2`)],
      [inFolder(`${EX}f2`), ofType],
    ]) {
      const overlay = overlayClient(healthyData());
      overlay.apply({ deleteTripleIds: [], insert: [input(`${EX}b`, CONTAINER, `${EX}f2`)] });

      expect(subjectsOf(await overlay.client.subjectGraphsMatching(patterns))).toEqual([`${EX}b`]);
    }
  });
});
