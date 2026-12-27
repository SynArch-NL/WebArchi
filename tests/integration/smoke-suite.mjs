// Smoke suite against the webarchi-smoke stack (docs/testing.md).
// Checks that Trilibre runs the current origin/main, that the stack installed the profile `demo` (the
// semantic assets and the demo model) and the dataset conforms to the shapes, and that the chain
// web -> app-api -> Trilibre works. It imports models, works on them, and deletes them again: the
// smoke stack keeps the demo model only.
//
// This file is the order of the run, its floor, and its verdict. The steps are in the modules under
// smoke/, which take a context with a client per caller (docs/testing.md, "How the suite is built";
// #322), and in read-smoke.mjs and operations-smoke.mjs.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadArchimateFile, writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import { installSession } from '../../scripts/lib/app-api-session.mjs';
import { healthyDataAccess, trustStackRoot } from '../../scripts/lib/healthydata-access.mjs';
import { REPO_ROOT } from '../../scripts/lib/healthydata.mjs';
import { assert, createRunner, verdict } from '../../scripts/lib/smoke-runner.mjs';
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
import { appApiSteps, unknownModelStep } from './smoke/app-api.mjs';
import { createContext } from './smoke/context.mjs';
import { auditSteps, datasetSteps, editedDatasetStep } from './smoke/dataset.mjs';
import { exchangeSteps } from './smoke/exchange.mjs';
import { databaseSteps, healthyDataSteps } from './smoke/healthydata.mjs';
import { importSteps } from './smoke/imports.mjs';
import {
  matrixModelEndStep,
  matrixModelRoleSteps,
  matrixModelStep,
} from './smoke/matrix-model.mjs';
import { modelEventSteps } from './smoke/model-events.mjs';
import { MODEL_FILES, deleteModelsStep, newModelStep } from './smoke/models.mjs';
import { refusalSteps } from './smoke/refusals.mjs';
import { roleSteps } from './smoke/roles.mjs';
import { sessionSteps } from './smoke/sessions.mjs';
import { signInLimitSteps } from './smoke/sign-in-limits.mjs';
import { singleSignOnSteps } from './smoke/single-sign-on.mjs';
import { templateStep } from './smoke/templates.mjs';
import { concurrentCreateStep, ownAccountStep, userSteps } from './smoke/users.mjs';
import { webClientSteps, webImportLogStep } from './smoke/web-container.mjs';
import { webModelSteps, webSteps } from './smoke/web.mjs';

const WEB_URL = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274';
const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
/** The `fetch` of the process, which the clients of the context send through. */
const PLAIN_FETCH = globalThis.fetch;
/**
 * Every route of the app-api but the public ones needs a session (ADR-0016). A step in a module under
 * smoke/ calls through the client of its caller. For the read and the operations smoke, the global
 * `fetch` is patched until they take a client too (#322): their calls to the app-api, through the
 * web's /api included, carry the token of the reader or the editor while its smoke runs (`useToken`).
 */
const APP_API_SESSION = installSession({ appApiUrl: APP_API_URL, webUrl: WEB_URL });
/**
 * Trilibre of the smoke stack and its root, which every `fetch` of the suite trusts, and the client
 * certificate of the test scripts `webarchi-smoke` (scripts/lib/healthydata-access.mjs, ADR-0015).
 */
const HEALTHYDATA = healthyDataAccess('test');
const STACK_ROOT_TRUSTED = trustStackRoot(HEALTHYDATA);
if (HEALTHYDATA.problem !== undefined) {
  console.warn(`warning: ${HEALTHYDATA.problem}`);
}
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
  healthyDataUrl: HEALTHYDATA.url,
  readBudgetMs: READ_BUDGET_MS,
  writeBudgetMs: IMPORT_BUDGET_MS,
  caFile: HEALTHYDATA.caFile,
  rootTrusted: STACK_ROOT_TRUSTED,
  scriptsCertificate: SCRIPTS_CERTIFICATE,
  certificateProblem: HEALTHYDATA.problem,
  adminSession: APP_API_SESSION,
});
/** The tokens by role, for the read and the operations smoke. */
const { tokens: ROLES } = context.roles;

/**
 * A model that the imports gave, or undefined: the read and the operations smoke take its ID here, and
 * not in their steps, until they take the context (#322).
 * @param {'archisurance' | 'kitchenSink'} name
 */
function importedModel(name) {
  const model = context.shared.withdraw(name);
  if (model !== undefined) {
    context.shared.give(name, model);
  }
  return model;
}

await healthyDataSteps(context);
await databaseSteps(context);
await datasetSteps(context);
await appApiSteps(context);

// The two imported models, which most parts after them work on, first.
await importSteps(context);
await exchangeSteps(context);
await refusalSteps(context);
await unknownModelStep(context);

// The roles sign in before every part that calls as one of them.
await roleSteps(context);
await singleSignOnSteps(context);
await readerAccessStep(context);

// The read smoke: every read route on the demo model and on the imported kitchen sink, against
// their files, with a dataset fingerprint around it (read-smoke.mjs), as the reader.
const kitchenSink = importedModel('kitchenSink');
const asReader =
  ROLES.reader === undefined ? () => undefined : APP_API_SESSION.useToken(ROLES.reader);
await readSmoke({
  step,
  assert,
  appApiUrl: APP_API_URL,
  healthyDataUrl: HEALTHYDATA.url,
  healthyDataDispatcher: () => SCRIPTS_CERTIFICATE?.dispatcher(),
  readBudgetMs: READ_BUDGET_MS,
  models: [
    {
      label: 'the demo model',
      id: DEMO_MODEL_ID,
      ...loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path)),
    },
    ...(kitchenSink === undefined
      ? []
      : [
          {
            label: 'the imported kitchen sink',
            id: kitchenSink.id,
            ...loadArchimateFile(readFileSync(MODEL_FILES.kitchenSink.path)),
          },
        ]),
  ],
}).finally(asReader);

// The operations smoke: edits of the imported Archisurance, never of the demo model, outside the
// fingerprint window of the read smoke (operations-smoke.mjs), as the editor, whom the admin makes
// an editor of the imported Archisurance first; the models the editor imports are the editor's,
// which the cleanup takes into account.
await editorAccessStep(context);
const archisurance = importedModel('archisurance');
if (archisurance !== undefined) {
  const asEditor =
    ROLES.editor === undefined ? () => undefined : APP_API_SESSION.useToken(ROLES.editor);
  await operationsSmoke({
    step,
    assert,
    appApiUrl: APP_API_URL,
    writeBudgetMs: IMPORT_BUDGET_MS,
    modelId: archisurance.id,
    model: loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path)).model,
    load: (bytes) => loadArchimateFile(bytes).model,
    loadFile: (bytes) => loadArchimateFile(bytes),
    importModel: (bytes, fileName) =>
      context.models.importModel(context.clients.editor, bytes, fileName),
    save: (model) => writeArchimateFile(model),
  }).finally(asEditor);
}

await editedDatasetStep(context);
await webSteps(context);
await webClientSteps(context);
await webModelSteps(context);
await webImportLogStep(context);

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
await deleteModelsStep(context);
await auditSteps(context);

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
