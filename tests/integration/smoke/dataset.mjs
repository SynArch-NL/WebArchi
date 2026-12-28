// What Trilibre holds and answers: its validation, its contract, the installed profile, and the whole
// dataset against the shapes, at the start, after the imports and edits, and after the deletes. And
// what it wrote down of the suite's writes.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  HealthyDataClient,
  describeState,
  isCurrent,
  readInstallationState,
} from '../../../packages/semantic-install/src/index.ts';
import {
  checkAuditCredentials,
  parseAuditLines,
  readHealthyDataLog,
} from '../../../scripts/lib/healthydata-certificates.mjs';
import {
  OPENAPI_SNAPSHOT_PATH,
  compareSnapshots,
  renderSnapshot,
} from '../../../scripts/lib/healthydata-openapi.mjs';
import { REPO_ROOT } from '../../../scripts/lib/healthydata.mjs';
import { assert, skip } from '../../../scripts/lib/smoke-runner.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

const AM = 'https://synarch.nl/ns/archimate#';
const MDL = 'https://synarch.nl/ns/modelling#';
const SHAPES = 'https://synarch.nl/ns/shapes#';
const ACC = 'https://synarch.nl/ns/access#';

/**
 * Validates the whole dataset against the installed shapes (`POST /validation/dataset`).
 * @param {SmokeContext} context
 */
async function auditDataset({ healthyDataUrl, readBudgetMs, clients: { scripts } }) {
  const started = performance.now();
  const response = await scripts.fetch(`${healthyDataUrl}/validation/dataset`, {
    method: 'POST',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(readBudgetMs),
  });
  assert(response.ok, `dataset validation answered HTTP ${response.status}`);
  const report = /** @type {any} */ (await response.json());
  assert(
    report.valid === true,
    `dataset does not conform: ${JSON.stringify(report.errors?.slice(0, 3))}`,
  );
  return `valid in ${Math.round(performance.now() - started)} ms`;
}

/**
 * The steps of what is installed.
 * @param {SmokeContext} context
 */
export async function datasetSteps(context) {
  const { step, healthyDataUrl, fetchWithOwnCredentials, clients } = context;
  const { anonymous, scripts } = clients;

  await step('Trilibre offers SHACL Core 1.0 validation', async () => {
    const { json } = await scripts.getJson(`${healthyDataUrl}/validation/capabilities`);
    assert(json.profile === 'SHACL Core 1.0', `unexpected profile ${JSON.stringify(json.profile)}`);
    return `${json.engine} ${json.engineVersion}, max ${json.limits?.maxDataTriples} triples`;
  });

  // The generated Trilibre client is only as good as its snapshot of the contract
  // (scripts/healthydata-contract.mjs); the daily CI run reports a change of Trilibre `main`.
  await step("Trilibre's contract equals the snapshot of the generated client", async () => {
    const { json } = await anonymous.getJson(`${healthyDataUrl}/docs/openapi.json`);
    const path = join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH);
    const difference = compareSnapshots(
      readFileSync(path, 'utf8'),
      await renderSnapshot(json, path),
    );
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

  await step('the semantic assets are installed', async () => {
    const { response, json: found } = await scripts.postJson(
      `${healthyDataUrl}/triples/subjects/search`,
      {
        patterns: [
          {
            predicate: {
              termType: 'iri',
              value: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
            },
            objects: [{ termType: 'iri', value: `${AM}Viewpoint` }],
          },
        ],
        includeMetadata: false,
        limit: 100,
      },
    );
    assert(response.ok, `subject search answered HTTP ${response.status}`);
    const viewpoints = found.items.length;
    assert(viewpoints === 25, `expected 25 viewpoints, found ${viewpoints}`);

    /**
     * @param {string} subject
     * @param {string} predicate
     */
    const objectOf = async (subject, predicate) => {
      const { json: triples } = await scripts.getJson(
        `${healthyDataUrl}/triples?${new URLSearchParams({ subjectType: 'uri', subjectValue: subject, limit: '100' })}`,
      );
      return triples.items.find(
        (/** @type {any} */ triple) => triple.predicate.rawValue === predicate,
      )?.object.rawValue;
    };
    const rule = `${AM}RelationshipRule-BusinessActor-BusinessRole`;
    const keys = await objectOf(rule, `${AM}relationshipKeys`);
    assert(keys === 'fiotv', `unexpected relationship keys for ${rule}`);

    // The mdl: vocabulary and the shapes of the tool structure (ADR-0007).
    const folderType = await objectOf(
      `${MDL}FolderType-business`,
      'http://www.w3.org/2004/02/skos/core#notation',
    );
    assert(
      folderType === 'business',
      `unexpected notation ${folderType} of mdl:FolderType-business`,
    );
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
    return `${viewpoints} viewpoints, BusinessActor -> BusinessRole "${keys}", mdl: vocabulary and model shapes, acc: vocabulary and access shapes`;
  });

  await step('the installation profile demo is current', async () => {
    // Read-only: the installer's own comparison of the stored triples with the profile.
    const state = await readInstallationState(
      new HealthyDataClient(healthyDataUrl, {
        fetch: fetchWithOwnCredentials,
        clientCertificate: scripts.certificate,
      }),
      'demo',
    );
    assert(isCurrent(state), describeState(state).join(' '));
    // What that verdict rests on, each by itself (#325): a verdict that said yes too easily would
    // pass the line above, as this step and the installer ask the same function.
    for (const [name, part] of /** @type {const} */ ([
      ['assets', state.assets],
      ['demo model', state.demoModel],
    ])) {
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

  await step('the dataset conforms to the shapes', () => auditDataset(context));
}

/**
 * The step of the dataset once the suite has imported and edited its models.
 * @param {SmokeContext} context
 */
export async function editedDatasetStep(context) {
  await context.step('the dataset still conforms to the shapes after the imports and edits', () =>
    auditDataset(context),
  );
}

/**
 * The last steps: the dataset without the suite's models, and what Trilibre wrote down.
 * @param {SmokeContext} context
 */
export async function auditSteps(context) {
  const { step, startedAt, clientCertificatesApply, shared } = context;
  await step('the dataset still conforms to the shapes after the deletes', () =>
    auditDataset(context),
  );

  // After the suite's writes through the app-api and its own dry run: Trilibre's audit log.
  await step("Trilibre audited every write of WebArchi's callers with their certificates", () => {
    const applies = clientCertificatesApply();
    if (applies !== true) {
      return skip(applies);
    }
    // None when the step with that certificate failed before it had one: then nothing is refused on
    // purpose, and the log is judged all the same.
    const foreign = shared.withdraw('foreignCertificate');
    return checkAuditCredentials({
      entries: parseAuditLines(readHealthyDataLog('test')),
      since: startedAt,
      deliberate: foreign === undefined ? [] : [foreign],
    });
  });
}
