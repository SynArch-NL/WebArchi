// Storage measurements on the webarchi-smoke stack (iteration 4, workset 10; docs/testing.md).
// Not part of the smoke suite: the scenario `fill` fills the dataset up to HealthyData's triple
// limit. Each scenario starts from a clean smoke stack, which is rebuilt afterwards:
//
//   pnpm stack:test:down && pnpm stack:test:up && pnpm measure:storage fill
//   pnpm stack:test:down && pnpm stack:test:up && pnpm measure:storage large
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

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
/** HealthyData of the smoke stack with the test scripts' client and the stack's root (ADR-0015). */
const HEALTHYDATA = healthyDataAccess('test');
const HEALTHYDATA_URL = HEALTHYDATA.url;
trustStackRoot(HEALTHYDATA);
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
/** Above HealthyData's audit limit of 300 s: an import near the limit validates the whole dataset. */
const REQUEST_TIMEOUT_MS = 330_000;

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
/** The large model of the scenario `large` at the given fraction of about 197,000 triples. */
function largeSize(fraction) {
  return {
    elements: Math.round(3_300 * fraction),
    relationships: Math.round(6_600 * fraction),
    views: Math.round(132 * fraction),
    objectsPerView: 40,
    foldersPerLayer: 20,
  };
}
const LARGE_FRACTIONS = [1, 0.7, 0.5, 0.35];
const FILL_LEVELS = [50_000, 150_000];

const ARCHISURANCE = readFileSync(
  join(
    REPO_ROOT,
    'archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ),
);

/**
 * The fixed, non-secret mutation token of the smoke stack (AGENTS.md), read from its compose
 * definition so that it is written down in one place only. HealthyData still requires it on the
 * transaction until it removes the token; the scripts' client credential goes with it.
 */
function smokeMutationToken() {
  const compose = readFileSync(join(REPO_ROOT, 'infra/docker/docker-compose.test.yml'), 'utf8');
  const line = compose
    .split('\n')
    .map((candidate) => candidate.trim())
    .find((candidate) => candidate.startsWith('HEALTHYDATA_MUTATION_TOKEN:'));
  const token = line?.slice('HEALTHYDATA_MUTATION_TOKEN:'.length).trim();
  if (!token) {
    throw new Error('The smoke compose definition has no HEALTHYDATA_MUTATION_TOKEN');
  }
  return token;
}

async function request(method, url, { body, headers = {} } = {}) {
  const started = performance.now();
  // The scripts' credential goes to HealthyData only, never to the app-api.
  const authorization = url.startsWith(`${HEALTHYDATA_URL}/`)
    ? HEALTHYDATA.authorization()
    : undefined;
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json, application/octet-stream',
      ...(authorization === undefined ? {} : { authorization }),
      ...headers,
    },
    ...(body === undefined ? {} : { body }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const ms = Math.round(performance.now() - started);
  const json = (response.headers.get('content-type') ?? '').includes('json')
    ? JSON.parse(new TextDecoder().decode(bytes))
    : undefined;
  return { status: response.status, ms, bytes, json };
}

function fileOf(size, seed) {
  return writeArchimateFile(buildLargeModel(size, seed));
}

async function importModel(bytes, fileName) {
  const response = await request(
    'POST',
    `${APP_API_URL}/api/models/import?fileName=${encodeURIComponent(fileName)}`,
    { body: bytes, headers: { 'content-type': 'application/octet-stream' } },
  );
  return {
    status: response.status,
    ms: response.ms,
    fileBytes: bytes.length,
    ...(response.status === 201
      ? { id: response.json.id, triples: response.json.counts.triples }
      : { code: response.json?.code, message: response.json?.message }),
  };
}

/** Renames a model: one triple deleted and one inserted, as a small edit would. */
async function renameModel(id, token) {
  const subject = modelIri(DEFAULT_SEMANTIC_BASE_IRI, id);
  const query = new URLSearchParams({
    subjectType: 'uri',
    subjectValue: subject,
    limit: '100',
    includeMetadata: 'true',
  });
  const read = await request('GET', `${HEALTHYDATA_URL}/triples?${query.toString()}`);
  const label = read.json.items.find((triple) => triple.predicate.rawValue === RDFS_LABEL);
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
  const headers = { 'content-type': 'application/json', 'x-triple-mutation-token': token };
  const url = `${HEALTHYDATA_URL}/triples/transaction`;
  const dryRun = await request('POST', url, {
    body: JSON.stringify({ ...change, dryRun: true }),
    headers,
  });
  if (dryRun.status !== 200 || dryRun.json.validation?.valid !== true) {
    return {
      readMs: read.ms,
      dryRunMs: dryRun.ms,
      dryRunStatus: dryRun.status,
      code: dryRun.json?.code,
    };
  }
  const commit = await request('POST', url, {
    body: JSON.stringify({ ...change, expectedStateHash: dryRun.json.expectedStateHash }),
    headers,
  });
  return {
    readMs: read.ms,
    dryRunMs: dryRun.ms,
    commitMs: commit.ms,
    commitStatus: commit.status,
    ...(commit.status === 200 ? {} : { code: commit.json?.code }),
  };
}

async function exportModel(id) {
  const response = await request('GET', `${APP_API_URL}/api/models/${id}/export`);
  return { status: response.status, ms: response.ms, bytes: response.bytes.length };
}

async function listModels() {
  const response = await request('GET', `${APP_API_URL}/api/models`);
  return { status: response.status, ms: response.ms, models: response.json?.items?.length };
}

async function auditDataset() {
  const response = await request('POST', `${HEALTHYDATA_URL}/validation/dataset`);
  return { status: response.status, ms: response.ms, valid: response.json?.valid };
}

/** Requires a clean smoke stack: HealthyData at main, the profile `demo` current, no other model. */
async function preconditions() {
  const revision = checkStack('test');
  if (!revision.ok) {
    throw new Error(revision.message);
  }
  const state = await readInstallationState(
    new HealthyDataClient(HEALTHYDATA_URL, { credential: HEALTHYDATA.credential }),
    'demo',
  );
  if (!isCurrent(state)) {
    throw new Error('The profile demo is not current; rebuild the smoke stack');
  }
  const list = await request('GET', `${APP_API_URL}/api/models`);
  const others = list.json.items.filter((item) => item.id !== DEMO_MODEL_ID);
  if (others.length > 0) {
    throw new Error(
      `The smoke stack holds ${others.length} other models; start from pnpm stack:test:down and up`,
    );
  }
  const capabilities = (await request('GET', `${HEALTHYDATA_URL}/validation/capabilities`)).json;
  return { revision: revision.message, capabilities, profileTriples: expectedTriples(state) };
}

function log(message) {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
}

async function fillScenario(context, token) {
  const limit = context.capabilities.limits.maxDataTriples;
  let datasetTriples = context.profileTriples;
  const imports = [];
  const levels = [];
  const fill = fileOf(FILL_SIZE, 1);
  let fillTriples;
  let archisuranceTriples = 7_085;

  async function record(bytes, fileName, kind) {
    const result = await importModel(bytes, fileName);
    imports.push({ kind, datasetTriples, ...result });
    log(
      `import ${kind} at ${datasetTriples} triples: HTTP ${result.status} ` +
        `${result.triples ?? result.code ?? ''} in ${result.ms} ms`,
    );
    if (result.status === 201) {
      datasetTriples += result.triples;
    }
    return result;
  }

  /** Measures one level; returns the refusal when Archisurance no longer imports. */
  async function measureLevel(label) {
    const before = datasetTriples;
    const imported = await record(ARCHISURANCE, 'Archisurance.archimate', 'Archisurance');
    if (imported.status !== 201) {
      return imported;
    }
    archisuranceTriples = imported.triples;
    const level = {
      label,
      datasetTriples: before,
      import: imported,
      change: await renameModel(imported.id, token),
      export: await exportModel(imported.id),
      list: await listModels(),
      audit: await auditDataset(),
    };
    levels.push(level);
    log(`level ${label}: ${JSON.stringify(level)}`);
    return undefined;
  }

  /** Imports fill models, then copies of Archisurance; returns the refusal of an import. */
  async function fillTo(target) {
    for (;;) {
      let result;
      if (datasetTriples + (fillTriples ?? 20_131) <= target) {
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

  const finish = (refusal) => ({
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

async function largeScenario(context, token) {
  const attempts = [];
  let imported;
  for (const fraction of LARGE_FRACTIONS) {
    const file = fileOf(largeSize(fraction), 2);
    log(`import of the large model at ${fraction} (${file.length} bytes)`);
    imported = await importModel(file, `large-${fraction}.archimate`);
    attempts.push({ fraction, ...imported });
    log(`HTTP ${imported.status} ${imported.triples ?? imported.code ?? ''} in ${imported.ms} ms`);
    if (imported.status === 201) {
      break;
    }
  }
  const result = { datasetTriples: context.profileTriples, attempts };
  if (imported?.status === 201) {
    result.export = await exportModel(imported.id);
    log(`export ${JSON.stringify(result.export)}`);
    result.change = await renameModel(imported.id, token);
    result.list = await listModels();
    result.audit = await auditDataset();
    log(`change ${JSON.stringify(result.change)}, audit ${JSON.stringify(result.audit)}`);
  }
  const full = fileOf(LARGE_MODEL_SIZE, 20261008);
  log(`import of the large model of iteration 3 (${full.length} bytes)`);
  result.largeModel = await importModel(full, 'large-model.archimate');
  log(
    `HTTP ${result.largeModel.status} ${result.largeModel.code ?? ''} in ${result.largeModel.ms} ms`,
  );
  return result;
}

const scenario = process.argv[2] ?? 'fill';
if (scenario !== 'fill' && scenario !== 'large') {
  console.error('Usage: node tests/integration/measure-storage.mjs [fill|large]');
  process.exit(2);
}

const context = await preconditions();
log(`${context.revision}; ${context.profileTriples} triples installed`);
const token = smokeMutationToken();
const results =
  scenario === 'fill' ? await fillScenario(context, token) : await largeScenario(context, token);

const outputDir = join(REPO_ROOT, 'test-results', 'measurements');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, `storage-${scenario}.json`);
writeFileSync(
  output,
  `${JSON.stringify({ scenario, finishedAt: new Date().toISOString(), ...context, results }, null, 2)}\n`,
);
log(`results written to ${output}`);
