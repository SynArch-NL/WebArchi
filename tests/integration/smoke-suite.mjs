// Smoke suite against the webarchi-smoke stack (docs/testing.md).
// Checks that HealthyData runs the current origin/main, that the stack installed the profile
// `demo` (the semantic assets and the demo model) and the dataset conforms to the shapes, and that
// the chain web -> app-api -> HealthyData works. It imports Archisurance and the kitchen sink,
// exports them, and compares them with their files; the smoke stack keeps those models.
//
// This file is the order of the run, its floor, and its verdict. The steps move into modules under
// smoke/, which take a context with a client per caller (docs/testing.md, "How the suite is built";
// #322); still here are those of Trilibre, of the app-api's basics, of the imports, exports, and
// generated views, of the clean-up and the audit, and three that ask the web from inside its container.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'

import '../../scripts/lib/require-stack-lock.mjs';

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  MAX_OBJECT_DEPTH,
  loadArchimateFile,
  serializeArchimateXml,
  writeArchimateFile,
} from '../../packages/archimate-io/src/index.ts';
import { ClientCertificate } from '../../packages/healthydata-client/src/index.ts';
import {
  ARCHI_MODEL_VERSION,
  MAX_IMAGE_BYTES,
  addDefaultFolders,
  compareModels,
  createObject,
} from '../../packages/core/src/index.ts';
import {
  declaringEntries,
  deflatedArchive,
  sharedStreamArchive,
} from '../../packages/archimate-io/testing/index.ts';
import { nestedFoldersModel, nestedFoldersXml } from '../../packages/core/testing/index.ts';
import {
  REFERENCE_FILES,
  loadReferenceModel,
} from '../../packages/model-rdf/test/reference-models.ts';
import {
  DEMO_MODEL_FILE_NAME,
  DEMO_MODEL_ID,
  HealthyDataClient,
  describeState,
  isCurrent,
  readInstallationState,
} from '../../packages/semantic-install/src/index.ts';
import { waitForMetamodel } from '../../scripts/lib/app-api-readiness.mjs';
import {
  checkAppApiScopes,
  checkApplies,
  checkCertificateRequired,
  checkServerCertificate,
  containerCaller,
  expectedEnforcement,
  healthyDataAccess,
  healthyDataEnforcement,
  hostCaller,
  trustStackRoot,
} from '../../scripts/lib/healthydata-access.mjs';
import {
  CLIENT_CERTIFICATE_MODE,
  checkAuditCredentials,
  checkCaPolicyRefusals,
  checkClientCertificates,
  makeForeignCertificate,
  parseAuditLines,
  readHealthyDataLog,
} from '../../scripts/lib/healthydata-certificates.mjs';
import {
  BOOTSTRAP_ROLE,
  DATABASE_ROLE,
  HBA_RULES_QUERY,
  OWNER_ROLE,
  ROLE_PROBES,
  checkDatabaseConnections,
  checkDatabaseRoles,
  checkDatabaseTls,
  checkHbaRules,
  checkRolePrivileges,
  checkSchemaRun,
  queryPostgres,
  readDatabaseConnections,
  readDatabaseRoles,
  readSchemaRun,
  refusedTcpLogin,
  tryAsRole,
} from '../../scripts/lib/healthydata-database.mjs';
import { operationsSmoke } from './operations-smoke.mjs';
import { readSmoke } from './read-smoke.mjs';
import {
  editorAccessStep,
  importedModelAccessStep,
  modelAccessStep,
  readerAccessStep,
  takeoverStep,
} from './smoke/access.mjs';
import { accessMatrixSteps } from './smoke/access-matrix.mjs';
import { JSON_HEADERS } from './smoke/clients.mjs';
import { createContext } from './smoke/context.mjs';
import {
  matrixModelEndStep,
  matrixModelRoleSteps,
  matrixModelStep,
} from './smoke/matrix-model.mjs';
import { modelEventSteps } from './smoke/model-events.mjs';
import { MODEL_FILES, newModelStep } from './smoke/models.mjs';
import { roleSteps } from './smoke/roles.mjs';
import { sessionSteps } from './smoke/sessions.mjs';
import { signInLimitSteps } from './smoke/sign-in-limits.mjs';
import { singleSignOnSteps } from './smoke/single-sign-on.mjs';
import { templateStep } from './smoke/templates.mjs';
import { concurrentCreateStep, ownAccountStep, userSteps } from './smoke/users.mjs';
import { webModelSteps, webSteps } from './smoke/web.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';
import {
  assert,
  createRunner,
  skip,
  verdict,
  withCleanUp,
  withinBudget,
} from '../../scripts/lib/smoke-runner.mjs';
import { REPO_ROOT, checkStack, serviceContainer } from '../../scripts/lib/healthydata.mjs';
import {
  OPENAPI_SNAPSHOT_PATH,
  compareSnapshots,
  renderSnapshot,
} from '../../scripts/lib/healthydata-openapi.mjs';

/** When the suite started: HealthyData's audit step counts the app-api's writes from here. */
const SUITE_STARTED = Date.now();
const WEB_URL = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274';
const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
/** The `fetch` of the process, which the clients of the context send through. */
const PLAIN_FETCH = globalThis.fetch;
/**
 * Every route of the app-api but the public ones needs a session (ADR-0016). A step in a module under
 * smoke/ calls through the client of its caller. For the steps that are still in this file, and for
 * the read and the operations smoke, the global `fetch` is patched until they move (#322): their
 * calls to the app-api, through the web's /api included, carry the smoke stack's admin token, taken
 * at the first call.
 */
const APP_API_SESSION = installSession({ appApiUrl: APP_API_URL, webUrl: WEB_URL });
/**
 * HealthyData of the smoke stack, its root, and the test scripts' client `webarchi-smoke`
 * (scripts/lib/healthydata-access.mjs, ADR-0015). The root is trusted by every `fetch` of the
 * suite; `/health` and `/docs/openapi.json` are public and go without a certificate.
 */
const HEALTHYDATA = healthyDataAccess('test');
const HEALTHYDATA_URL = HEALTHYDATA.url;
const STACK_ROOT_TRUSTED = trustStackRoot(HEALTHYDATA);
if (HEALTHYDATA.problem !== undefined) {
  console.warn(`warning: ${HEALTHYDATA.problem}`);
}
/**
 * The test scripts' client certificate (plan W5), their only credential since W5d: the copy of
 * `smoke-cert`'s, taken again from the sidecar whenever it is due, also while the suite runs
 * (`ScriptsCertificate`); presented on every call of the suite to HealthyData but the public ones
 * and the checks that need a call without it. None when the stack has not exported it.
 */
const SCRIPTS_CERTIFICATE = HEALTHYDATA.openCertificate();
/** Hard limit per read request (docs/development-agreements.md §9). */
const READ_BUDGET_MS = 10_000;
/** Time allowed for the import of one model, which includes the SHACL validation of the dataset. */
const IMPORT_BUDGET_MS = 30_000;

/**
 * The floor of passed steps (scripts/lib/smoke-runner.mjs): the number of steps of a run. A run on
 * the smoke stack skips no step and passes every one, so a run below it left steps out.
 * scripts/lib/smoke-runner.test.mjs counts the steps in the source, so a step that comes or goes
 * changes this number too.
 */
const MINIMUM_PASSED_STEPS = 174;
const { results, step } = createRunner();

/** What the modules of the suite under smoke/ work with (#322). */
const context = createContext({
  step,
  fetch: PLAIN_FETCH,
  appApiUrl: APP_API_URL,
  webUrl: WEB_URL,
  readBudgetMs: READ_BUDGET_MS,
  writeBudgetMs: IMPORT_BUDGET_MS,
  caFile: HEALTHYDATA.caFile,
  adminSession: APP_API_SESSION,
  clientCertificatesApply,
});
/** The tokens by role, for the read and the operations smoke. */
const { tokens: ROLES } = context.roles;

async function getJson(url, { dispatcher } = {}) {
  const { response, body } = await withinBudget(`GET ${url}`, READ_BUDGET_MS, async (signal) => {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      ...(dispatcher === undefined ? {} : { dispatcher }),
      signal,
    });
    return { response, body: await response.text() };
  });
  if (!response.ok) {
    throw new Error(`GET ${url} answered HTTP ${response.status}`);
  }
  return { response, json: JSON.parse(body) };
}

/** The dispatcher that presents the test scripts' client certificate, when they have one. */
function scriptsDispatcher() {
  return SCRIPTS_CERTIFICATE?.dispatcher();
}

/** A read of HealthyData with the test scripts' client certificate. */
function getHealthyData(path) {
  return getJson(`${HEALTHYDATA_URL}${path}`, { dispatcher: scriptsDispatcher() });
}

await step('Trilibre runs origin/main', () => {
  const check = checkStack('test');
  assert(check.ok, check.message);
  return check.message;
});

/** What HealthyData reports that it enforces (its phase 1); nothing before it. */
let enforcement = {};
/**
 * What it must enforce, by what WebArchi relies on: credentials once the contract snapshot has the
 * bearer scheme, TLS once the URL is https (W4). Then a missing mode fails instead of skipping.
 */
const EXPECTED = expectedEnforcement({
  snapshot: JSON.parse(readFileSync(join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH), 'utf8')),
  url: HEALTHYDATA_URL,
});

await step('Trilibre is healthy', async () => {
  enforcement = await healthyDataEnforcement(HEALTHYDATA_URL, { fetch });
  return (
    `authentication ${enforcement.authentication ?? 'not reported'}, ` +
    `TLS ${enforcement.tls ?? 'not reported'}` +
    (STACK_ROOT_TRUSTED ? '' : '; the stack root is not exported, so not trusted')
  );
});

await step("Trilibre's certificate is the sidecar's, from the stack's CA", async () => {
  const applies = checkApplies({
    reported: enforcement.tls,
    enforcedValue: 'required',
    expected: EXPECTED.tls,
    what: 'TLS',
  });
  if (applies !== true) {
    return skip(applies);
  }
  const certificate = await checkServerCertificate(HEALTHYDATA);
  return `${certificate.subject} from ${certificate.issuer}, ${certificate.hoursLeft} hours left`;
});

/**
 * Whether HealthyData must require client certificates in this stack: yes since W5d, which sets
 * TLS_CLIENT_CERT=required in both stacks and needs HealthyData's phase 1b.2 (its `main` since
 * 2026-10-24), which reports it in `/health`. Anything else fails the steps below.
 */
const CLIENT_CERTIFICATES_EXPECTED = true;

// HealthyData's phase 1b.2 (W5): every caller presents its sidecar's certificate, and nothing else
// authenticates.
function clientCertificatesApply() {
  return checkApplies({
    reported: enforcement.clientCertificates,
    enforcedValue: CLIENT_CERTIFICATE_MODE,
    expected: CLIENT_CERTIFICATES_EXPECTED,
    what: 'client certificates',
  });
}

function requireScriptsCertificate() {
  assert(
    SCRIPTS_CERTIFICATE !== undefined,
    'the test scripts have no client certificate; pnpm stack:test:up exports it to ' +
      `.cache/pki/smoke/webarchi-smoke.crt and .key${HEALTHYDATA.problem === undefined ? '' : ` (${HEALTHYDATA.problem})`}`,
  );
}

/** The fingerprints of the suite's own certificates of another CA, refused on purpose. */
const DELIBERATE_REFUSALS = [];

await step("Trilibre takes nothing but a client certificate of the stack's CA", async () => {
  const authenticates = checkApplies({
    reported: enforcement.authentication,
    enforcedValue: 'enforced',
    expected: EXPECTED.credentials,
    what: 'client authentication',
  });
  if (authenticates !== true) {
    return skip(authenticates);
  }
  const applies = clientCertificatesApply();
  if (applies !== true) {
    return skip(applies);
  }
  requireScriptsCertificate();
  const foreign = makeForeignCertificate();
  const foreignCertificate = new ClientCertificate(foreign);
  try {
    DELIBERATE_REFUSALS.push(foreign.fingerprint);
    return await checkCertificateRequired({
      url: HEALTHYDATA_URL,
      dispatcher: scriptsDispatcher(),
      foreign: foreignCertificate.dispatcher(),
      fetch,
    });
  } finally {
    await foreignCertificate.close();
    foreign.remove();
  }
});

await step("the app-api's client can change no shapes and audit nothing", async () => {
  const applies = clientCertificatesApply();
  if (applies !== true) {
    return skip(applies);
  }
  requireScriptsCertificate();
  // The app-api's certificate does not leave its host group: the calls are made from inside the
  // app-api's container, with its own configuration (containerCaller).
  return checkAppApiScopes({
    appApi: containerCaller('test', 'app-api'),
    scripts: hostCaller(HEALTHYDATA_URL, { dispatcher: scriptsDispatcher(), fetch }),
  });
});

await step('Trilibre authenticates the test scripts by their client certificate', async () => {
  const applies = clientCertificatesApply();
  if (applies !== true) {
    return skip(applies);
  }
  requireScriptsCertificate();
  return checkClientCertificates({
    url: HEALTHYDATA_URL,
    certificate: SCRIPTS_CERTIFICATE,
    fetch,
  });
});

// WebArchi's own CA, whatever HealthyData does: its policy lists exactly the stack's names.
await step("the stack's CA issues no name outside its certificate policy", () =>
  checkCaPolicyRefusals('test'),
);

/**
 * Whether HealthyData must present its client certificate to PostgreSQL in this stack: yes since
 * W5 switched pg_hba.conf to the certificate, which needs HealthyData's phase 1b.1; HealthyData has
 * no database password any more.
 */
const DATABASE_CERTIFICATE_EXPECTED = true;

// HealthyData's phase 1b.1 (W5): it verifies PostgreSQL's certificate and presents its own.
await step('Trilibre verifies PostgreSQL and presents its client certificate', () => {
  const applies = checkApplies({
    reported: enforcement.database === undefined ? undefined : 'reported',
    enforcedValue: 'reported',
    expected: DATABASE_CERTIFICATE_EXPECTED,
    what: 'database TLS',
  });
  if (applies !== true) {
    return skip(applies);
  }
  return checkDatabaseTls({ ssl: enforcement.database });
});

await step("PostgreSQL sees Trilibre's connections over TLS only", async () => {
  // A read that needs the database, so that HealthyData's pool holds a connection (it closes idle
  // ones after DB_IDLE_TIMEOUT_MS, 10 minutes in the stacks).
  await getHealthyData('/triples?limit=1');
  return checkDatabaseConnections({
    connections: readDatabaseConnections('test'),
    clientCertificate: DATABASE_CERTIFICATE_EXPECTED || enforcement.database !== undefined,
    role: DATABASE_ROLE,
  });
});

await step('PostgreSQL takes TCP only over TLS with the client certificate', () => {
  const rules = checkHbaRules({ rules: JSON.parse(queryPostgres('test', HBA_RULES_QUERY)) });
  const plain = refusedTcpLogin('test', { role: DATABASE_ROLE, missing: 'tls' });
  const passwordOnly = refusedTcpLogin('test', { role: DATABASE_ROLE, missing: 'certificate' });
  const ownerPlain = refusedTcpLogin('test', { role: OWNER_ROLE, missing: 'tls' });
  const owner = refusedTcpLogin('test', { role: OWNER_ROLE, missing: 'certificate' });
  return (
    `${rules}; without TLS: ${plain}; TLS with the password only: ${passwordOnly}; ` +
    `as ${OWNER_ROLE} without TLS: ${ownerPlain}; with TLS and the password only: ${owner}`
  );
});

// HealthyData's phase 2 (W6): the roles onedb_api and onedb_owner, the bootstrap superuser only
// over the local socket.
await step('PostgreSQL takes its bootstrap superuser over the local socket only', () => {
  const refused = refusedTcpLogin('test', { role: BOOTSTRAP_ROLE, missing: 'line' });
  return `${BOOTSTRAP_ROLE} over TLS with its password: ${refused}`;
});

await step("Trilibre's database roles are onedb_api and onedb_owner, without a password", () =>
  checkDatabaseRoles(readDatabaseRoles('test')),
);

await step("Trilibre's role reads and writes rows, and changes no table", () => {
  const outcomes = (statements) =>
    Object.fromEntries(
      statements.map((statement) => [statement, tryAsRole('test', DATABASE_ROLE, statement)]),
    );
  return checkRolePrivileges({
    role: DATABASE_ROLE,
    refused: outcomes(ROLE_PROBES.refused),
    allowed: outcomes(ROLE_PROBES.allowed),
  });
});

await step('the schema service applied the schema as onedb_owner with its certificate', () =>
  checkSchemaRun(readSchemaRun('test')),
);

await step('Trilibre offers SHACL Core 1.0 validation', async () => {
  const { json } = await getHealthyData('/validation/capabilities');
  assert(json.profile === 'SHACL Core 1.0', `unexpected profile ${JSON.stringify(json.profile)}`);
  return `${json.engine} ${json.engineVersion}, max ${json.limits?.maxDataTriples} triples`;
});

// The generated HealthyData client is only as good as its snapshot of the contract
// (scripts/healthydata-contract.mjs); the daily CI run reports a change of HealthyData `main`.
await step("Trilibre's contract equals the snapshot of the generated client", async () => {
  const { json } = await getJson(`${HEALTHYDATA_URL}/docs/openapi.json`);
  const path = join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH);
  const difference = compareSnapshots(readFileSync(path, 'utf8'), await renderSnapshot(json, path));
  const changes = [
    ...difference.added.map((name) => `added ${name}`),
    ...difference.removed.map((name) => `removed ${name}`),
    ...difference.changed.map((name) => `changed ${name}`),
  ];
  assert(
    difference.equal,
    `the contract differs (${changes.join(', ') || 'outside its paths and schemas'}); run ` +
      'pnpm healthydata:contract:update and pnpm generate:healthydata-client',
  );
  return `${Object.keys(json.paths ?? {}).length} paths`;
});

const AM = 'https://synarch.nl/ns/archimate#';
const MDL = 'https://synarch.nl/ns/modelling#';
const SHAPES = 'https://synarch.nl/ns/shapes#';
const ACC = 'https://synarch.nl/ns/access#';

await step('the semantic assets are installed', async () => {
  const response = await fetch(`${HEALTHYDATA_URL}/triples/subjects/search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    dispatcher: scriptsDispatcher(),
    body: JSON.stringify({
      patterns: [
        {
          predicate: { termType: 'iri', value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type' },
          objects: [{ termType: 'iri', value: `${AM}Viewpoint` }],
        },
      ],
      includeMetadata: false,
      limit: 100,
    }),
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.ok, `subject search answered HTTP ${response.status}`);
  const viewpoints = (await response.json()).items.length;
  assert(viewpoints === 25, `expected 25 viewpoints, found ${viewpoints}`);

  const rule = `${AM}RelationshipRule-BusinessActor-BusinessRole`;
  const { json } = await getHealthyData(
    `/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: rule, limit: '100' })}`,
  );
  const keys = json.items.find((triple) => triple.predicate.rawValue === `${AM}relationshipKeys`);
  assert(keys?.object.rawValue === 'fiotv', `unexpected relationship keys for ${rule}`);

  // The mdl: vocabulary and the shapes of the tool structure (ADR-0007).
  const objectOf = async (subject, predicate) => {
    const { json: triples } = await getHealthyData(
      `/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: subject, limit: '100' })}`,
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
  // The access vocabulary and its shapes (ADR-0016), written by hand next to the generated assets.
  const userLevel = await objectOf(
    `${ACC}Level-user`,
    'http://www.w3.org/2004/02/skos/core#notation',
  );
  assert(userLevel === 'user', `unexpected notation ${userLevel} of acc:Level-user`);
  const rolePath = await objectOf(`${SHAPES}Grant-role`, 'http://www.w3.org/ns/shacl#path');
  assert(rolePath === `${ACC}role`, `unexpected path ${rolePath} of the grant's role shape`);
  return `${viewpoints} viewpoints, BusinessActor -> BusinessRole "${keys.object.rawValue}", mdl: vocabulary and model shapes, acc: vocabulary and access shapes`;
});

await step('the installation profile demo is current', async () => {
  // Read-only: the installer's own comparison of the stored triples with the profile.
  const state = await readInstallationState(
    new HealthyDataClient(
      HEALTHYDATA_URL,
      SCRIPTS_CERTIFICATE === undefined ? {} : { clientCertificate: SCRIPTS_CERTIFICATE },
    ),
    'demo',
  );
  assert(isCurrent(state), describeState(state).join(' '));
  // What that verdict rests on, each by itself (#325): a verdict that said yes too easily would
  // pass the line above, as this step and the installer ask the same function.
  for (const [name, part] of [
    ['assets', state.assets],
    ['demo model', state.demoModel],
  ]) {
    assert(part !== undefined, `the profile demo has no ${name}`);
    assert(
      part.expected > 0 && part.installed === part.expected,
      `${name}: ${part.installed} of ${part.expected} triples installed`,
    );
    assert(
      part.missing.length === 0 && part.stale.length === 0,
      `${name}: ${part.missing.length} triples missing, ${part.stale.length} stale`,
    );
  }
  return `${state.assets.expected} asset triples, ${state.demoModel?.expected} demo model triples`;
});

/** Validates the whole dataset against the installed shapes (`POST /validation/dataset`). */
async function auditDataset() {
  const started = performance.now();
  const response = await fetch(`${HEALTHYDATA_URL}/validation/dataset`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    dispatcher: scriptsDispatcher(),
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.ok, `dataset validation answered HTTP ${response.status}`);
  const report = await response.json();
  assert(
    report.valid === true,
    `dataset does not conform: ${JSON.stringify(report.errors?.slice(0, 3))}`,
  );
  return `valid in ${Math.round(performance.now() - started)} ms`;
}

await step('the dataset conforms to the shapes', auditDataset);

await step('app-api has loaded the installed metamodel', async () => {
  const readiness = await waitForMetamodel(APP_API_URL, { timeoutMs: 120_000, fetch });
  assert(
    readiness.ok,
    `metamodel status ${readiness.status}${readiness.detail ? ` (${readiness.detail})` : ''}`,
  );
  return `after ${Math.round(readiness.waitedMs / 1000)} s`;
});

await step('app-api reports Trilibre as up', async () => {
  const { response, json } = await getJson(`${APP_API_URL}/api/health`);
  assert(json.status === 'ok', `app-api status is ${json.status}`);
  assert(json.dependencies?.healthyData?.status === 'up', 'Trilibre is not up for the app-api');
  const timing = response.headers.get('server-timing') ?? '';
  assert(timing.startsWith('healthydata;dur='), `missing Server-Timing header, got "${timing}"`);
  return `revision ${json.revision}, ${timing}`;
});

await step('app-api publishes its OpenAPI contract', async () => {
  const { json } = await getJson(`${APP_API_URL}/api/docs/openapi.json`);
  assert(json.openapi?.startsWith('3.') === true, 'not an OpenAPI 3 document');
  assert('/api/health' in (json.paths ?? {}), 'OpenAPI lacks /api/health');
  for (const path of [
    '/api/models',
    '/api/models/import',
    '/api/models/{modelId}',
    '/api/models/{modelId}/export',
    '/api/models/{modelId}/tree',
    '/api/models/{modelId}/tree/{folderId}',
    '/api/models/{modelId}/concepts/{conceptId}',
    '/api/models/{modelId}/concepts/{conceptId}/relations',
    '/api/models/{modelId}/concepts/{conceptId}/views',
    '/api/models/{modelId}/views/{viewId}',
    '/api/models/{modelId}/image',
    '/api/models/{modelId}/search',
    '/api/models/{modelId}/find',
    '/api/models/{modelId}/operations',
  ]) {
    assert(path in (json.paths ?? {}), `OpenAPI lacks ${path}`);
  }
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

// Models: import, list, export, and round trip (ADR-0007). The suite deletes the models it stores
// in its last steps; a clean run still starts from `pnpm stack:test:down` and `up`.

const ARCHI_TESTS = join(REPO_ROOT, 'archi-master', 'tests');
const imported = new Map();

/**
 * The import and the export of the context's models, as whoever the patched `fetch` stands for: the
 * admin, and the editor in the operations smoke.
 */
const importModel = (bytes, fileName) => context.models.importModel({ fetch }, bytes, fileName);
const exportModel = (id) => context.models.exportModel({ fetch }, id);

/**
 * The opened model with the IDs that its stored copy gave the default folders. Opening a file
 * that lacks a default folder adds it with a new ID, as Archi does, so the app-api's copy and
 * the one opened here differ only there. There is one top folder per type.
 */
function withStoredFolderIds(model, stored) {
  const storedIds = new Set(stored.folders.map((folder) => folder.id));
  const storedIdByType = new Map(stored.folders.map((folder) => [folder.type, folder.id]));
  return {
    ...model,
    folders: model.folders.map((folder) =>
      storedIds.has(folder.id) || !storedIdByType.has(folder.type)
        ? folder
        : { ...folder, id: storedIdByType.get(folder.type) },
    ),
  };
}

/**
 * What differs between an opened file and the export of its stored model: the model, as Archi
 * saves it with the current version, and the bytes of every exported image.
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

await step('app-api lists and exports the demo model', async () => {
  const { json } = await getJson(`${APP_API_URL}/api/models`);
  const demo = json.items.find((item) => item.id === DEMO_MODEL_ID);
  assert(demo !== undefined, `the demo model ${DEMO_MODEL_ID} is not listed`);
  assert(
    demo.source === DEMO_MODEL_FILE_NAME,
    `the demo model is listed with source ${demo.source}`,
  );
  assert(demo.importedAt === undefined, 'the demo model has an import time');
  const { response, bytes, durationMs } = await exportModel(DEMO_MODEL_ID);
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

for (const [key, counts] of [
  ['archisurance', { concepts: 296, views: 17, images: 0 }],
  ['kitchenSink', { images: 4 }],
]) {
  const file = MODEL_FILES[key];
  await step(`app-api imports ${file.name}`, async () => {
    const { response, json, durationMs } = await importModel(readFileSync(file.path), file.name);
    assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code ?? ''}`);
    const location = response.headers.get('location');
    assert(location === `/api/models/${json.id}`, 'no location of the model');
    const { json: summary } = await getJson(`${APP_API_URL}${location}`);
    assert(
      summary.id === json.id && summary.source === file.name,
      `the location answers ${JSON.stringify(summary)}`,
    );
    if (counts.concepts !== undefined) {
      const concepts = json.counts.elements + json.counts.relationships;
      assert(concepts === counts.concepts, `expected ${counts.concepts} concepts, got ${concepts}`);
      assert(
        json.counts.views === counts.views,
        `expected ${counts.views} views, got ${json.counts.views}`,
      );
    }
    assert(
      json.counts.images === counts.images,
      `expected ${counts.images} images, got ${json.counts.images}`,
    );
    imported.set(key, json);
    context.shared.give(key, json);
    return `${json.counts.triples} triples in ${Math.round(durationMs)} ms`;
  });
}

await step('app-api lists the imported models', async () => {
  const { json } = await getJson(`${APP_API_URL}/api/models`);
  for (const [key, model] of imported) {
    const item = json.items.find((candidate) => candidate.id === model.id);
    assert(item !== undefined, `${key} is not listed`);
    assert(item.source === MODEL_FILES[key].name, `${key} is listed with source ${item.source}`);
  }
  return `${json.items.length} models`;
});

await step('the exports equal the imported files', async () => {
  const durations = [];
  for (const [key, model] of imported) {
    const { response, bytes, durationMs } = await exportModel(model.id);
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
  }
  return durations.join(', ');
});

/** The reference models that the steps above already import, by their name in REFERENCE_FILES. */
const COVERED_REFERENCE_MODELS = new Set(['Archisurance', 'kitchen sink']);

await step(
  "the other reference models make the round trip, or Archi's checker refuses them",
  async () => {
    const roundTrips = [];
    const refusals = [];
    for (const [name, url] of REFERENCE_FILES) {
      if (COVERED_REFERENCE_MODELS.has(name)) {
        continue;
      }
      const original = loadReferenceModel(url);
      const { response, json } = await importModel(readFileSync(url), `${name}.archimate`);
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
      const { bytes } = await exportModel(json.id);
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
  const model = imported.get('kitchenSink');
  assert(model !== undefined, 'the kitchen sink was not imported');
  const first = await exportModel(model.id);
  const { response, json } = await importModel(first.bytes, MODEL_FILES.kitchenSink.name);
  assert(response.status === 201, `import of the export answered HTTP ${response.status}`);
  const second = await exportModel(json.id);
  assert(
    Buffer.compare(first.bytes, second.bytes) === 0,
    'the second export differs from the first',
  );
  return `${first.bytes.length} bytes`;
});

// The largest image that a model stores (decision K): HealthyData takes it as 16 MiB of
// hexadecimal. A file that holds one imports through the web, as a user's file does, and exports
// with the same bytes; one byte more is refused before anything is written.
await step(
  'an archive with an image of the largest size imports through the web and exports unchanged',
  async () => {
    const original = loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path));
    const [path] = [...original.images.keys()].sort();
    assert(path !== undefined, 'the kitchen sink holds no image');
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
    const response = await fetch(
      `${WEB_URL}/api/models/import?fileName=${encodeURIComponent('large-image.archimate')}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
        body: largest.file,
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      },
    );
    const json = await response.json();
    if (response.status === 201) {
      context.models.keep(json.id);
    }
    assert(
      response.status === 201,
      `the import through the web answered HTTP ${response.status} ${json.code ?? ''} ${json.message ?? ''}`,
    );
    const importMs = performance.now() - started;
    const exported = await exportModel(json.id);
    const { problems } = exportDifferences({ ...original, images: largest.images }, exported.bytes);
    assert(problems.length === 0, `the export differs: ${problems.join('; ')}`);
    const image = loadArchimateFile(exported.bytes).images.get(path);
    assert(
      image !== undefined && image.length === MAX_IMAGE_BYTES,
      `the export does not hold the largest image ${path}`,
    );
    // The gallery's list tells its size, from its stored hexadecimal.
    const { json: gallery } = await getJson(`${APP_API_URL}/api/models/${json.id}/images`);
    assert(
      gallery.items.some((item) => item.path === path && item.bytes === MAX_IMAGE_BYTES),
      `the images of the model do not list ${path} with its size`,
    );

    const tooLarge = await importModel(withImage(MAX_IMAGE_BYTES + 1).file, 'too-large.archimate');
    assert(
      tooLarge.response.status === 413 && tooLarge.json.code === 'ImageTooLarge',
      `an image of one byte more answered HTTP ${tooLarge.response.status} ${tooLarge.json.code ?? ''}`,
    );
    return `${largest.file.length} bytes imported in ${Math.round(importMs)} ms, exported in ${Math.round(exported.durationMs)} ms`;
  },
);

// The Open Group Exchange Format (iteration 17): the export of the demo model, validated by the
// app-api against the format's XSDs; its import; and a second round trip that changes nothing.

async function exportExchange(id) {
  const started = performance.now();
  return withinBudget(`the exchange export of ${id}`, READ_BUDGET_MS, async (signal) => {
    const response = await fetch(
      `${APP_API_URL}/api/models/${id}/export?format=exchange&language=en`,
      { signal },
    );
    assert(response.ok, `the exchange export of ${id} answered HTTP ${response.status}`);
    const contentType = response.headers.get('content-type') ?? '';
    assert(contentType.startsWith('application/xml'), `the export is ${contentType}`);
    return { text: await response.text(), durationMs: performance.now() - started };
  });
}

await step('app-api exports the demo model as a valid exchange file', async () => {
  const { text, durationMs } = await exportExchange(DEMO_MODEL_ID);
  assert(
    text.includes('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"'),
    'the export is no exchange file',
  );
  return `${text.length} characters in ${Math.round(durationMs)} ms`;
});

await step('an exchange file imports, and a second round trip changes nothing', async () => {
  const first = await exportExchange(DEMO_MODEL_ID);
  const imported = await importModel(new TextEncoder().encode(first.text), 'Archisurance.xml');
  assert(imported.response.status === 201, `the import answered HTTP ${imported.response.status}`);
  assert(imported.json.counts.views === 17, `${imported.json.counts.views} views imported`);
  const second = await exportExchange(imported.json.id);
  const again = await importModel(new TextEncoder().encode(second.text), 'Archisurance.xml');
  assert(again.response.status === 201, `the second import answered HTTP ${again.response.status}`);
  const third = await exportExchange(again.json.id);
  assert(third.text === second.text, 'the third export differs from the second');
  return `import ${Math.round(imported.durationMs)} ms`;
});

await step("app-api exports the demo model as Archi's three CSV files in one zip", async () => {
  const response = await fetch(
    `${APP_API_URL}/api/models/${DEMO_MODEL_ID}/export?format=csv&prefix=demo-`,
    { signal: AbortSignal.timeout(READ_BUDGET_MS) },
  );
  assert(response.ok, `the CSV export answered HTTP ${response.status}`);
  assert(
    response.headers.get('content-type') === 'application/zip',
    `the export is ${response.headers.get('content-type')}`,
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  assert(bytes[0] === 0x50 && bytes[1] === 0x4b, 'the export is no zip');
  for (const name of ['demo-elements.csv', 'demo-relations.csv', 'demo-properties.csv']) {
    assert(text.includes(name), `the zip lacks ${name}`);
  }
  return `${bytes.length} bytes`;
});

await step('app-api refuses an exchange file that fails the XSDs', async () => {
  const sample = readFileSync(
    join(ARCHI_TESTS, 'org.opengroup.archimate.xmlexchange.tests/testdata/Sample1.xml'),
    'utf8',
  ).replace('xsi:type="BusinessRole"', 'xsi:type="Nonsense"');
  const { response, json } = await importModel(new TextEncoder().encode(sample), 'Sample1.xml');
  assert(response.status === 400, `import answered HTTP ${response.status}`);
  assert(json.code === 'InvalidFile', `import answered ${json.code}`);
  assert(json.issues?.[0]?.code === 'SchemaViolation', 'no schema violation reported');
  return json.issues[0].message;
});

await step(
  'app-api refuses an exchange file with a DOCTYPE and an entity as a file, not as a failure',
  async () => {
    // The XML library cannot validate such a document and raises its base error class, which was
    // answered as HTTP 500 (issue #326).
    const sample = readFileSync(
      join(ARCHI_TESTS, 'org.opengroup.archimate.xmlexchange.tests/testdata/Sample1.xml'),
      'utf8',
    )
      .replace('<model ', '<!DOCTYPE model [<!ENTITY a "x">]>\n<model ')
      .replace('>Test</name>', '>&a;</name>');
    assert(sample.includes('&a;') && sample.includes('<!DOCTYPE'), 'the sample was not changed');
    // Named as an exchange file: by its content, a file with a DOCTYPE is taken for a model file,
    // whose reader refuses the DOCTYPE itself.
    const response = await fetch(
      `${APP_API_URL}/api/models/import?fileName=Entity.xml&format=exchange`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
        body: new TextEncoder().encode(sample),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      },
    );
    const json = await response.json();
    assert(response.status === 400, `import answered HTTP ${response.status}`);
    assert(json.code === 'InvalidFile', `import answered ${json.code}`);
    assert(
      json.issues?.[0]?.code === 'SchemaViolation',
      `import reported ${JSON.stringify(json.issues).slice(0, 300)}`,
    );
    return json.issues[0].message;
  },
);

await step(
  'app-api refuses an ID that no address can name, and carries one that needs escaping',
  async () => {
    const modelFile = (id) =>
      new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Smoke IDs" id="id-smoke-ids" version="${ARCHI_MODEL_VERSION}">
  <folder name="Business" id="id-smoke-ids-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="${id}"/>
  </folder>
</archimate:model>`);
    // Issue #326: such an object was stored, and no route could reach it.
    for (const id of ['.', '..', 'a'.repeat(201)]) {
      const { response, json } = await importModel(modelFile(id), 'Ids.archimate');
      assert(
        response.status === 400,
        `import of ${id.slice(0, 5)} answered HTTP ${response.status}`,
      );
      assert(json.code === 'ModelCheckFailed', `import answered ${json.code}`);
      assert(
        json.issues?.length === 1 && json.issues[0].code === 'InvalidIdentifier',
        `import reported ${JSON.stringify(json.issues).slice(0, 300)}`,
      );
    }
    // As long as an ID may be, of characters that an address and an IRI escape, some of them two
    // code units long: through HealthyData and back, and reached by its address.
    const start = 'a/b%2E#?é.';
    const id = `${start}${'😀'.repeat(200 - start.length)}`;
    const { response, json } = await importModel(modelFile(id), 'Ids.archimate');
    assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
    const concept = await fetch(
      `${APP_API_URL}/api/models/${json.id}/concepts/${encodeURIComponent(id)}`,
      { signal: AbortSignal.timeout(READ_BUDGET_MS) },
    );
    assert(concept.status === 200, `the concept answered HTTP ${concept.status}`);
    assert((await concept.json()).id === id, 'the concept has another ID');
    const { bytes } = await exportModel(json.id);
    assert(
      new TextDecoder().decode(bytes).includes(`id="${id}"`),
      'the export does not hold the ID',
    );
    // Half of a surrogate pair names no object: the request finds nothing, where building the
    // IRI failed before.
    const operate = async (operation) => {
      const answer = await fetch(`${APP_API_URL}/api/models/${json.id}/operations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ dryRun: true, operation }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      return { status: answer.status, code: (await answer.json()).code };
    };
    const half = await operate({
      type: 'createElement',
      folder: 'a\ud800',
      elementType: 'BusinessActor',
    });
    assert(
      half.status === 404 && half.code === 'ObjectNotFound',
      `an operation in a folder of half a character answered HTTP ${half.status} ${half.code}`,
    );
    const dot = await operate({
      type: 'createElement',
      folder: 'id-smoke-ids-business',
      elementType: 'BusinessActor',
      id: '..',
    });
    assert(
      dot.status === 400 && dot.code === 'InvalidObject',
      `creating an element with the ID .. answered HTTP ${dot.status} ${dot.code}`,
    );
    return `three IDs refused, one of 200 characters carried, ${half.code}, ${dot.code}`;
  },
);

await step(
  'app-api names an object stored with an ID that the import refuses, and gives it a new ID',
  async () => {
    // Issue #372: a model stored before the rule of issue #326 can hold such an ID. The restoring
    // form of changeId, which an inverse sends, gives the actor one through HealthyData; the
    // repair gives it a new ID, after which the export imports again, and the undo gives it back.
    const file = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Smoke repair" id="id-smoke-repair" version="${ARCHI_MODEL_VERSION}">
  <folder name="Business" id="id-smoke-repair-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="id-smoke-repair-actor"/>
    <element xsi:type="archimate:BusinessRole" name="Role" id="id-smoke-repair-role"/>
  </folder>
  <folder name="Relations" id="id-smoke-repair-relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="id-smoke-repair-assignment" source="id-smoke-repair-actor" target="id-smoke-repair-role"/>
  </folder>
  <folder name="Views" id="id-smoke-repair-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="id-smoke-repair-view">
      <child xsi:type="archimate:DiagramObject" id="id-smoke-repair-object" archimateElement="id-smoke-repair-actor">
        <bounds x="10" y="10" width="120" height="55"/>
      </child>
    </element>
  </folder>
</archimate:model>`);
    const { response, json } = await importModel(file, 'Repair.archimate');
    assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
    const model = json.id;
    const operate = async (operation) => {
      const answer = await fetch(`${APP_API_URL}/api/models/${model}/operations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ operation }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      const body = await answer.json();
      assert(
        answer.status === 200,
        `${operation.type} answered HTTP ${answer.status}: ${body.code}`,
      );
      return body;
    };
    const invalidIds = async () => {
      const { json: answer } = await getJson(`${APP_API_URL}/api/models/${model}/validation`);
      return answer.invalidIds;
    };
    const { json: actor } = await getJson(
      `${APP_API_URL}/api/models/${model}/concepts/id-smoke-repair-actor`,
    );
    await operate({
      type: 'changeId',
      target: { kind: 'concept', id: 'id-smoke-repair-actor' },
      id: 'a b',
      expected: actor.version,
      restore: true,
    });
    const named = await invalidIds();
    assert(
      named.length === 1 && named[0].id === 'a b' && named[0].problem === 'WhiteSpace',
      `the validation named ${JSON.stringify(named).slice(0, 300)}`,
    );
    const refused = await fetch(`${APP_API_URL}/api/models/${model}/export`, {
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(refused.status === 500, `the export answered HTTP ${refused.status}`);
    const repaired = await operate({
      type: 'changeId',
      target: { kind: 'concept', id: 'a b' },
      id: 'id-smoke-repaired',
      expected: named[0].version,
    });
    assert((await invalidIds()).length === 0, 'the validation still names an object');
    const { json: view } = await getJson(
      `${APP_API_URL}/api/models/${model}/views/id-smoke-repair-view`,
    );
    assert(JSON.stringify(view).includes('"id-smoke-repaired"'), 'the view shows no new ID');
    const { bytes } = await exportModel(model);
    const again = await importModel(bytes, 'Repaired.archimate');
    assert(again.response.status === 201, `the export imported with HTTP ${again.response.status}`);
    await operate(repaired.inverse);
    const back = await invalidIds();
    assert(back.length === 1 && back[0].id === 'a b', 'the undo did not give the ID back');
    // Both models are deleted by the last step, with every model that the suite imported.
    return 'named, repaired, exported and imported again, and undone';
  },
);

await step("app-api refuses a model that Archi's model checker refuses", async () => {
  const file = MODEL_FILES.edgeCases;
  const { response, json } = await importModel(readFileSync(file.path), file.name);
  assert(response.status === 400, `import answered HTTP ${response.status}`);
  assert(json.code === 'ModelCheckFailed', `import answered ${json.code}`);
  assert(json.issues?.length > 0, 'no model checker report');
  return `${json.issues.length} problems reported`;
});

await step(
  'app-api refuses a model file that nests deeper than the readers take, at once',
  async () => {
    // The file of issue #290: a hundred thousand nested folders, which kept the app-api busy for
    // most of a minute before the readers' limit (`MAX_XML_DEPTH`).
    const file = new TextEncoder().encode(nestedFoldersXml(100_000));
    const started = Date.now();
    const { response, json } = await importModel(file, 'Deep.archimate');
    const took = Date.now() - started;
    assert(response.status === 400, `import answered HTTP ${response.status}`);
    assert(json.code === 'InvalidFile', `import answered ${json.code}`);
    assert(
      json.issues?.[0]?.code === 'NestingTooDeep' && json.message === json.issues[0].message,
      `import reported ${JSON.stringify({ message: json.message, issue: json.issues?.[0] })}`,
    );
    assert(took < 5000, `the refusal took ${took} ms`);
    return `${json.message} (${took} ms)`;
  },
);

await step(
  'app-api keeps the objects of a model within the depth at which its export opens again',
  async () => {
    // Issue #360: an edit that would leave an object deeper in the model's file than
    // `MAX_OBJECT_DEPTH` is refused, so that every object takes its parts within the 256 levels of
    // a file, in both export formats. The model holds folders inside one another down to a level
    // above that, and an element, which an exchange file needs.
    const folders = MAX_OBJECT_DEPTH - 3;
    const model = nestedFoldersModel(folders);
    model.folders
      .find((folder) => folder.type === 'business')
      ?.elements.push(createObject('BusinessActor', { id: 'smoke-actor', name: 'Actor' }));
    const file = new TextEncoder().encode(serializeArchimateXml(model));
    const { response, json } = await importModel(file, 'Deep.archimate');
    assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
    const operate = async (operation) => {
      const answer = await fetch(`${APP_API_URL}/api/models/${json.id}/operations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ operation }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      return { status: answer.status, ...(await answer.json()) };
    };
    const fits = await operate({
      type: 'createFolder',
      parent: `nested-${String(folders)}`,
      id: 'smoke-deepest',
    });
    assert(fits.status === 200, `a folder at the deepest place answered HTTP ${fits.status}`);
    const deeper = await operate({ type: 'createFolder', parent: 'smoke-deepest', id: 'smoke-x' });
    assert(
      deeper.status === 400 && deeper.code === 'NestingTooDeep',
      `a folder a level deeper answered HTTP ${deeper.status} ${deeper.code}`,
    );
    const { bytes } = await exportModel(json.id);
    const again = await importModel(bytes, 'Deep again.archimate');
    assert(
      again.response.status === 201,
      `the export imported again answered HTTP ${again.response.status}: ${again.json.code}`,
    );
    const exchange = await exportExchange(json.id);
    const exchangeAgain = await importModel(new TextEncoder().encode(exchange.text), 'Deep.xml');
    assert(
      exchangeAgain.response.status === 201,
      `the exchange export imported again answered HTTP ${exchangeAgain.response.status}: ` +
        `${exchangeAgain.json.code}`,
    );
    return deeper.message;
  },
);

await step(
  'app-api refuses an archive that declares more than the import takes when unpacked, at once',
  async () => {
    // Archi's zipped test model, some kilobytes, whose model.xml declares 3 GiB in the archive's
    // directory (issue #294): the app-api goes by the declaration, and refuses the archive before
    // it unpacks or reads the entry. Its limit is the one on the file itself, 32 MiB by default.
    const file = new Uint8Array(
      readFileSync(
        join(ARCHI_TESTS, 'com.archimatetool.editor.tests/testdata/models/model_zipped.archimate'),
      ),
    );
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const entry = new TextEncoder().encode('model.xml');
    let declared = false;
    for (let at = 0; at + 46 + entry.length <= file.length; at++) {
      // A header of the central directory (PK 1 2) for the entry of this name.
      if (
        view.getUint32(at, true) === 0x02014b50 &&
        view.getUint16(at + 28, true) === entry.length &&
        entry.every((byte, index) => file[at + 46 + index] === byte)
      ) {
        view.setUint32(at + 24, 3 * 1024 * 1024 * 1024, true);
        declared = true;
      }
    }
    assert(declared, 'the archive has no entry model.xml');
    const started = Date.now();
    const { response, json } = await importModel(file, 'Declared.archimate');
    const took = Date.now() - started;
    assert(response.status === 400, `import answered HTTP ${response.status}`);
    assert(json.code === 'InvalidFile', `import answered ${json.code}`);
    assert(
      json.issues?.[0]?.code === 'ArchiveTooLarge' && json.message === json.issues[0].message,
      `import reported ${JSON.stringify({ message: json.message, issue: json.issues?.[0] })}`,
    );
    assert(
      json.message === 'The archive is larger than 33554432 bytes when unpacked.',
      `import reported ${json.message}`,
    );
    assert(took < 5000, `the refusal took ${took} ms`);
    return `${json.message} (${file.length} bytes, ${took} ms)`;
  },
);

await step(
  'app-api bounds the work of reading an upload, and reads it while it answers other requests',
  async () => {
    // Issue #358. An archive whose entries name one stream of 64 MiB while each declares no
    // bytes, and one whose directory declares four billion entries, some kilobytes and a hundred
    // bytes: refused at once, where they cost seconds to minutes.
    const inflating = sharedStreamArchive({
      files: {
        'model.xml': new TextEncoder().encode(serializeArchimateXml(nestedFoldersModel(1))),
      },
      shared: Array.from({ length: 40 }, (_, index) => `images/${index}.png`),
      content: new Uint8Array(64 * 1024 * 1024),
      declared: 0,
    });
    let started = Date.now();
    let { response, json } = await importModel(inflating, 'Inflating.archimate');
    const inflatingTook = Date.now() - started;
    assert(response.status === 400, `the inflating archive answered HTTP ${response.status}`);
    assert(
      json.code === 'InvalidFile' &&
        json.issues?.[0]?.code === 'ArchiveError' &&
        /holds more than the 0 bytes it declares$/.test(json.issues[0].message),
      `the inflating archive answered ${JSON.stringify({ code: json.code, issue: json.issues?.[0] })}`,
    );
    assert(inflatingTook < 5000, `the refusal took ${inflatingTook} ms`);
    started = Date.now();
    ({ response, json } = await importModel(declaringEntries(2 ** 32 - 1), 'Declaring.archimate'));
    const declaringTook = Date.now() - started;
    assert(response.status === 400, `the declaring archive answered HTTP ${response.status}`);
    assert(
      json.code === 'InvalidFile' &&
        json.issues?.[0]?.code === 'ArchiveTooLarge' &&
        json.message === 'The archive has more than 10000 entries.',
      `the declaring archive answered ${JSON.stringify({ code: json.code, message: json.message })}`,
    );
    assert(declaringTook < 5000, `the refusal took ${declaringTook} ms`);
    // A model file at the limit on a file, 32 MiB, and at the nesting limit, an archive of some
    // tens of kilobytes whose reading takes most of a minute: read in the app-api's reading
    // process, refused after its budget of 5 s, while the health route is answered.
    const head =
      '<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      'xmlns:archimate="http://www.archimatetool.com/archimate" name="Deep" id="m-deep" version="5.0.0">';
    const open = '<a>'.repeat(254);
    const close = '</a>'.repeat(254);
    const room = 32 * 1024 * 1024 - head.length - open.length - close.length - 100;
    const file = deflatedArchive({
      'model.xml': new TextEncoder().encode(
        `${head}${open}${'<a/>'.repeat(Math.floor(room / 4))}${close}</archimate:model>`,
      ),
    });
    started = Date.now();
    /** @type {number | undefined} */
    let readingAnswered;
    const reading = importModel(file, 'Deep.archimate').then((answer) => {
      readingAnswered = Date.now();
      return answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const health = await getJson(`${APP_API_URL}/api/health`);
    const healthTook = Date.now() - started;
    assert(health.response.status === 200, `the health route answered ${health.response.status}`);
    // Answered while the file was read: before the import, and well within the reading's budget.
    assert(readingAnswered === undefined, 'the health route was answered after the import');
    assert(healthTook < 2500, `the health route waited ${healthTook} ms for the reading`);
    ({ response, json } = await reading);
    const readingTook = (readingAnswered ?? Date.now()) - started;
    assert(response.status === 503, `the file at the limits answered HTTP ${response.status}`);
    assert(json.code === 'FileReadTimeout', `the file at the limits answered ${json.code}`);
    assert(readingTook >= 4900 && readingTook < 15_000, `the refusal took ${readingTook} ms`);
    return `inflating archive refused in ${inflatingTook} ms, declaring archive in ${declaringTook} ms; the file at the limits (${file.length} bytes) refused after ${readingTook} ms, the health route answered after ${healthTook} ms`;
  },
);

await step(
  'app-api refuses a generated view whose layout takes more than it may, and lays out the next',
  async () => {
    // A chain of 500 business actors with 501 more associations that reach far along it (issue
    // #294): its layout takes most of a minute and gigabytes. The layout runs in a process of
    // its own with a limit on its memory and its time; which of the two ends it depends on the
    // machine. The app-api answers the refusal, and the layout of the next view.
    const count = 500;
    const actor = (index) => `id-smoke-slow-${index}`;
    const empty = addDefaultFolders(
      createObject('ArchimateModel', { id: 'id-smoke-slow-layout', name: 'Smoke slow layout' }),
    );
    const model = {
      ...empty,
      version: ARCHI_MODEL_VERSION,
      folders: empty.folders.map((folder) => ({
        ...folder,
        elements:
          folder.type === 'business'
            ? Array.from({ length: count }, (_, index) =>
                createObject('BusinessActor', { id: actor(index), name: `Actor ${index}` }),
              )
            : folder.type === 'relations'
              ? Array.from({ length: 2 * count }, (_, index) =>
                  createObject('AssociationRelationship', {
                    id: `id-smoke-slow-r${index}`,
                    source: actor(index < count - 1 ? index : (index * 7) % (count / 4)),
                    target: actor(
                      index < count - 1 ? index + 1 : count - 1 - ((index * 11) % (count / 4)),
                    ),
                  }),
                )
              : folder.elements,
      })),
    };
    const imported = await fetch(`${APP_API_URL}/api/models/import?fileName=SlowLayout.archimate`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: writeArchimateFile(model),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const created = await imported.json();
    assert(imported.status === 201, `import answered HTTP ${imported.status}: ${created.code}`);
    return withCleanUp(
      async () => {
        const generate = async (elements) => {
          const response = await fetch(`${APP_API_URL}/api/models/${created.id}/operations`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              dryRun: true,
              operation: {
                type: 'generateView',
                elements,
                viewpoint: '',
                name: 'Smoke slow layout',
                allConnections: true,
              },
            }),
            signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
          });
          return { response, json: await response.json() };
        };
        const started = Date.now();
        const refused = await generate(Array.from({ length: count }, (_, index) => actor(index)));
        const took = Date.now() - started;
        assert(
          refused.response.status === 503 &&
            ['LayoutOutOfMemory', 'LayoutTimeout'].includes(refused.json.code),
          `the large view answered HTTP ${refused.response.status}: ${refused.json.code ?? ''}`,
        );
        assert(
          refused.json.message.startsWith('The view would hold 500 objects and 1000 connections'),
          `the refusal says: ${refused.json.message}`,
        );
        const next = await generate([actor(0)]);
        assert(
          next.response.status === 200,
          `the next view answered HTTP ${next.response.status}: ${next.json.code ?? ''}`,
        );
        return `${refused.json.code} after ${took} ms`;
      },
      async () => {
        const deleted = await fetch(`${APP_API_URL}/api/models/${created.id}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        assert(deleted.status === 204, `deleting the model answered HTTP ${deleted.status}`);
      },
    );
  },
);

await step('app-api answers an unknown model with 404', async () => {
  const response = await fetch(`${APP_API_URL}/api/models/no-such-model/export`, {
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.status === 404, `answered HTTP ${response.status}`);
  const json = await response.json();
  assert(json.code === 'ModelNotFound', `answered ${json.code}`);
});

// The roles sign in before every part that calls as one of them.
await roleSteps(context);
await singleSignOnSteps(context);
await readerAccessStep(context);

// The read smoke: every read route on the demo model and on the imported kitchen sink, against
// their files, with a dataset fingerprint around it (read-smoke.mjs), as the reader.
const asReader =
  ROLES.reader === undefined ? () => undefined : APP_API_SESSION.useToken(ROLES.reader);
await readSmoke({
  step,
  assert,
  appApiUrl: APP_API_URL,
  healthyDataUrl: HEALTHYDATA_URL,
  healthyDataDispatcher: scriptsDispatcher,
  readBudgetMs: READ_BUDGET_MS,
  models: [
    {
      label: 'the demo model',
      id: DEMO_MODEL_ID,
      ...loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path)),
    },
    ...(imported.has('kitchenSink')
      ? [
          {
            label: 'the imported kitchen sink',
            id: imported.get('kitchenSink').id,
            ...loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path)),
          },
        ]
      : []),
  ],
}).finally(asReader);

// The operations smoke: edits of the imported Archisurance, never of the demo model, outside the
// fingerprint window of the read smoke (operations-smoke.mjs), as the editor, whom the admin makes
// an editor of the imported Archisurance first; the models the editor imports are the editor's,
// which the cleanup takes into account.
await editorAccessStep(context);
if (imported.has('archisurance')) {
  const asEditor =
    ROLES.editor === undefined ? () => undefined : APP_API_SESSION.useToken(ROLES.editor);
  await operationsSmoke({
    step,
    assert,
    appApiUrl: APP_API_URL,
    writeBudgetMs: IMPORT_BUDGET_MS,
    modelId: imported.get('archisurance').id,
    model: loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path)).model,
    load: (bytes) => loadArchimateFile(bytes).model,
    loadFile: (bytes) => loadArchimateFile(bytes),
    importModel,
    save: (model) => writeArchimateFile(model),
  }).finally(asEditor);
}

await step('the dataset still conforms to the shapes after the imports and edits', auditDataset);

await webSteps(context);

// The rate of the session routes (#303, ADR-0016), counted by the client: 10 a second and 100 at
// once in the smoke stack, as wherever nothing else is set. The calls come from inside the web
// container through its loopback, the trusted proxy, under addresses of this step's own
// (203.0.113.20 to .23, and two IPv6 networks), so that the suites' calls from the host, and the
// steps that name another client, keep their count.
await step('web refuses the calls of the session routes beyond its rate, per client', async () => {
  const web = serviceContainer('test', 'web');
  assert(web !== null, 'the smoke stack runs no web');
  /** The answers to one call of each client in the list, one after another on one connection. */
  const call = (method, path, clients) => {
    const output = execFileSync('docker', ['exec', '--interactive', web, 'curl', '--config', '-'], {
      input: clients
        .map((client, index) =>
          [
            `url = "https://127.0.0.1${path}?call=${index + 1}"`,
            `request = "${method}"`,
            `header = "X-Forwarded-For: ${client}"`,
            String.raw`write-out = "\n%{http_code} %header{retry-after}\n"`,
            'insecure',
            'silent',
          ].join('\n'),
        )
        .join('\nnext\n'),
      encoding: 'utf8',
      timeout: 60_000,
    });
    const lines = output.trimEnd().split('\n');
    assert(lines.length === 2 * clients.length, `${lines.length} lines of ${clients.length} calls`);
    return clients.map((_, index) => {
      const [status = '', retryAfter = ''] = (lines[2 * index + 1] ?? '').split(' ');
      return { status, retryAfter, body: lines[2 * index] ?? '' };
    });
  };
  const times = (count, client) => Array.from({ length: count }, () => client);
  const since = new Date(Date.now() - 2_000).toISOString();
  const answers = call('GET', '/api/session/methods', times(300, '203.0.113.20'));
  const refused = answers.filter(({ status }) => status === '429');
  assert(
    answers.slice(0, 100).every(({ status }) => status === '200'),
    'a call within the 100 at once was refused',
  );
  assert(refused.length > 0, `none of ${answers.length} calls was refused`);
  assert(
    answers.length === refused.length + answers.filter(({ status }) => status === '200').length,
    'a call was answered with neither 200 nor 429',
  );
  // The app-api's error shape, with the reason code that the sign-in screen knows.
  const [{ body, retryAfter }] = refused;
  const { timestamp, ...error } = JSON.parse(body);
  assert(
    JSON.stringify(error) ===
      JSON.stringify({
        statusCode: 429,
        code: 'TooManyAttempts',
        message: 'Too many attempts; try again later',
        method: 'GET',
        path: '/api/session/methods',
      }),
    `a refused call answered ${body}`,
  );
  assert(!Number.isNaN(Date.parse(timestamp)), `a refused call answered the time ${timestamp}`);
  assert(retryAfter === '1', `a refused call answered Retry-After: ${retryAfter}`);
  const [other] = call('GET', '/api/session/methods', ['203.0.113.21']);
  assert(other?.status === '200', `another client's call answered HTTP ${other?.status}`);
  // The client is the one of the app-api's own limits (#296): the first 48 bits of an IPv6 address,
  // whichever of its networks (/64) and addresses a call comes from.
  const network = call(
    'GET',
    '/api/session/methods',
    Array.from({ length: 300 }, (_, index) => `2001:db8:20:${(index + 1).toString(16)}::1`),
  ).filter(({ status }) => status === '429');
  assert(network.length > 0, 'none of 300 calls from one IPv6 network was refused');
  // And an IPv4 address, also in the form of an IPv6 one: a hundred calls of each are within the
  // rate, and both together are not.
  const forms = call('GET', '/api/session/methods', [
    ...times(100, '203.0.113.23'),
    ...times(100, '::ffff:203.0.113.23'),
  ]).filter(({ status }) => status === '429');
  assert(forms.length > 0, 'an IPv4 address in the form of an IPv6 one has a count of its own');
  const [neighbour] = call('GET', '/api/session/methods', ['2001:db8:21::1']);
  assert(neighbour?.status === '200', `another network's call answered HTTP ${neighbour?.status}`);
  // Neither the read of a session nor its end is counted: a limit would take the screens of a user
  // who is signed in, or keep a session alive.
  for (const method of ['GET', 'DELETE']) {
    const passed = call(method, '/api/session', times(300, '203.0.113.22'));
    assert(
      passed.every(({ status }) => status === '401'),
      `a ${method} of the session was refused by the rate`,
    );
  }
  // Where an operator finds a refusal: nginx's error log names the client and the path, without the
  // query, and the access log the path with 429 and no time of the app-api.
  const deadline = Date.now() + 10_000;
  for (;;) {
    const logs = spawnSync('docker', ['logs', '--since', since, web], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    assert(logs.status === 0, `docker logs of the web failed: ${logs.stderr}`);
    const warned = logs.stderr
      .split('\n')
      .find((line) => line.includes('limiting requests') && line.includes('203.0.113.20'));
    const logged = logs.stdout
      .split('\n')
      .find((line) => line.startsWith('203.0.113.20 ') && line.includes('" 429 '));
    if (warned !== undefined && logged !== undefined) {
      assert(
        /\[warn\] .* by zone "webarchi_session", client: 203\.0\.113\.20, .*request: "GET \/api\/session\/methods HTTP\/2\.0"/.test(
          warned,
        ),
        `nginx's error log names a refusal as ${warned}`,
      );
      assert(
        logged.includes('"GET /api/session/methods HTTP/2.0"') &&
          logged.includes('upstream_time=- '),
        `nginx's access log names a refusal as ${logged}`,
      );
      break;
    }
    assert(Date.now() < deadline, "the web's logs name no refused call");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return `${refused.length} of ${answers.length} calls of one client refused, ${network.length} of 300 from one IPv6 network, and ${forms.length} of 200 from one IPv4 address in two forms; other clients, and 300 reads and ends of a session each, pass`;
});

// The client's address behind a proxy (the brief of 2026-11-02 for Caddy on the host; infra/docker/
// README.md, "The web"): nginx takes X-Forwarded-For only on a connection from a trusted proxy, and
// then the rightmost address that is none of them. The smoke stack trusts the web container's own
// loopback; the host's connections come from net-web's gateway, as a LAN client's would on the
// preview. What the app-api saw is in its request log (Fastify's `req.remoteAddress`, the address
// that its trusted proxy, nginx, handed on). Both logs hold a request by its path without its
// query (#299; nginx's access log since #113), so the probe names itself in the path, of a route
// that does not exist and that the app-api answers 404 to anyone; the query beside it is the one
// that neither log may hold.
await step(
  'web takes the client address from the X-Forwarded-For of a trusted proxy only',
  async () => {
    const web = serviceContainer('test', 'web');
    const appApi = serviceContainer('test', 'app-api');
    assert(web !== null && appApi !== null, 'the smoke stack runs no web or no app-api');
    const since = new Date(Date.now() - 2_000).toISOString();
    const probe = `xff-${Date.now().toString(36)}`;
    const pathOf = (suffix) => `/api/no-such-route/${probe}-${suffix}`;
    const query = `text=${probe}-query`;
    const outside = await fetch(`${WEB_URL}${pathOf('outside')}?${query}`, {
      headers: { 'x-forwarded-for': '203.0.113.9' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(
      outside.status === 404 && (await outside.json()).code === 'NotFound',
      `the request from the host answered HTTP ${outside.status}, not the app-api's 404`,
    );
    /** A request from inside the web container, through its loopback, the trusted proxy. */
    const throughLoopback = (forwarded, suffix) =>
      execFileSync(
        'docker',
        [
          'exec',
          web,
          'curl',
          '--silent',
          '--insecure',
          '--output',
          '/dev/null',
          '--write-out',
          '%{http_code}',
          '--header',
          `X-Forwarded-For: ${forwarded}`,
          `https://127.0.0.1${pathOf(suffix)}?${query}`,
        ],
        { encoding: 'utf8', timeout: 30_000 },
      ).trim();
    // An address put in front of the client's counts for nothing.
    const inside = throughLoopback('198.51.100.7, 203.0.113.10', 'inside');
    assert(inside === '404', `the request through the web's loopback answered HTTP ${inside}`);
    // A trusted hop at the right end is passed over (real_ip_recursive): without it, 127.0.0.1.
    const hops = throughLoopback('203.0.113.11, 127.0.0.1', 'hops');
    assert(hops === '404', `the request with a trusted hop answered HTTP ${hops}`);
    /** What a container logged since the probe began, on its standard output. */
    const logOf = (container) =>
      execFileSync('docker', ['logs', '--since', since, container], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    /** The address the app-api logged for the probe's request, once its log has it. */
    const seen = async (suffix) => {
      const deadline = Date.now() + 10_000;
      for (;;) {
        for (const line of logOf(appApi).split('\n')) {
          if (line.includes(`${probe}-${suffix}`)) {
            try {
              const logged = JSON.parse(line).req;
              // The path alone: the line of the request holds nothing of its query.
              if (logged?.url === pathOf(suffix) && typeof logged.remoteAddress === 'string') {
                return logged.remoteAddress;
              }
            } catch {
              // Not a JSON line of the request.
            }
          }
        }
        if (Date.now() > deadline) {
          throw new Error(`the app-api's log has no request of ${probe}-${suffix}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    };
    const fromHost = await seen('outside');
    const fromProxy = await seen('inside');
    const pastHop = await seen('hops');
    assert(
      !['203.0.113.9', '203.0.113.10', '203.0.113.11', '198.51.100.7'].includes(fromHost),
      `a forged X-Forwarded-For from the host counted: ${fromHost}`,
    );
    assert(
      fromProxy === '203.0.113.10',
      `through the trusted loopback the app-api saw ${fromProxy}, not 203.0.113.10`,
    );
    assert(
      pastHop === '203.0.113.11',
      `past a trusted hop the app-api saw ${pastHop}, not 203.0.113.11`,
    );
    // The probes are in both logs by their paths, and their query is in neither (#299): not in a
    // line of the app-api, and not in nginx's access log, which has a request once it has ended.
    const inWebLog = (suffix) => logOf(web).includes(` ${pathOf(suffix)} `);
    for (const suffix of ['outside', 'inside', 'hops']) {
      const deadline = Date.now() + 10_000;
      while (!inWebLog(suffix)) {
        assert(Date.now() < deadline, `the web's log has no request of ${probe}-${suffix}`);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    assert(!logOf(web).includes(`${probe}-query`), "the web's log holds the query of a request");
    assert(
      !logOf(appApi).includes(`${probe}-query`),
      "the app-api's log holds the query of a request",
    );
    return `from the host ${fromHost}, the forged 203.0.113.9 ignored; through the trusted loopback 203.0.113.10, the 198.51.100.7 before it ignored; past the trusted hop 203.0.113.11; both logs hold the three requests by their paths, without the query`;
  },
);

await webModelSteps(context);

// What the logs of a stack hold of an import (#352). nginx buffers a request body above its buffer
// (two memory pages, 8 kB on x86-64) to a temporary file and says so in its error log, the web
// container's standard error, with the request line; it refuses a body above
// `client_max_body_size` with a line of the same form. Both name the query, here the name of the
// imported file, and the web's entrypoint passes the error log through a filter that cuts it
// (infra/docker/web-error-log.sh). The refusal comes from inside the web container, a body of one
// byte that claims 40 MB; the import is a real one, of Archisurance under a name that holds the
// probe. The refusal comes first: nginx writes its line before it answers, and the pipe keeps the
// order of the lines, so that this line, which no other step makes nginx write, marks where the
// step's lines begin, and the line of a body buffered to a temporary file after it is the import's
// own, not the one of the step before, which imports 2 MiB. The access log and the app-api's log
// name a request by its path already (#113, #299): the probe is in none of the three.
await step(
  "the web's error log and both request logs hold an import without its query",
  async () => {
    const web = serviceContainer('test', 'web');
    const appApi = serviceContainer('test', 'app-api');
    assert(web !== null && appApi !== null, 'the smoke stack runs no web or no app-api');
    const since = new Date(Date.now() - 2_000).toISOString();
    const probe = `query-${Date.now().toString(36)}`;
    const refused = execFileSync(
      'docker',
      [
        'exec',
        web,
        'curl',
        '--silent',
        '--insecure',
        '--http1.1',
        '--output',
        '/dev/null',
        '--write-out',
        '%{http_code}',
        '--request',
        'POST',
        '--header',
        'Content-Length: 40000000',
        '--data-binary',
        'x',
        `https://127.0.0.1/api/models/import?fileName=${probe}-refused.archimate`,
      ],
      { encoding: 'utf8', timeout: 30_000 },
    ).trim();
    assert(refused === '413', `a body above the web's limit answered HTTP ${refused}`);
    const bytes = readFileSync(MODEL_FILES.archisurance.path);
    assert(bytes.length > 16 * 1024, `the file has ${bytes.length} bytes, not above 16 kB`);
    const response = await fetch(
      `${WEB_URL}/api/models/import?fileName=${encodeURIComponent(`${probe}-import.archimate`)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
        body: bytes,
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      },
    );
    const json = await response.json();
    if (response.status === 201) {
      context.models.keep(json.id);
    }
    assert(
      response.status === 201,
      `the import through the web answered HTTP ${response.status} ${json.code ?? ''}`,
    );

    /** What a container wrote since the probe began, on its standard output and error. */
    const logsOf = (container) => {
      const result = spawnSync('docker', ['logs', '--since', since, container], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      assert(result.status === 0, `docker logs of ${container} failed: ${result.stderr}`);
      return { out: result.stdout, err: result.stderr };
    };
    // nginx's lines of both requests are there, by their paths, the import's after the refusal's:
    // the filter cuts the query and keeps the line.
    const deadline = Date.now() + 10_000;
    for (;;) {
      const lines = logsOf(web)
        .err.split('\n')
        .filter((line) => line.includes('request: "POST /api/models/import HTTP/1.1"'));
      const refusal = lines.findLastIndex((line) =>
        line.includes('client intended to send too large body: 40000000 bytes'),
      );
      if (
        refusal >= 0 &&
        lines
          .slice(refusal + 1)
          .some((line) => line.includes('a client request body is buffered to a temporary file'))
      ) {
        break;
      }
      assert(
        Date.now() < deadline,
        `the web's error log has no line of the refusal by its path, or none of the import after it: ${lines.join(' | ')}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const webLogs = logsOf(web);
    const appApiLogs = logsOf(appApi);
    // The other two logs have the import, so that the probe's absence from them says something.
    assert(
      webLogs.out.includes('"POST /api/models/import HTTP/1.1" 201 '),
      "the web's access log has no line of the import",
    );
    assert(
      appApiLogs.out.includes('"url":"/api/models/import"'),
      "the app-api's log has no line of the import",
    );
    assert(!webLogs.err.includes(probe), "the web's error log holds the query of a request");
    assert(!webLogs.out.includes(probe), "the web's access log holds the query of a request");
    assert(
      !appApiLogs.out.includes(probe) && !appApiLogs.err.includes(probe),
      "the app-api's log holds the query of a request",
    );
    return `${bytes.length} bytes imported and 40 MB refused; the error log names both by their paths, and none of the three logs holds the query`;
  },
);

await newModelStep(context);
await sessionSteps(context);
await userSteps(context);
await ownAccountStep(context);
await modelAccessStep(context);
// The matrix and the roles' own calls work on the model that the owner imports first, and deletes near
// the end.
await matrixModelStep(context);
await accessMatrixSteps(context);
await matrixModelRoleSteps(context);
await modelEventSteps(context);
await importedModelAccessStep(context);
await concurrentCreateStep(context);
await signInLimitSteps(context);
await takeoverStep(context);
await matrixModelEndStep(context);
await templateStep(context);

// The suite leaves the smoke stack with the demo model only, as it found it.
await step('app-api deletes the models that the suite imported', async () => {
  const { stored } = context.models;
  const durations = [];
  for (const id of stored) {
    const started = performance.now();
    const remove = () =>
      fetch(`${APP_API_URL}/api/models/${id}`, {
        method: 'DELETE',
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
    let response = await remove();
    if (response.status === 403) {
      // A model another role of the suite imported: the admin gives themselves owner, visibly,
      // as a grant administrator does (decision 5.11), and deletes it then.
      const self = await fetch(
        `${APP_API_URL}/api/models/${id}/access/${context.clients.admin.id}`,
        {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ role: 'owner' }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        },
      );
      assert(self.status === 200, `the admin's own grant on ${id} answered HTTP ${self.status}`);
      response = await remove();
    }
    assert(response.status === 204, `the delete of ${id} answered HTTP ${response.status}`);
    durations.push(performance.now() - started);
  }
  const { json } = await getJson(`${APP_API_URL}/api/models`);
  const left = json.items.filter((item) => stored.includes(item.id));
  assert(left.length === 0, `${left.length} deleted models are still listed`);
  assert(
    json.items.some((item) => item.id === DEMO_MODEL_ID),
    'the demo model is no longer listed',
  );
  return `${stored.length} models, the slowest in ${Math.round(Math.max(...durations))} ms`;
});

await step('the dataset still conforms to the shapes after the deletes', auditDataset);

// After the suite's writes through the app-api and its own dry run: HealthyData's audit log.
await step("Trilibre audited every write of WebArchi's callers with their certificates", () => {
  const applies = clientCertificatesApply();
  if (applies !== true) {
    return skip(applies);
  }
  return checkAuditCredentials({
    entries: parseAuditLines(readHealthyDataLog('test')),
    since: SUITE_STARTED,
    deliberate: DELIBERATE_REFUSALS,
  });
});

await SCRIPTS_CERTIFICATE?.close();

const outputDir = join(REPO_ROOT, 'test-results', 'smoke');
mkdirSync(outputDir, { recursive: true });
writeFileSync(
  join(outputDir, 'stack-smoke.json'),
  `${JSON.stringify({ finishedAt: new Date().toISOString(), results }, null, 2)}\n`,
);

const judged = verdict(results, MINIMUM_PASSED_STEPS);
console.log(`\n${judged.line}`);
for (const problem of judged.problems) {
  console.error(`The smoke suite fails: ${problem}.`);
}
process.exitCode = judged.ok ? 0 : 1;
