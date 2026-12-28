// The read and the operations smoke (tests/integration/smoke/read-smoke.mjs and operations-smoke.mjs,
// #322) without a stack: the table of the labels that Archi shows, whom the steps call as, and what
// they say of a model that no import gave.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { operationsApp } from '../../apps/app-api/test/operations-app.ts';
import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { indexModel, labelContext, renderLabel } from '../../packages/core/src/index.ts';
import { ARCHI_LABELS, expectedLabels } from '../../tests/integration/smoke/archi-labels.mjs';
import { MODEL_FILES } from '../../tests/integration/smoke/models.mjs';
import { operationsSmokeSteps } from '../../tests/integration/smoke/operations-smoke.mjs';
import { readSmokeSteps } from '../../tests/integration/smoke/read-smoke.mjs';
import { REPO_ROOT } from './healthydata.mjs';
import { createRunner } from './smoke-runner.mjs';
import { APP, TRILIBRE, contextOver } from './smoke-testing.mjs';

/** @typedef {import('./smoke-runner.mjs').Step} Step */

/** @param {keyof typeof ARCHI_LABELS} file */
const contentOf = (file) => loadArchimateFile(readFileSync(MODEL_FILES[file].path));

/**
 * The kitchen sink with a change of the object with this ID, wherever it is.
 * @param {string} id
 * @param {(object: any) => void} change
 */
function kitchenSinkWith(id, change) {
  const model = structuredClone(contentOf('kitchenSink').model);
  const visit = (/** @type {any} */ value) => {
    if (value?.id === id) {
      change(value);
    }
    if (value !== null && typeof value === 'object') {
      Object.values(value).forEach(visit);
    }
  };
  visit(model);
  return model;
}

const label = (/** @type {string} */ value) => ({
  eClass: 'Feature',
  name: 'labelExpression',
  value,
});

describe('the table of the labels that Archi shows', () => {
  it('has the labels of the two files that the read smoke reads', () => {
    expect(expectedLabels('archisurance', contentOf('archisurance').model)).toEqual(new Map());
    expect(expectedLabels('kitchenSink', contentOf('kitchenSink').model)).toEqual(
      new Map([
        [
          'id-view-appearance',
          {
            'id-av-label': 'Business Object\n(Business Object)\nbusiness',
            'id-av-specialization': 'Customer: Customer',
          },
        ],
        ['id-view-connections', { 'id-cv-assignment': 'Shown name (Assignment relation)' }],
      ]),
    );
  });

  it.each([
    ['another diagram object', 'id-av-target', [label('${name}')]],
    ['another connection', 'id-cv-access', [label('${accessType}')]],
    ['a junction, for which Archi shows none', 'id-av-junction', [label('${name}')]],
    [
      'a folder, for what it holds',
      contentOf('kitchenSink').model.folders[0]?.id,
      [label('${name}')],
    ],
    ['a label with another expression', 'id-av-label', [label('${name}')]],
    ['a label that is gone', 'id-av-label', []],
  ])('refuses %s, as the table does not say what Archi shows', (_what, id, features) => {
    const model = kitchenSinkWith(id ?? '', (object) => {
      object.features = features;
    });
    expect(() => expectedLabels('kitchenSink', model)).toThrow(/^the table of Archi's labels/);
  });

  it('has the texts that core renders', () => {
    const index = indexModel(contentOf('kitchenSink').model);
    for (const { component, text } of ARCHI_LABELS.kitchenSink) {
      const object = index.byId.get(component);
      expect(object && renderLabel(object, labelContext(index), ''), component).toBe(text);
    }
  });
});

/**
 * The read smoke's step on the views of the kitchen sink, over the app-api in this process.
 * @param {(labels: Record<string, string>) => Record<string, string>} [change] of the labels of a view
 *   in an answer
 */
async function viewsStep(change = (labels) => labels) {
  const { model, images } = contentOf('kitchenSink');
  const { app } = await operationsApp([['kitchen', model]], { images: { kitchen: images } });
  const { results, step } = createRunner({ log: () => {}, logError: () => {} });
  const context = contextOver({
    // The other steps read more than this test asks about.
    step: async (name, run) => {
      if (name === 'every view of the imported kitchen sink reads as in its file') {
        await step(name, run);
      }
    },
    // The app signs its owner in, whoever asks.
    fetch: async (url) => {
      const { pathname, search } = new URL(String(url));
      const { statusCode, headers, body } = await app.inject(`${pathname}${search}`);
      const json = JSON.parse(body);
      const answer = json.labels === undefined ? json : { ...json, labels: change(json.labels) };
      const calls = String(headers['server-timing']);
      return Response.json(answer, { status: statusCode, headers: { 'server-timing': calls } });
    },
  });
  context.roles.keep('reader', { token: 'reader', user: { id: 'reader', iri: 'reader' } });
  context.shared.give('kitchenSink', { id: 'kitchen', counts: { images: images.size } });
  try {
    await readSmokeSteps(context);
  } finally {
    await app.close();
  }
  return results;
}

describe('the views of the read smoke, over the app-api', () => {
  it('pass with the labels that the app-api renders', async () => {
    expect(await viewsStep()).toMatchObject([{ status: 'passed' }]);
  });

  it.each([
    [
      'another text',
      (/** @type {Record<string, string>} */ labels) =>
        Object.fromEntries(
          Object.entries(labels).map(([id, text]) => [
            id,
            text.replace('Assignment relation', 'Assignment relationship'),
          ]),
        ),
      'view Connection appearance renders other labels than Archi',
    ],
    ['no label', () => ({}), 'renders other labels than Archi: {}'],
  ])('fail with %s', async (_what, change, error) => {
    const [result] = await viewsStep(change);
    expect(result).toMatchObject({ status: 'failed' });
    expect(result?.error).toContain(error);
  });
});

/**
 * Runs steps over an app-api that answers 500 to everything.
 * @param {(context: ReturnType<typeof contextOver>) => Promise<void>} steps
 * @param {(context: ReturnType<typeof contextOver>) => void} [prepare]
 */
async function overBrokenApp(steps, prepare = () => {}) {
  /** @type {string[]} */
  const calls = [];
  const { results, step } = createRunner({ log: () => {}, logError: () => {} });
  const certificate = /** @type {any} */ ({ dispatcher: () => 'the certificate of the scripts' });
  const context = contextOver({
    step,
    scriptsCertificate: certificate,
    fetch: async (url, init) => {
      const { origin } = new URL(String(url));
      const { authorization = 'nobody' } = Object.fromEntries(new Headers(init?.headers));
      calls.push(`${origin} as ${init?.dispatcher ?? authorization}`);
      return Response.json({ code: 'InternalError' }, { status: 500 });
    },
  });
  for (const role of ['reader', 'editor']) {
    context.roles.keep(role, { token: role, user: { id: role, iri: role } });
  }
  prepare(context);
  await steps(context);
  return { results, callers: new Set(calls), shared: context.shared };
}

describe('the callers of the read and the operations smoke', () => {
  it('are the reader, and the test scripts for the fingerprint of the dataset', async () => {
    const { callers } = await overBrokenApp(readSmokeSteps, ({ shared }) =>
      shared.give('kitchenSink', { id: 'kitchen', counts: { images: 0 } }),
    );
    expect(callers).toEqual(
      new Set([`${TRILIBRE} as the certificate of the scripts`, `${APP} as Bearer reader`]),
    );
  });

  it('are the editor', async () => {
    const { callers, results } = await overBrokenApp(operationsSmokeSteps, ({ shared }) =>
      shared.give('archisurance', { id: 'archisurance', counts: { images: 0 } }),
    );
    expect(callers).toEqual(new Set([`${APP} as Bearer editor`]));
    // The three steps after the rename miss what it gives.
    expect(results.filter(({ status }) => status === 'skipped')).toHaveLength(3);
  });

  it.each([
    ['read-smoke.mjs', ['reader', 'scripts']],
    ['operations-smoke.mjs', ['editor']],
  ])('are no others in %s, also in the calls after the first answer', (file, callers) => {
    const source = readFileSync(join(REPO_ROOT, 'tests/integration/smoke', file), 'utf8');
    // Every client comes out of the context by its name, in a pattern of a parameter or a constant.
    const named = [...source.matchAll(/\bclients: \{([^}]*)\}/g)].flatMap(([, names = '']) =>
      names.split(',').map((name) => name.trim()),
    );
    expect(new Set(named)).toEqual(new Set(callers));
    expect(source).not.toMatch(
      /\bclients(?:\.(?!mjs)|\[)|\bwith(?:Token|Cookie)\b|\bfetchWithOwnCredentials\b/,
    );
  });
});

describe('a model that no import gave', () => {
  it('is said by each step of the read smoke on it, which none of them leaves out', async () => {
    const { results } = await overBrokenApp(readSmokeSteps);
    const onKitchenSink = results.filter(({ name }) => name.includes('kitchen sink'));
    const onDemoModel = results.filter(({ name }) => name.includes('the demo model'));
    expect(onKitchenSink).toHaveLength(onDemoModel.length);
    expect(onKitchenSink.length).toBeGreaterThan(10);
    for (const { name, status, detail } of onKitchenSink) {
      expect(status, name).toBe('skipped');
      expect(detail, name).toMatch(/^the model imported from the kitchen sink is not there/);
    }
  });

  it('is said by each step of the operations smoke, without a call', async () => {
    const { callers, results } = await overBrokenApp(operationsSmokeSteps);
    expect(callers).toEqual(new Set());
    expect(results.length).toBeGreaterThan(30);
    // With no failed step before it, a step fails for what it misses.
    const [first, ...others] = results;
    expect(first?.error).toMatch(/^the model imported from Archisurance is not there/);
    for (const { name, detail } of others) {
      expect(detail, name).toMatch(/^the model imported from Archisurance is not there/);
    }
  });
});

describe('what the read smoke keeps between its steps', () => {
  /**
   * The two steps on the fingerprint, over a dataset with these triples at the first and at the
   * second read.
   * @param {readonly (readonly string[])[]} reads
   */
  async function fingerprintSteps(reads) {
    const left = reads.values();
    const { results, step } = createRunner({ log: () => {}, logError: () => {} });
    const context = contextOver({
      step: async (name, run) => {
        if (name.includes('fingerprint')) {
          await step(name, run);
        }
      },
      scriptsCertificate: /** @type {any} */ ({ dispatcher: () => undefined }),
      fetch: async () =>
        Response.json({ items: (left.next().value ?? []).map((tripleId) => ({ tripleId })) }),
    });
    await readSmokeSteps(context);
    return results.map(({ status, error }) => error ?? status);
  }

  it('is the fingerprint of the dataset, which no read may change', async () => {
    const same = ['1', '2', '4'];
    expect(await fingerprintSteps([same, same])).toEqual(['passed', 'passed']);
    for (const other of [
      ['1', '2'],
      ['1', '2', '5'],
      ['1', '3', '4'],
      [...same, '6'],
    ]) {
      const [before, after] = await fingerprintSteps([same, other]);
      expect(before).toBe('passed');
      expect(after).toMatch(/^the dataset changed: /);
    }
  });

  it('is what it read of this model, not of the one before it', async () => {
    const names = /** @type {const} */ (['folderVersions', 'conceptVersions', 'viewVersions']);
    const { results, shared } = await overBrokenApp(readSmokeSteps, ({ shared }) => {
      shared.give('kitchenSink', { id: 'kitchen', counts: { images: 0 } });
      names.forEach((name) => shared.give(name, new Map([['an object of another model', '1']])));
    });
    const versions = results.filter(({ name }) => name.startsWith('the versions of every object'));
    expect(versions.map(({ status }) => status)).toEqual(['skipped', 'skipped']);
    // No step on a view, a concept, or a folder passed, so none of them gave its versions.
    expect(names.map((name) => shared.withdraw(name))).toEqual([undefined, undefined, undefined]);
  });
});
