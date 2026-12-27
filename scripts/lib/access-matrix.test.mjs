// The access matrix of the smoke suite (tests/integration/smoke/access-matrix.mjs, #322) over an app
// that answers as told: what makes it pass and what makes it fail, without a stack. And its calls
// (tests/integration/access-calls.mjs): one for every route of the reviewed table, 2xx unless they say
// why not.

import { describe, expect, it } from 'vitest';

import { ACCESS_ROLES, ACCESS_ROWS, expectedAnswer } from '../../apps/app-api/test/access-table.ts';
import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import {
  MATRIX_OBJECTS,
  PERMITTED_CALLS,
  matrixModelFile,
} from '../../tests/integration/access-calls.mjs';
import { accessMatrixSteps } from '../../tests/integration/smoke/access-matrix.mjs';
import { createContext } from '../../tests/integration/smoke/context.mjs';
import { createRunner } from './smoke-runner.mjs';

/** @typedef {import('../../apps/app-api/test/access-table.ts').AccessRole} AccessRole */
/** @typedef {{ route: string, role: AccessRole, path: string, body: unknown }} Request */
/** @typedef {{ status: number, code?: string | undefined }} Answer */

/** The routes as patterns, those with the fewest parameters first, as the router prefers them. */
const PATTERNS = ACCESS_ROWS.map(({ route, method, path, group }) => ({
  route,
  method,
  group,
  parameters: path.split('{').length,
  pattern: new RegExp(`^${path.replaceAll('.', '\\.').replaceAll(/\{\w+\}/g, '[^/]+')}$`),
})).sort((a, b) => a.parameters - b.parameters);

/** Whether the table lets the role in on the route. */
const letIn = (/** @type {Request} */ { route, role }) =>
  PATTERNS.find((each) => each.route === route)?.group.permitted.includes(role) === true;

/** What an app answers that does exactly what the table and the calls say. */
const asTheTableSays = (/** @type {Request} */ { route, role, path }) => {
  const group = PATTERNS.find((each) => each.route === route)?.group;
  // Whoever made a model or a template owns it.
  if (group !== undefined && !path.endsWith('/made')) {
    const expected = expectedAnswer(group, role);
    if (expected !== 'permitted') {
      return { status: expected, code: expected === 401 ? 'Unauthenticated' : 'Forbidden' };
    }
  }
  const { status = 500, code } = PERMITTED_CALLS[route] ?? {};
  return { status, code };
};

/** The roles that sign in: all but the caller without a session. */
const SIGNED_IN = ACCESS_ROLES.filter((role) => role !== 'anonymous');

/**
 * Runs the matrix over an app that answers with `answer`, by default as the table says. A role's
 * token is its name with the number of its sign-in.
 * @param {(request: Request) => Answer | undefined} [answer]
 * @param {{ model?: boolean }} [given] whether the step before the matrix gave its model
 */
async function runMatrix(answer = () => undefined, { model = true } = {}) {
  /** @type {Request[]} */
  const requests = [];
  /** @type {string[]} */
  const signedInAgain = [];
  /** @type {Record<string, number>} */
  const signIns = {};
  const tokenOf = (/** @type {string} */ role) => `${role} ${signIns[role]}`;
  /** @type {typeof fetch} */
  const send = async (url, init) => {
    const { pathname } = new URL(String(url));
    const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '');
    const role = /** @type {AccessRole} */ (token?.split(' ')[0] ?? 'anonymous');
    const route =
      PATTERNS.find(({ method, pattern }) => method === init?.method && pattern.test(pathname))
        ?.route ?? `${init?.method} ${pathname}`;
    const request = { route, role, path: pathname, body: init?.body };
    requests.push(request);
    const { status, code } =
      token !== undefined && token !== tokenOf(role)
        ? { status: 401, code: 'Unauthenticated' }
        : (answer(request) ?? asTheTableSays(request));
    return status === 204 || status === 303
      ? new Response(null, { status })
      : Response.json({ id: 'made', user: { id: 'the-guest' }, index: 0, code }, { status });
  };
  const { step, results } = createRunner({ log: () => undefined, logError: () => undefined });
  const context = createContext({
    step,
    fetch: send,
    appApiUrl: 'http://app-api.test',
    webUrl: 'https://web.test',
    readBudgetMs: 1000,
    writeBudgetMs: 1000,
    caFile: 'no-certificate',
    adminSession: {
      current: async () => ({ token: tokenOf('admin') }),
      renew: async () => {
        throw new Error('the matrix signs in through the roles');
      },
    },
    clientCertificatesApply: () => true,
  });
  const signIn = (/** @type {string} */ role) => {
    signIns[role] = (signIns[role] ?? 0) + 1;
    const user = { id: `the-${role}`, iri: `iri of the ${role}` };
    context.roles.keep(role, { token: tokenOf(role), user });
  };
  SIGNED_IN.forEach(signIn);
  if (model) {
    context.shared.give('matrixModel', { id: 'the-matrix-model' });
  }
  context.shared.give('matrixTemplate', { id: 'the-matrix-template' });
  const signInAgain = async (/** @type {string} */ role) => {
    signedInAgain.push(role);
    signIn(role);
  };
  await accessMatrixSteps({ ...context, roles: { ...context.roles, signInAgain } });
  const [refusals, permitted] = results;
  return { refusals, permitted, results, requests, signedInAgain };
}

describe('the calls of the access matrix', () => {
  it('are one for every route of the access table, and no other', () => {
    expect(Object.keys(PERMITTED_CALLS).sort()).toEqual(
      ACCESS_ROWS.map(({ route }) => route).sort(),
    );
  });

  it('expect 2xx, but for the ones that say why they cannot', () => {
    const exceptions = Object.entries(PERMITTED_CALLS).filter(([, { why }]) => why !== undefined);
    // The list only shrinks: another exception needs a reason that a reviewer accepts.
    expect(exceptions.map(([route, { status }]) => `${route}: ${status}`)).toEqual([
      'POST /api/session/code: 400',
      'POST /api/session/code/verify: 400',
      'GET /api/session/oidc/start: 303',
      'GET /api/session/oidc/callback: 303',
    ]);
    for (const [route, { status, why }] of Object.entries(PERMITTED_CALLS)) {
      expect(status >= 200 && status < 300, route).toBe(why === undefined);
      // Neither a refusal, which is what the call must not get, nor a failure of the app.
      expect(status < 500 && status !== 401 && status !== 403, route).toBe(true);
    }
  });

  it('take away what they make, and nothing of the matrix itself', () => {
    /** @returns {string[]} */
    const parameters = (/** @type {string} */ route) => route.match(/\{\w+\}/g) ?? [];
    for (const [route, { on, undo, gives }] of Object.entries(PERMITTED_CALLS)) {
      if (undo !== undefined) {
        // What the path of the call does not name, such as a new model, the call has to give, or
        // its undo would take away the model of the matrix.
        const named = parameters(undo).every((name) => parameters(route).includes(name));
        expect(named || gives !== undefined, route).toBe(true);
        expect(PERMITTED_CALLS[undo]?.on, route).toBeDefined();
      }
      if (on !== undefined) {
        expect(PERMITTED_CALLS[on]?.undo, route).toBe(route);
      }
    }
  });

  it('name objects that the model of the matrix has, which Archi would save', () => {
    const { model, modelCheck } = loadArchimateFile(matrixModelFile());
    expect(modelCheck).toEqual([]);
    const text = JSON.stringify(model);
    for (const id of Object.values(MATRIX_OBJECTS)) {
      expect(text).toContain(`"${id}"`);
    }
  });
});

describe('the access matrix', () => {
  it('passes over an app that does what the table says, and calls every route as every role', async () => {
    const { results, requests, signedInAgain } = await runMatrix();
    expect(results.map(({ status, error }) => [status, error])).toEqual([
      ['passed', undefined],
      ['passed', undefined],
    ]);
    const called = new Set(requests.map(({ route, role }) => `${route} as ${role}`));
    expect(called.size).toBe(ACCESS_ROWS.length * ACCESS_ROLES.length);
    expect(requests.filter(({ path }) => /[{}]|undefined/.test(path))).toEqual([]);
    // Both calls that end the caller's sessions, as each role that has one.
    expect(signedInAgain).toEqual([...SIGNED_IN, ...SIGNED_IN]);
  });

  it('calls nothing without the model of the step before it, and says so', async () => {
    const { results, requests } = await runMatrix(undefined, { model: false });
    const missing = expect.stringContaining('the model of the access matrix is not there');
    // The second is skipped, as the first has failed already.
    expect(results.map(({ status, error, detail }) => [status, error ?? detail])).toEqual([
      ['failed', missing],
      ['skipped', missing],
    ]);
    expect(requests).toEqual([]);
  });

  it('takes away what each call made at once, as the same role, and nothing of its own', async () => {
    const { requests } = await runMatrix();
    /** @type {Record<string, string>} */
    const madeBy = {
      'POST /api/models': 'DELETE /api/models/made',
      'POST /api/models/import': 'DELETE /api/models/made',
      'POST /api/templates': 'DELETE /api/templates/made',
      'POST /api/templates/import': 'DELETE /api/templates/made',
      'PUT /api/models/{modelId}/access/{userId}':
        'DELETE /api/models/the-matrix-model/access/the-guest',
    };
    const undone = Object.entries(PERMITTED_CALLS).filter(([, { undo }]) => undo !== undefined);
    expect(undone.map(([route]) => route).sort()).toEqual(Object.keys(madeBy).sort());
    for (const [route, takenAway] of Object.entries(madeBy)) {
      const calls = requests.filter((request) => request.route === route && letIn(request));
      expect(new Set(calls.map(({ role }) => role))).toEqual(
        new Set(ACCESS_ROWS.find((row) => row.route === route)?.group.permitted),
      );
      for (const call of calls) {
        const next = requests[requests.indexOf(call) + 1];
        const sent = `${next?.route.split(' ')[0]} ${next?.path} as ${next?.role}`;
        expect(sent, route).toBe(`${takenAway} as ${call.role}`);
      }
    }
    // A role that gets in would really delete the model or the template of the matrix.
    const own = requests.filter(
      (request) =>
        request.route.startsWith('DELETE ') &&
        /\/the-matrix-(model|template)$/.test(request.path) &&
        letIn(request),
    );
    expect(own).toEqual([]);
  });

  it.each([
    ['POST /api/session/password', 'answers 500', { status: 500 }],
    ['POST /api/session/end-all', 'answers another 2xx', { status: 200 }],
    ['POST /api/session/end-all', 'gives no answer', undefined],
  ])('signs the role in again when %s %s, and reports that alone', async (route, _what, answer) => {
    const { refusals, permitted, signedInAgain } = await runMatrix((request) => {
      if (request.route !== route || request.role !== 'admin') {
        return undefined;
      }
      if (answer === undefined) {
        throw new Error('fetch failed');
      }
      return answer;
    });
    expect(refusals?.status).toBe('passed');
    // As in a run that passes: each role after both calls.
    expect(signedInAgain).toEqual([...SIGNED_IN, ...SIGNED_IN]);
    expect(permitted?.error).toMatch(/^1 of \d+ calls differ:\n/);
    const got = answer === undefined ? 'fetch failed' : `HTTP ${answer.status}`;
    expect(permitted?.error).toContain(`${route} as admin: ${got}`);
  });

  it('names the model of the matrix in a body too, for a role that is refused on it', async () => {
    const { requests } = await runMatrix();
    const refused = requests.filter(
      ({ route, role }) => route === 'POST /api/templates' && role !== 'owner',
    );
    expect(refused.map(({ role }) => role)).toEqual(
      ACCESS_ROLES.filter((role) => role !== 'owner'),
    );
    for (const { body } of refused) {
      expect(body).toBe('{"modelId":"the-matrix-model"}');
    }
  });

  it.each([
    ['a permitted read that answers 500', 'GET /api/models/{modelId}/tree', 'reader', 500],
    ['a permitted read that answers 404', 'GET /api/models/{modelId}/tree', 'reader', 404],
    ['a permitted read that is refused', 'GET /api/models/{modelId}/tree', 'editor', 403],
    ['a permitted write that answers 500', 'POST /api/models', 'nobody', 500],
    ['a listed exception that answers 500', 'POST /api/session/code', 'anonymous', 500],
    ['a public read that answers 503', 'GET /api/health', 'anonymous', 503],
  ])('fails on %s', async (_what, route, role, status) => {
    const { refusals, permitted } = await runMatrix((request) =>
      request.route === route && request.role === role ? { status } : undefined,
    );
    expect(refusals?.status).toBe('passed');
    expect(permitted?.status).toBe('failed');
    expect(permitted?.error).toContain(`${route} as ${role}: HTTP ${status}, expected HTTP`);
  });

  it.each([
    ['lets a role in that the table keeps out', { status: 200 }],
    ['validates before it authorizes', { status: 400, code: 'InvalidRequest' }],
    ['refuses for another reason', { status: 403, code: 'PasswordChangeRequired' }],
    ['fails', { status: 500, code: 'InternalError' }],
  ])('fails on an app that %s', async (_what, answer) => {
    const route = 'GET /api/users/{userId}';
    const { refusals, permitted } = await runMatrix((request) =>
      request.route === route && request.role === 'modeladmin' ? answer : undefined,
    );
    expect(permitted?.status).toBe('passed');
    expect(refusals?.error).toContain('1 of 225 calls differ');
    expect(refusals?.error).toContain(`${route} as modeladmin: HTTP ${answer.status}`);
  });

  it('goes on after a call that gets no answer, and names it', async () => {
    const route = 'GET /api/models/{modelId}/export';
    const { permitted, requests } = await runMatrix((request) => {
      if (request.route === route && request.role === 'owner') {
        throw new Error('fetch failed');
      }
      return undefined;
    });
    expect(permitted?.error).toContain(`${route} as owner: fetch failed`);
    expect(requests.at(-1)?.route).toBe('POST /api/session/end-all');
  });

  it('changes no user but the guest that it made, also when it could not make one', async () => {
    const made = await runMatrix();
    const users = (/** @type {Request[]} */ requests) =>
      new Set(
        requests
          .filter(({ route, role }) => route.includes('{userId}') && role === 'admin')
          .map(({ path }) => /\/(?:users|access)\/([^/]+)/.exec(path)?.[1]),
      );
    // Every route with a user in its path lets the admin in, so none of these is a refusal.
    expect([...users(made.requests)]).toEqual(['the-guest']);
    const failed = await runMatrix(({ route, role }) =>
      route === 'POST /api/users' && role === 'admin' ? { status: 503 } : undefined,
    );
    expect(failed.permitted?.error).toContain('the matrix has no userId');
    expect([...users(failed.requests)]).toEqual([]);
  });
});
