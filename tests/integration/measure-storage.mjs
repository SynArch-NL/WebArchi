// Storage measurements on the webarchi-smoke stack (iteration 4, workset 10; docs/testing.md).
// Not part of the smoke suite: the scenario `fill` fills the dataset up to HealthyData's triple
// limit. Each scenario starts from a clean smoke stack, which is rebuilt afterwards:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:storage fill'
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:storage large'
//
// - `fill`: at the installed profile and at about 50,000, 150,000, and 250,000 triples in the
//   dataset, it measures the import of Archisurance, one small change of that model through
//   `POST /triples/transaction` (a dry run and a commit), its export, the list of models, and the
//   audit of the dataset. Generated models of about 20,000 triples fill the dataset between the
//   levels; every import is measured. At the limit it records how the next import is refused.
//   When an import is refused earlier, for example by the validation time limit, the scenario
//   records the refusal and stops.
// - `large`: one large generated model, from about 197,000 triples (the most that fits next to
//   the profile) down to about 69,000, until one imports: its import, export, a small change, the
//   list, and the audit; and the refusal of the large model of iteration 3 (about 593,000
//   triples). A refused import writes nothing, so each attempt starts from the same dataset.
//
// The results are written to test-results/measurements/storage-<scenario>.json.

import '../../scripts/lib/require-stack-lock.mjs';

import { readFileSync } from 'node:fs';

import { writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { DEFAULT_SEMANTIC_BASE_IRI } from '../../packages/core/src/index.ts';
import { LARGE_MODEL_SIZE, buildLargeModel } from '../../packages/core/testing/index.ts';
import { modelIri } from '../../packages/model-rdf/src/index.ts';
import {
  DEMO_MODEL_ID,
  HealthyDataClient,
  expectedTriples,
  isCurrent,
  readInstallationState,
} from '../../packages/semantic-install/src/index.ts';
import { healthyDataAccess, trustStackRoot } from '../../scripts/lib/healthydata-access.mjs';
import {
  admin,
  importPath,
  largeModel,
  log,
  runningTrilibre,
  trilibre,
  writeResults,
} from './measuring.mjs';
import { MODEL_FILES } from './smoke/models.mjs';

/**
 * HealthyData of the smoke stack with the stack's root and the test scripts' client certificate,
 * their only credential since W5d (ADR-0015), taken again from the sidecar when due.
 */
const HEALTHYDATA = healthyDataAccess('test');
trustStackRoot(HEALTHYDATA);
const SCRIPTS_CERTIFICATE = HEALTHYDATA.openCertificate();
if (SCRIPTS_CERTIFICATE === undefined) {
  throw new Error(
    `The test scripts have no client certificate for the smoke stack${HEALTHYDATA.problem === undefined ? '' : `: ${HEALTHYDATA.problem}`}`,
  );
}
/** Trilibre as the test scripts. */
const scripts = trilibre(HEALTHYDATA.url, SCRIPTS_CERTIFICATE);
/** The installer's own client of Trilibre, with the same certificate. */
const installer = new HealthyDataClient(HEALTHYDATA.url, {
  clientCertificate: SCRIPTS_CERTIFICATE,
});
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

/**
 * Generated models with the proportions of the large model of iteration 3. A fill model has about
 * 20,000 triples, Archisurance about 7,000; together they reach each level within a few thousand
 * triples. (Before HealthyData `main` `45f1402`, a batch above 21,845 triples failed.)
 */
const FILL_SIZE = {
  elements: 320,
  relationships: 640,
  views: 13,
  objectsPerView: 40,
  foldersPerLayer: 5,
};
const LARGE_FRACTIONS = [1, 0.7, 0.5, 0.35];
const FILL_LEVELS = [50_000, 150_000];

const ARCHISURANCE = readFileSync(MODEL_FILES.archisurance.path);

/**
 * Imports a file, whatever the app-api answers: a refusal is a result here.
 * @param {Uint8Array} file
 * @param {string} fileName
 * @returns {Promise<{ status: number, ms: number, fileBytes: number, id?: string, triples?: number,
 *   code?: string, message?: string }>}
 */
async function importModel(file, fileName) {
  const { status, json, ms } = await admin.request('POST', importPath(fileName), file);
  return {
    status,
    ms: Math.round(ms),
    fileBytes: file.length,
    ...(status === 201
      ? { id: json.id, triples: json.counts.triples }
      : { code: json?.code, message: json?.message }),
  };
}

/**
 * Renames a model: one triple deleted and one inserted, as a small edit would. The transaction is
 * authorised by the scripts' client certificate.
 * @param {string} id
 */
async function renameModel(id) {
  const subject = modelIri(DEFAULT_SEMANTIC_BASE_IRI, id);
  const query = new URLSearchParams({
    subjectType: 'uri',
    subjectValue: subject,
    limit: '100',
    includeMetadata: 'true',
  });
  const read = await scripts.read(`/triples?${query.toString()}`);
  const label = read.json.items.find(
    (/** @type {any} */ triple) => triple.predicate.rawValue === RDFS_LABEL,
  );
  if (label === undefined) {
    throw new Error(`${subject} has no label`);
  }
  const change = {
    deleteTripleIds: [label.tripleId],
    insert: [
      {
        subject: { termType: 'iri', value: subject },
        predicate: { termType: 'iri', value: RDFS_LABEL },
        object: {
          termType: 'literal',
          value: `${String(label.object.rawValue)} (renamed)`,
          datatype: 'xsd:string',
        },
      },
    ],
  };
  const path = '/triples/transaction';
  const readMs = Math.round(read.ms);
  const dryRun = await scripts.request('POST', path, { ...change, dryRun: true });
  const dryRunMs = Math.round(dryRun.ms);
  if (dryRun.status !== 200 || dryRun.json.validation?.valid !== true) {
    return { readMs, dryRunMs, dryRunStatus: dryRun.status, code: dryRun.json?.code };
  }
  const { expectedStateHash } = dryRun.json;
  const commit = await scripts.request('POST', path, { ...change, expectedStateHash });
  return {
    readMs,
    dryRunMs,
    commitMs: Math.round(commit.ms),
    commitStatus: commit.status,
    ...(commit.status === 200 ? {} : { code: commit.json?.code }),
  };
}

/** @param {string} id */
async function exportModel(id) {
  const { status, ms, bytes } = await admin.request('GET', `/api/models/${id}/export`);
  return { status, ms: Math.round(ms), bytes: bytes.length };
}

async function listModels() {
  const { status, ms, json } = await admin.request('GET', '/api/models');
  return { status, ms: Math.round(ms), models: json?.items?.length };
}

async function auditDataset() {
  const { status, ms, json } = await scripts.request('POST', '/validation/dataset');
  return { status, ms: Math.round(ms), valid: json?.valid };
}

/** Requires a clean smoke stack: HealthyData at main, the profile `demo` current, no other model. */
async function preconditions() {
  const revision = runningTrilibre();
  const state = await readInstallationState(installer, 'demo');
  if (!isCurrent(state)) {
    throw new Error('The profile demo is not current; rebuild the smoke stack');
  }
  /** @type {{ json: { items: { id: string }[] } }} */
  const { json: models } = await admin.read('/api/models');
  const others = models.items.filter((item) => item.id !== DEMO_MODEL_ID);
  if (others.length > 0) {
    throw new Error(
      `The smoke stack holds ${others.length} other models; start from pnpm stack:test:down and up in one session`,
    );
  }
  const { json: capabilities } = await scripts.read('/validation/capabilities');
  return { revision, capabilities, profileTriples: expectedTriples(state) };
}

/** @typedef {Awaited<ReturnType<typeof preconditions>>} Preconditions */
/** @typedef {Awaited<ReturnType<typeof importModel>>} Import */

/** @param {Preconditions} context */
async function fillScenario(context) {
  const limit = context.capabilities.limits.maxDataTriples;
  let datasetTriples = context.profileTriples;
  /** @type {object[]} */
  const imports = [];
  /** @type {object[]} */
  const levels = [];
  const fill = writeArchimateFile(buildLargeModel(FILL_SIZE, 1));
  let fillTriples = 20_131;
  let archisuranceTriples = 7_085;

  /**
   * @param {Uint8Array} file
   * @param {string} fileName
   * @param {string} kind
   */
  async function record(file, fileName, kind) {
    const result = await importModel(file, fileName);
    imports.push({ kind, datasetTriples, ...result });
    log(
      `import ${kind} at ${datasetTriples} triples: HTTP ${result.status} ` +
        `${result.triples ?? result.code ?? ''} in ${result.ms} ms`,
    );
    datasetTriples += result.triples ?? 0;
    return result;
  }

  /**
   * Measures one level; returns the refusal when Archisurance no longer imports.
   * @param {string} label
   * @returns {Promise<Import | undefined>}
   */
  async function measureLevel(label) {
    const before = datasetTriples;
    const imported = await record(ARCHISURANCE, 'Archisurance.archimate', 'Archisurance');
    if (imported.id === undefined) {
      return imported;
    }
    archisuranceTriples = imported.triples ?? archisuranceTriples;
    const level = {
      label,
      datasetTriples: before,
      import: imported,
      change: await renameModel(imported.id),
      export: await exportModel(imported.id),
      list: await listModels(),
      audit: await auditDataset(),
    };
    levels.push(level);
    log(`level ${label}: ${JSON.stringify(level)}`);
    return undefined;
  }

  /**
   * Imports fill models, then copies of Archisurance; returns the refusal of an import.
   * @param {number} target
   * @returns {Promise<Import | undefined>}
   */
  async function fillTo(target) {
    for (;;) {
      let result;
      if (datasetTriples + fillTriples <= target) {
        result = await record(fill, 'fill.archimate', 'fill');
        fillTriples = result.triples ?? fillTriples;
      } else if (datasetTriples + archisuranceTriples <= target) {
        result = await record(ARCHISURANCE, 'Archisurance.archimate', 'Archisurance');
      } else {
        return undefined;
      }
      if (result.status !== 201) {
        return result;
      }
    }
  }

  const finish = (/** @type {Import} */ refusal) => ({
    limit,
    levels,
    imports,
    refusal: { datasetTriples, ...refusal },
    finalDatasetTriples: datasetTriples,
  });
  let refusal = await measureLevel('installed profile');
  for (const target of [...FILL_LEVELS, limit]) {
    refusal ??= await fillTo(target - archisuranceTriples);
    refusal ??= await measureLevel(target === limit ? 'at the limit' : `about ${target}`);
    if (refusal !== undefined) {
      return finish(refusal);
    }
  }
  // The next import no longer fits.
  return finish(await record(ARCHISURANCE, 'Archisurance.archimate', 'refusal at the limit'));
}

/** @param {Preconditions} context */
async function largeScenario(context) {
  /** @type {object[]} */
  const attempts = [];
  /** @type {string | undefined} */
  let id;
  for (const fraction of LARGE_FRACTIONS) {
    const file = writeArchimateFile(largeModel(fraction));
    log(`import of the large model at ${fraction} (${file.length} bytes)`);
    const imported = await importModel(file, `large-${fraction}.archimate`);
    attempts.push({ fraction, ...imported });
    log(`HTTP ${imported.status} ${imported.triples ?? imported.code ?? ''} in ${imported.ms} ms`);
    id = imported.id;
    if (id !== undefined) {
      break;
    }
  }
  /** @type {Record<string, object>} */
  const measured = {};
  if (id !== undefined) {
    measured.export = await exportModel(id);
    log(`export ${JSON.stringify(measured.export)}`);
    measured.change = await renameModel(id);
    measured.list = await listModels();
    measured.audit = await auditDataset();
    log(`change ${JSON.stringify(measured.change)}, audit ${JSON.stringify(measured.audit)}`);
  }
  const full = writeArchimateFile(buildLargeModel(LARGE_MODEL_SIZE, 20261008));
  log(`import of the large model of iteration 3 (${full.length} bytes)`);
  const refused = await importModel(full, 'large-model.archimate');
  log(`HTTP ${refused.status} ${refused.code ?? ''} in ${refused.ms} ms`);
  return { datasetTriples: context.profileTriples, attempts, ...measured, largeModel: refused };
}

const scenario = process.argv[2] ?? 'fill';
if (scenario !== 'fill' && scenario !== 'large') {
  console.error('Usage: node tests/integration/measure-storage.mjs [fill|large]');
  process.exit(2);
}

const context = await preconditions();
log(`${context.revision}; ${context.profileTriples} triples installed`);
const results = scenario === 'fill' ? await fillScenario(context) : await largeScenario(context);

writeResults(`storage-${scenario}`, { scenario, ...context, results });
await SCRIPTS_CERTIFICATE.close();
