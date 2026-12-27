// The import and the export of a model (ADR-0007): the demo model, the two models that the steps after
// these work on, the other reference models, and an image of the largest size.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, writeArchimateFile } from '../../../packages/archimate-io/src/index.ts';
import {
  ARCHI_MODEL_VERSION,
  MAX_IMAGE_BYTES,
  compareModels,
} from '../../../packages/core/src/index.ts';
import {
  REFERENCE_FILES,
  loadReferenceModel,
} from '../../../packages/model-rdf/test/reference-models.ts';
import {
  DEMO_MODEL_FILE_NAME,
  DEMO_MODEL_ID,
} from '../../../packages/semantic-install/src/index.ts';
import { NotGiven, assert } from '../../../scripts/lib/smoke-runner.mjs';
import { MODEL_FILES } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */
/** @typedef {import('../../../packages/core/src/index.ts').ArchimateModel} Model */

/** What the steps after these work on, by its name in `shared`. */
const IMPORTED = Object.freeze(/** @type {const} */ (['archisurance', 'kitchenSink']));

/** @typedef {typeof IMPORTED[number]} ImportedName */

/**
 * Checks each imported model that is there, and says after that which one is not, so that a failed
 * import hides nothing of the other model.
 * @param {SmokeContext['shared']} shared
 * @param {(name: ImportedName, model: { id: string, counts: { images: number } }) => void | Promise<void>} check
 */
async function forEachImported(shared, check) {
  /** @type {NotGiven | undefined} */
  let missing;
  for (const name of IMPORTED) {
    let model;
    try {
      model = shared.need(name);
    } catch (error) {
      if (!(error instanceof NotGiven)) {
        throw error;
      }
      missing ??= error;
      continue;
    }
    await check(name, model);
  }
  if (missing !== undefined) {
    throw missing;
  }
}

/** The reference models that the steps above already import, by their name in REFERENCE_FILES. */
const COVERED_REFERENCE_MODELS = Object.freeze(['Archisurance', 'kitchen sink']);

/**
 * The opened model with the IDs that its stored copy gave the default folders. Opening a file
 * that lacks a default folder adds it with a new ID, as Archi does, so the app-api's copy and
 * the one opened here differ only there. There is one top folder per type.
 * @param {Model} model
 * @param {Model} stored
 */
function withStoredFolderIds(model, stored) {
  const storedIds = new Set(stored.folders.map((folder) => folder.id));
  const storedIdByType = new Map(stored.folders.map((folder) => [folder.type, folder.id]));
  return {
    ...model,
    folders: model.folders.map((folder) => {
      const id = storedIdByType.get(folder.type);
      return storedIds.has(folder.id) || id === undefined ? folder : { ...folder, id };
    }),
  };
}

/**
 * What differs between an opened file and the export of its stored model: the model, as Archi
 * saves it with the current version, and the bytes of every exported image.
 * @param {{ model: Model, images: ReadonlyMap<string, Uint8Array> }} original
 * @param {Uint8Array} bytes
 */
function exportDifferences(original, bytes) {
  const exported = loadArchimateFile(bytes);
  const problems = compareModels(
    { ...withStoredFolderIds(original.model, exported.model), version: ARCHI_MODEL_VERSION },
    exported.model,
  )
    .slice(0, 3)
    .map((difference) => JSON.stringify(difference));
  for (const [path, image] of exported.images) {
    const source = original.images.get(path);
    if (source === undefined || Buffer.compare(image, source) !== 0) {
      problems.push(`image ${path} differs`);
    }
  }
  return { problems, images: exported.images.size };
}

/**
 * The steps of the import and the export of a model file.
 * @param {SmokeContext} context
 */
export async function importSteps({ step, appApiUrl, webUrl, clients: { admin }, models, shared }) {
  await step('app-api lists and exports the demo model', async () => {
    const { json } = await admin.getJson(`${appApiUrl}/api/models`);
    const demo = json.items.find((/** @type {any} */ item) => item.id === DEMO_MODEL_ID);
    assert(demo !== undefined, `the demo model ${DEMO_MODEL_ID} is not listed`);
    assert(
      demo.source === DEMO_MODEL_FILE_NAME,
      `the demo model is listed with source ${demo.source}`,
    );
    assert(demo.importedAt === undefined, 'the demo model has an import time');
    const { response, bytes, durationMs } = await models.exportModel(admin, DEMO_MODEL_ID);
    const disposition = response.headers.get('content-disposition') ?? '';
    assert(
      disposition.includes(`filename="${DEMO_MODEL_FILE_NAME}"`),
      `the demo model downloads as ${disposition}`,
    );
    const original = loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path));
    const { problems } = exportDifferences(original, bytes);
    assert(problems.length === 0, `the demo model differs: ${problems.join('; ')}`);
    return `${bytes.length} bytes in ${Math.round(durationMs)} ms`;
  });

  for (const [key, counts] of /** @type {const} */ ([
    ['archisurance', { concepts: 296, views: 17, images: 0 }],
    ['kitchenSink', { concepts: undefined, views: undefined, images: 4 }],
  ])) {
    const file = MODEL_FILES[key];
    await step(`app-api imports ${file.name}`, async () => {
      const { response, json, durationMs } = await models.importModel(
        admin,
        readFileSync(file.path),
        file.name,
      );
      assert(
        response.status === 201,
        `import answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      const location = response.headers.get('location');
      assert(location === `/api/models/${json.id}`, 'no location of the model');
      const { json: summary } = await admin.getJson(`${appApiUrl}${location}`);
      assert(
        summary.id === json.id && summary.source === file.name,
        `the location answers ${JSON.stringify(summary)}`,
      );
      if (counts.concepts !== undefined) {
        const concepts = json.counts.elements + json.counts.relationships;
        assert(
          concepts === counts.concepts,
          `expected ${counts.concepts} concepts, got ${concepts}`,
        );
        assert(
          json.counts.views === counts.views,
          `expected ${counts.views} views, got ${json.counts.views}`,
        );
      }
      assert(
        json.counts.images === counts.images,
        `expected ${counts.images} images, got ${json.counts.images}`,
      );
      shared.give(key, json);
      return `${json.counts.triples} triples in ${Math.round(durationMs)} ms`;
    });
  }

  await step('app-api lists the imported models', async () => {
    const { json } = await admin.getJson(`${appApiUrl}/api/models`);
    await forEachImported(shared, (key, model) => {
      const item = json.items.find((/** @type {any} */ candidate) => candidate.id === model.id);
      assert(item !== undefined, `${key} is not listed`);
      assert(item.source === MODEL_FILES[key].name, `${key} is listed with source ${item.source}`);
    });
    return `${json.items.length} models`;
  });

  await step('the exports equal the imported files', async () => {
    /** @type {string[]} */
    const durations = [];
    await forEachImported(shared, async (key, model) => {
      const { response, bytes, durationMs } = await models.exportModel(admin, model.id);
      durations.push(`${key} ${Math.round(durationMs)} ms`);
      const disposition = response.headers.get('content-disposition') ?? '';
      assert(
        disposition.includes(`filename="${MODEL_FILES[key].name}"`),
        `${key} downloads as ${disposition}`,
      );
      const original = loadArchimateFile(readFileSync(MODEL_FILES[key].path));
      const { problems, images } = exportDifferences(original, bytes);
      assert(problems.length === 0, `${key} differs: ${problems.join('; ')}`);
      assert(images === model.counts.images, `${key}: ${images} images exported`);
    });
    return durations.join(', ');
  });

  await step(
    "the other reference models make the round trip, or Archi's checker refuses them",
    async () => {
      /** @type {string[]} */
      const roundTrips = [];
      /** @type {string[]} */
      const refusals = [];
      for (const [name, url] of REFERENCE_FILES) {
        if (COVERED_REFERENCE_MODELS.includes(name)) {
          continue;
        }
        const original = loadReferenceModel(url);
        const { response, json } = await models.importModel(
          admin,
          readFileSync(url),
          `${name}.archimate`,
        );
        if (original.modelCheck.length > 0) {
          assert(
            response.status === 400 && json.code === 'ModelCheckFailed',
            `${name}: Archi's checker refuses it, but the import answered HTTP ${response.status} ${json.code ?? ''}`,
          );
          refusals.push(name);
          continue;
        }
        assert(
          response.status === 201,
          `${name}: import answered HTTP ${response.status} ${json.code ?? ''}`,
        );
        const { bytes } = await models.exportModel(admin, json.id);
        const { problems, images } = exportDifferences(original, bytes);
        assert(problems.length === 0, `${name} differs: ${problems.join('; ')}`);
        assert(
          images === original.usedImages.size,
          `${name}: ${images} of ${original.usedImages.size} images exported`,
        );
        roundTrips.push(name);
      }
      return `${roundTrips.length} round trips, ${refusals.length} refused (${refusals.join(', ')})`;
    },
  );

  await step('an exported model imports and exports again to the same bytes', async () => {
    const model = shared.need('kitchenSink');
    const first = await models.exportModel(admin, model.id);
    const { response, json } = await models.importModel(
      admin,
      first.bytes,
      MODEL_FILES.kitchenSink.name,
    );
    assert(response.status === 201, `import of the export answered HTTP ${response.status}`);
    const second = await models.exportModel(admin, json.id);
    assert(
      Buffer.compare(first.bytes, second.bytes) === 0,
      'the second export differs from the first',
    );
    return `${first.bytes.length} bytes`;
  });

  // The largest image that a model stores (decision K): Trilibre takes it as 16 MiB of
  // hexadecimal. A file that holds one imports through the web, as a user's file does, and exports
  // with the same bytes; one byte more is refused before anything is written.
  await step(
    'an archive with an image of the largest size imports through the web and exports unchanged',
    async () => {
      const original = loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path));
      const [path] = [...original.images.keys()].sort();
      assert(path !== undefined, 'the kitchen sink holds no image');
      /** @param {number} size */
      const withImage = (size) => {
        // Bytes that do not compress, so that the file has the size of the image, after the
        // signature of a PNG file.
        const bytes = new Uint8Array(size);
        let state = 0x2545f491;
        for (let index = 0; index < size; index++) {
          state = (Math.imul(state, 1103515245) + 12345) >>> 0;
          bytes[index] = state >>> 24;
        }
        bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const images = new Map(original.images);
        images.set(path, bytes);
        return { images, file: writeArchimateFile(original.model, images) };
      };

      const largest = withImage(MAX_IMAGE_BYTES);
      const started = performance.now();
      const { response, json } = await admin.callJson(
        `${webUrl}/api/models/import?fileName=${encodeURIComponent('large-image.archimate')}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: largest.file,
        },
      );
      if (response.status === 201) {
        models.keep(json.id);
      }
      assert(
        response.status === 201,
        `the import through the web answered HTTP ${response.status} ${json.code ?? ''} ${json.message ?? ''}`,
      );
      const importMs = performance.now() - started;
      const exported = await models.exportModel(admin, json.id);
      const { problems } = exportDifferences(
        { ...original, images: largest.images },
        exported.bytes,
      );
      assert(problems.length === 0, `the export differs: ${problems.join('; ')}`);
      const image = loadArchimateFile(exported.bytes).images.get(path);
      assert(
        image !== undefined && image.length === MAX_IMAGE_BYTES,
        `the export does not hold the largest image ${path}`,
      );
      // The gallery's list tells its size, from its stored hexadecimal.
      const { json: gallery } = await admin.getJson(`${appApiUrl}/api/models/${json.id}/images`);
      assert(
        gallery.items.some(
          (/** @type {any} */ item) => item.path === path && item.bytes === MAX_IMAGE_BYTES,
        ),
        `the images of the model do not list ${path} with its size`,
      );

      const tooLarge = await models.importModel(
        admin,
        withImage(MAX_IMAGE_BYTES + 1).file,
        'too-large.archimate',
      );
      assert(
        tooLarge.response.status === 413 && tooLarge.json.code === 'ImageTooLarge',
        `an image of one byte more answered HTTP ${tooLarge.response.status} ${tooLarge.json.code ?? ''}`,
      );
      return `${largest.file.length} bytes imported in ${Math.round(importMs)} ms, exported in ${Math.round(exported.durationMs)} ms`;
    },
  );
}
