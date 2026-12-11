// The work of the operation replaceModel is bounded as the reading of an uploaded file is (issue
// #470): the content of its body is checked, mapped, and compared with the stored triples in the
// reading process, within its budget, while the app-api answers other requests. Above the capacity
// budget it is refused, unless it restores a content that the model held, with the app-api's proof
// that the inverse of an import carries, so that the undo and the redo of a large import are still
// written (issue #488).

import { randomBytes } from 'node:crypto';

import { loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import { createModel, type ArchimateModel } from '@webarchi/core';
import { MEMORY_CAPABILITIES } from '@webarchi/healthydata-client/testing';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readingProcess } from '../src/models/file-reading.ts';
import { contentVersion } from '../src/models/model-replacement.ts';
import { MAX_OPERATION_ITEMS, type Operation } from '../src/models/operations-contract.ts';
import { restoreProofs } from '../src/models/restore-proof.ts';
import { storedRdf } from '../src/models/versions.ts';
import {
  BASE_IRI,
  IMPORT_MAX_BYTES,
  operate,
  operationsApp,
  versionOf,
  type OperationsApp,
} from './operations-app.ts';

/** The budget of a reading in this test's app: the app-api's is 5 s (`READ_BUDGET_MS`). */
const BUDGET_MS = 1_000;
/**
 * The processor time that the app-api's process may spend on a replaceModel whose content is
 * checked elsewhere: taking in and checking its body, reading the stored model, sending both to
 * the reading process, and its garbage collection. Measured at 210 to 220 ms alone and 180 to
 * 350 ms with eight copies of this test at once on 16 processors, at a load of 13 (issue #460
 * asks every time bound to say so). Checked, mapped, and compared on this thread, the same content
 * took 4.6 s of it for that work alone, so the bound keeps nearly six times the loaded
 * measurement, not the ten of #460, where the regression still passes it by more than twice.
 */
const HELD_PROCESSOR_MS = 2_000;

const HEADER = '"ID","Type","Name","Documentation","Specialization"';

/** An elements file of `count` business actors with IDs from `first` on. */
function actors(count: number, first = 0): string {
  const rows = [HEADER];
  for (let index = first; index < first + count; index += 1) {
    rows.push(`"e${String(index)}","BusinessActor","a","",""`);
  }
  return rows.join('\r\n');
}

type ReplaceModel = Extract<Operation, { type: 'replaceModel' }>;

interface Answer {
  readonly inverse: Operation;
  readonly versions: readonly unknown[];
}

/**
 * The app whose readings have the budget of {@link BUDGET_MS}, under a capacity budget of four
 * million triples, so that the content at the limit on the items of an operation is not refused
 * by its count (issue #488) but by the time of its check.
 */
let context: OperationsApp | undefined;
const LARGE_BUDGET = 4_000_000;
const LARGE_CAPABILITIES = {
  ...MEMORY_CAPABILITIES,
  limits: { ...MEMORY_CAPABILITIES.limits, maxDataTriples: LARGE_BUDGET },
};
/**
 * The capacity budget of {@link roomy}: a tenth of the default, so that a content above it is
 * small enough to be read well within the budget of a reading on a loaded machine (#460).
 */
const ROOMY_BUDGET = 20_000;
/** The app with the app-api's own limits of a reading, under a capacity budget of {@link ROOMY_BUDGET}. */
let roomy: OperationsApp | undefined;
/** The number of business actors of the model that {@link held} holds. */
const HELD_ACTORS = 4_000;
/**
 * The app under the capacity budget of {@link roomy} whose models hold more than it, as other
 * operations than the imports can make them (ADR-0010): 4,000 business actors, six triples each.
 */
let held: OperationsApp | undefined;
/** The keys of the proofs of {@link held}, so that a test signs a proof of another model. */
const HELD_KEY = randomBytes(32);
const HELD_KEYS = { current: HELD_KEY, accepted: [HELD_KEY] };

/** The version of the content of model m1 as the app-api reads it from the store. */
function storedVersion(of: OperationsApp | undefined): string {
  return contentVersion(
    storedRdf(
      (of?.healthyData.stored() ?? []).map(({ id, triple }) => ({
        id,
        subject: triple.subject,
        predicate: triple.predicate,
        object: triple.object.value,
      })),
    ).map(({ triple }) => triple),
  );
}

/** A model with `count` business actors with IDs from `first` on, read from a model file. */
function modelOfActors(name: string, count: number, first = 0): ArchimateModel {
  const elements: string[] = [];
  for (let index = first; index < first + count; index += 1) {
    elements.push(`<element xsi:type="archimate:BusinessActor" name="a" id="h${String(index)}"/>`);
  }
  const file =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:archimate="http://www.archimatetool.com/archimate" name="Actors" id="actors" ' +
    'version="5.0.0"><folder name="Business" id="business" type="business">' +
    `${elements.join('')}</folder></archimate:model>`;
  const actors =
    loadArchimateFile(new TextEncoder().encode(file)).model.folders.find(
      (folder) => folder.type === 'business',
    )?.elements ?? [];
  const model = createModel(name);
  return {
    ...model,
    folders: model.folders.map((folder) =>
      folder.type === 'business' ? { ...folder, elements: actors } : folder,
    ),
  };
}

function app(of: OperationsApp | undefined = context) {
  if (of === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return of.app;
}

beforeAll(async () => {
  context = await operationsApp([['m1', createModel('Target')]], {
    readingLimits: { budgetMs: BUDGET_MS },
    tripleBudget: LARGE_BUDGET,
    capabilities: LARGE_CAPABILITIES,
  });
  roomy = await operationsApp([['m1', createModel('Target')]], { tripleBudget: ROOMY_BUDGET });
  held = await operationsApp([['m1', modelOfActors('Held', HELD_ACTORS)]], {
    tripleBudget: ROOMY_BUDGET,
    restoreKeys: HELD_KEYS,
  });
}, 30_000);

afterAll(async () => {
  await context?.app.close();
  await roomy?.app.close();
  await held?.app.close();
});

function send(body: string, to = app()) {
  return to.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    headers: { 'content-type': 'application/json' },
    payload: body,
  });
}

/**
 * A replaceModel that the model takes: the inverse of a CSV import of one actor, with the ID
 * `e<first>`, which sets the model back to what it was, with `count` business actors added to its
 * content.
 */
async function replacement(
  to: OperationsApp | undefined,
  count: number,
  first = 9_000_000,
): Promise<ReplaceModel> {
  const imported = await operate(app(to), { type: 'importCsv', elements: actors(1, first) });
  expect(imported.statusCode, imported.body).toBe(200);
  const inverse = imported.json<Answer>().inverse as ReplaceModel;
  const model = structuredClone(inverse.model) as {
    readonly folders: { readonly type: string; readonly elements: unknown[] }[];
  };
  const business = model.folders.find((folder) => folder.type === 'business');
  for (let index = 0; index < count; index += 1) {
    business?.elements.push({ eClass: 'BusinessActor', id: `a${String(index)}`, name: 'a' });
  }
  return { ...inverse, model };
}

describe('the replaceModel off the thread of the requests (#470)', () => {
  it(
    'answers other requests while a content at the limit on the items of an operation is checked, and refuses it after the budget',
    { timeout: 60_000 },
    async () => {
      // Nearly as many actors as an operation carries items: checked, mapped, and compared on the
      // thread of the requests, they held every request for 4.6 s.
      const operation = await replacement(context, MAX_OPERATION_ITEMS - 1_000);
      const body = JSON.stringify({ operation });
      expect(body.length).toBeLessThan(IMPORT_MAX_BYTES);
      const stored = context?.healthyData.stored().length;
      // The reading process started before the measurement, by texts that it refuses.
      const first = await send(
        JSON.stringify({ operation: { type: 'importCsv', elements: '"x"' } }),
      );
      expect(first.statusCode, first.body).toBe(400);

      const started = performance.now();
      const processor = process.cpuUsage();
      let replaceAnswered: number | undefined;
      const replacing = send(body).then((response) => {
        replaceAnswered = performance.now();
        return response;
      });
      // Another request, sent while the content is checked.
      await new Promise((resolve) => setTimeout(resolve, 200));
      const health = await app().inject({ method: 'GET', url: '/api/health' });
      // Answered while the content is still checked: by the order of the answers, not by a clock,
      // which a loaded machine stretches. On the thread of the requests the replaceModel held the
      // other request until its end.
      expect(health.statusCode).toBe(200);
      expect(replaceAnswered).toBeUndefined();

      const response = await replacing;
      const { user, system } = process.cpuUsage(processor);
      expect((user + system) / 1000).toBeLessThan(HELD_PROCESSOR_MS);
      expect(response.statusCode, response.body.slice(0, 300)).toBe(503);
      expect(response.json()).toMatchObject({ code: 'FileReadTimeout' });
      const took = (replaceAnswered ?? Number.NaN) - started;
      // Refused at the budget; the time around the request also holds taking in the body.
      expect(took).toBeGreaterThanOrEqual(BUDGET_MS - 1);
      expect(took).toBeLessThan(BUDGET_MS + 10_000);
      expect(context?.healthyData.stored()).toHaveLength(stored ?? -1);
    },
  );

  it('refuses a content above the capacity budget that restores no content of the model (#488)', async () => {
    // 4,000 business actors, six triples each, beside the folders: above the 20,000 triples of
    // this app's budget, which the CSV import refuses (csv-reading.test.ts). The inverse that the
    // content is made from carries the proof of the model before the CSV import, a content of
    // another version: a stale proof. Refused by the count, before Archi's checker.
    const operation = await replacement(roomy, 4_000);
    expect(operation.restores).toBeDefined();
    const stored = roomy?.healthyData.stored().length;
    const stale = await operate(app(roomy), operation);
    expect(stale.statusCode, stale.body.slice(0, 300)).toBe(413);
    expect(stale.json()).toMatchObject({ code: 'ModelAboveCapacity' });
    // Without a proof, a plain replaceModel, it is refused as well.
    const plain: ReplaceModel = { ...operation };
    delete plain.restores;
    const refused = await operate(app(roomy), plain);
    expect(refused.statusCode, refused.body.slice(0, 300)).toBe(413);
    expect(refused.json()).toMatchObject({ code: 'ModelAboveCapacity' });
    expect(roomy?.healthyData.stored()).toHaveLength(stored ?? -1);
    // Within the budget the same plain replaceModel is written.
    const small = await operate(app(roomy), await replacement(roomy, 10));
    expect(small.statusCode, small.body.slice(0, 300)).toBe(200);
  });

  it(
    'writes the undo and the redo of an import into a model above the capacity budget (#488)',
    { timeout: 60_000 },
    async () => {
      // The model holds more triples than the budget; an import of a file of one actor into it,
      // whose model is within the budget, is written, and its undo puts the content back, and
      // its redo the content of the import: both above the budget, each with the proof of a
      // content that the model held.
      expect(held?.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
      const file = serializeArchimateXml(modelOfActors('File', 1, HELD_ACTORS));
      const imported = await operate(app(held), {
        type: 'importModel',
        file: Buffer.from(file).toString('base64'),
        update: false,
        updateAll: false,
      });
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
      const undo = imported.json<Answer>().inverse as ReplaceModel;
      expect(undo.restores).toBeDefined();

      // A forged proof; a proof of another model, signed under the app's own key for the very
      // version of this content; the proof with another content; and none: each checked as a
      // plain replaceModel, and refused.
      const proof = undo.restores ?? '';
      const version = proof.slice(0, proof.indexOf('.'));
      const forged = `${version}.${'A'.repeat(43)}`;
      const ofOtherModel = restoreProofs(HELD_KEYS).sign(modelIri(BASE_IRI, 'm2'), version);
      // The control: the same signature for this model is the proof that the inverse carries.
      expect(restoreProofs(HELD_KEYS).sign(modelIri(BASE_IRI, 'm1'), version)).toBe(proof);
      const business = (undo.model as { readonly folders: { readonly type: string }[] }).folders;
      const otherContent = {
        ...undo,
        model: {
          ...undo.model,
          folders: business.map((folder) =>
            folder.type === 'business'
              ? {
                  ...folder,
                  elements: [
                    ...(folder as unknown as { readonly elements: unknown[] }).elements,
                    { eClass: 'BusinessActor', id: 'not-held', name: 'a' },
                  ],
                }
              : folder,
          ),
        },
      };
      const plain: ReplaceModel = { ...undo };
      delete plain.restores;
      for (const operation of [
        { ...undo, restores: forged },
        { ...undo, restores: ofOtherModel },
        otherContent,
        plain,
      ]) {
        const refused = await operate(app(held), operation);
        expect(refused.statusCode, refused.body.slice(0, 300)).toBe(413);
        expect(refused.json()).toMatchObject({ code: 'ModelAboveCapacity' });
      }
      const undone = await operate(app(held), undo);
      expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
      expect(held?.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
      const redo = undone.json<Answer>().inverse as ReplaceModel;
      expect(redo.restores).toBeDefined();
      const redone = await operate(app(held), redo);
      expect(redone.statusCode, redone.body.slice(0, 300)).toBe(200);
      const undoneAgain = await operate(app(held), redone.json<Answer>().inverse);
      expect(undoneAgain.statusCode, undoneAgain.body.slice(0, 300)).toBe(200);

      // A stale proof: that of the content that the model held before a later edit, sent with
      // the content as that edit left it, which the model holds but no proof names. Refused; the
      // same proof with the content that it names is written.
      const target = { kind: 'concept', id: 'h3' } as const;
      const renamed = await operate(app(held), {
        type: 'rename',
        target,
        name: 'renamed',
        expected: await versionOf(app(held), target),
      });
      expect(renamed.statusCode, renamed.body.slice(0, 300)).toBe(200);
      const edited = {
        ...undo.model,
        folders: business.map((folder) =>
          folder.type === 'business'
            ? {
                ...folder,
                elements: (
                  folder as unknown as { readonly elements: { id: string }[] }
                ).elements.map((element) =>
                  element.id === 'h3' ? { ...element, name: 'renamed' } : element,
                ),
              }
            : folder,
        ),
      };
      const stale: ReplaceModel = {
        ...undo,
        expected: storedVersion(held),
        model: edited,
        images: { add: [], remove: [] },
      };
      const refusedStale = await operate(app(held), stale);
      expect(refusedStale.statusCode, refusedStale.body.slice(0, 300)).toBe(413);
      expect(refusedStale.json()).toMatchObject({ code: 'ModelAboveCapacity' });
      const back = await operate(app(held), { ...stale, model: undo.model });
      expect(back.statusCode, back.body.slice(0, 300)).toBe(200);
    },
  );

  /**
   * The edits that leave gaps or another order in a list of the stored model, which the stored
   * places keep (`positions` of `objectsToTriples`), while the mapping of the whole model that an
   * undo restores numbers each list from 0 (review of #488).
   */
  const gapMaking: readonly {
    readonly name: string;
    readonly edit: (to: OperationsApp, business: string) => Promise<void>;
  }[] = [
    {
      name: 'a delete',
      async edit(to) {
        const expected = await versionOf(to.app, { kind: 'concept', id: 'h0' });
        const deleted = await operate(to.app, {
          type: 'delete',
          targets: [{ target: { kind: 'concept', id: 'h0' }, expected }],
        });
        expect(deleted.statusCode, deleted.body.slice(0, 300)).toBe(200);
      },
    },
    {
      name: 'a move to another folder',
      async edit(to, business) {
        const created = await operate(to.app, {
          type: 'createFolder',
          parent: business,
          id: 'moved-here',
        });
        expect(created.statusCode, created.body.slice(0, 300)).toBe(200);
        const expected = await versionOf(to.app, { kind: 'concept', id: 'h1' });
        const moved = await operate(to.app, {
          type: 'move',
          moves: [{ target: { kind: 'concept', id: 'h1' }, expected, folder: 'moved-here' }],
        });
        expect(moved.statusCode, moved.body.slice(0, 300)).toBe(200);
      },
    },
    {
      name: 'a list put in another order',
      async edit(to, business) {
        // h2 to another folder and back, to the end of the business folder: the list holds the
        // actors in another order, with a gap at h2's old place.
        const created = await operate(to.app, {
          type: 'createFolder',
          parent: business,
          id: 'away',
        });
        expect(created.statusCode, created.body.slice(0, 300)).toBe(200);
        for (const folder of ['away', business]) {
          const expected = await versionOf(to.app, { kind: 'concept', id: 'h2' });
          const moved = await operate(to.app, {
            type: 'move',
            moves: [{ target: { kind: 'concept', id: 'h2' }, expected, folder }],
          });
          expect(moved.statusCode, moved.body.slice(0, 300)).toBe(200);
        }
      },
    },
  ];

  it.each(gapMaking)(
    'writes the undo and the redo of an import into a model above the capacity budget after $name (#488)',
    { timeout: 60_000 },
    async ({ edit }) => {
      const model = modelOfActors('Gaps', HELD_ACTORS);
      const business = model.folders.find((folder) => folder.type === 'business')?.id ?? '';
      const gaps = await operationsApp([['m1', model]], { tripleBudget: ROOMY_BUDGET });
      try {
        await edit(gaps, business);
        expect(gaps.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
        const file = serializeArchimateXml(modelOfActors('File', 1, HELD_ACTORS));
        const imported = await operate(gaps.app, {
          type: 'importModel',
          file: Buffer.from(file).toString('base64'),
          update: false,
          updateAll: false,
        });
        expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
        const undone = await operate(gaps.app, imported.json<Answer>().inverse);
        expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
        const redone = await operate(gaps.app, undone.json<Answer>().inverse);
        expect(redone.statusCode, redone.body.slice(0, 300)).toBe(200);
        const undoneAgain = await operate(gaps.app, redone.json<Answer>().inverse);
        expect(undoneAgain.statusCode, undoneAgain.body.slice(0, 300)).toBe(200);
      } finally {
        await gaps.app.close();
      }
    },
  );

  it(
    'writes the inverse of a replaceModel written over a model with a gap, above the capacity budget (#488)',
    { timeout: 60_000 },
    async () => {
      // A plain replaceModel within the budget, written over the model after a delete left a gap
      // in its list; its inverse puts that content back, above the budget, as a redo would.
      const model = modelOfActors('Gaps', HELD_ACTORS);
      const gaps = await operationsApp([['m1', model]], { tripleBudget: ROOMY_BUDGET });
      try {
        await gapMaking[0]?.edit(gaps, '');
        // The version of the stored content, with the gap, as the app-api reads it.
        const expected = storedVersion(gaps);
        const smaller = modelOfActors('Gaps', 3_000, 1);
        const replaced = await operate(gaps.app, {
          type: 'replaceModel',
          expected,
          model: { ...smaller, id: model.id } as unknown as Record<string, unknown>,
          images: { add: [], remove: [] },
        });
        expect(replaced.statusCode, replaced.body.slice(0, 300)).toBe(200);
        expect(gaps.healthyData.stored().length).toBeLessThan(ROOMY_BUDGET);
        const inverse = replaced.json<Answer>().inverse as ReplaceModel;
        expect(inverse.restores).toBeDefined();
        const restored = await operate(gaps.app, inverse);
        expect(restored.statusCode, restored.body.slice(0, 300)).toBe(200);
        expect(gaps.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
      } finally {
        await gaps.app.close();
      }
    },
  );

  it(
    'proves the images of the content that an inverse restores above the capacity budget (#488)',
    { timeout: 60_000 },
    async () => {
      // The model holds more triples than the budget, and two images. The proof of an inverse
      // signs the version of the mapping with the images (`restoredVersion`): signed without
      // them, an undo above the budget of any change to a model with an image would be refused.
      const model = modelOfActors('Pictured', HELD_ACTORS);
      const kept = 'images/kept.png';
      const changed = 'images/changed.png';
      const removed = 'images/removed.png';
      const images = new Map([
        [kept, Uint8Array.of(1, 2, 3)],
        [changed, Uint8Array.of(4, 5, 6)],
        [removed, Uint8Array.of(7, 8, 9)],
      ]);
      const pictured = await operationsApp([['m1', model]], {
        tripleBudget: ROOMY_BUDGET,
        images: { m1: images },
      });
      try {
        expect(pictured.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
        const image = async (path: string) => {
          const response = await pictured.app.inject({
            method: 'GET',
            url: `/api/models/m1/image?path=${encodeURIComponent(path)}`,
          });
          return response.statusCode === 200 ? [...response.rawPayload] : response.statusCode;
        };
        // An import of a file of one actor into it, within the budget: its undo, above the
        // budget, puts the content back with its images, and its redo the import's.
        const file = serializeArchimateXml(modelOfActors('File', 1, HELD_ACTORS));
        const imported = await operate(pictured.app, {
          type: 'importModel',
          file: Buffer.from(file).toString('base64'),
          update: false,
          updateAll: false,
        });
        expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
        const undo = imported.json<Answer>().inverse as ReplaceModel;
        expect(undo.restores).toBeDefined();
        const undone = await operate(pictured.app, undo);
        expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
        expect(await image(removed)).toEqual([7, 8, 9]);
        const redone = await operate(pictured.app, undone.json<Answer>().inverse);
        expect(redone.statusCode, redone.body.slice(0, 300)).toBe(200);
        const undoneAgain = await operate(pictured.app, redone.json<Answer>().inverse);
        expect(undoneAgain.statusCode, undoneAgain.body.slice(0, 300)).toBe(200);

        // A replaceModel within the budget that takes one image away and gives another other
        // bytes: its inverse brings both back as they were, above the budget.
        const replaced = await operate(pictured.app, {
          type: 'replaceModel',
          expected: storedVersion(pictured),
          model: { ...modelOfActors('Pictured', 3_000), id: model.id } as unknown as Record<
            string,
            unknown
          >,
          images: {
            remove: [removed],
            add: [{ path: changed, data: Buffer.from([10, 11, 12]).toString('base64') }],
          },
        });
        expect(replaced.statusCode, replaced.body.slice(0, 300)).toBe(200);
        expect(pictured.healthyData.stored().length).toBeLessThan(ROOMY_BUDGET);
        expect(await image(removed)).toBe(404);
        expect(await image(changed)).toEqual([10, 11, 12]);
        const inverse = replaced.json<Answer>().inverse as ReplaceModel;
        expect(inverse.restores).toBeDefined();
        expect(inverse.images.remove).toEqual([]);
        expect(inverse.images.add.map(({ path }) => path).sort()).toEqual([changed, removed]);
        // The same content with an image that comes back with other bytes is not the content
        // that the proof names: refused.
        const otherBytes: ReplaceModel = {
          ...inverse,
          images: {
            ...inverse.images,
            add: inverse.images.add.map((added) =>
              added.path === changed
                ? { path: changed, data: Buffer.from([4, 5, 7]).toString('base64') }
                : added,
            ),
          },
        };
        const refused = await operate(pictured.app, otherBytes);
        expect(refused.statusCode, refused.body.slice(0, 300)).toBe(413);
        expect(refused.json()).toMatchObject({ code: 'ModelAboveCapacity' });
        const restored = await operate(pictured.app, inverse);
        expect(restored.statusCode, restored.body.slice(0, 300)).toBe(200);
        expect(pictured.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
        expect(await image(kept)).toEqual([1, 2, 3]);
        expect(await image(changed)).toEqual([4, 5, 6]);
        expect(await image(removed)).toEqual([7, 8, 9]);
      } finally {
        await pictured.app.close();
      }
    },
  );

  it(
    'gives no proof for a stored model that the mapping refuses, and refuses its undo above the capacity budget (#488)',
    { timeout: 60_000 },
    async () => {
      // A model above the budget, stored with a name that a model file cannot hold, as an
      // earlier version could store it (issue #445): the mapping of today refuses it, so the
      // inverse of a change over it carries no proof (`restoredVersion`), and the change is
      // written all the same.
      const model = modelOfActors('Unmappable', HELD_ACTORS);
      const unmappable = await operationsApp([], {
        tripleBudget: ROOMY_BUDGET,
        stored: modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }).map((triple) =>
          triple.subject.endsWith('/h7') &&
          triple.object.termType === 'literal' &&
          triple.object.value === 'a'
            ? { ...triple, object: { ...triple.object, value: 'a\u0001b' } }
            : triple,
        ),
      });
      try {
        expect(unmappable.healthyData.stored().length).toBeGreaterThan(ROOMY_BUDGET);
        const stored = unmappable.healthyData
          .stored()
          .filter(({ triple }) => triple.object.value === 'a\u0001b');
        expect(stored).toHaveLength(1);
        // An import into it asks that text too (ADR-0014, issue #445), so only a replaceModel,
        // which brings its whole content, is written over it.
        const file = serializeArchimateXml(modelOfActors('File', 1, HELD_ACTORS));
        const imported = await operate(unmappable.app, {
          type: 'importModel',
          file: Buffer.from(file).toString('base64'),
          update: false,
          updateAll: false,
        });
        expect(imported.statusCode, imported.body.slice(0, 300)).toBe(400);
        expect(imported.json()).toMatchObject({ code: 'InvalidText' });
        // A replaceModel within the budget, without that text.
        const replaced = await operate(unmappable.app, {
          type: 'replaceModel',
          expected: storedVersion(unmappable),
          model: { ...modelOfActors('Unmappable', 3_000), id: model.id } as unknown as Record<
            string,
            unknown
          >,
          images: { add: [], remove: [] },
        });
        expect(replaced.statusCode, replaced.body.slice(0, 300)).toBe(200);
        expect(unmappable.healthyData.stored().length).toBeLessThan(ROOMY_BUDGET);
        const inverse = replaced.json<Answer>().inverse as ReplaceModel;
        expect(inverse.type).toBe('replaceModel');
        expect(inverse).not.toHaveProperty('restores');
        // Its undo, above the budget, is a plain replaceModel: refused by its count.
        const undone = await operate(unmappable.app, inverse);
        expect(undone.statusCode, undone.body.slice(0, 300)).toBe(413);
        expect(undone.json()).toMatchObject({ code: 'ModelAboveCapacity' });
      } finally {
        await unmappable.app.close();
      }
    },
  );

  it('keeps the answers of the check of a content: a conflict, a refused model', async () => {
    const operation = await replacement(roomy, 0);
    const conflicting = await operate(app(roomy), { ...operation, expected: 'other' });
    expect(conflicting.statusCode).toBe(409);
    expect(conflicting.json()).toMatchObject({ code: 'ConflictingChange' });
    const model = structuredClone(operation.model) as {
      readonly folders: { readonly type: string; readonly elements: unknown[] }[];
    };
    // Two objects with one ID, which Archi's model checker refuses.
    model.folders
      .find((folder) => folder.type === 'business')
      ?.elements.push(
        { eClass: 'BusinessActor', id: 'twice', name: 'a' },
        { eClass: 'BusinessRole', id: 'twice', name: 'b' },
      );
    const refused = await operate(app(roomy), { ...operation, model });
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json()).toMatchObject({
      code: 'ModelCheckFailed',
      issues: [expect.objectContaining({ objectId: 'twice' })],
    });
    const unknown = await operate(app(roomy), {
      ...operation,
      model: { ...operation.model, folders: [{ eClass: 'Nothing' }] },
    });
    expect(unknown.statusCode, unknown.body).toBe(400);
    expect(unknown.json()).toMatchObject({ code: 'InvalidObject' });
  });

  it('answers the versions of the objects that it changed, and an inverse that takes away an image it added', async () => {
    // The inverse of a CSV import of one actor, which sets the model back to what it was, with
    // that actor renamed in place of taken away: its object changes, and it existed before.
    const operation = await replacement(roomy, 0, 8_000_000);
    const imported = 'e8000000';
    const model = structuredClone(operation.model) as {
      readonly folders: { readonly type: string; readonly elements: unknown[] }[];
    };
    model.folders
      .find((folder) => folder.type === 'business')
      ?.elements.push({ eClass: 'BusinessActor', id: imported, name: 'renamed' });
    const target = { kind: 'concept', id: imported } as const;
    const before = await versionOf(app(roomy), target);
    const path = 'images/added-by-replace.png';
    const replaced = await operate(app(roomy), {
      ...operation,
      model,
      images: { remove: [], add: [{ path, data: 'AAAA' }] },
    });
    expect(replaced.statusCode, replaced.body.slice(0, 300)).toBe(200);
    // The changed object with its version after the change and the one before it, from which
    // the web follows its own change (#448).
    const after = await versionOf(app(roomy), target);
    expect(after).not.toBe(before);
    expect(replaced.json<Answer>()).toMatchObject({
      versions: [{ target, version: after, previous: before }],
    });
    const image = () =>
      app(roomy).inject({
        method: 'GET',
        url: `/api/models/m1/image?path=${encodeURIComponent(path)}`,
      });
    expect((await image()).statusCode).toBe(200);
    // Its inverse takes the image away again, and gives the object back its version.
    const inverse = replaced.json<Answer>().inverse as ReplaceModel;
    expect(inverse.images).toEqual({ add: [], remove: [path] });
    const undone = await operate(app(roomy), inverse);
    expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
    expect((await image()).statusCode).toBe(404);
    expect(undone.json<Answer>()).toMatchObject({
      versions: [{ target, version: before, previous: after }],
    });
  });

  it('checks the content within the limits of a reading under the capacity budget', async () => {
    // Under a capacity budget of four million triples a reading may take 2,048 MiB, twice the
    // memory under the default one (file-reading.test.ts); the reading process has that heap.
    const large = await operationsApp([['m1', createModel('Target')]], {
      tripleBudget: 4_000_000,
      capabilities: {
        ...MEMORY_CAPABILITIES,
        limits: { ...MEMORY_CAPABILITIES.limits, maxDataTriples: 4_000_000 },
      },
    });
    try {
      const operation = await replacement(large, 1);
      // The CSV import before it read under the same budget; a refused text read under the
      // default one in between, so that the heap is the replaceModel's own.
      const refused = await send(
        JSON.stringify({ operation: { type: 'importCsv', elements: '"x"' } }),
        app(roomy),
      );
      expect(refused.statusCode, refused.body).toBe(400);
      expect(readingProcess()?.spawnargs).toContain('--max-old-space-size=1024');
      const replaced = await operate(large.app, operation);
      expect(replaced.statusCode, replaced.body.slice(0, 300)).toBe(200);
      expect(readingProcess()?.spawnargs).toContain('--max-old-space-size=2048');
    } finally {
      await large.app.close();
    }
  });
});
