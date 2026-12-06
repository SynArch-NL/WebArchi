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
import { join } from 'node:path';

import { loadArchimateFile, writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { MAX_IMAGE_BYTES } from '../../packages/core/src/index.ts';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession(/** @type {Parameters<typeof installSession>[0]} */ ({ appApiUrl: APP_API_URL }));
const TIMES = Number(process.env.WEBARCHI_IMAGE_TIMES ?? 5);
const SIZES = [2 * 1024 * 1024, MAX_IMAGE_BYTES];

/** @param {string} message */
const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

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
 * One call to the app-api, with its duration and HealthyData's part of it (Server-Timing).
 *
 * @param {string} method
 * @param {string} path
 * @param {{ json: unknown } | { bytes: Uint8Array<ArrayBuffer> }} [body]
 */
async function call(method, path, body) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    method,
    headers: {
      accept: 'application/json',
      ...(body === undefined
        ? {}
        : { 'content-type': 'json' in body ? 'application/json' : 'application/octet-stream' }),
    },
    ...(body === undefined
      ? {}
      : { body: 'json' in body ? JSON.stringify(body.json) : body.bytes }),
    signal: AbortSignal.timeout(330_000),
  });
  const text = await response.text();
  const timing = /healthydata;dur=([\d.]+);desc="(\d+) calls"/.exec(
    response.headers.get('server-timing') ?? '',
  );
  return {
    status: response.status,
    json: text === '' ? undefined : JSON.parse(text),
    ms: Math.round(performance.now() - started),
    healthyData:
      timing === null ? '?' : `${Math.round(Number(timing[1]))} ms in ${timing[2]} calls`,
  };
}

/** @param {number[]} values */
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
/**
 * @param {string} label
 * @param {number[]} values
 */
const report = (label, values) => {
  log(
    `${label}: median ${median(values)} ms, min ${Math.min(...values)}, max ${Math.max(...values)} (${values.join(', ')})`,
  );
};

/**
 * @param {Uint8Array<ArrayBuffer>} file
 * @param {string} fileName
 */
async function importFile(file, fileName) {
  const imported = await call(
    'POST',
    `/api/models/import?fileName=${encodeURIComponent(fileName)}`,
    {
      bytes: file,
    },
  );
  if (imported.status !== 201) {
    throw new Error(
      `the import of ${fileName} answered HTTP ${imported.status}: ${imported.json?.code ?? ''}`,
    );
  }
  return imported;
}

/** @param {string} id */
async function deleteModel(id) {
  const deleted = await call('DELETE', `/api/models/${id}`);
  if (deleted.status !== 204) {
    throw new Error(`the delete of model ${id} answered HTTP ${deleted.status}`);
  }
}

// Only on HealthyData at the current main (AGENTS.md), as the other measurements.
const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);

const original = loadArchimateFile(
  readFileSync(
    join(
      REPO_ROOT,
      'packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
    ),
  ),
);
const [replaced] = [...original.images.keys()].sort();
if (replaced === undefined) {
  throw new Error('the kitchen sink holds no image');
}

// The imports: the fixture as it is, then with its first image replaced by one of each size.
/**
 * A model file of the fixture with these images, in a buffer of its own, as `fetch` takes it.
 *
 * @param {ReadonlyMap<string, Uint8Array>} images
 */
const fileWith = (images) => new Uint8Array(writeArchimateFile(original.model, images));
const asItIs = fileWith(original.images);
/** @type {Array<[string, Uint8Array<ArrayBuffer>]>} */
const files = [
  ['the kitchen sink as it is', asItIs],
  ...SIZES.map((size) => {
    const images = new Map(original.images);
    images.set(replaced, imageOf(size));
    /** @type {[string, Uint8Array<ArrayBuffer>]} */
    const file = [`the kitchen sink with an image of ${size} bytes`, fileWith(images)];
    return file;
  }),
];
for (const [label, file] of files) {
  const durations = [];
  for (let run = 0; run < TIMES; run++) {
    const imported = await importFile(file, 'measured-image.archimate');
    durations.push(imported.ms);
    log(
      `import of ${label} (${file.length} bytes): ${imported.ms} ms (HealthyData ${imported.healthyData})`,
    );
    await deleteModel(imported.json.id);
  }
  report(`import of ${label}`, durations);
}

// The operations, on one copy of the fixture as it is.
const { json: model } = await importFile(asItIs, 'measured-image-operations.archimate');
/**
 * @param {{ type: string, [key: string]: unknown }} operation
 * @param {boolean} [dryRun]
 */
const operate = async (operation, dryRun) => {
  const answered = await call('POST', `/api/models/${model.id}/operations`, {
    json: { operation, ...(dryRun === undefined ? {} : { dryRun }) },
  });
  if (answered.status !== 200) {
    throw new Error(
      `${operation.type} answered HTTP ${answered.status}: ${answered.json?.code ?? ''}`,
    );
  }
  return answered;
};
try {
  for (const size of SIZES) {
    const data = Buffer.from(imageOf(size)).toString('base64');
    const added = [];
    const searched = [];
    const deleted = [];
    for (let run = 0; run < TIMES; run++) {
      const path = 'images/_measuredImageMeasuredImag.png';
      const add = await operate({ type: 'addImage', path, data });
      if (add.json.changed !== true || add.json.image !== path) {
        throw new Error(`addImage of ${size} bytes added nothing`);
      }
      const again = await operate(
        { type: 'addImage', path: 'images/_measuredImageMeasuredImah.png', data },
        true,
      );
      if (again.json.changed !== false || again.json.image !== path) {
        throw new Error(`the dry run of the same ${size} bytes did not answer ${path}`);
      }
      const undone = await operate(add.json.inverse);
      added.push(add.ms);
      searched.push(again.ms);
      deleted.push(undone.ms);
      log(
        `addImage of ${size} bytes: ${add.ms} ms (HealthyData ${add.healthyData}); dry run of the same bytes ${again.ms} ms (HealthyData ${again.healthyData}); deleteImage ${undone.ms} ms (HealthyData ${undone.healthyData})`,
      );
    }
    report(`addImage of ${size} bytes`, added);
    report(`dry run of addImage of the same ${size} bytes`, searched);
    report(`deleteImage of ${size} bytes`, deleted);
  }
} finally {
  await deleteModel(model.id);
  log('deleted the model of the operations');
}
