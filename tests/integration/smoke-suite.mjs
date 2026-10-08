// Smoke suite against the webarchi-smoke stack (docs/testing.md).
// Checks, read-only, that HealthyData runs the current origin/main, that the stack installed the
// semantic assets and the dataset conforms to their shapes, and that the chain
// web -> app-api -> HealthyData works.
//
//   pnpm stack:test:up && pnpm smoke:integration && pnpm stack:test:down

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitForMetamodel } from '../../scripts/lib/app-api-readiness.mjs';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';

const WEB_URL = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'http://localhost:5274';
const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
const HEALTHYDATA_URL = process.env.WEBARCHI_SMOKE_HEALTHYDATA_URL ?? 'http://localhost:3011';
/** Hard limit per read request (docs/development-agreements.md §9). */
const READ_BUDGET_MS = 10_000;

const results = [];

async function step(name, run) {
  const started = performance.now();
  try {
    const detail = await run();
    results.push({ name, ok: true, durationMs: Math.round(performance.now() - started), detail });
    console.log(`PASS ${name}${detail ? ` - ${detail}` : ''}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      ok: false,
      durationMs: Math.round(performance.now() - started),
      error: message,
    });
    console.error(`FAIL ${name} - ${message}`);
  }
}

async function get(url, { accept = 'application/json' } = {}) {
  const started = performance.now();
  const response = await fetch(url, {
    headers: { accept },
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  const body = await response.text();
  const durationMs = performance.now() - started;
  if (!response.ok) {
    throw new Error(`GET ${url} answered HTTP ${response.status}`);
  }
  if (durationMs > READ_BUDGET_MS) {
    throw new Error(`GET ${url} took ${Math.round(durationMs)} ms (budget ${READ_BUDGET_MS} ms)`);
  }
  return { response, body };
}

async function getJson(url) {
  const { response, body } = await get(url);
  return { response, json: JSON.parse(body) };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

await step('HealthyData runs origin/main', () => {
  const check = checkStack('test');
  assert(check.ok, check.message);
  return check.message;
});

await step('HealthyData is healthy', async () => {
  await get(`${HEALTHYDATA_URL}/health`);
});

await step('HealthyData offers SHACL Core 1.0 validation', async () => {
  const { json } = await getJson(`${HEALTHYDATA_URL}/validation/capabilities`);
  assert(json.profile === 'SHACL Core 1.0', `unexpected profile ${JSON.stringify(json.profile)}`);
  return `${json.engine} ${json.engineVersion}, max ${json.limits?.maxDataTriples} triples`;
});

const AM = 'https://synarch.nl/ns/archimate#';
const MDL = 'https://synarch.nl/ns/modelling#';
const SHAPES = 'https://synarch.nl/ns/shapes#';

await step('the semantic assets are installed', async () => {
  const response = await fetch(`${HEALTHYDATA_URL}/triples/subjects/search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      patterns: [
        {
          predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
          objects: [{ termType: 'iri', value: `${AM}Viewpoint` }],
        },
      ],
      limit: 100,
    }),
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.ok, `subject search answered HTTP ${response.status}`);
  const viewpoints = (await response.json()).items.length;
  assert(viewpoints === 25, `expected 25 viewpoints, found ${viewpoints}`);

  const rule = `${AM}RelationshipRule-BusinessActor-BusinessRole`;
  const { json } = await getJson(
    `${HEALTHYDATA_URL}/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: rule, limit: '100' })}`,
  );
  const keys = json.items.find((triple) => triple.predicate.rawValue === `${AM}relationshipKeys`);
  assert(keys?.object.rawValue === 'fiotv', `unexpected relationship keys for ${rule}`);

  // The mdl: vocabulary and the shapes of the tool structure (ADR-0007).
  const objectOf = async (subject, predicate) => {
    const { json: triples } = await getJson(
      `${HEALTHYDATA_URL}/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: subject, limit: '100' })}`,
    );
    return triples.items.find((triple) => triple.predicate.rawValue === predicate)?.object.rawValue;
  };
  const folderType = await objectOf(
    `${MDL}FolderType-business`,
    'http://www.w3.org/2004/02/skos/core#notation',
  );
  assert(folderType === 'business', `unexpected notation ${folderType} of mdl:FolderType-business`);
  const positionPath = await objectOf(
    `${SHAPES}ListMember-position`,
    'http://www.w3.org/ns/shacl#path',
  );
  assert(
    positionPath === `${MDL}position`,
    `unexpected path ${positionPath} of the position shape`,
  );
  return `${viewpoints} viewpoints, BusinessActor -> BusinessRole "${keys.object.rawValue}", mdl: vocabulary and model shapes`;
});

await step('the dataset conforms to the shapes', async () => {
  const response = await fetch(`${HEALTHYDATA_URL}/validation/dataset`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.ok, `dataset validation answered HTTP ${response.status}`);
  const report = await response.json();
  assert(
    report.valid === true,
    `dataset does not conform: ${JSON.stringify(report.errors?.slice(0, 3))}`,
  );
});

await step('app-api has loaded the installed metamodel', async () => {
  const readiness = await waitForMetamodel(APP_API_URL, { timeoutMs: 120_000 });
  assert(
    readiness.ok,
    `metamodel status ${readiness.status}${readiness.detail ? ` (${readiness.detail})` : ''}`,
  );
  return `after ${Math.round(readiness.waitedMs / 1000)} s`;
});

await step('app-api reports HealthyData as up', async () => {
  const { response, json } = await getJson(`${APP_API_URL}/api/health`);
  assert(json.status === 'ok', `app-api status is ${json.status}`);
  assert(json.dependencies?.healthyData?.status === 'up', 'HealthyData is not up for the app-api');
  const timing = response.headers.get('server-timing') ?? '';
  assert(timing.startsWith('healthydata;dur='), `missing Server-Timing header, got "${timing}"`);
  return `revision ${json.revision}, ${timing}`;
});

await step('app-api publishes its OpenAPI contract', async () => {
  const { json } = await getJson(`${APP_API_URL}/api/docs/openapi.json`);
  assert(json.openapi?.startsWith('3.'), 'not an OpenAPI 3 document');
  assert('/api/health' in (json.paths ?? {}), 'OpenAPI lacks /api/health');
});

await step('app-api serves the installed metamodel', async () => {
  const started = performance.now();
  const { json } = await getJson(`${APP_API_URL}/api/metamodel`);
  assert(
    json.conceptTypes?.length === 72,
    `expected 72 concept types, got ${json.conceptTypes?.length}`,
  );
  assert(json.viewpoints?.length === 25, `expected 25 viewpoints, got ${json.viewpoints?.length}`);
  const keys = json.relationshipRules?.BusinessActor?.BusinessRole;
  assert(keys === 'fiotv', `unexpected rule BusinessActor -> BusinessRole: ${keys}`);
  return `${json.conceptTypes.length} concept types in ${Math.round(performance.now() - started)} ms`;
});

await step('web serves the application shell', async () => {
  const { body } = await get(`${WEB_URL}/`, { accept: 'text/html' });
  assert(body.includes('<div id="root">'), 'index.html lacks the #root element');
});

await step('web proxies /api to the app-api', async () => {
  const { json } = await getJson(`${WEB_URL}/api/health`);
  assert(json.service === 'webarchi-app-api', 'proxied response is not from the app-api');
});

const outputDir = join(REPO_ROOT, 'test-results', 'smoke');
mkdirSync(outputDir, { recursive: true });
writeFileSync(
  join(outputDir, 'stack-smoke.json'),
  `${JSON.stringify({ finishedAt: new Date().toISOString(), results }, null, 2)}\n`,
);

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} smoke steps passed`);
process.exitCode = failed.length > 0 ? 1 : 0;
