// Smoke suite against the webarchi-smoke stack (docs/testing.md).
// Checks that HealthyData runs the current origin/main, that the stack installed the profile
// `demo` (the semantic assets and the demo model) and the dataset conforms to the shapes, and that
// the chain web -> app-api -> HealthyData works. It imports Archisurance and the kitchen sink,
// exports them, and compares them with their files; the smoke stack keeps those models.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'

import '../../scripts/lib/require-stack-lock.mjs';

import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';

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
import { readTemplate } from '../../packages/exchange/src/index.ts';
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
import { MATRIX_IMAGE, MATRIX_OBJECTS, matrixModelFile } from './access-calls.mjs';
import { accessMatrix } from './access-matrix.mjs';
import { modelEventsSmoke } from './model-events-smoke.mjs';
import { readSmoke } from './read-smoke.mjs';
import {
  SMOKE_ADMIN_PASSWORD,
  SMOKE_ADMIN_EMAIL,
  SMOKE_MAIL_DOMAIN,
  SMOKE_OIDC_ISSUER,
  SMOKE_OIDC_NAME,
  SMOKE_ROLE_PASSWORD,
  SMOKE_ROLE_USERS,
  smokeRoleEmail,
} from '../../scripts/lib/app-api-secrets.mjs';
import { anonymous, installSession } from '../../scripts/lib/app-api-session.mjs';
import { codeFor, mailMark, mailsTo } from '../../scripts/lib/mailpit.mjs';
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
/**
 * Every route of the app-api but the public ones needs a session (ADR-0016): the suite's calls to
 * the app-api, through the web's /api included, carry the smoke stack's admin token, taken at the
 * first call; a step that tests the refusal marks its call `anonymous` or sends its own credential.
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

/**
 * The floor of passed steps (scripts/lib/smoke-runner.mjs): a run on the smoke stack skips no step
 * and passes every one, so a run below it left steps out. Raise it when the suite grows.
 */
const MINIMUM_PASSED_STEPS = 158;
const { results, step } = createRunner();

async function get(url, { accept = 'application/json', authorization, dispatcher } = {}) {
  const { response, body } = await withinBudget(`GET ${url}`, READ_BUDGET_MS, async (signal) => {
    const response = await fetch(url, {
      headers: { accept, ...(authorization === undefined ? {} : { authorization }) },
      ...(dispatcher === undefined ? {} : { dispatcher }),
      signal,
    });
    return { response, body: await response.text() };
  });
  if (!response.ok) {
    throw new Error(`GET ${url} answered HTTP ${response.status}`);
  }
  return { response, body };
}

async function getJson(url, options) {
  const { response, body } = await get(url, options);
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

/** The headers of a JSON request to the app-api. */
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json' };

/** A login or another POST of JSON to the app-api, with the answer parsed. */
async function postSession(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  return { response, json: response.status === 204 ? undefined : await response.json() };
}

/**
 * The status and the `Connection` header of the answer to a POST of JSON to the app-api, over plain
 * HTTP as it listens, that announces `length` bytes and sends 14 of them, without a credential: it
 * rejects when no answer comes within the read budget, as when the app-api waits for the rest. The
 * rest is never sent.
 */
function answerBeforeBody(url, length) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(new URL(url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(length),
        accept: 'application/json',
      },
      timeout: READ_BUDGET_MS,
    });
    request.on('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode, connection: response.headers.connection });
      request.destroy();
    });
    request.on('timeout', () => {
      request.destroy(new Error(`no answer within ${READ_BUDGET_MS} ms before the body came`));
    });
    request.on('error', reject);
    request.write('{"operation": ');
  });
}

/**
 * Signs in by e-mail address with the bearer form (ADR-0017); the first sign-in of a user an admin
 * made answers 403 EmailNotVerified, and is completed with the code read from the smoke stack's
 * Mailpit, as the user would read it from the mail: the newest mail that came after the ones the
 * address held before the sign-in.
 */
async function signInAs(email, password, url = `${APP_API_URL}/api/session`, headers = {}) {
  const before = await mailMark({ to: email });
  const asked = Date.now();
  const login = await postSession(url, { email, password, bearer: true }, headers);
  if (login.response.status !== 403 || login.json.code !== 'EmailNotVerified') {
    return login;
  }
  const code = await codeFor({ to: email, after: asked, except: before });
  return postSession(
    url.replace(/\/api\/session$/, '/api/session/code/verify'),
    { email, code, bearer: true },
    headers,
  );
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
  enforcement = await healthyDataEnforcement(HEALTHYDATA_URL);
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
    scripts: hostCaller(HEALTHYDATA_URL, { dispatcher: scriptsDispatcher() }),
  });
});

await step('Trilibre authenticates the test scripts by their client certificate', async () => {
  const applies = clientCertificatesApply();
  if (applies !== true) {
    return skip(applies);
  }
  requireScriptsCertificate();
  return checkClientCertificates({ url: HEALTHYDATA_URL, certificate: SCRIPTS_CERTIFICATE });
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
  const readiness = await waitForMetamodel(APP_API_URL, { timeoutMs: 120_000 });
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
const FIXTURES = join(REPO_ROOT, 'packages', 'archimate-io', 'test', 'fixtures');
const MODEL_FILES = {
  archisurance: {
    name: 'Archisurance.archimate',
    path: join(ARCHI_TESTS, 'com.archimatetool.testsupport/testdata/models/Archisurance.archimate'),
  },
  kitchenSink: {
    name: 'kitchen-sink.saved.archimate',
    path: join(FIXTURES, 'kitchen-sink', 'kitchen-sink.saved.archimate'),
  },
  edgeCases: {
    name: 'edge-cases.archimate',
    path: join(FIXTURES, 'archi-5.5', 'edge-cases.archimate'),
  },
};
/** Time allowed for the import of one model, which includes the SHACL validation of the dataset. */
const IMPORT_BUDGET_MS = 30_000;
const imported = new Map();

/** The models that the suite stores, which its last steps delete again. */
const storedModels = [];

async function importModel(bytes, fileName) {
  const started = performance.now();
  const response = await fetch(
    `${APP_API_URL}/api/models/import?fileName=${encodeURIComponent(fileName)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: bytes,
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    },
  );
  const json = await response.json();
  if (response.status === 201) {
    storedModels.push(json.id);
  }
  return { response, json, durationMs: performance.now() - started };
}

async function exportModel(id) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}/api/models/${id}/export`, {
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.ok, `export of ${id} answered HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { response, bytes, durationMs: performance.now() - started };
}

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
      storedModels.push(json.id);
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

// The roles of the suite (ADR-0016, iteration 20 workset 6b): five users with one fixed, documented
// password, created once (a later run finds them) and signed in with the bearer form. The read
// smoke runs as the reader and the operations smoke as the editor; the access matrix calls every
// route as every role. The tokens take the admin's place in the suite's own session where a step
// runs as a role.
/** @type {Record<string, string | undefined>} */
const ROLES = { anonymous: undefined };
/** @type {Record<string, string>} */
const ROLE_IDS = {};
/** @type {Record<string, string>} */
const ROLE_IRIS = {};
await step('app-api has the role users of the suite, created once and signed in', async () => {
  for (const name of SMOKE_ROLE_USERS) {
    const role = name.replace(/^smoke-/, '');
    const email = smokeRoleEmail(name);
    const created = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: `Smoke ${role}`,
        level: role === 'modeladmin' ? 'model-admin' : 'user',
        password: SMOKE_ROLE_PASSWORD,
        mustChangePassword: false,
      }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const json = await created.json();
    assert(
      created.status === 201 || (created.status === 409 && json.code === 'EmailTaken'),
      `the create of ${email} answered HTTP ${created.status}: ${json.code ?? ''}`,
    );
    // A new role user verifies its address with the code mailed at its first sign-in.
    const login = await signInAs(email, SMOKE_ROLE_PASSWORD);
    assert(
      login.response.status === 200,
      `the sign-in of ${email} answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
    );
    ROLES[role] = login.json.token;
    ROLE_IDS[role] = login.json.user.id;
    ROLE_IRIS[role] = login.json.user.iri;
  }
  const { json: me } = await getJson(`${APP_API_URL}/api/session`);
  ROLES.admin = (await APP_API_SESSION.current()).token;
  ROLE_IDS.admin = me.user.id;
  ROLE_IRIS.admin = me.user.iri;
  return `${SMOKE_ROLE_USERS.join(', ')}, and the admin`;
});

// The ways to sign in and the external identities (iteration 20b, worksets O1 and O3): the smoke
// stack offers the local login with mail beside its mock provider (`oidc-mock`, the compose file).
await step(
  'app-api tells anyone the ways to sign in: the password, the code, and the mock provider',
  async () => {
    const { response, json } = await getJson(
      `${APP_API_URL}/api/session/methods`,
      anonymous({ signal: AbortSignal.timeout(READ_BUDGET_MS) }),
    );
    assert(response.status === 200, `the methods answered HTTP ${response.status}`);
    assert(
      json.password === true && json.code === true,
      `the local login is off: ${JSON.stringify(json)}`,
    );
    assert(
      json.provider?.name === SMOKE_OIDC_NAME,
      `the provider is ${JSON.stringify(json.provider)}`,
    );
    assert(json.breakGlass === false, 'the break-glass is on while the local login is');
    return `password, code, ${json.provider.name}`;
  },
);

/** `POST /api/users/:userId/identities` as the admin: the response and its JSON. */
async function postIdentity(userId, body) {
  const response = await fetch(`${APP_API_URL}/api/users/${userId}/identities`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  return { response, json: await response.json() };
}

/**
 * `DELETE /api/users/:userId/identities/:index` as the admin. A delete carries no body, so no
 * content type: with one, an empty body is refused.
 */
function deleteIdentity(userId, index) {
  return fetch(`${APP_API_URL}/api/users/${userId}/identities/${index}`, {
    method: 'DELETE',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
}

/**
 * The role user's new token after its sessions ended, as the steps after it call with it: an unlink
 * of an identity ends every session of its user (#327), and so do two calls of the access matrix.
 * Nothing for a user that is no role of the suite, or that this run did not make.
 */
async function signRoleInAgain(userId) {
  if (userId === undefined) {
    return;
  }
  const role = Object.keys(ROLES).find((name) => name !== 'admin' && ROLE_IDS[name] === userId);
  if (role === undefined) {
    return;
  }
  const email = smokeRoleEmail(`smoke-${role}`);
  const login = await signInAs(email, SMOKE_ROLE_PASSWORD);
  assert(
    login.response.status === 200,
    `the new sign-in of ${email} answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
  );
  ROLES[role] = login.json.token;
}

/**
 * Links an identity of the mock provider to a user, as the admin, and answers how to unlink it. The
 * unlink signs a role user of the suite in again, also when it fails or gives no answer, as it may
 * have ended the sessions all the same; only one that found no identity (404) ended none.
 */
async function linkIdentity(userId, subject) {
  const { response, json: identity } = await postIdentity(userId, {
    issuer: SMOKE_OIDC_ISSUER,
    subject,
  });
  assert(
    response.status === 201,
    `the link answered HTTP ${response.status}: ${identity.code ?? ''}`,
  );
  return {
    identity,
    unlink: () => {
      let status;
      return withCleanUp(
        async () => {
          const response = await deleteIdentity(userId, identity.index);
          status = response.status;
          return response;
        },
        async () => {
          if (status !== 404) {
            await signRoleInAgain(userId);
          }
        },
      );
    },
  };
}

await step(
  'the admin links an external identity to the reader, which no other user can take, and unlinks it',
  async () => {
    if (ROLE_IDS.reader === undefined || ROLE_IDS.editor === undefined) {
      return skip('no reader or editor');
    }
    const subject = `smoke-reader-${Date.now()}`;
    // The configured provider's issuer: any other is refused (400 UnknownIssuer, below).
    const { identity, unlink } = await linkIdentity(ROLE_IDS.reader, subject);
    assert(
      identity.issuer === SMOKE_OIDC_ISSUER && identity.subject === subject,
      'the identity differs',
    );
    const taken = await postIdentity(ROLE_IDS.editor, { issuer: SMOKE_OIDC_ISSUER, subject });
    assert(
      taken.response.status === 409 && taken.json.code === 'IdentityTaken',
      `a second user took the identity: HTTP ${taken.response.status} ${taken.json.code ?? ''}`,
    );
    const { json: listed } = await getJson(
      `${APP_API_URL}/api/users/${ROLE_IDS.reader}/identities`,
    );
    assert(
      listed.items.some((each) => each.index === identity.index && each.subject === subject),
      'the identity is not listed',
    );
    const unlinked = await unlink();
    assert(unlinked.status === 204, `the unlink answered HTTP ${unlinked.status}`);
    const again = await unlink();
    assert(again.status === 404, `a second unlink answered HTTP ${again.status}`);
    const other = await postIdentity(ROLE_IDS.reader, {
      issuer: 'https://issuer.webarchi-smoke.test',
      subject,
    });
    assert(
      other.response.status === 400 && other.json.code === 'UnknownIssuer',
      `another issuer than the provider's: HTTP ${other.response.status} ${other.json.code ?? ''}`,
    );
    return `identity ${identity.index} of the reader; another issuer refused`;
  },
);

// Single sign-on through the smoke stack's mock provider (iteration 20b, workset O3). The browser
// is played by fetch without following redirects: the start through the web (localhost), the
// mock's authorization endpoint at the issuer (127.0.0.1, so that the callback is cross-site as it
// is in life, and the SameSite=Lax state cookie must travel), and the callback through the web
// with that cookie. No call carries the admin's session: the start, and a callback sent without its
// cookie, are marked anonymous, and the other calls carry the cookies, which the installed session
// leaves alone.
const OIDC_COOKIE = 'webarchi_session_smoke_oidc';
const SESSION_COOKIE = 'webarchi_session_smoke';

/** The cookies a response sets, by name, as the browser would keep them. */
function cookiesOf(response) {
  const cookies = new Map();
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(';');
    const separator = pair.indexOf('=');
    cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
  return cookies;
}

/**
 * A sign-in through the provider as the browser does it: the start (303 to the mock with the
 * state cookie), the mock's authorization as `subject` with `claims` (302 back to the callback),
 * and the callback with the cookie (303), whose answer says where the browser lands (`landed`) and
 * may set the session cookie (`session`). `tamper` changes the callback's query, and
 * `withoutCookie` sends the callback bare, for the refusals.
 */
async function signInThroughProvider({ subject, claims = {}, returnTo, tamper, withoutCookie }) {
  const startUrl = new URL(`${WEB_URL}/api/session/oidc/start`);
  if (returnTo !== undefined) {
    startUrl.searchParams.set('return', returnTo);
  }
  const start = await fetch(
    startUrl,
    anonymous({ redirect: 'manual', signal: AbortSignal.timeout(READ_BUDGET_MS) }),
  );
  assert(start.status === 303, `the start answered HTTP ${start.status}`);
  const stateCookie = cookiesOf(start).get(OIDC_COOKIE);
  assert(stateCookie !== undefined, 'the start set no state cookie');
  const authorize = new URL(start.headers.get('location') ?? '');
  assert(
    authorize.origin === SMOKE_OIDC_ISSUER && authorize.pathname === '/authorize',
    `the start sends the browser to ${authorize.href}`,
  );
  authorize.searchParams.set('sub', subject);
  for (const [key, value] of Object.entries(claims)) {
    authorize.searchParams.set(key, value);
  }
  const asserted = await fetch(authorize, {
    redirect: 'manual',
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(asserted.status === 302, `the mock answered HTTP ${asserted.status}`);
  const callback = new URL(asserted.headers.get('location') ?? '');
  assert(
    callback.href.startsWith(`${WEB_URL}/api/session/oidc/callback?`),
    `the mock sends the browser to ${callback.href}`,
  );
  tamper?.(callback.searchParams);
  const callbackInit = {
    redirect: 'manual',
    headers: { accept: 'text/html', cookie: `${OIDC_COOKIE}=${stateCookie}` },
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  };
  const back = await fetch(
    callback,
    withoutCookie ? anonymous({ ...callbackInit, headers: { accept: 'text/html' } }) : callbackInit,
  );
  assert(back.status === 303, `the callback answered HTTP ${back.status}`);
  return {
    landed: back.headers.get('location') ?? '',
    session: cookiesOf(back).get(SESSION_COOKIE),
  };
}

/** The session a cookie holds, read as the web's page reads it. */
async function sessionOf(cookie) {
  const response = await fetch(`${WEB_URL}/api/session`, {
    headers: { accept: 'application/json', cookie: `${SESSION_COOKIE}=${cookie}` },
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  return { response, json: await response.json() };
}

await step(
  'the reader signs in through the mock provider, cross-site, and lands on the route it asked for',
  async () => {
    if (ROLE_IDS.reader === undefined) {
      return skip('no reader');
    }
    const subject = `smoke-sso-reader-${Date.now().toString(36)}`;
    const { identity, unlink } = await linkIdentity(ROLE_IDS.reader, subject);
    return withCleanUp(
      async () => {
        const { landed, session } = await signInThroughProvider({
          subject,
          claims: { email: smokeRoleEmail('smoke-reader') },
          returnTo: '#/models',
        });
        assert(landed === `${WEB_URL}/#/models`, `the browser lands on ${landed}`);
        assert(session !== undefined, 'the callback set no session cookie');
        const me = await sessionOf(session);
        assert(
          me.response.status === 200 && me.json.user?.id === ROLE_IDS.reader,
          `the session is ${me.json.user?.email ?? `HTTP ${me.response.status}`}`,
        );
        // The unlink ends the session that began through the identity, at once (#327); the
        // reader's password still signs in (`signRoleInAgain`).
        const before = ROLES.reader;
        const unlinked = await unlink();
        assert(unlinked.status === 204, `the unlink answered HTTP ${unlinked.status}`);
        const ended = await sessionOf(session);
        assert(
          ended.response.status === 401 && ended.json.code === 'Unauthenticated',
          `after the unlink the session answered HTTP ${ended.response.status} ${ended.json.code ?? ''}`,
        );
        const earlier = await fetch(`${APP_API_URL}/api/session`, {
          headers: { accept: 'application/json', authorization: `Bearer ${before}` },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        });
        assert(
          earlier.status === 401 && ROLES.reader !== before,
          `the reader's token of before the unlink answered HTTP ${earlier.status}`,
        );
        return `identity ${identity.index} of the reader; the session is the reader's, and ends at the unlink`;
      },
      async () => {
        // Again after a failure above; a second unlink finds nothing (404) and changes nothing.
        const { status } = await unlink();
        assert(status === 204 || status === 404, `the unlink answered HTTP ${status}`);
      },
    );
  },
);

await step(
  'an identity no user holds is kept for the admin, who links it to the editor, who then signs in through it',
  async () => {
    if (ROLE_IDS.editor === undefined) {
      return skip('no editor');
    }
    const subject = `smoke-sso-new-${Date.now().toString(36)}`;
    const email = `${subject}@${SMOKE_MAIL_DOMAIN}`;
    const first = await signInThroughProvider({
      subject,
      claims: { email, name: 'Smoke newcomer', email_verified: 'true' },
    });
    assert(
      first.landed === `${WEB_URL}/#/?sso=unlinked` && first.session === undefined,
      `the first sign-in landed on ${first.landed}${first.session === undefined ? '' : ' with a session'}`,
    );
    const attempts = () => getJson(`${APP_API_URL}/api/session/oidc/attempts`);
    const { json: kept } = await attempts();
    const attempt = kept.items.find((each) => each.subject === subject);
    assert(
      attempt !== undefined &&
        attempt.issuer === SMOKE_OIDC_ISSUER &&
        attempt.email === email &&
        attempt.emailVerified === true &&
        attempt.name === 'Smoke newcomer',
      `the attempt is ${JSON.stringify(attempt)}`,
    );
    const { unlink } = await linkIdentity(ROLE_IDS.editor, subject);
    return withCleanUp(
      async () => {
        const { json: after } = await attempts();
        assert(
          !after.items.some((each) => each.subject === subject),
          'the attempt is still listed after the link',
        );
        const second = await signInThroughProvider({ subject, claims: { email } });
        assert(
          second.landed === `${WEB_URL}/#/` && second.session !== undefined,
          `the second sign-in landed on ${second.landed}`,
        );
        const me = await sessionOf(second.session);
        assert(
          me.json.user?.id === ROLE_IDS.editor,
          `the session is ${me.json.user?.email ?? `HTTP ${me.response.status}`}`,
        );
        return 'kept (?sso=unlinked), listed with its address, linked, signed in as the editor';
      },
      async () => {
        const { status } = await unlink();
        assert(status === 204, `the unlink answered HTTP ${status}`);
      },
    );
  },
);

await step(
  'a wrong state, a wrong nonce, and a callback without its cookie return to the sign-in screen with ?sso=failed',
  async () => {
    if (ROLE_IDS.reader === undefined) {
      return skip('no reader');
    }
    const subject = `smoke-sso-refused-${Date.now().toString(36)}`;
    const { unlink } = await linkIdentity(ROLE_IDS.reader, subject);
    return withCleanUp(
      async () => {
        const failed = `${WEB_URL}/#/?sso=failed`;
        const refusals = [
          ['a wrong state', { tamper: (query) => query.set('state', 'another') }],
          ['a wrong nonce', { claims: { nonce_override: 'another' } }],
          ['no cookie', { withoutCookie: true }],
        ];
        for (const [name, options] of refusals) {
          const { landed, session } = await signInThroughProvider({ subject, ...options });
          assert(
            landed === failed && session === undefined,
            `${name} landed on ${landed}${session === undefined ? '' : ' with a session'}`,
          );
        }
        // The identity itself is fine: the flow untouched signs the reader in.
        const { landed, session } = await signInThroughProvider({ subject });
        assert(
          landed === `${WEB_URL}/#/` && session !== undefined,
          `the flow untouched landed on ${landed}`,
        );
        return refusals.map(([name]) => name).join(', ');
      },
      async () => {
        const { status } = await unlink();
        assert(status === 204, `the unlink answered HTTP ${status}`);
      },
    );
  },
);

await step(
  'a disabled user is refused by the sign-in through the provider with ?sso=disabled',
  async () => {
    const stamp = Date.now().toString(36);
    const email = `smoke-sso-disabled-${stamp}@${SMOKE_MAIL_DOMAIN}`;
    const subject = `smoke-sso-disabled-${stamp}`;
    const created = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: 'Smoke disabled',
        level: 'user',
        password: 'a smoke password for the disabled',
        mustChangePassword: false,
      }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const createdJson = await created.json();
    assert(
      created.status === 201,
      `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
    );
    const base = `${APP_API_URL}/api/users/${createdJson.user.id}`;
    return withCleanUp(
      async () => {
        await linkIdentity(createdJson.user.id, subject);
        const disabled = await fetch(base, {
          method: 'PATCH',
          headers: JSON_HEADERS,
          body: JSON.stringify({ enabled: false }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        const disabledJson = await disabled.json();
        assert(
          disabled.status === 200 && disabledJson.enabled === false,
          `the disable answered HTTP ${disabled.status}: ${disabledJson.code ?? ''}`,
        );
        const { landed, session } = await signInThroughProvider({ subject, claims: { email } });
        assert(
          landed === `${WEB_URL}/#/?sso=disabled` && session === undefined,
          `the disabled user landed on ${landed}${session === undefined ? '' : ' with a session'}`,
        );
        return `${email}: ?sso=disabled`;
      },
      async () => {
        // The tombstone (204): the identity goes with the user.
        const deleted = await fetch(base, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
      },
    );
  },
);

await step(
  'the admin gives the reader of the suite read access to the demo model and the imported kitchen sink',
  async () => {
    if (ROLES.reader === undefined) {
      return skip('no reader');
    }
    const models = [
      DEMO_MODEL_ID,
      ...(imported.has('kitchenSink') ? [imported.get('kitchenSink').id] : []),
    ];
    for (const id of models) {
      const response = await fetch(`${APP_API_URL}/api/models/${id}/access/${ROLE_IDS.reader}`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ role: 'reader' }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      assert(response.status === 200, `the grant on ${id} answered HTTP ${response.status}`);
    }
    return `${models.length} models`;
  },
);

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
if (imported.has('archisurance')) {
  await step(
    'the admin makes the editor of the suite an editor of the imported Archisurance',
    async () => {
      if (ROLES.editor === undefined) {
        return skip('no editor');
      }
      const response = await fetch(
        `${APP_API_URL}/api/models/${imported.get('archisurance').id}/access/${ROLE_IDS.editor}`,
        {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ role: 'editor' }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        },
      );
      assert(response.status === 200, `the grant answered HTTP ${response.status}`);
    },
  );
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

await step('web serves the application shell', async () => {
  const { body } = await get(`${WEB_URL}/`, { accept: 'text/html' });
  assert(body.includes('<div id="root">'), 'index.html lacks the #root element');
});

// The workbench loads as a chunk of its own when a model opens: the main script names it.
await step('web serves the script of the workbench', async () => {
  const { body } = await get(`${WEB_URL}/`, { accept: 'text/html' });
  const main = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(body)?.[1];
  assert(main !== undefined, 'index.html loads no script');
  const script = await fetch(`${WEB_URL}${main}`, { signal: AbortSignal.timeout(10_000) });
  assert(script.ok, `the main script answered ${script.status}`);
  const workbench = /assets\/Workbench-[\w-]+\.js/.exec(await script.text())?.[0];
  assert(workbench !== undefined, 'the main script names no workbench chunk');
  const chunk = await fetch(`${WEB_URL}/${workbench}`, { signal: AbortSignal.timeout(10_000) });
  assert(chunk.ok, `the workbench chunk answered ${chunk.status}`);
  return `/${workbench}, ${(await chunk.arrayBuffer()).byteLength} bytes`;
});

// Compression (performance plan F6, #72): the scripts, the styles, the app-api's JSON, the Open
// Exchange export (#242), and the .archimate export of a model without images (#264) travel
// gzipped when the client accepts it, and as they are when it does not, with the same content.
// The archives are not gzipped; the event stream of a model is never gzipped, or nginx would hold
// its events back.
await step(
  'web serves scripts, styles, JSON, XML, and the .archimate export gzipped when the client accepts it',
  async () => {
    const { body } = await get(`${WEB_URL}/`, { accept: 'text/html' });
    const script = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(body)?.[1];
    const style = /<link rel="stylesheet" crossorigin href="(\/assets\/index-[^"]+\.css)"/.exec(
      body,
    )?.[1];
    assert(script !== undefined, 'index.html loads no script');
    assert(style !== undefined, 'index.html loads no style');
    const served = [];
    for (const [path, accept] of [
      [script, '*/*'],
      [style, 'text/css'],
      // The relationship rules and viewpoints of the installed metamodel: well above 1 kB.
      ['/api/metamodel', 'application/json'],
      // Without a language: one of the query would mark the file as it is (#252).
      [`/api/models/${DEMO_MODEL_ID}/export?format=exchange`, 'application/xml'],
      // The .archimate file of a model without images: plain XML as a stream of bytes, which the
      // web gzips on the export's route alone (#264).
      [`/api/models/${DEMO_MODEL_ID}/export`, 'application/octet-stream'],
    ]) {
      // Each read within its own budget, its body read before the next one starts.
      const read = async (encoding) => {
        const response = await fetch(`${WEB_URL}${path}`, {
          headers: { accept, 'accept-encoding': encoding },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        });
        return { response, body: await response.arrayBuffer() };
      };
      const gzipped = await read('gzip');
      assert(gzipped.response.ok, `${path} answered HTTP ${gzipped.response.status}`);
      assert(gzipped.response.headers.get('content-encoding') === 'gzip', `${path} is not gzipped`);
      assert(
        (gzipped.response.headers.get('vary') ?? '').toLowerCase().includes('accept-encoding'),
        `${path} does not vary by Accept-Encoding`,
      );
      const plain = await read('identity');
      assert(plain.response.ok, `${path} answered HTTP ${plain.response.status} without gzip`);
      assert(
        plain.response.headers.get('content-encoding') === null,
        `${path} is encoded for a client that accepts no gzip`,
      );
      // fetch decodes the gzipped answer: it holds the same bytes as the plain one. The export
      // writes nothing of the time, and nothing changes the demo model between the two reads.
      assert(
        Buffer.compare(Buffer.from(gzipped.body), Buffer.from(plain.body)) === 0,
        `${path} differs between its gzipped and its plain answer`,
      );
      served.push(`${path} ${plain.body.byteLength} bytes`);
    }
    // The archives stay as they are (#264): the .archimate file of a model with images, a stream
    // of bytes as the one without, names the coding identity; the CSV zip, of a type nginx does not
    // compress, names none.
    const withImages = imported.get('kitchenSink');
    assert(withImages !== undefined, 'the kitchen sink was not imported');
    for (const [path, coding] of [
      [`/api/models/${withImages.id}/export`, 'identity'],
      [`/api/models/${DEMO_MODEL_ID}/export?format=csv`, null],
    ]) {
      const response = await fetch(`${WEB_URL}${path}`, {
        headers: { 'accept-encoding': 'gzip' },
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      });
      const encoding = response.headers.get('content-encoding');
      await response.arrayBuffer();
      assert(response.ok, `${path} answered HTTP ${response.status}`);
      assert(encoding === coding, `${path} is encoded as ${encoding}`);
    }
    // A request through a proxy, which nginx knows by its Via header, as behind the reverse proxy of
    // the preview or production, is answered gzipped too (gzip_proxied).
    const proxied = await fetch(`${WEB_URL}/api/metamodel`, {
      headers: { accept: 'application/json', 'accept-encoding': 'gzip', via: '1.1 proxy' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(proxied.ok, `/api/metamodel through a proxy answered HTTP ${proxied.status}`);
    const proxiedEncoding = proxied.headers.get('content-encoding');
    await proxied.arrayBuffer();
    assert(proxiedEncoding === 'gzip', '/api/metamodel through a proxy is not gzipped');
    const stream = await fetch(`${WEB_URL}/api/models/${DEMO_MODEL_ID}/events`, {
      headers: { accept: 'text/event-stream', 'accept-encoding': 'gzip' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(stream.ok, `the event stream answered HTTP ${stream.status}`);
    const encoding = stream.headers.get('content-encoding');
    await stream.body?.cancel();
    assert(encoding === null, `the event stream is encoded as ${encoding}`);
    return served.join(', ');
  },
);

// BREACH (#252, the user's choice of 2026-11-28): the answers that render text of the request
// beside a model's content name the coding `identity`, which nginx's gzip leaves as it is, and the
// client gets them so: the label previews, and the Open Exchange export with the query's metadata
// or language, also when the query encodes their names. The view itself is still compressed, and
// so is the export without metadata (#242).
await step('web sends the answers that render text of the request uncompressed', async () => {
  // Text of the request, rendered back with the object's name: well above 1 kB.
  const expression = encodeURIComponent(`${'request text '.repeat(100)}\${name}`);
  const read = async (path) => {
    const response = await fetch(`${WEB_URL}${path}`, {
      headers: { 'accept-encoding': 'gzip' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    const body = await response.arrayBuffer();
    assert(response.ok, `${path.split('?')[0]} answered HTTP ${response.status}`);
    return { encoding: response.headers.get('content-encoding'), bytes: body.byteLength };
  };
  const model = `/api/models/${DEMO_MODEL_ID}`;
  const view = await read(`${model}/views/4056`);
  assert(view.encoding === 'gzip', `the view itself is not compressed (${view.encoding})`);
  // Without metadata or a language, the Open Exchange export is compressed (#242).
  const plainExport = await read(`${model}/export?format=exchange`);
  assert(
    plainExport.encoding === 'gzip',
    `the export without metadata is not compressed (${plainExport.encoding})`,
  );
  const marked = [
    `${model}/views/4056/label-preview?component=4103&expression=${expression}`,
    // The folder of the business actors, which holds them itself.
    `${model}/tree/fa63373b/label-preview?expression=${expression}`,
    `${model}/export?format=exchange&dc.title=Archisurance`,
    `${model}/export?format=exchange&d%63.title=Archisurance`,
    `${model}/export?format=exchange&language=en`,
  ];
  const sizes = [];
  for (const path of marked) {
    const answer = await read(path);
    const route = path.split('?')[0];
    assert(answer.encoding === 'identity', `${route} came as ${answer.encoding}`);
    assert(answer.bytes > 1024, `${route} is ${answer.bytes} bytes, below gzip's 1 kB`);
    sizes.push(answer.bytes);
  }
  return `the view compressed; ${sizes.join(', ')} bytes as they are`;
});

// Conditional reads (performance plan F9, #77): a read through the web answers its ETag, which
// nginx makes weak as it compresses the answer, and the same read with that ETag answers 304.
await step('web answers 304 to the ETag of an unchanged read', async () => {
  const path = `/api/models/${DEMO_MODEL_ID}/tree`;
  const read = (headers) =>
    fetch(`${WEB_URL}${path}`, {
      headers: { accept: 'application/json', 'accept-encoding': 'gzip', ...headers },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
  const first = await read({});
  assert(first.ok, `${path} answered HTTP ${first.status}`);
  await first.arrayBuffer();
  const etag = first.headers.get('etag') ?? '';
  assert(etag.startsWith('W/"'), `${path} answered the ETag ${etag || 'none'}, not a weak one`);
  assert(
    first.headers.get('cache-control') === 'private, no-cache',
    `${path} answered Cache-Control ${first.headers.get('cache-control')}`,
  );
  const again = await read({ 'if-none-match': etag });
  await again.arrayBuffer();
  assert(again.status === 304, `${path} answered HTTP ${again.status} to its own ETag`);
  return `${path}: ${etag}, then 304`;
});

// The icons that the model tree shows, copied from Archi (scripts/generate-icons.mjs), with the
// @2x image for dense screens.
await step("web serves Archi's icons of the model tree", async () => {
  const sizes = [];
  for (const path of ['/icons/archimate/business-actor.png', '/icons/folder-default@2x.png']) {
    const response = await fetch(`${WEB_URL}${path}`, { signal: AbortSignal.timeout(10_000) });
    assert(response.ok, `${path} answered ${response.status}`);
    const type = response.headers.get('content-type');
    assert(type === 'image/png', `${path} is served as ${type}`);
    sizes.push(`${path} ${(await response.arrayBuffer()).byteLength} bytes`);
  }
  return sizes.join(', ');
});

await step('web proxies /api to the app-api', async () => {
  const { json } = await getJson(`${WEB_URL}/api/health`);
  assert(json.service === 'webarchi-app-api', 'proxied response is not from the app-api');
});

// The web over TLS (ADR-0016): the certificate of its sidecar web-cert, from the stack's CA, for
// the stack's name of the web and localhost, which the scripts on this machine use.
await step("web serves TLS with its sidecar's certificate from the stack's CA", async () => {
  if (!WEB_URL.startsWith('https:')) {
    return skip(`${WEB_URL} is not https`);
  }
  const certificate = await checkServerCertificate({ url: WEB_URL, caFile: HEALTHYDATA.caFile });
  assert(
    certificate.subject.includes('CN=web.webarchi-smoke.test'),
    `the web's certificate is for ${certificate.subject}`,
  );
  return `${certificate.subject}, ${certificate.hoursLeft} hours left`;
});

// A plain-HTTP request on the TLS port (nginx's 497) lands on the HTTPS page of the same host.
await step('web redirects a plain-HTTP request on its TLS port to https', async () => {
  if (!WEB_URL.startsWith('https:')) {
    return skip(`${WEB_URL} is not https`);
  }
  const plain = new URL(WEB_URL);
  plain.protocol = 'http:';
  const response = await fetch(`${plain.origin}/#/models/x`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(response.status === 301, `the plain request answered ${response.status}`);
  const location = response.headers.get('location');
  assert(location === `${new URL(WEB_URL).origin}/`, `the redirect goes to ${location}`);
  const kept = response.headers.get('cache-control');
  assert(kept === null, `the redirect says Cache-Control: ${kept}`);
  return location;
});

// HSTS is for a DNS name only (the preview's); from localhost a browser would upgrade every other
// local port for a day.
await step('web sends no Strict-Transport-Security from localhost', async () => {
  const response = await fetch(`${WEB_URL}/`, { signal: AbortSignal.timeout(READ_BUDGET_MS) });
  assert(response.ok, `the web answered ${response.status}`);
  const header = response.headers.get('strict-transport-security');
  assert(header === null, `the web sends Strict-Transport-Security: ${header}`);
  const proxied = await fetch(`${WEB_URL}/api/health`, {
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(
    proxied.headers.get('strict-transport-security') === null,
    'the proxied /api answer sends Strict-Transport-Security',
  );
});

// The security headers (#303, ADR-0016) come with everything that nginx sends: a page, a file, the
// app-api's answers, its refusals, nginx's own error pages, and a 304, whose headers a browser puts
// in the place of the stored ones. The smoke stack names one site that may show the web in a frame,
// WEBARCHI_WEB_FRAME_ANCESTORS of its compose file. The GUI suite runs under the policy and holds
// the pages to it.
await step('web sends its security headers with every answer, its errors included', async () => {
  const framedBy = 'frame-ancestors https://localhost:9443';
  const read = async (path, headers = {}) => {
    const response = await fetch(`${WEB_URL}${path}`, {
      headers,
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    const body = await response.text();
    return { response, body, policy: response.headers.get('content-security-policy') ?? '' };
  };
  const page = await read('/');
  const script = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(
    page.body,
  )?.[1];
  assert(script !== undefined, 'index.html loads no script');
  // The whole policy, so that no directive stands twice, of which a browser takes the first. The
  // hashes of the two styles are the unit tests'.
  const directives = page.policy
    .replaceAll(/'sha256-[^']+'/g, "'sha256'")
    .split(';')
    .map((directive) => directive.trim());
  assert(
    directives.toSorted().join('; ') ===
      [
        "base-uri 'none'",
        "connect-src 'self'",
        "default-src 'none'",
        "form-action 'none'",
        framedBy,
        "img-src 'self' data: blob:",
        "object-src 'none'",
        "script-src 'self'",
        "style-src 'self' 'sha256' 'sha256'",
        "worker-src 'none'",
      ].join('; '),
    `/ has the policy ${page.policy}`,
  );
  const seen = [];
  for (const [path, status, type] of [
    ['/', 200, 'text/html'],
    [script, 200, 'application/javascript'],
    ['/api/health', 200, 'application/json'],
    // The app-api's own refusal, and nginx's own error page.
    ['/api/no-such-route', 404, 'application/json'],
    ['/assets/no-such-file.js', 404, 'text/html'],
  ]) {
    const { response, policy } = await read(path);
    assert(response.status === status, `${path} answered HTTP ${response.status}`);
    const served = response.headers.get('content-type') ?? '';
    assert(served.startsWith(type), `${path} is served as ${served}`);
    assert(policy === page.policy, `${path} has the policy ${policy || 'none'}`);
    for (const [name, value] of [
      ['x-content-type-options', 'nosniff'],
      ['referrer-policy', 'same-origin'],
    ]) {
      const sent = response.headers.get(name);
      assert(sent === value, `${path} is sent with ${name}: ${sent}`);
    }
    seen.push(`${path} ${status}`);
  }
  // What a browser may keep: a file whose name holds its hash, and no error; the page it asks for
  // again.
  const kept = async (path) => (await read(path)).response.headers.get('cache-control');
  assert((await kept('/')) === 'no-cache', '/ may be kept');
  assert((await kept(script)) === 'public, max-age=31536000, immutable', `${script} is not kept`);
  assert((await kept('/assets/no-such-file.js')) === null, 'an error may be kept');
  // An image of a model has a stricter policy of the app-api's own: it stays as it is, beside a
  // second one that says only who may show it in a frame.
  const model = imported.get('kitchenSink');
  assert(model !== undefined, 'the kitchen sink was not imported');
  const [image] = [...loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path)).images.keys()];
  const shown = await read(`/api/models/${model.id}/image?path=${encodeURIComponent(image)}`);
  assert(shown.response.ok, `${image} answered HTTP ${shown.response.status}`);
  assert(
    shown.policy === `default-src 'none'; style-src 'unsafe-inline'; sandbox, ${framedBy}`,
    `${image} has the policy ${shown.policy}`,
  );
  assert(
    shown.response.headers.get('x-content-type-options') === 'nosniff',
    `${image} is sent with ${shown.response.headers.get('x-content-type-options')}`,
  );
  // Asked again with its ETag, each of them answers 304 with the headers of its 200: nginx's own
  // files, a read of the app-api, and the image.
  for (const path of [
    '/',
    script,
    `/api/models/${model.id}`,
    `/api/models/${model.id}/image?path=${encodeURIComponent(image)}`,
  ]) {
    const first = await read(path);
    const again = await read(path, { 'if-none-match': first.response.headers.get('etag') ?? '' });
    assert(again.response.status === 304, `${path} answered its ETag ${again.response.status}`);
    for (const name of [
      'content-security-policy',
      'x-content-type-options',
      'referrer-policy',
      'cache-control',
    ]) {
      const sent = again.response.headers.get(name);
      assert(
        sent !== null && sent === first.response.headers.get(name),
        `the 304 of ${path} is sent with ${name}: ${sent}`,
      );
    }
  }
  return `${seen.join(', ')}, four 304s, and an image with its own policy; ${framedBy}`;
});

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

// The views load the images of a model through the web's own origin.
await step('web proxies an image of a model with its type and headers', async () => {
  const model = imported.get('kitchenSink');
  assert(model !== undefined, 'the kitchen sink was not imported');
  const [path, bytes] = [
    ...loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path)).images,
  ][0];
  // Asked as a browser asks, ready for gzip: an image is never encoded, so its ETag stays strong
  // and answers its conditional read (#72).
  const response = await fetch(
    `${WEB_URL}/api/models/${model.id}/image?path=${encodeURIComponent(path)}`,
    { headers: { 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(READ_BUDGET_MS) },
  );
  assert(response.ok, `${path} answered HTTP ${response.status}`);
  assert(response.headers.get('content-type') === 'image/png', `${path} is not served as PNG`);
  assert(
    response.headers.get('content-encoding') === null,
    `${path} is encoded as ${String(response.headers.get('content-encoding'))}`,
  );
  const etag = response.headers.get('etag') ?? '';
  assert(etag.startsWith('"'), `${path} has the ETag ${etag}, not a strong one`);
  assert(
    (response.headers.get('content-security-policy') ?? '').includes('sandbox'),
    `${path} is served without its sandbox`,
  );
  const body = new Uint8Array(await response.arrayBuffer());
  assert(Buffer.compare(body, bytes) === 0, `${path} differs from its file`);
  return `${path}, ${body.length} bytes`;
});

// nginx refuses a body above 1 MiB by default; an import must reach the app-api, which refuses
// these bytes itself because they are no .archimate file. Nothing is written.
await step('web passes an import above 1 MiB to the app-api', async () => {
  const bytes = Buffer.alloc(2 * 1024 * 1024, 0x20);
  const response = await fetch(`${WEB_URL}/api/models/import?fileName=large.archimate`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
    body: bytes,
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  const body = await response.text();
  assert(response.status === 400, `import through the web answered HTTP ${response.status}`);
  const json = JSON.parse(body);
  assert(json.code === 'InvalidFile', `import through the web answered ${json.code}`);
  return `${bytes.length} bytes reached the app-api`;
});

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
      storedModels.push(json.id);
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

// A new model as Archi creates one, and the delete of a model (iteration 9).
await step('app-api creates a model as Archi does, and deletes it again', async () => {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}/api/models`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ name: 'Smoke model' }),
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  const created = await response.json();
  assert(
    response.status === 201,
    `the create answered HTTP ${response.status}: ${created.code ?? ''}`,
  );
  const createMs = performance.now() - started;
  const { json: tree } = await getJson(`${APP_API_URL}/api/models/${created.id}/tree`);
  assert(tree.items.length === 9, `the new model has ${tree.items.length} top-level folders`);
  const views = tree.items.find((item) => item.folderType === 'diagrams');
  const { json: content } = await getJson(
    `${APP_API_URL}/api/models/${created.id}/tree/${views.id}`,
  );
  assert(
    content.items.length === 1 && content.items[0].name === 'Default View',
    'the new model has no "Default View"',
  );
  const { bytes } = await exportModel(created.id);
  const file = loadArchimateFile(bytes);
  assert(file.modelCheck.length === 0, "Archi's checker refuses the exported new model");
  const deleted = await fetch(`${APP_API_URL}/api/models/${created.id}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  assert(deleted.status === 204, `the delete answered HTTP ${deleted.status}`);
  const gone = await fetch(`${APP_API_URL}/api/models/${created.id}`, {
    signal: AbortSignal.timeout(READ_BUDGET_MS),
  });
  assert(gone.status === 404, `the deleted model answered HTTP ${gone.status}`);
  return `create ${Math.round(createMs)} ms`;
});

// The end users (ADR-0016, iteration 20 workset 4a): the smoke stack's first admin, a session by
// the bearer form, the actor of a change in the model and in HealthyData's audit line, the
// refusals, and signing out everywhere. A caller without a session still passes until workset 4b.
const SESSION = { token: undefined, user: undefined };
await step("app-api signs in the smoke stack's first admin by the bearer form", async () => {
  // The first admin is created after the app-api listens, retried every 30 s while HealthyData
  // is not ready yet; the suite waits for it a little.
  const deadline = Date.now() + 90_000;
  let login;
  for (;;) {
    login = await postSession(`${APP_API_URL}/api/session`, {
      email: SMOKE_ADMIN_EMAIL,
      password: SMOKE_ADMIN_PASSWORD,
      bearer: true,
    });
    if (login.response.status === 503 && login.json.code === 'NoUsers' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      continue;
    }
    break;
  }
  const { response, json } = login;
  assert(response.status === 200, `the login answered HTTP ${response.status}: ${json.code ?? ''}`);
  assert(
    typeof json.token === 'string' && json.token.startsWith('v1.'),
    'the login gave no bearer token',
  );
  assert(response.headers.get('set-cookie') === null, 'the bearer login set a cookie');
  assert(
    json.user.email === SMOKE_ADMIN_EMAIL &&
      json.user.emailVerified === true &&
      json.user.level === 'admin',
    `the session is ${json.user.email} (${json.user.level}, verified: ${json.user.emailVerified})`,
  );
  assert(
    json.user.mustChangePassword === false,
    'the smoke admin must change its password (WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE)',
  );
  assert(/\/user\/[0-9a-f-]{36}$/.test(json.user.iri), `the user's IRI is ${json.user.iri}`);
  const { json: read } = await getJson(`${APP_API_URL}/api/session`, {
    authorization: `Bearer ${json.token}`,
  });
  assert(read.user.id === json.user.id, 'GET /api/session names another user');
  SESSION.token = json.token;
  SESSION.user = json.user;
  return `${json.user.email} (${json.user.level}) until ${json.expiresAt}`;
});

await step(
  'app-api attributes a change to the signed-in user, and refuses a create without a session',
  async () => {
    if (SESSION.token === undefined) {
      return skip('no session');
    }
    const stepStarted = Date.now();
    const authorization = `Bearer ${SESSION.token}`;
    const refused = await fetch(
      `${APP_API_URL}/api/models`,
      anonymous({
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: 'Smoke model without a session' }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      }),
    );
    const refusal = await refused.json();
    assert(
      refused.status === 401 && refusal.code === 'Unauthenticated',
      `a create without a session answered HTTP ${refused.status} ${refusal.code ?? ''}`,
    );
    const response = await fetch(`${APP_API_URL}/api/models`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, authorization },
      body: JSON.stringify({ name: 'Smoke model of the admin' }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const created = await response.json();
    assert(
      response.status === 201,
      `the create answered HTTP ${response.status}: ${created.code ?? ''}`,
    );
    return withCleanUp(
      async () => {
        // A new model carries its creator as provenance; the last change comes with the first edit.
        const { json: model } = await getJson(`${APP_API_URL}/api/models/${created.id}`, {
          authorization,
        });
        const renamed = await fetch(`${APP_API_URL}/api/models/${created.id}/operations`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, authorization },
          body: JSON.stringify({
            operation: {
              type: 'rename',
              target: { kind: 'model' },
              name: 'Smoke model of the admin, renamed',
              expected: model.version,
            },
          }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        const renamedJson = await renamed.json();
        assert(
          renamed.status === 200 && renamedJson.lastChange?.by === SESSION.user.iri,
          `the rename answered HTTP ${renamed.status}; the model was last changed by ${renamedJson.lastChange?.by}, not by the admin`,
        );
        const applies = clientCertificatesApply();
        if (applies !== true) {
          return `the model names the actor; the audit log is not checked: ${applies}`;
        }
        const entries = parseAuditLines(readHealthyDataLog('test')).filter(
          (entry) =>
            entry.event === 'request' &&
            entry.client === 'webarchi-app-api' &&
            (entry.time === undefined || entry.time >= stepStarted - 1_000),
        );
        assert(
          entries.some((entry) => entry.onBehalfOf === SESSION.user.iri),
          `no audit line of the app-api since this step names ${SESSION.user.iri} as onBehalfOf`,
        );
        return 'the model and the audit log name the actor; the create without a session answered 401';
      },
      async () => {
        const deleted = await fetch(`${APP_API_URL}/api/models/${created.id}`, {
          method: 'DELETE',
          headers: { authorization },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        if (deleted.status !== 204) {
          console.warn(`warning: the delete of ${created.id} answered HTTP ${deleted.status}`);
        }
      },
    );
  },
);

await step(
  'app-api refuses a forged token, a request without a session (the health route and the OpenAPI document excepted), a wrong password, and a cross-origin cookie mutation',
  async () => {
    const forged = { accept: 'application/json', authorization: 'Bearer v1.Zm9yZ2Vk.Zm9yZ2Vk' };
    for (const path of ['/api/session', '/api/models']) {
      const response = await fetch(`${APP_API_URL}${path}`, {
        headers: forged,
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      });
      const json = await response.json();
      assert(
        response.status === 401 && json.code === 'Unauthenticated',
        `${path} with a forged token answered HTTP ${response.status} ${json.code ?? ''}`,
      );
      assert(
        (response.headers.get('www-authenticate') ?? '').startsWith('Bearer'),
        `${path} answered without WWW-Authenticate: Bearer`,
      );
    }
    for (const path of ['/api/session', '/api/models', '/api/metamodel']) {
      const response = await fetch(
        `${APP_API_URL}${path}`,
        anonymous({
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
      assert(
        response.status === 401 &&
          (response.headers.get('www-authenticate') ?? '').startsWith('Bearer'),
        `${path} without a session answered HTTP ${response.status}`,
      );
    }
    for (const path of ['/api/health', '/api/docs/openapi.json']) {
      const response = await fetch(
        `${APP_API_URL}${path}`,
        anonymous({
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
      assert(
        response.status === 200,
        `the public ${path} without a session answered HTTP ${response.status}`,
      );
    }
    const wrong = await postSession(`${APP_API_URL}/api/session`, {
      email: SMOKE_ADMIN_EMAIL,
      password: 'not the password',
      bearer: true,
    });
    assert(
      wrong.response.status === 401 && wrong.json.code === 'InvalidCredentials',
      `a wrong password answered HTTP ${wrong.response.status} ${wrong.json.code ?? ''}`,
    );

    // The cookie through the web, as a browser carries it: a mutation from another origin is
    // refused; one from the web's own origin, port included, passes with nginx's forwarded host.
    const origin = new URL(WEB_URL).origin;
    const login = await postSession(
      `${WEB_URL}/api/session`,
      { email: SMOKE_ADMIN_EMAIL, password: SMOKE_ADMIN_PASSWORD },
      { origin },
    );
    assert(
      login.response.status === 200,
      `the cookie login through the web answered HTTP ${login.response.status}: ${login.json?.code ?? ''}`,
    );
    assert(login.json.token === undefined, 'the cookie login answered a token in the body');
    const cookie = login.response.headers.get('set-cookie') ?? '';
    assert(cookie.startsWith('webarchi_session_smoke='), `the cookie is ${cookie.split('=')[0]}`);
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api']) {
      assert(cookie.includes(attribute), `the cookie lacks ${attribute}: ${cookie}`);
    }
    const cookieHeader = cookie.split(';')[0];
    const foreign = await fetch(`${WEB_URL}/api/session`, {
      method: 'DELETE',
      headers: { accept: 'application/json', cookie: cookieHeader, origin: 'https://evil.example' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    const foreignJson = await foreign.json();
    assert(
      foreign.status === 403 && foreignJson.code === 'CrossOrigin',
      `the logout from another origin answered HTTP ${foreign.status} ${foreignJson.code ?? ''}`,
    );
    // Neither an Origin nor Sec-Fetch-Site, as a client that is no browser sends the cookie, and
    // Sec-Fetch-Site of another site without an Origin: refused too, so the logout below is still
    // the session's (#323). `fetch` adds neither header by itself.
    for (const [what, headers] of [
      ['without an Origin and without Sec-Fetch-Site', {}],
      ['without an Origin and with Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
      ['without an Origin and with Sec-Fetch-Site: same-site', { 'sec-fetch-site': 'same-site' }],
    ]) {
      const bare = await fetch(`${WEB_URL}/api/session`, {
        method: 'DELETE',
        headers: { accept: 'application/json', cookie: cookieHeader, ...headers },
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      });
      const bareJson = await bare.json();
      assert(
        bare.status === 403 && bareJson.code === 'CrossOrigin',
        `the logout ${what} answered HTTP ${bare.status} ${bareJson.code ?? ''}`,
      );
    }
    const own = await fetch(`${WEB_URL}/api/session`, {
      method: 'DELETE',
      headers: { accept: 'application/json', cookie: cookieHeader, origin },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(own.status === 204, `the logout from the web's own origin answered HTTP ${own.status}`);
    const cleared = own.headers.get('set-cookie') ?? '';
    assert(
      cleared.startsWith('webarchi_session_smoke=') && /Max-Age=0|Expires=/.test(cleared),
      `the logout did not clear the cookie: ${cleared}`,
    );
    return 'forged: 401 twice; without a session: 401 three times, 200 twice; 401 InvalidCredentials; 403 CrossOrigin four times; 204';
  },
);

// The authentication needs only the headers and runs before the body is read (ADR-0016, #298): a
// request without a session answers 401 whatever its body, before the body has even arrived, and
// the app-api closes the connection rather than read and discard the rest.
await step(
  'app-api refuses a request without a session before it reads the body, and the sign-in still validates its body',
  async () => {
    const url = `${APP_API_URL}/api/models/smoke-no-model/operations`;
    for (const [kind, type, body] of [
      ['broken JSON', 'application/json', '{"operation": '],
      ['a body of a type the route does not take', 'application/x-not-supported', 'x'],
    ]) {
      const response = await fetch(
        url,
        anonymous({
          method: 'POST',
          headers: { 'content-type': type, accept: 'application/json' },
          body,
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
      const json = await response.json();
      assert(
        response.status === 401 && json.code === 'Unauthenticated',
        `${kind} without a session answered HTTP ${response.status} ${json.code ?? ''}`,
      );
    }
    const announced = 24 * 1024 * 1024;
    const started = performance.now();
    const early = await answerBeforeBody(url, announced);
    const earlyMs = Math.round(performance.now() - started);
    assert(
      early.status === 401 && early.connection === 'close',
      `a body that had not arrived answered HTTP ${early.status} with connection ${early.connection}`,
    );
    const signIn = await fetch(
      `${APP_API_URL}/api/session`,
      anonymous({
        method: 'POST',
        headers: JSON_HEADERS,
        body: '{"email": ',
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      }),
    );
    const signInJson = await signIn.json();
    assert(
      signIn.status === 400 && signInJson.code === 'InvalidRequest',
      `broken JSON to the sign-in answered HTTP ${signIn.status} ${signInJson.code ?? ''}`,
    );
    return `401 twice; 401 with connection close in ${earlyMs} ms for 24 MiB announced and 14 bytes sent; the sign-in 400`;
  },
);

await step(
  'app-api answers a request for which no route exists 404 NotFound, without a session and signed in',
  async () => {
    // Under /api and outside it, and a route's path with a method it does not have (#295). A body
    // that does not parse: the answer comes at the headers, before the body (#298), which would
    // otherwise answer 400.
    const requests = [
      ['GET', '/api/no-such-route'],
      ['POST', '/api/no-such-route'],
      ['GET', '/no-such-route'],
      ['PUT', '/api/health'],
    ];
    // The signed-in calls send the admin's token themselves: the installed session adds it only
    // under /api, so the call outside it would otherwise go without one. The token signs in.
    const { token } = await APP_API_SESSION.current();
    const bearer = { authorization: `Bearer ${token}` };
    const own = await fetch(`${APP_API_URL}/api/session`, {
      headers: { accept: 'application/json', ...bearer },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(
      own.status === 200,
      `GET /api/session with the admin's token answered HTTP ${own.status}`,
    );
    for (const [method, path] of requests) {
      for (const signedIn of [false, true]) {
        const headers = method === 'GET' ? { accept: 'application/json' } : JSON_HEADERS;
        const init = {
          method,
          headers: signedIn ? { ...headers, ...bearer } : headers,
          ...(method === 'GET' ? {} : { body: '{"broken' }),
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        };
        const response = await fetch(`${APP_API_URL}${path}`, signedIn ? init : anonymous(init));
        const json = await response.json();
        assert(
          response.status === 404 && json.code === 'NotFound' && json.path === path,
          `${method} ${path} ${signedIn ? 'signed in' : 'without a session'} answered HTTP ${response.status} ${json.code ?? ''}`,
        );
      }
    }
    return `${requests.length * 2} answers 404 NotFound, half of them with the admin's token`;
  },
);

await step(
  'app-api ends every session of the user on request, after which the token is refused',
  async () => {
    if (SESSION.token === undefined) {
      return skip('no session');
    }
    const authorization = `Bearer ${SESSION.token}`;
    return withCleanUp(
      async () => {
        const ended = await fetch(`${APP_API_URL}/api/session/end-all`, {
          method: 'POST',
          headers: { accept: 'application/json', authorization },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        });
        assert(ended.status === 204, `end-all answered HTTP ${ended.status}`);
        const after = await fetch(`${APP_API_URL}/api/session`, {
          headers: { accept: 'application/json', authorization },
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        });
        assert(after.status === 401, `the ended token still answered HTTP ${after.status}`);
        return 'the credential version moved on; the suite signed in again';
      },
      async () => {
        // The suite's own session was the same user's, and may have ended whatever the call
        // answered: it signs in again for the steps that follow.
        SESSION.token = undefined;
        await APP_API_SESSION.renew();
      },
    );
  },
);

// The users (ADR-0016, iteration 20 workset 5): the admin creates a user, who signs in, sees the
// directory without levels, is refused the admin routes, and creates a model of their own; the
// admin disables the user, sets a generated password, deletes the user as a tombstone, and is
// refused to set the password of their own account (#561) and to delete it. The suite's own calls
// carry the admin's session.
const SMOKE_USER = { id: undefined, email: undefined, password: undefined };

await step(
  'app-api lets the admin create a user, who signs in, sees the directory without levels, and creates a model',
  async () => {
    const email = `smoke-user-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const password = 'a smoke password for the user';
    const created = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: 'Smoke user',
        level: 'user',
        password,
        mustChangePassword: false,
      }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const createdJson = await created.json();
    assert(
      created.status === 201 && createdJson.password === undefined,
      `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
    );
    SMOKE_USER.id = createdJson.user.id;
    SMOKE_USER.email = email;
    SMOKE_USER.password = password;
    // The first sign-in asks for the code mailed to the address, which verifies it (ADR-0017).
    const asked = await postSession(`${APP_API_URL}/api/session`, {
      email,
      password,
      bearer: true,
    });
    assert(
      asked.response.status === 403 && asked.json.code === 'EmailNotVerified',
      `the first sign-in of the user answered HTTP ${asked.response.status} ${asked.json.code ?? ''}`,
    );
    const login = await signInAs(email, password);
    assert(
      login.response.status === 200 &&
        login.json.user.level === 'user' &&
        login.json.user.mustChangePassword === false,
      `the login of the user answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
    );
    const authorization = `Bearer ${login.json.token}`;
    const { json: directory } = await getJson(`${APP_API_URL}/api/users`, { authorization });
    const admin = directory.items.find((item) => item.email === SMOKE_ADMIN_EMAIL);
    assert(admin !== undefined, 'the directory does not name the admin by its address');
    assert(
      admin.level === undefined && admin.enabled === undefined && admin.emailVerified === undefined,
      'the directory shows a user more than the IDs, the names, and the address',
    );
    const forbidden = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, authorization },
      body: JSON.stringify({
        email: `smoke-intruder@${SMOKE_MAIL_DOMAIN}`,
        displayName: 'x',
        level: 'admin',
      }),
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    const forbiddenJson = await forbidden.json();
    assert(
      forbidden.status === 403 && forbiddenJson.code === 'Forbidden',
      `a create of a user by a user answered HTTP ${forbidden.status} ${forbiddenJson.code ?? ''}`,
    );
    // Every signed-in user may create a model (decision 5.3); the change names the user.
    const model = await fetch(`${APP_API_URL}/api/models`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, authorization },
      body: JSON.stringify({ name: 'Smoke model of the user' }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const modelJson = await model.json();
    assert(
      model.status === 201,
      `the create of a model by the user answered HTTP ${model.status}: ${modelJson.code ?? ''}`,
    );
    await withCleanUp(
      async () => {
        const { json: stored } = await getJson(`${APP_API_URL}/api/models/${modelJson.id}`, {
          authorization,
        });
        assert(
          stored.access.role === 'owner' && stored.access.manage === true,
          `the user's model is theirs as ${JSON.stringify(stored.access)}`,
        );
        const renamed = await fetch(`${APP_API_URL}/api/models/${modelJson.id}/operations`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, authorization },
          body: JSON.stringify({
            operation: {
              type: 'rename',
              target: { kind: 'model' },
              name: 'Smoke model of the user, renamed',
              expected: stored.version,
            },
          }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        const renamedJson = await renamed.json();
        assert(
          renamed.status === 200 && renamedJson.lastChange?.by === login.json.user.iri,
          `the rename answered HTTP ${renamed.status}; the user's model was last changed by ${renamedJson.lastChange?.by}`,
        );
      },
      async () => {
        const deleted = await fetch(`${APP_API_URL}/api/models/${modelJson.id}`, {
          method: 'DELETE',
          headers: { authorization },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        assert(
          deleted.status === 204,
          `the delete of the user's model answered HTTP ${deleted.status}`,
        );
      },
    );
    return `${email} created, verified at the first sign-in, refused as an admin, and owner of a change`;
  },
);

// The one-time code by mail (ADR-0017, iteration 20c): the request answers every address alike and
// mails only a known one, the code signs in once, and a wrong code is refused as InvalidCode.
await step(
  'app-api mails a one-time code to a known address only, answers every address alike, and signs in once with it',
  async () => {
    if (SMOKE_USER.id === undefined) {
      return skip('no user');
    }
    const post = async (path, body) => {
      const response = await fetch(
        `${APP_API_URL}${path}`,
        anonymous({
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
      return { response, json: await response.json() };
    };
    const unknown = `smoke-nobody-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    // The code comes after the 202, so the mails the user already has are set aside first.
    const before = await mailMark({ to: SMOKE_USER.email });
    const asked = Date.now();
    const toUnknown = await post('/api/session/code', { email: unknown });
    // The address in another case: the app-api finds the user by its lower-case form.
    const toUser = await post('/api/session/code', { email: SMOKE_USER.email.toUpperCase() });
    assert(
      toUnknown.response.status === 202 && toUser.response.status === 202,
      `the code requests answered HTTP ${toUnknown.response.status} and ${toUser.response.status}`,
    );
    assert(
      JSON.stringify(toUnknown.json) === JSON.stringify(toUser.json),
      'the code requests for an unknown and a known address answered differently',
    );
    const code = await codeFor({ to: SMOKE_USER.email, after: asked, except: before });
    const strays = await mailsTo({ to: unknown, after: asked });
    assert(strays.length === 0, `${strays.length} mail(s) went to the unknown address`);

    const wrongCode = String((Number(code) + 1) % 100_000_000).padStart(8, '0');
    const wrong = await post('/api/session/code/verify', {
      email: SMOKE_USER.email,
      code: wrongCode,
      bearer: true,
    });
    assert(
      wrong.response.status === 401 && wrong.json.code === 'InvalidCode',
      `a wrong code answered HTTP ${wrong.response.status} ${wrong.json.code ?? ''}`,
    );
    const signedIn = await post('/api/session/code/verify', {
      email: SMOKE_USER.email,
      code: ` ${code} `,
      bearer: true,
    });
    assert(
      signedIn.response.status === 200 &&
        signedIn.json.user.id === SMOKE_USER.id &&
        signedIn.json.user.emailVerified === true &&
        typeof signedIn.json.token === 'string',
      `the code sign-in answered HTTP ${signedIn.response.status} ${signedIn.json.code ?? ''}`,
    );
    const session = await fetch(`${APP_API_URL}/api/session`, {
      headers: { accept: 'application/json', authorization: `Bearer ${signedIn.json.token}` },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(session.status === 200, `the code's session answered HTTP ${session.status}`);
    const again = await post('/api/session/code/verify', {
      email: SMOKE_USER.email,
      code,
      bearer: true,
    });
    assert(
      again.response.status === 401 && again.json.code === 'InvalidCode',
      `the code's second use answered HTTP ${again.response.status} ${again.json.code ?? ''}`,
    );
    return '202 alike for an unknown and a known address, one mail, 401 InvalidCode for a wrong code, 200 once, 401 InvalidCode again';
  },
);

await step(
  "app-api answers one client's fourth code request for an address in fifteen minutes with 429, and mails nothing for an unknown one",
  async () => {
    const email = `smoke-many-codes-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const asked = Date.now();
    const request = () =>
      fetch(
        `${APP_API_URL}/api/session/code`,
        anonymous({
          method: 'POST',
          headers: JSON_HEADERS,
          // The case differs per request: the limit counts the address, not its spelling.
          body: JSON.stringify({ email: email.toUpperCase() }),
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
    for (let count = 1; count <= 3; count++) {
      const response = await request();
      assert(response.status === 202, `request ${count} answered HTTP ${response.status}`);
    }
    const fourth = await request();
    const fourthJson = await fourth.json();
    const retryAfter = Number(fourth.headers.get('retry-after'));
    assert(
      fourth.status === 429 && fourthJson.code === 'TooManyAttempts' && retryAfter >= 1,
      `the fourth request answered HTTP ${fourth.status} ${fourthJson.code ?? ''} (Retry-After ${fourth.headers.get('retry-after')})`,
    );
    const mails = await mailsTo({ to: email, after: asked });
    assert(mails.length === 0, `${mails.length} mail(s) went to the unknown address`);
    return `3 x 202, then 429 TooManyAttempts with Retry-After ${String(retryAfter)}; no mail`;
  },
);

await step(
  'app-api disables the user, sets a generated password, deletes the user as a tombstone, and keeps the admin',
  async () => {
    if (SMOKE_USER.id === undefined) {
      return skip('no user');
    }
    const base = `${APP_API_URL}/api/users/${SMOKE_USER.id}`;
    const login = (password) =>
      postSession(`${APP_API_URL}/api/session`, {
        email: SMOKE_USER.email,
        password,
        bearer: true,
      });
    const patch = async (body) => {
      const response = await fetch(base, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      const json = await response.json();
      assert(
        response.status === 200,
        `the change ${JSON.stringify(body)} answered HTTP ${response.status}: ${json.code ?? ''}`,
      );
      return json;
    };
    assert((await patch({ enabled: false })).enabled === false, 'the user is not disabled');
    const refused = await login(SMOKE_USER.password);
    assert(
      refused.response.status === 401 && refused.json.code === 'InvalidCredentials',
      `the login of the disabled user answered HTTP ${refused.response.status}`,
    );
    assert((await patch({ enabled: true })).enabled === true, 'the user is not enabled again');
    const reset = await fetch(`${base}/password`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const resetJson = await reset.json();
    assert(
      reset.status === 200 && typeof resetJson.password === 'string',
      `the new password answered HTTP ${reset.status}: ${resetJson.code ?? ''}`,
    );
    const forced = await login(resetJson.password);
    assert(
      forced.response.status === 200 && forced.json.user.mustChangePassword === true,
      `the login with the generated password answered HTTP ${forced.response.status}`,
    );
    const blocked = await fetch(`${APP_API_URL}/api/models`, {
      headers: { accept: 'application/json', authorization: `Bearer ${forced.json.token}` },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(
      blocked.status === 403 && (await blocked.json()).code === 'PasswordChangeRequired',
      `a read before the forced change answered HTTP ${blocked.status}`,
    );
    const deleted = await fetch(base, {
      method: 'DELETE',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
    const afterDelete = await login(resetJson.password);
    assert(
      afterDelete.response.status === 401,
      `the login of the deleted user answered HTTP ${afterDelete.response.status}`,
    );
    const { json: tombstone } = await getJson(base);
    assert(
      typeof tombstone.deletedAt === 'string' && tombstone.enabled === false,
      'the tombstone is not marked deleted',
    );
    const { json: hidden } = await getJson(`${APP_API_URL}/api/users`);
    assert(
      !hidden.items.some((item) => item.id === SMOKE_USER.id),
      'the directory still lists the deleted user',
    );
    const { json: shown } = await getJson(`${APP_API_URL}/api/users?includeDeleted=true`);
    assert(
      shown.items.some((item) => item.id === SMOKE_USER.id && item.deletedAt !== undefined),
      'the directory does not show the tombstone on request',
    );
    const { json: me } = await getJson(`${APP_API_URL}/api/session`);
    // The password that the admin has, so that the suite and the GUI tests can still sign in when
    // the refusal is lost. A password that is set ends the admin's session all the same, so the
    // steps after this one that use it then fail too.
    const ownPassword = await fetch(`${APP_API_URL}/api/users/${me.user.id}/password`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ password: SMOKE_ADMIN_PASSWORD, mustChangePassword: false }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const ownPasswordJson = await ownPassword.json();
    assert(
      ownPassword.status === 400 && ownPasswordJson.code === 'OwnAccount',
      `the password of the admin's own account answered HTTP ${ownPassword.status} ${ownPasswordJson.code ?? ''}`,
    );
    const own = await fetch(`${APP_API_URL}/api/users/${me.user.id}`, {
      method: 'DELETE',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    const ownJson = await own.json();
    assert(
      own.status === 400 && ownJson.code === 'OwnAccount',
      `the delete of the admin's own account answered HTTP ${own.status} ${ownJson.code ?? ''}`,
    );
    return 'disabled (401), enabled, a generated password with the forced change (403), deleted (401, the tombstone), OwnAccount for the own password and the own delete';
  },
);

// The confirmation of a change of a way to sign in to an admin's own account (ADR-0017), by an admin
// of this step alone, as a new address of the suite's admin would lock the suite and the GUI tests
// out: a first password that a session begun with a code sets, and none begun through the provider;
// the refusals; and the sessions that a new address ends, but for the one that made it. A wrong
// password is given twice, as the fifth ends every session of the user.
await step(
  "app-api asks for the current password before an admin's own address changes or an identity is linked to it",
  async () => {
    const stamp = Date.now().toString(36);
    const email = `smoke-own-${stamp}@${SMOKE_MAIL_DOMAIN}`;
    const moved = `smoke-own-moved-${stamp}@${SMOKE_MAIL_DOMAIN}`;
    const password = 'a smoke password of their own';
    const created = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email, displayName: 'Smoke admin of one step', level: 'admin' }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const createdJson = await created.json();
    assert(
      created.status === 201,
      `the create of the admin answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
    );
    const own = `${APP_API_URL}/api/users/${createdJson.user.id}`;
    return withCleanUp(
      async () => {
        /** A call as this admin, whose token a new password and a new address replace. */
        let token = '';
        const call = async (method, url, body) => {
          const response = await fetch(url, {
            method,
            headers: {
              ...(body === undefined ? { accept: 'application/json' } : JSON_HEADERS),
              authorization: `Bearer ${token}`,
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
          });
          const text = await response.text();
          return {
            status: response.status,
            json: text === '' ? {} : JSON.parse(text),
            reissued: response.headers.get('x-webarchi-session'),
          };
        };
        const answers = (what, { status, json }, expected, code) => {
          assert(
            status === expected && (code === undefined || json.code === code),
            `${what} answered HTTP ${status} ${json.code ?? ''}`,
          );
        };
        const move = (more = {}) => call('PATCH', own, { email: moved, ...more });
        const link = (more = {}) =>
          call('POST', `${own}/identities`, {
            issuer: SMOKE_OIDC_ISSUER,
            subject: `smoke-own-${stamp}`,
            ...more,
          });

        // Through the provider, by an identity that the suite's admin links: no first password.
        const subject = `smoke-own-provided-${stamp}`;
        const provided = await linkIdentity(createdJson.user.id, subject);
        const { session } = await signInThroughProvider({ subject, claims: { email } });
        assert(session !== undefined, 'the sign-in through the provider set no session cookie');
        const through = await postSession(
          `${WEB_URL}/api/session/password`,
          { newPassword: password },
          { cookie: `${SESSION_COOKIE}=${session}`, origin: new URL(WEB_URL).origin },
        );
        assert(
          through.response.status === 403 && through.json.code === 'PasswordNotSet',
          `a first password through the provider answered HTTP ${through.response.status} ${through.json.code ?? ''}`,
        );
        const taken = await provided.unlink();
        assert(taken.status === 204, `the unlink answered HTTP ${taken.status}`);

        // Without a password the admin signs in by a code: neither change is made.
        const before = await mailMark({ to: email });
        const asked = Date.now();
        const requested = await postSession(`${APP_API_URL}/api/session/code`, { email });
        assert(requested.response.status === 202, 'the request for a code was refused');
        const code = await codeFor({ to: email, after: asked, except: before });
        const login = await postSession(`${APP_API_URL}/api/session/code/verify`, {
          email,
          code,
          bearer: true,
        });
        assert(login.response.status === 200, 'the sign-in with the code was refused');
        token = login.json.token;
        answers('an address without a password', await move(), 403, 'PasswordNotSet');
        answers('a link without a password', await link(), 403, 'PasswordNotSet');

        // The session begun with a code sets a first one, which both changes then ask for.
        const set = await call('POST', `${APP_API_URL}/api/session/password`, {
          newPassword: password,
        });
        answers('the first password', set, 200);
        token = set.json.token;
        answers('an address without the password', await move(), 401, 'InvalidCredentials');
        answers('a link without the password', await link(), 401, 'InvalidCredentials');
        const wrong = { currentPassword: 'not the password' };
        answers('an address with a wrong password', await move(wrong), 401, 'InvalidCredentials');
        answers('a link with a wrong password', await link(wrong), 401, 'InvalidCredentials');
        const named = await call('PATCH', own, { displayName: 'Smoke admin, renamed' });
        answers('the own display name', named, 200);
        assert(named.json.email === email, 'the address changed without the password');

        // The new address ends the other sessions; this one goes on with the token of the answer.
        const elsewhere = await signInAs(email, password);
        assert(elsewhere.response.status === 200, 'the second sign-in was refused');
        const done = await move({ currentPassword: password });
        answers('an address with the password', done, 200);
        assert(
          done.json.email === moved && done.json.emailVerified === false,
          `the address is ${JSON.stringify(done.json.email)}, verified: ${done.json.emailVerified}`,
        );
        const me = () => call('GET', `${APP_API_URL}/api/session`);
        for (const [what, before] of [
          ['the token of before the new address', token],
          ['the other session', elsewhere.json.token],
        ]) {
          token = before;
          answers(what, await me(), 401, 'Unauthenticated');
        }
        assert(done.reissued !== null, 'the new address answered no new token');
        token = done.reissued;
        const goesOn = await me();
        answers('the session that goes on', goesOn, 200);
        assert(goesOn.json.user.email === moved, 'the session names another address');
        const linked = await link({ currentPassword: password });
        answers('a link with the password', linked, 201);
        // The unlink gives no way to sign in: it asks for none, and ends the sessions.
        const unlinked = await call('DELETE', `${own}/identities/${linked.json.index}`);
        answers('the unlink', unlinked, 204);
        answers('the session after the unlink', await me(), 401, 'Unauthenticated');
        return '403 PasswordNotSet three times without a password; 401 InvalidCredentials without the current one and with a wrong one; 200 and 201 with it; the other session ended by the new address; the display name and the unlink without it';
      },
      async () => {
        const deleted = await fetch(own, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        assert(deleted.status === 204, `the delete of the admin answered HTTP ${deleted.status}`);
      },
    );
  },
);

// The access to models (ADR-0016, iteration 20 workset 6a): the owner's grant of a created model,
// the grant administrator's view of a model without a grant, giving oneself access visibly, the
// last owner kept, the grants that go with the model, and the cleanup.
await step(
  "app-api gives a model's creator its owner grant, shows the admin the grants but not the content, and keeps the last owner",
  async () => {
    const email = `smoke-owner-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const password = 'a smoke password for the owner';
    const created = await fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: 'Smoke owner',
        level: 'user',
        password,
        mustChangePassword: false,
      }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const createdJson = await created.json();
    assert(
      created.status === 201,
      `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
    );
    const userId = createdJson.user.id;
    return withCleanUp(
      async () => {
        const login = await signInAs(email, password);
        assert(login.response.status === 200, `the sign-in answered HTTP ${login.response.status}`);
        const authorization = `Bearer ${login.json.token}`;
        const model = await fetch(`${APP_API_URL}/api/models`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, authorization },
          body: JSON.stringify({ name: 'Smoke model with grants' }),
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        const modelJson = await model.json();
        assert(
          model.status === 201,
          `the create of the model answered HTTP ${model.status}: ${modelJson.code ?? ''}`,
        );
        const modelId = modelJson.id;
        const accessUrl = `${APP_API_URL}/api/models/${modelId}/access`;
        await withCleanUp(
          async () => {
            const { json: grants } = await getJson(accessUrl, { authorization });
            assert(
              grants.items.length === 1 &&
                grants.items[0].role === 'owner' &&
                grants.items[0].user.id === userId &&
                grants.items[0].grantedBy === login.json.user.iri,
              `the new model's grants are ${JSON.stringify(grants.items)}`,
            );
            // The admin (the suite's own session) sees the model without a role, and not its content.
            const { json: list } = await getJson(`${APP_API_URL}/api/models`);
            const listed = list.items.find((item) => item.id === modelId);
            assert(
              listed?.access.role === null && listed.access.manage === true,
              `the admin's list shows the model as ${JSON.stringify(listed?.access)}`,
            );
            const refused = await fetch(`${APP_API_URL}/api/models/${modelId}`, {
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(READ_BUDGET_MS),
            });
            const refusedJson = await refused.json();
            assert(
              refused.status === 403 &&
                refusedJson.code === 'Forbidden' &&
                refusedJson.required?.role === 'reader',
              `the admin's read answered HTTP ${refused.status} ${refusedJson.code ?? ''}`,
            );
            const lowered = await fetch(`${accessUrl}/${userId}`, {
              method: 'PUT',
              headers: JSON_HEADERS,
              body: JSON.stringify({ role: 'reader' }),
              signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
            });
            const loweredJson = await lowered.json();
            assert(
              lowered.status === 400 && loweredJson.code === 'LastOwner',
              `lowering the last owner answered HTTP ${lowered.status} ${loweredJson.code ?? ''}`,
            );
            const { json: me } = await getJson(`${APP_API_URL}/api/session`);
            const self = await fetch(`${accessUrl}/${me.user.id}`, {
              method: 'PUT',
              headers: JSON_HEADERS,
              body: JSON.stringify({ role: 'reader' }),
              signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
            });
            assert(self.status === 200, `the admin's own grant answered HTTP ${self.status}`);
            const { json: read } = await getJson(`${APP_API_URL}/api/models/${modelId}`);
            assert(
              read.access.role === 'reader' && read.access.manage === true,
              `the admin reads the model as ${JSON.stringify(read.access)}`,
            );
            const { json: after } = await getJson(accessUrl);
            assert(
              after.items.length === 2 &&
                after.items.some(
                  (item) =>
                    item.user.id === me.user.id &&
                    item.role === 'reader' &&
                    item.grantedBy === me.user.iri,
                ),
              `the grants after the admin's own are ${JSON.stringify(after.items)}`,
            );
            const adminDelete = await fetch(`${APP_API_URL}/api/models/${modelId}`, {
              method: 'DELETE',
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
            });
            const adminDeleteJson = await adminDelete.json();
            assert(
              adminDelete.status === 403 && adminDeleteJson.required?.role === 'owner',
              `the reader's delete answered HTTP ${adminDelete.status} ${adminDeleteJson.code ?? ''}`,
            );
          },
          async () => {
            const deleted = await fetch(`${APP_API_URL}/api/models/${modelId}`, {
              method: 'DELETE',
              headers: { authorization },
              signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
            });
            assert(deleted.status === 204, `the owner's delete answered HTTP ${deleted.status}`);
          },
        );
        // The grants went with the model; the cleanup finds what else is orphaned, if anything.
        const { json: gone } = await getJson(accessUrl);
        assert(gone.items.length === 0, `the deleted model still has ${gone.items.length} grants`);
        const cleanup = await fetch(`${APP_API_URL}/api/access/cleanup`, {
          method: 'POST',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        const cleanupJson = await cleanup.json();
        assert(
          cleanup.status === 200 && Number.isInteger(cleanupJson.removed),
          `the cleanup answered HTTP ${cleanup.status}: ${cleanupJson.code ?? ''}`,
        );
        return `owner grant, the admin's list and 403 with required, 400 LastOwner, a visible self-grant, 403 on the delete, the grants gone; cleanup removed ${cleanupJson.removed}`;
      },
      async () => {
        const removed = await fetch(`${APP_API_URL}/api/users/${userId}`, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        });
        if (removed.status !== 204) {
          console.warn(`warning: the delete of ${email} answered HTTP ${removed.status}`);
        }
      },
    );
  },
);

// The access matrix and the other checks of workset 6b: the owner's matrix model, shared with the
// reader and the editor, and a template of it; every route as every role; the list per role;
// the editor's provenance; the owner's grant of an import; two concurrent creates of one address;
// the limit on failed logins of one client at one address, also behind a forged X-Forwarded-For;
// the limits cleared on the host; and the admin's takeover.
const MATRIX = { modelId: undefined, templateId: undefined };
const roleFetch = (role, url, init = {}) =>
  fetch(url, {
    ...init,
    headers: {
      accept: 'application/json',
      ...init.headers,
      authorization: `Bearer ${ROLES[role]}`,
    },
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
const roleJson = async (role, url, init) => {
  const response = await roleFetch(role, url, init);
  /** @type {any} */
  const json = response.status === 204 ? undefined : await response.json();
  return { response, json };
};

await step(
  'the owner of the suite imports the matrix model, shares it with the reader and the editor, and saves a template of it',
  async () => {
    if (ROLES.owner === undefined) {
      return skip('no owner');
    }
    // The admin's token of the roles step died with "sign out everywhere" above; the suite's own
    // session signed in again, and the matrix uses that token.
    ROLES.admin = (await APP_API_SESSION.current()).token;
    const model = await roleJson(
      'owner',
      `${APP_API_URL}/api/models/import?fileName=SmokeMatrix.archimate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: matrixModelFile(),
      },
    );
    assert(
      model.response.status === 201,
      `the import answered HTTP ${model.response.status}: ${model.json.code ?? ''}`,
    );
    MATRIX.modelId = model.json.id;
    const image = await roleJson(
      'owner',
      `${APP_API_URL}/api/models/${MATRIX.modelId}/operations`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ operation: { type: 'addImage', ...MATRIX_IMAGE } }),
      },
    );
    assert(
      image.response.status === 200 && image.json.image === MATRIX_IMAGE.path,
      `the image answered HTTP ${image.response.status} ${JSON.stringify(image.json)}`,
    );
    for (const role of ['reader', 'editor']) {
      const given = await roleJson(
        'owner',
        `${APP_API_URL}/api/models/${MATRIX.modelId}/access/${ROLE_IDS[role]}`,
        { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ role }) },
      );
      assert(
        given.response.status === 200,
        `the grant of ${role} answered HTTP ${given.response.status}`,
      );
    }
    const template = await roleJson('owner', `${APP_API_URL}/api/templates`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        modelId: MATRIX.modelId,
        name: 'Smoke matrix template',
        thumbnails: [{ number: 1, png: MATRIX_IMAGE.data }],
      }),
    });
    assert(
      template.response.status === 201 && template.json.access.owner === true,
      `the template answered HTTP ${template.response.status}: ${template.json?.code ?? ''}`,
    );
    MATRIX.templateId = template.json.id;
    return `model ${MATRIX.modelId}, template ${MATRIX.templateId}`;
  },
);

if (MATRIX.modelId !== undefined && MATRIX.templateId !== undefined) {
  await accessMatrix({
    step,
    assert,
    anonymous,
    signInAgain: async (role) => {
      if (role === 'admin') {
        // The suite's own session is the admin's: it ended with the others.
        ROLES.admin = (await APP_API_SESSION.renew()).token;
      } else {
        await signRoleInAgain(ROLE_IDS[role]);
      }
    },
    appApiUrl: APP_API_URL,
    readBudgetMs: READ_BUDGET_MS,
    writeBudgetMs: IMPORT_BUDGET_MS,
    roles: ROLES,
    ids: {
      ...MATRIX_OBJECTS,
      modelId: MATRIX.modelId,
      templateId: MATRIX.templateId,
      number: '1',
      userId: ROLE_IDS.nobody,
      index: '0',
    },
  });
}

await step('app-api lists the matrix model to each role as the role sees it', async () => {
  if (MATRIX.modelId === undefined) {
    return skip('no matrix model');
  }
  const seen = {};
  for (const role of ['nobody', 'reader', 'editor', 'owner', 'modeladmin', 'admin']) {
    const { response, json } = await roleJson(role, `${APP_API_URL}/api/models`);
    assert(response.status === 200, `the list as ${role} answered HTTP ${response.status}`);
    seen[role] = json.items.find((item) => item.id === MATRIX.modelId)?.access;
  }
  assert(seen.nobody === undefined, 'a user without a grant sees the matrix model');
  assert(
    seen.reader?.role === 'reader' && seen.reader.manage === false,
    `the reader sees ${JSON.stringify(seen.reader)}`,
  );
  assert(seen.editor?.role === 'editor', `the editor sees ${JSON.stringify(seen.editor)}`);
  assert(
    seen.owner?.role === 'owner' && seen.owner.manage === true,
    `the owner sees ${JSON.stringify(seen.owner)}`,
  );
  for (const role of ['modeladmin', 'admin']) {
    assert(
      seen[role]?.role === null && seen[role].manage === true,
      `${role} sees ${JSON.stringify(seen[role])}`,
    );
  }
  const templates = await roleJson('nobody', `${APP_API_URL}/api/templates`);
  const listed = templates.json.items.find((item) => item.id === MATRIX.templateId);
  assert(
    listed?.access.owner === false && listed.access.manage === false,
    `a user sees the template as ${JSON.stringify(listed?.access)}`,
  );
  return 'nobody: hidden; reader, editor, owner: their role; model admin and admin: no role, manage';
});

await step(
  'a paste that names the matrix model as the model copied from gets its image as its editor, and not without a grant or as its reader',
  async () => {
    if (MATRIX.modelId === undefined) {
      return skip('no matrix model');
    }
    // A model that a request names in its body is authorised like the one in its path (#289):
    // the paste reads the images of its snapshot from the model that the snapshot names, for a
    // caller with the role of a copy on it, and leaves them out otherwise.
    const path = 'images/smoke-paste.png';
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const added = await roleJson(
      'owner',
      `${APP_API_URL}/api/models/${MATRIX.modelId}/operations`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          operation: { type: 'addImage', path, data: png.toString('base64') },
        }),
      },
    );
    assert(
      added.response.status === 200 && added.json.image === path,
      `the owner's image answered HTTP ${added.response.status} ${JSON.stringify(added.json)}`,
    );
    const seen = {};
    for (const role of ['nobody', 'reader', 'editor']) {
      const own = await roleJson(role, `${APP_API_URL}/api/models`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: `Smoke paste target of ${role}` }),
      });
      assert(own.response.status === 201, `the create answered HTTP ${own.response.status}`);
      await withCleanUp(
        async () => {
          const search = await roleJson(
            role,
            `${APP_API_URL}/api/models/${own.json.id}/search?views=true`,
          );
          const view = search.json.matches?.find((match) => match.kind === 'view');
          assert(view !== undefined, `the new model of ${role} shows no view`);
          const pasted = await roleJson(
            role,
            `${APP_API_URL}/api/models/${own.json.id}/operations`,
            {
              method: 'POST',
              headers: JSON_HEADERS,
              body: JSON.stringify({
                operation: {
                  type: 'paste',
                  view: view.id,
                  snapshot: {
                    model: MATRIX.modelId,
                    viewClass: 'ArchimateDiagramModel',
                    objects: [
                      {
                        eClass: 'DiagramModelImage',
                        id: 'smoke-paste',
                        imagePath: path,
                        bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
                      },
                    ],
                    connections: [],
                    concepts: [],
                    profiles: [],
                  },
                  offset: { x: 0, y: 0 },
                },
              }),
            },
          );
          assert(
            pasted.response.status === 200 && pasted.json.pasted?.length === 1,
            `the paste as ${role} answered HTTP ${pasted.response.status} ${JSON.stringify(pasted.json)}`,
          );
          const image = await roleFetch(
            role,
            `${APP_API_URL}/api/models/${own.json.id}/image?path=${encodeURIComponent(path)}`,
          );
          seen[role] = image.status;
          await image.arrayBuffer();
        },
        async () => {
          const removed = await roleFetch(role, `${APP_API_URL}/api/models/${own.json.id}`, {
            method: 'DELETE',
          });
          if (removed.status !== 204) {
            console.warn(
              `warning: the delete of the paste target of ${role} answered HTTP ${removed.status}`,
            );
          }
        },
      );
    }
    assert(
      seen.nobody === 404 && seen.reader === 404 && seen.editor === 200,
      `the image in the own model answered ${JSON.stringify(seen)}`,
    );
    return 'the editor: copied; a user without a grant and the reader: left out';
  },
);

await step(
  "the editor's edit names the editor as the model's last change and as x-on-behalf-of in Trilibre's audit line",
  async () => {
    if (MATRIX.modelId === undefined || ROLES.editor === undefined) {
      return skip('no matrix model');
    }
    const stepStarted = Date.now();
    const { json: before } = await roleJson(
      'editor',
      `${APP_API_URL}/api/models/${MATRIX.modelId}`,
    );
    const edited = await roleJson(
      'editor',
      `${APP_API_URL}/api/models/${MATRIX.modelId}/operations`,
      {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          operation: {
            type: 'rename',
            target: { kind: 'model' },
            name: 'Smoke matrix model, renamed by the editor',
            expected: before.version,
          },
        }),
      },
    );
    assert(
      edited.response.status === 200 && edited.json.lastChange?.by === ROLE_IRIS.editor,
      `the edit answered HTTP ${edited.response.status}, last changed by ${edited.json?.lastChange?.by}`,
    );
    const applies = clientCertificatesApply();
    if (applies !== true) {
      return `the model names the editor; the audit log is not checked: ${applies}`;
    }
    const entries = parseAuditLines(readHealthyDataLog('test')).filter(
      (entry) =>
        entry.event === 'request' &&
        entry.client === 'webarchi-app-api' &&
        (entry.time === undefined || entry.time >= stepStarted - 1_000),
    );
    assert(
      entries.some((entry) => entry.onBehalfOf === ROLE_IRIS.editor),
      `no audit line since this step names ${ROLE_IRIS.editor} as onBehalfOf`,
    );
    return 'the model and the audit log name the editor';
  },
);

// The event streams of open models (ADR-0019), through the web: the reader hears the editor's
// edit, the editor's own stream does not, a grant taken away and the model's deletion end them.
await modelEventsSmoke({
  step,
  assert,
  skip,
  anonymous,
  webUrl: WEB_URL,
  budgetMs: IMPORT_BUDGET_MS,
  roles: ROLES,
  roleIds: ROLE_IDS,
  roleIris: ROLE_IRIS,
});

await step(
  "a model the owner imports is the owner's, with the grant in the import's batch",
  async () => {
    if (ROLES.owner === undefined) {
      return skip('no owner');
    }
    const bytes = readFileSync(MODEL_FILES.archisurance.path);
    const imported = await roleJson(
      'owner',
      `${APP_API_URL}/api/models/import?fileName=${encodeURIComponent('Archisurance.archimate')}`,
      { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes },
    );
    assert(
      imported.response.status === 201,
      `the import answered HTTP ${imported.response.status}`,
    );
    await withCleanUp(
      async () => {
        const { json: grants } = await roleJson(
          'owner',
          `${APP_API_URL}/api/models/${imported.json.id}/access`,
        );
        assert(
          grants.items.length === 1 &&
            grants.items[0].role === 'owner' &&
            grants.items[0].user.id === ROLE_IDS.owner,
          `the imported model's grants are ${JSON.stringify(grants.items)}`,
        );
      },
      async () => {
        const deleted = await roleFetch('owner', `${APP_API_URL}/api/models/${imported.json.id}`, {
          method: 'DELETE',
        });
        assert(deleted.status === 204, `the owner's delete answered HTTP ${deleted.status}`);
      },
    );
    return 'one owner grant, by and to the importer';
  },
);

await step('two concurrent creates of one address give one user and one EmailTaken', async () => {
  const email = `smoke-twice-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
  const create = () =>
    fetch(`${APP_API_URL}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: 'Twice',
        level: 'user',
        password: 'a twice password 1234',
      }),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
  const answers = await Promise.all([create(), create()]);
  const bodies = await Promise.all(answers.map((answer) => answer.json()));
  const statuses = answers.map((answer) => answer.status).sort();
  assert(
    statuses.join(',') === '201,409' && bodies.some((body) => body.code === 'EmailTaken'),
    `the two creates answered HTTP ${statuses.join(' and ')}: ${bodies.map((body) => body.code ?? 'ok').join(', ')}`,
  );
  const created = bodies.find((body) => body.user !== undefined);
  const deleted = await fetch(`${APP_API_URL}/api/users/${created.user.id}`, {
    method: 'DELETE',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
  return `201 and 409 ${bodies.find((body) => body.code)?.code}`;
});

await step(
  'five wrong passwords at a throw-away address refuse their client for the minute, also behind a forged X-Forwarded-For, and no other client',
  async () => {
    const email = `smoke-throwaway-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const attempt = (headers = {}) =>
      fetch(`${APP_API_URL}/api/session`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, ...headers },
        body: JSON.stringify({ email, password: 'not the password', bearer: true }),
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      });
    for (let count = 1; count <= 5; count++) {
      const response = await attempt();
      const json = await response.json();
      assert(
        response.status === 401 && json.code === 'InvalidCredentials',
        `attempt ${count} answered HTTP ${response.status} ${json.code ?? ''}`,
      );
    }
    const sixth = await attempt();
    const sixthJson = await sixth.json();
    // Retry-After counts the seconds left of the minute, so it may already be below 60.
    const retryAfter = Number(sixth.headers.get('retry-after'));
    assert(
      sixth.status === 429 &&
        sixthJson.code === 'TooManyAttempts' &&
        retryAfter >= 1 &&
        retryAfter <= 60,
      `the sixth attempt answered HTTP ${sixth.status} ${sixthJson.code ?? ''} (Retry-After ${sixth.headers.get('retry-after')})`,
    );
    const forged = await attempt({ 'x-forwarded-for': '203.0.113.7' });
    assert(
      forged.status === 429,
      `the attempt behind a forged X-Forwarded-For answered HTTP ${forged.status}`,
    );
    // Another client, as the smoke stack's trusted proxy, the web container's loopback, names it:
    // its attempts are its own, whatever the first one did at the address (#296). Its address is
    // this step's own, as the web's rate and the app-api's limits count by it.
    const web = serviceContainer('test', 'web');
    assert(web !== null, 'the smoke stack runs no web');
    const elsewhere = execFileSync(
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
        'X-Forwarded-For: 203.0.113.30',
        '--header',
        'Content-Type: application/json',
        '--data',
        JSON.stringify({ email, password: 'not the password', bearer: true }),
        'https://127.0.0.1/api/session',
      ],
      { encoding: 'utf8', timeout: 30_000 },
    ).trim();
    assert(elsewhere === '401', `the attempt of another client answered HTTP ${elsewhere}`);
    return `5 x 401 InvalidCredentials, then 429 TooManyAttempts with Retry-After ${String(retryAfter)}, also when forged; 401 for another client`;
  },
);

// The way on the host (#296): the app-api alone restarts, and its limits are gone with its memory.
await step(
  'pnpm stack:test:clear-limits clears the limits on signing in, and ends no session',
  async () => {
    const email = `smoke-cleared-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    // Three code requests refuse the fourth for a quarter of an hour, longer than this step takes.
    const request = async () => {
      const response = await fetch(
        `${APP_API_URL}/api/session/code`,
        anonymous({
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ email }),
          signal: AbortSignal.timeout(READ_BUDGET_MS),
        }),
      );
      await response.json();
      return response.status;
    };
    const before = [await request(), await request(), await request(), await request()];
    assert(
      before.join(',') === '202,202,202,429',
      `the code requests before answered HTTP ${before.join(', ')}`,
    );
    const { token } = await APP_API_SESSION.current();
    // Not a synchronous call, which would keep this process from seeing that the app-api closes the
    // connections it holds open: the next call would then go out on a closed one. A command that
    // fails rejects with what it said.
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [join(REPO_ROOT, 'scripts', 'stack.mjs'), 'test', 'clear-limits'],
      { timeout: 180_000 },
    );
    const after = await request();
    assert(after === 202, `the code request after answered HTTP ${after}`);
    const session = await fetch(`${APP_API_URL}/api/session`, {
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(READ_BUDGET_MS),
    });
    assert(session.status === 200, `the session from before answered HTTP ${session.status}`);
    return `3 x 202 and 429 before, 202 after; ${stdout.trim().split('\n').at(-1)}`;
  },
);

await step('the admin takes over the models a deleted user owned alone', async () => {
  const email = `smoke-leaver-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
  const password = 'a leaver password 1234';
  const created = await fetch(`${APP_API_URL}/api/users`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      email,
      displayName: 'Leaver',
      level: 'user',
      password,
      mustChangePassword: false,
    }),
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  const createdJson = await created.json();
  assert(created.status === 201, `the create of the user answered HTTP ${created.status}`);
  const login = await signInAs(email, password);
  assert(login.response.status === 200, `the sign-in answered HTTP ${login.response.status}`);
  const model = await fetch(`${APP_API_URL}/api/models`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, authorization: `Bearer ${login.json.token}` },
    body: JSON.stringify({ name: 'Smoke model of a leaver' }),
    signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
  });
  const modelJson = await model.json();
  assert(model.status === 201, `the create of the model answered HTTP ${model.status}`);
  await withCleanUp(
    async () => {
      const { json: owned } = await getJson(`${APP_API_URL}/api/users/${createdJson.user.id}`);
      assert(
        owned.ownedModels?.some((item) => item.id === modelJson.id) === true,
        `the user's owned models are ${JSON.stringify(owned.ownedModels)}`,
      );
      const deleted = await fetch(`${APP_API_URL}/api/users/${createdJson.user.id}`, {
        method: 'DELETE',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
      const { json: grants } = await getJson(`${APP_API_URL}/api/models/${modelJson.id}/access`);
      assert(
        grants.items.length === 1 &&
          grants.items[0].user.id === ROLE_IDS.admin &&
          grants.items[0].role === 'owner' &&
          grants.items[0].grantedBy === ROLE_IRIS.admin,
        `the grants after the deletion are ${JSON.stringify(grants.items)}`,
      );
      const { json: read } = await getJson(`${APP_API_URL}/api/models/${modelJson.id}`);
      assert(
        read.access.role === 'owner',
        `the admin reads the model as ${JSON.stringify(read.access)}`,
      );
    },
    async () => {
      const removed = await fetch(`${APP_API_URL}/api/models/${modelJson.id}`, {
        method: 'DELETE',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      if (removed.status !== 204) {
        console.warn(`warning: the delete of ${modelJson.id} answered HTTP ${removed.status}`);
      }
    },
  );
  return 'the admin owns the model, by their own grant';
});

await step(
  'the owner deletes the template and the matrix model, and their grants go with them',
  async () => {
    if (MATRIX.modelId === undefined) {
      return skip('no matrix model');
    }
    if (MATRIX.templateId !== undefined) {
      const template = await roleFetch(
        'owner',
        `${APP_API_URL}/api/templates/${MATRIX.templateId}`,
        {
          method: 'DELETE',
        },
      );
      assert(
        template.status === 204,
        `the delete of the template answered HTTP ${template.status}`,
      );
    }
    const model = await roleFetch('owner', `${APP_API_URL}/api/models/${MATRIX.modelId}`, {
      method: 'DELETE',
    });
    assert(model.status === 204, `the delete of the model answered HTTP ${model.status}`);
    const { json: grants } = await getJson(`${APP_API_URL}/api/models/${MATRIX.modelId}/access`);
    assert(grants.items.length === 0, `${grants.items.length} grants are left`);
    const cleanup = await fetch(`${APP_API_URL}/api/access/cleanup`, {
      method: 'POST',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    const cleanupJson = await cleanup.json();
    assert(cleanup.status === 200, `the cleanup answered HTTP ${cleanup.status}`);
    return `no grants left; the cleanup removed ${cleanupJson.removed}`;
  },
);

// Templates (iteration 17): Save As Template of the demo model, the list, a thumbnail, the
// download and upload of the .architemplate file, a new model from the template and from the
// file, a rename, and the deletes, which leave no template behind.
await step('app-api saves the demo model as a template and makes a new model from it', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const json = async (url, method, body) => {
    const response = await fetch(`${APP_API_URL}${url}`, {
      method,
      // A request without a body has no media type: Fastify refuses an empty JSON body.
      headers:
        body === undefined
          ? { accept: 'application/json' }
          : { 'content-type': 'application/json', accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
    });
    return { response, json: response.status === 204 ? undefined : await response.json() };
  };
  const started = performance.now();
  const saved = await json('/api/templates', 'POST', {
    modelId: DEMO_MODEL_ID,
    name: 'Smoke template',
    description: 'From the demo model',
    thumbnails: [{ number: 1, png: png.toString('base64') }],
  });
  assert(
    saved.response.status === 201,
    `the save answered HTTP ${saved.response.status}: ${saved.json.code ?? ''}`,
  );
  const saveMs = performance.now() - started;
  const template = saved.json;
  const templates = [template.id];
  await withCleanUp(
    async () => {
      const { json: list } = await getJson(`${APP_API_URL}/api/templates`);
      assert(
        list.items.some((item) => item.id === template.id),
        'the template is not listed',
      );
      const { json: models } = await getJson(`${APP_API_URL}/api/models`);
      assert(
        !models.items.some((item) => item.id === template.id),
        'the template is listed as a model',
      );
      const { body: thumbnail } = await get(
        `${APP_API_URL}/api/templates/${template.id}/thumbnails/1`,
        {
          accept: 'image/png',
        },
      );
      assert(thumbnail.length > 0, 'the thumbnail is empty');

      const download = await fetch(`${APP_API_URL}/api/templates/${template.id}/export`, {
        signal: AbortSignal.timeout(READ_BUDGET_MS),
      });
      assert(download.ok, `the download answered HTTP ${download.status}`);
      const bytes = new Uint8Array(await download.arrayBuffer());
      const file = readTemplate(bytes);
      assert(file.manifest.name === 'Smoke template', 'the manifest has another name');
      assert(
        loadArchimateFile(file.modelFile).modelCheck.length === 0,
        "Archi's checker refuses the template's model",
      );

      const upload = await fetch(
        `${APP_API_URL}/api/templates/import?fileName=smoke.architemplate`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
          body: bytes,
          signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
        },
      );
      const uploaded = await upload.json();
      assert(
        upload.status === 201,
        `the upload answered HTTP ${upload.status}: ${uploaded.code ?? ''}`,
      );
      templates.push(uploaded.id);

      const renamed = await json(`/api/templates/${uploaded.id}`, 'PATCH', { name: 'Renamed' });
      assert(renamed.json.name === 'Renamed', 'the rename did not take');

      const created = await json('/api/models', 'POST', { templateId: template.id });
      assert(
        created.response.status === 201,
        `the new model answered HTTP ${created.response.status}`,
      );
      storedModels.push(created.json.id);
      assert(
        created.json.name === '(new) Archisurance',
        `the new model is called ${created.json.name}`,
      );
      const { bytes: exported } = await exportModel(created.json.id);
      assert(
        loadArchimateFile(exported).modelCheck.length === 0,
        "Archi's checker refuses the new model",
      );

      const opened = await importModel(bytes, 'smoke.architemplate');
      assert(opened.response.status === 201, `the open answered HTTP ${opened.response.status}`);
      assert(
        opened.json.name === '(new) Archisurance',
        `the opened model is called ${opened.json.name}`,
      );
    },
    async () => {
      for (const id of templates) {
        const deleted = await json(`/api/templates/${id}`, 'DELETE');
        assert(
          deleted.response.status === 204,
          `the delete of template ${id} answered HTTP ${deleted.response.status}`,
        );
      }
    },
  );
  const { json: after } = await getJson(`${APP_API_URL}/api/templates`);
  assert(
    !after.items.some((item) => templates.includes(item.id)),
    'a deleted template is still listed',
  );
  return `save ${Math.round(saveMs)} ms`;
});

// The suite leaves the smoke stack with the demo model only, as it found it.
await step('app-api deletes the models that the suite imported', async () => {
  const durations = [];
  for (const id of storedModels) {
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
      const self = await fetch(`${APP_API_URL}/api/models/${id}/access/${ROLE_IDS.admin}`, {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ role: 'owner' }),
        signal: AbortSignal.timeout(IMPORT_BUDGET_MS),
      });
      assert(self.status === 200, `the admin's own grant on ${id} answered HTTP ${self.status}`);
      response = await remove();
    }
    assert(response.status === 204, `the delete of ${id} answered HTTP ${response.status}`);
    durations.push(performance.now() - started);
  }
  const { json } = await getJson(`${APP_API_URL}/api/models`);
  const left = json.items.filter((item) => storedModels.includes(item.id));
  assert(left.length === 0, `${left.length} deleted models are still listed`);
  assert(
    json.items.some((item) => item.id === DEMO_MODEL_ID),
    'the demo model is no longer listed',
  );
  return `${storedModels.length} models, the slowest in ${Math.round(Math.max(...durations))} ms`;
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
