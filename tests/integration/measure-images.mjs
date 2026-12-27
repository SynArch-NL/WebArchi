// The import and `addImage` of an image of the largest size that a model stores (decision K,
// 8 MiB since issue #134), next to an image of 2 MiB, the largest until then. A shorter run than the
// full mutation measurements, for a change of the image limit:
//
// - the import of the kitchen sink fixture as it is, and with its first image replaced by
//   incompressible bytes of 2 MiB and of 8 MiB, each into a new model that is deleted afterwards;
// - on a copy of the fixture, `addImage` of 2 MiB and of 8 MiB, a dry run of the same bytes under
//   another path (the search for identical bytes, answered with the stored path), and the inverse
//   `deleteImage`.
//
// Each `WEBARCHI_IMAGE_TIMES` times (default 5), one call at a time, against the app-api. Starts
// from a clean smoke stack, as the other measurements do:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && node tests/integration/measure-images.mjs'

import '../../scripts/lib/require-stack-lock.mjs';

import { readFileSync } from 'node:fs';

import { loadArchimateFile, writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { MAX_IMAGE_BYTES } from '../../packages/core/src/index.ts';
import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import { admin, log, runningTrilibre, summaryOf, trilibrePart } from './measuring.mjs';
import { MODEL_FILES } from './smoke/models.mjs';

const TIMES = Number(process.env.WEBARCHI_IMAGE_TIMES ?? 5);
const SIZES = [2 * 1024 * 1024, MAX_IMAGE_BYTES];

/** Pseudo-random bytes after a PNG signature: they do not compress, and storage takes them as they are.
 *
 * @param {number} size
 */
function imageOf(size) {
  const bytes = new Uint8Array(size);
  let state = 0x2545f491;
  for (let index = 0; index < size; index++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[index] = state >>> 24;
  }
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
}

/**
 * @param {string} label
 * @param {number[]} durations
 */
const report = (label, durations) => {
  const values = durations.map(Math.round);
  const { median, min, max } = summaryOf(values);
  log(`${label}: median ${median} ms, min ${min}, max ${max} (${values.join(', ')})`);
};

// Only on Trilibre at the current main (AGENTS.md), as the other measurements.
log(runningTrilibre());

const original = loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path));
const [replaced] = [...original.images.keys()].sort();
if (replaced === undefined) {
  throw new Error('the kitchen sink holds no image');
}

// The imports: the fixture as it is, then with its first image replaced by one of each size.
const asItIs = writeArchimateFile(original.model, original.images);
/** @type {Array<[string, Uint8Array]>} */
const files = [
  ['the kitchen sink as it is', asItIs],
  ...SIZES.map((size) => {
    const images = new Map(original.images);
    images.set(replaced, imageOf(size));
    /** @type {[string, Uint8Array]} */
    const file = [
      `the kitchen sink with an image of ${size} bytes`,
      writeArchimateFile(original.model, images),
    ];
    return file;
  }),
];
for (const [label, file] of files) {
  const durations = [];
  for (let run = 0; run < TIMES; run++) {
    const imported = await admin.importFile(file, 'measured-image.archimate');
    durations.push(imported.ms);
    log(
      `import of ${label} (${file.length} bytes): ${Math.round(imported.ms)} ms (${trilibrePart(imported)})`,
    );
    await admin.deleteModel(imported.json.id);
  }
  report(`import of ${label}`, durations);
}

// The operations, on one copy of the fixture as it is.
/** @param {string} id */
async function measureOperations(id) {
  for (const size of SIZES) {
    const data = Buffer.from(imageOf(size)).toString('base64');
    const added = [];
    const searched = [];
    const deleted = [];
    for (let run = 0; run < TIMES; run++) {
      const path = 'images/_measuredImageMeasuredImag.png';
      const add = await admin.operate(id, { type: 'addImage', path, data });
      if (add.json.changed !== true || add.json.image !== path) {
        throw new Error(`addImage of ${size} bytes added nothing`);
      }
      const again = await admin.operate(
        id,
        { type: 'addImage', path: 'images/_measuredImageMeasuredImah.png', data },
        { dryRun: true },
      );
      if (again.json.changed !== false || again.json.image !== path) {
        throw new Error(`the dry run of the same ${size} bytes did not answer ${path}`);
      }
      const undone = await admin.operate(id, add.json.inverse);
      added.push(add.ms);
      searched.push(again.ms);
      deleted.push(undone.ms);
      log(
        `addImage of ${size} bytes: ${Math.round(add.ms)} ms (${trilibrePart(add)}); dry run of the same bytes ${Math.round(again.ms)} ms (${trilibrePart(again)}); deleteImage ${Math.round(undone.ms)} ms (${trilibrePart(undone)})`,
      );
    }
    report(`addImage of ${size} bytes`, added);
    report(`dry run of addImage of the same ${size} bytes`, searched);
    report(`deleteImage of ${size} bytes`, deleted);
  }
}

const { json: model } = await admin.importFile(asItIs, 'measured-image-operations.archimate');
await withCleanUp(
  () => measureOperations(model.id),
  () => admin.deleteModel(model.id),
);
