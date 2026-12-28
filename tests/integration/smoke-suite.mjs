// Smoke suite against the webarchi-smoke stack (docs/testing.md).
// Checks that Trilibre runs the current origin/main, that the stack installed the profile `demo` (the
// semantic assets and the demo model) and the dataset conforms to the shapes, and that the chain
// web -> app-api -> Trilibre works. It imports models, works on them, and deletes them again: the
// smoke stack keeps the demo model only.
//
// This file is the order of the run, its floor, and its verdict. The steps are in the modules under
// smoke/, which take a context with a client per caller (docs/testing.md, "How the suite is built";
// #322).
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createSession } from '../../scripts/lib/app-api-session.mjs';
import { healthyDataAccess, trustStackRoot } from '../../scripts/lib/healthydata-access.mjs';
import { REPO_ROOT } from '../../scripts/lib/healthydata.mjs';
import { createRunner, verdict } from '../../scripts/lib/smoke-runner.mjs';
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
import { deleteModelsStep, newModelStep } from './smoke/models.mjs';
import { operationsSmokeSteps } from './smoke/operations-smoke.mjs';
import { readSmokeSteps } from './smoke/read-smoke.mjs';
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

// eslint-disable-next-line no-restricted-globals -- the one place that hands it to the suite's clients
const send = fetch;
/** What the modules of the suite under smoke/ work with (#322). */
const context = createContext({
  step,
  fetch: send,
  appApiUrl: APP_API_URL,
  webUrl: WEB_URL,
  healthyDataUrl: HEALTHYDATA.url,
  readBudgetMs: READ_BUDGET_MS,
  writeBudgetMs: IMPORT_BUDGET_MS,
  caFile: HEALTHYDATA.caFile,
  rootTrusted: STACK_ROOT_TRUSTED,
  scriptsCertificate: SCRIPTS_CERTIFICATE,
  certificateProblem: HEALTHYDATA.problem,
  adminSession: createSession({ appApiUrl: APP_API_URL, fetch: send }),
});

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
// their files, with a dataset fingerprint around it, as the reader.
await readSmokeSteps(context);

// The operations smoke: edits of the imported Archisurance, never of the demo model, outside the
// fingerprint window of the read smoke, as the editor, whom the admin makes an editor of the imported
// Archisurance first; the models the editor imports are the editor's, which the cleanup takes into
// account.
await editorAccessStep(context);
await operationsSmokeSteps(context);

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
