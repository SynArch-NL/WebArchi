// The context of the smoke suite (tests/integration/smoke/, #322): a client per caller, the roles, and
// the lint rules that a module of the suite calls through them, never through the global `fetch`, and
// keeps nothing for a later step in a variable of its own.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ESLint } from 'eslint';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { createClient } from '../../tests/integration/smoke/clients.mjs';
import { importSteps } from '../../tests/integration/smoke/imports.mjs';
import {
  MODEL_FILES,
  createModels,
  deleteModelsStep,
} from '../../tests/integration/smoke/models.mjs';
import { roleSteps } from '../../tests/integration/smoke/roles.mjs';
import { SMOKE_ROLE_USERS, smokeRoleEmail } from './app-api-secrets.mjs';
import { eslintDirectives } from './eslint-directives.mjs';
import { REPO_ROOT } from './healthydata.mjs';
import { NotGiven, createRunner } from './smoke-runner.mjs';
import { APP, TRILIBRE, WEB, contextOver } from './smoke-testing.mjs';

const MODULES = 'tests/integration/smoke';

/** @typedef {{ method: string, path: string, headers: Headers, body: any, dispatcher?: unknown }} Call */

/**
 * A `fetch` that keeps every call and answers what `answer` says: a status and JSON.
 * @param {(call: Call) => { status?: number, json?: unknown }} answer
 */
function fakeFetch(answer) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {typeof fetch} */
  const send = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const call = {
      method: init?.method ?? 'GET',
      path: `${url.pathname}${url.search}`,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ...(init?.dispatcher === undefined ? {} : { dispatcher: init.dispatcher }),
    };
    calls.push(call);
    const { status = 200, json = {} } = answer(call);
    return status === 204 ? new Response(null, { status }) : Response.json(json, { status });
  };
  return { send, calls };
}

/**
 * A client that may take its credential to the app-api.
 * @param {typeof fetch} send
 * @param {Partial<Parameters<typeof createClient>[0]>} [options]
 */
const clientOver = (send, options = {}) =>
  createClient({
    who: 'the reader',
    fetch: send,
    origins: [APP],
    place: 'the app-api or the web',
    readBudgetMs: 1000,
    writeBudgetMs: 1000,
    credential: () => ({}),
    ...options,
  });

/** @param {Call | undefined} call */
const credentialOf = (call) => [call?.headers.get('authorization'), call?.headers.get('cookie')];

describe('a client of the smoke suite', () => {
  it('adds the credential of its caller, asked anew at every call, and keeps the rest', async () => {
    const { send, calls } = fakeFetch(() => ({}));
    let token = 'first';
    const reader = clientOver(send, { credential: () => ({ authorization: `Bearer ${token}` }) });
    await reader.fetch(`${APP}/api/models`, { method: 'PUT', headers: { accept: 'text/plain' } });
    token = 'second';
    await reader.getJson(`${APP}/api/models`);
    await reader.postJson(`${APP}/api/models`, { name: 'x' }, { origin: APP });
    expect(calls.map((call) => [call.method, ...credentialOf(call)])).toEqual([
      ['PUT', 'Bearer first', null],
      ['GET', 'Bearer second', null],
      ['POST', 'Bearer second', null],
    ]);
    expect(calls[0]?.headers.get('accept')).toBe('text/plain');
    expect(calls[2]?.headers.get('origin')).toBe(APP);
    expect(calls[2]?.body).toEqual({ name: 'x' });
  });

  it.each([{ authorization: 'Bearer other' }, { Cookie: 'session=other' }])(
    'refuses a call that brings a credential of its own: %o',
    async (headers) => {
      const { send, calls } = fakeFetch(() => ({}));
      const nobody = clientOver(send, { who: 'a caller without a session' });
      await expect(nobody.fetch(`${APP}/api/models`, { headers })).rejects.toThrow(
        /a call as a caller without a session brings its own (authorization|cookie)/,
      );
      expect(calls).toEqual([]);
    },
  );

  it('refuses a call that brings a certificate, also one that has none itself', async () => {
    const { send, calls } = fakeFetch(() => ({}));
    const dispatcher = /** @type {any} */ ({});
    for (const credential of [() => ({}), () => ({ dispatcher })]) {
      const client = clientOver(send, { who: 'somebody', credential });
      await expect(client.fetch(`${APP}/api/models`, { dispatcher })).rejects.toThrow(
        'a call as somebody brings its own certificate',
      );
    }
    expect(calls).toEqual([]);
  });

  it('fails a read that is refused, and answers a POST whatever its status', async () => {
    const { send } = fakeFetch(() => ({ status: 403, json: { code: 'Forbidden' } }));
    const reader = clientOver(send);
    await expect(reader.getJson(`${APP}/api/users`)).rejects.toThrow(
      `GET ${APP}/api/users answered HTTP 403`,
    );
    const { response, json } = await reader.postJson(`${APP}/api/users`, {});
    expect([response.status, json.code]).toEqual([403, 'Forbidden']);
  });

  it('reads a text with the type that is asked for, and fails a read that is refused', async () => {
    const { send, calls } = fakeFetch(({ path }) =>
      path === '/' ? { json: 'a page' } : { status: 404 },
    );
    const reader = clientOver(send);
    const { body } = await reader.getText(`${APP}/`, 'text/html');
    expect([body, calls[0]?.headers.get('accept')]).toEqual(['"a page"', 'text/html']);
    await expect(reader.getText(`${APP}/none`, 'text/html')).rejects.toThrow(
      `GET ${APP}/none answered HTTP 404`,
    );
  });

  it('answers any call with its JSON, whatever its status, and asks for JSON', async () => {
    const { send, calls } = fakeFetch(({ method }) =>
      method === 'DELETE' ? { status: 204 } : { status: 400, json: { code: 'LastOwner' } },
    );
    const owner = clientOver(send, { credential: () => ({ authorization: 'Bearer owner' }) });
    const url = `${APP}/api/models/one/access/two`;
    const changed = await owner.callJson(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"role":"reader"}',
    });
    expect([changed.response.status, changed.json]).toEqual([400, { code: 'LastOwner' }]);
    const taken = await owner.callJson(url, { method: 'DELETE' });
    expect([taken.response.status, taken.json]).toEqual([204, undefined]);
    expect(
      calls.map(({ method, headers, body }) => [method, Object.fromEntries(headers), body]),
    ).toEqual([
      [
        'PUT',
        {
          accept: 'application/json',
          authorization: 'Bearer owner',
          'content-type': 'application/json',
        },
        { role: 'reader' },
      ],
      ['DELETE', { accept: 'application/json', authorization: 'Bearer owner' }, undefined],
    ]);
  });

  it('names the call and the status of an answer that is no JSON, as nginx gives one for an app-api that does not answer', async () => {
    /** @type {typeof fetch} */
    const send = () =>
      Promise.resolve(new Response('<html><h1>504 Gateway Time-out</h1></html>', { status: 504 }));
    const owner = clientOver(send);
    const url = `${WEB}/api/models`;
    await expect(owner.callJson(url, { method: 'PUT' })).rejects.toThrow(
      `PUT ${url} answered HTTP 504 without JSON`,
    );
    await expect(owner.callJson(url)).rejects.toThrow(`GET ${url} answered HTTP 504 without JSON`);
    await expect(owner.postJson(url, {})).rejects.toThrow(
      `POST ${url} answered HTTP 504 without JSON`,
    );
  });

  it('ends a read, a POST, and any other call that is not answered within its budget', async () => {
    // An app that never answers: only the signal of the call ends it.
    /** @type {typeof fetch} */
    const send = (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          throw new Error('the call has no time limit');
        }
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    const reader = clientOver(send, { readBudgetMs: 20, writeBudgetMs: 40 });
    await expect(reader.getJson(`${APP}/api/models`)).rejects.toThrow(
      `GET ${APP}/api/models took more than its budget of 20 ms`,
    );
    await expect(reader.postJson(`${APP}/api/models`, {})).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    const started = performance.now();
    await expect(reader.callJson(`${APP}/api/models`)).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(performance.now() - started).toBeGreaterThan(30);
  });
});

describe('the models of the smoke suite', () => {
  it('are imported and exported as the caller, and only a stored one is kept to be deleted', async () => {
    const { send, calls } = fakeFetch(({ method, path }) =>
      method === 'GET'
        ? { status: path.includes('/gone/') ? 404 : 200 }
        : path.endsWith('refused.archimate')
          ? { status: 400, json: { code: 'InvalidFile' } }
          : { status: 201, json: { id: 'stored' } },
    );
    const models = createModels({ appApiUrl: APP, readBudgetMs: 1000, writeBudgetMs: 1000 });
    const editor = clientOver(send, { credential: () => ({ authorization: 'Bearer editor' }) });
    const bytes = new TextEncoder().encode('a file');
    const refused = await models.importModel(editor, bytes, 'refused.archimate');
    expect([refused.response.status, refused.json.code]).toEqual([400, 'InvalidFile']);
    expect(models.stored).toEqual([]);
    await models.importModel(editor, bytes, 'this & that.archimate');
    models.keep('made otherwise');
    expect(models.stored).toEqual(['stored', 'made otherwise']);
    expect((await models.exportModel(editor, 'stored')).bytes.length).toBeGreaterThan(0);
    await expect(models.exportModel(editor, 'gone')).rejects.toThrow(
      'export of gone answered HTTP 404',
    );
    expect(calls.map(({ path }) => path)).toEqual([
      '/api/models/import?fileName=refused.archimate',
      '/api/models/import?fileName=this%20%26%20that.archimate',
      '/api/models/stored/export',
      '/api/models/gone/export',
    ]);
    expect(calls.map(credentialOf)).toEqual(calls.map(() => ['Bearer editor', null]));
  });

  it('take the limit of a write for an import and that of a read for the exports, as a context gives them', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    onTestFinished(() => timeout.mockRestore());
    /** @type {(AbortSignal | null | undefined)[]} */
    const signals = [];
    /** @type {typeof fetch} */
    const send = (_url, init) => {
      signals.push(init?.signal);
      const headers = { 'content-type': 'application/xml' };
      return Promise.resolve(new Response('{"id":"stored"}', { status: 201, headers }));
    };
    const { models, clients } = contextOver({
      step: createRunner().step,
      fetch: send,
      readBudgetMs: 1111,
      writeBudgetMs: 2222,
    });
    const url = `${APP}/api/models`;
    await models.importModel(clients.admin, new TextEncoder().encode('a file'), 'a.archimate');
    await models.exportModel(clients.admin, 'stored');
    await models.exportExchange(clients.admin, 'stored');
    await clients.admin.getJson(url);
    await clients.admin.postJson(url, {});
    await clients.admin.callJson(url);
    expect(timeout.mock.calls).toEqual([[2222], [1111], [1111], [1111], [1111], [2222]]);
    // Each call has the signal of its own limit.
    expect(signals).toEqual(timeout.mock.results.map(({ value }) => value));
  });

  it('are exported as an exchange file by the caller, and only as XML', async () => {
    const { send, calls } = fakeFetch(() => ({ json: 'no file' }));
    const models = createModels({ appApiUrl: APP, readBudgetMs: 1000, writeBudgetMs: 1000 });
    const editor = clientOver(send, { credential: () => ({ authorization: 'Bearer editor' }) });
    await expect(models.exportExchange(editor, 'stored')).rejects.toThrow(
      'the export is application/json',
    );
    expect(calls.map((call) => [call.path, ...credentialOf(call)])).toEqual([
      ['/api/models/stored/export?format=exchange&language=en', 'Bearer editor', null],
    ]);
  });

  it('come from files that are there', () => {
    for (const { name, path } of Object.values(MODEL_FILES)) {
      expect(path.endsWith(`/${name}`)).toBe(true);
      expect(readFileSync(path).length, name).toBeGreaterThan(0);
    }
  });
});

/**
 * A context over an app that knows the suite's users: a sign-in answers a new token each time, and
 * `refuse` names an address whose sign-in answers 401, and `fails` the calls that answer 500.
 * @param {{ refuse?: string, fails?: (call: Call) => boolean }} [options]
 */
function suiteOver({ refuse, fails = () => false } = {}) {
  let signIns = 0;
  const app = fakeFetch((call) => {
    const { method, path, body } = call;
    if (fails(call)) {
      return { status: 500 };
    }
    if (path.startsWith('/api/v1/search')) {
      return { json: { messages: [] } };
    }
    if (method === 'POST' && path === '/api/session') {
      signIns += 1;
      return body.email === refuse
        ? { status: 401, json: { code: 'InvalidCredentials' } }
        : {
            json: {
              token: `${body.email} ${signIns}`,
              user: { id: `id of ${body.email}`, iri: `iri of ${body.email}` },
            },
          };
    }
    if (method === 'GET' && path === '/api/session') {
      return { json: { user: { id: 'id of the admin', iri: 'iri of the admin' } } };
    }
    return { status: 201, json: {} };
  });
  /** @type {string[]} */
  const lines = [];
  const runner = createRunner({
    log: (line) => lines.push(line),
    logError: (line) => lines.push(line),
  });
  let admin = 1;
  const context = contextOver({
    step: runner.step,
    fetch: app.send,
    adminSession: {
      current: async () => ({ token: `admin ${admin}` }),
      renew: async () => {
        admin += 1;
        return { token: `admin ${admin}` };
      },
    },
  });
  return { ...runner, calls: app.calls, lines, context };
}

describe('the roles of the smoke suite', () => {
  it('call as their own users once the step signed them in, by its latest token', async () => {
    const { context, calls, results } = suiteOver();
    const { reader, admin, anonymous } = context.clients;
    await roleSteps(context);
    expect(results.map(({ status }) => status)).toEqual(['passed']);
    const email = smokeRoleEmail('smoke-reader');
    expect([reader.id, reader.iri]).toEqual([`id of ${email}`, `iri of ${email}`]);

    const before = reader.token;
    await context.roles.signUserInAgain(reader.id);
    expect(reader.token).not.toBe(before);
    await context.roles.signInAgain('admin');
    calls.length = 0;
    await reader.fetch(`${APP}/api/models`);
    await admin.fetch(`${APP}/api/models`);
    await anonymous.fetch(`${APP}/api/models`);
    await context.withToken('the reader of before', before).fetch(`${APP}/api/models`);
    await context.withCookie('a browser', 'session=x').fetch(`${APP}/api/models`);
    expect(calls.map(credentialOf)).toEqual([
      [`Bearer ${reader.token}`, null],
      ['Bearer admin 2', null],
      [null, null],
      [`Bearer ${before}`, null],
      [null, 'session=x'],
    ]);
    expect(admin.token).toBe('admin 2');
    // Every role user holds a token of its own.
    const { nobody, editor, owner, modeladmin } = context.clients;
    const tokens = [nobody, reader, editor, owner, modeladmin].map(({ token }) => token);
    expect(new Set(tokens).size).toBe(SMOKE_ROLE_USERS.length);
  });

  it('take their credential to the app-api and the web only, and a call without one anywhere', async () => {
    const { context, calls } = suiteOver();
    await roleSteps(context);
    calls.length = 0;
    const { reader, admin, anonymous } = context.clients;
    const browser = context.withCookie('a browser', 'session=x');
    for (const origin of ['http://app.test:8026', 'http://web.test', TRILIBRE]) {
      const elsewhere = `${origin}/api/models`;
      for (const client of [reader, admin, context.withToken('another', 'token')]) {
        await expect(client.fetch(elsewhere)).rejects.toThrow(
          `takes its authorization to ${origin}, not the app-api or the web`,
        );
      }
      await expect(browser.fetch(elsewhere)).rejects.toThrow(`takes its cookie to ${origin}, not`);
      await expect(reader.getJson(elsewhere)).rejects.toThrow(/not the app-api or the web/);
      await expect(reader.postJson(elsewhere, {})).rejects.toThrow(/not the app-api or the web/);
    }
    expect(calls).toEqual([]);
    await browser.fetch(new URL(`${WEB}/api/session`));
    await reader.fetch(`${APP}/no-such-route`);
    await anonymous.fetch('http://provider.test/authorize');
    expect(calls.map(credentialOf)).toEqual([
      [null, 'session=x'],
      [`Bearer ${reader.token}`, null],
      [null, null],
    ]);
  });

  it('leave a user who is no role of the suite signed out', async () => {
    const { context, calls } = suiteOver();
    await roleSteps(context);
    calls.length = 0;
    await context.roles.signUserInAgain('id of somebody else');
    expect(calls).toEqual([]);
  });

  it('say so when they are not signed in, and a step that needs one is skipped after the failed one', async () => {
    const { context, step, results, lines, calls } = suiteOver({
      refuse: smokeRoleEmail('smoke-editor'),
    });
    const { reader, editor } = context.clients;
    await expect(editor.fetch(`${APP}/api/models`)).rejects.toThrow(NotGiven);
    expect(calls).toEqual([]);
    await roleSteps(context);
    await step('as the reader', async () => void (await reader.fetch(`${APP}/api/models`)));
    await step('as the editor', async () => void (await editor.fetch(`${APP}/api/models`)));
    await step('the ID of the editor', () => editor.id);
    expect(results.map(({ status }) => status)).toEqual(['failed', 'passed', 'skipped', 'skipped']);
    expect(lines.at(-1)).toBe(
      'SKIP the ID of the editor - the editor of the suite is not signed in',
    );
  });
});

describe('the test scripts as a caller of Trilibre', () => {
  /** A certificate that is another one at every look, as after a renewal. */
  function renewing() {
    let version = 0;
    return /** @type {any} */ ({ dispatcher: () => ({ version: (version += 1) }) });
  }

  it('present their certificate of the moment, with no header for it, and take it nowhere else', async () => {
    const { send, calls } = fakeFetch(() => ({ json: { items: [] } }));
    const scriptsCertificate = renewing();
    const { clients } = contextOver({ step: async () => {}, fetch: send, scriptsCertificate });
    const { scripts, anonymous } = clients;
    await scripts.getJson(`${TRILIBRE}/triples?limit=1`);
    await scripts.postJson(`${TRILIBRE}/triples/subjects/search`, {});
    await anonymous.getJson(`${TRILIBRE}/health`);
    expect(calls.map(({ path, dispatcher }) => [path, dispatcher])).toEqual([
      ['/triples?limit=1', { version: 1 }],
      ['/triples/subjects/search', { version: 2 }],
      ['/health', undefined],
    ]);
    expect(calls.map(credentialOf)).toEqual(calls.map(() => [null, null]));
    expect(scripts.certificate).toBe(scriptsCertificate);
    for (const elsewhere of [APP, WEB, 'http://trilibre.test', `${TRILIBRE}:8443`]) {
      await expect(scripts.fetch(`${elsewhere}/triples`)).rejects.toThrow(
        `a call as the test scripts takes its certificate to ${elsewhere}, not Trilibre`,
      );
    }
    expect(calls).toHaveLength(3);
  });

  it('say that they have none, and why, and do not call without it', async () => {
    const { send, calls } = fakeFetch(() => ({}));
    const { clients } = contextOver({
      step: async () => {},
      fetch: send,
      certificateProblem: 'the sidecar does not run',
    });
    const reason = /^the test scripts have no client certificate; .* \(the sidecar does not run\)$/;
    await expect(clients.scripts.fetch(`${TRILIBRE}/triples`)).rejects.toThrow(reason);
    expect(() => clients.scripts.certificate).toThrow(reason);
    expect(calls).toEqual([]);
  });

  it('are not needed for a call with credentials of its own, which goes to Trilibre only', async () => {
    const { send, calls } = fakeFetch(() => ({ status: 401 }));
    const { fetchWithOwnCredentials } = contextOver({ step: async () => {}, fetch: send });
    const dispatcher = /** @type {any} */ ({ foreign: true });
    const init = { headers: { authorization: 'Bearer made.up' }, dispatcher };
    await fetchWithOwnCredentials(`${TRILIBRE}/triples`, init);
    await fetchWithOwnCredentials(new Request(`${TRILIBRE}/health`), { dispatcher });
    expect(calls.map((call) => [call.path, ...credentialOf(call), call.dispatcher])).toEqual([
      ['/triples', 'Bearer made.up', null, dispatcher],
      ['/health', null, null, dispatcher],
    ]);
    // Another scheme or port of its host is another service, as all of a stack are on one host.
    for (const elsewhere of [APP, WEB, 'http://trilibre.test', `${TRILIBRE}:8443`]) {
      const reason = `a call with credentials of its own goes to ${elsewhere}, not Trilibre`;
      const url = `${elsewhere}/triples`;
      await expect(fetchWithOwnCredentials(url, init)).rejects.toThrow(reason);
      await expect(fetchWithOwnCredentials(new Request(url), init)).rejects.toThrow(reason);
    }
    expect(calls).toHaveLength(2);
  });

  it('go by what Trilibre said of client certificates, which a step has to give first', () => {
    const context = contextOver({ step: async () => {}, fetch: fakeFetch(() => ({})).send });
    const enforcement = {
      authentication: 'enforced',
      tls: 'required',
      clientCertificates: 'required',
      notAfter: undefined,
      database: undefined,
    };
    expect(() => context.clientCertificatesApply()).toThrow(NotGiven);
    context.shared.give('enforcement', enforcement);
    expect(context.clientCertificatesApply()).toBe(true);
    // The smoke stack has to require them: anything else fails the step, and does not skip it.
    context.shared.give('enforcement', { ...enforcement, clientCertificates: 'optional' });
    expect(() => context.clientCertificatesApply()).toThrow(/must enforce client certificates/);
  });
});

describe('the steps on the models of the smoke suite', () => {
  it('do not pass over models that were not imported', async () => {
    const { context, results } = suiteOver({
      fails: ({ path }) => path.startsWith('/api/models/import'),
    });
    await importSteps(context);
    expect(results.map(({ name, status }) => [status, name])).toEqual([
      ['failed', 'app-api lists and exports the demo model'],
      ['failed', 'app-api imports Archisurance.archimate'],
      ['failed', 'app-api imports kitchen-sink.saved.archimate'],
      ['skipped', 'app-api lists the imported models'],
      ['skipped', 'the exports equal the imported files'],
      ['failed', "the other reference models make the round trip, or Archi's checker refuses them"],
      ['skipped', 'an exported model imports and exports again to the same bytes'],
      [
        'failed',
        'an archive with an image of the largest size imports through the web and exports unchanged',
      ],
    ]);
  });

  it('check the imported model that is there, before they say that the other one is not', async () => {
    const { step, results } = createRunner({ log: () => {}, logError: () => {} });
    const { send } = fakeFetch(({ path }) =>
      path === '/api/models' ? { json: { items: [] } } : { status: 500, json: {} },
    );
    const context = contextOver({ step, fetch: send });
    context.shared.give('kitchenSink', { id: 'stored', counts: { images: 4 } });
    await importSteps(context);
    const said = (/** @type {string} */ name) =>
      results.find((result) => result.name === name)?.error;
    expect(said('app-api lists the imported models')).toBe('kitchenSink is not listed');
    expect(said('the exports equal the imported files')).toBe('export of stored answered HTTP 500');
  });

  /**
   * The step of the deletes over an app that holds two models of the suite, of which the admin owns the
   * first only, beside the demo model and one that the suite did not store.
   * @param {{ refusesGrant?: boolean, breaksOn?: string, keeps?: string, deletesDemo?: boolean }} [options]
   */
  async function deletes({ refusesGrant = false, breaksOn, keeps, deletesDemo = false } = {}) {
    const present = new Set(['demo-archisurance', 'another', 'admin-model', 'editor-model']);
    const owned = new Set(['admin-model']);
    const app = fakeFetch(({ method, path }) => {
      const id = path.split('/')[3] ?? '';
      if (method === 'PUT') {
        if (refusesGrant) {
          return { status: 403 };
        }
        owned.add(id);
      } else if (method === 'DELETE') {
        if (id === breaksOn || !owned.has(id)) {
          return { status: id === breaksOn ? 500 : 403 };
        }
        if (id !== keeps) {
          present.delete(id);
        }
        if (deletesDemo) {
          present.delete('demo-archisurance');
        }
        return { status: 204 };
      }
      return { json: { items: [...present].map((each) => ({ id: each })) } };
    });
    const { step, results } = createRunner({ log: () => undefined, logError: () => undefined });
    const context = contextOver({ step, fetch: app.send });
    context.roles.keep('admin', { token: 'admin', user: { id: 'the-admin', iri: 'iri' } });
    context.models.keep('admin-model');
    context.models.keep('editor-model');
    await deleteModelsStep(context);
    return { result: results[0], calls: app.calls, present };
  }

  it('delete every model that the suite stored, after a visible grant of one that is not the admin’s', async () => {
    const { result, calls, present } = await deletes();
    expect(result).toMatchObject({ status: 'passed' });
    expect([...present]).toEqual(['demo-archisurance', 'another']);
    expect(calls.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['DELETE', '/api/models/admin-model', undefined],
      ['DELETE', '/api/models/editor-model', undefined],
      ['PUT', '/api/models/editor-model/access/the-admin', { role: 'owner' }],
      ['DELETE', '/api/models/editor-model', undefined],
      ['GET', '/api/models', undefined],
    ]);
  });

  it.each([
    [{ refusesGrant: true }, "the admin's own grant on editor-model answered HTTP 403"],
    [{ breaksOn: 'admin-model' }, 'the delete of admin-model answered HTTP 500'],
    [{ keeps: 'admin-model' }, '1 deleted models are still listed'],
    [{ deletesDemo: true }, 'the demo model is no longer listed'],
  ])('fail when the stack is not left as it was: %o', async (options, error) => {
    expect((await deletes(options)).result).toMatchObject({ status: 'failed', error });
  });
});

describe('the first sign-in of a user of the smoke suite', () => {
  it('is completed with the code that is mailed after it, as nobody who is signed in', async () => {
    // The address holds a mail of just before, and the new one comes only after the first look for
    // it, as the app-api mails a code after its answer.
    const mails = [{ ID: 'old', Created: new Date().toISOString() }];
    let looks = 0;
    const { send, calls } = fakeFetch(({ method, path }) => {
      if (path.startsWith('/api/v1/search')) {
        looks += 1;
        if (looks === 3) {
          mails.push({ ID: 'new', Created: new Date().toISOString() });
        }
        return { json: { messages: mails } };
      }
      if (path.startsWith('/api/v1/message/')) {
        return {
          json: { Text: `Uw code is ${path.endsWith('/new') ? '12345678' : '00000000'}.\n` },
        };
      }
      if (method === 'POST' && path === '/api/session') {
        return { status: 403, json: { code: 'EmailNotVerified' } };
      }
      return { json: { token: 'signed in' } };
    });
    const never = async () => {
      throw new Error('the session of the admin has no part in it');
    };
    const context = contextOver({
      step: async () => {},
      fetch: send,
      adminSession: { current: never, renew: never },
    });
    const { json } = await context.signIn('new@webarchi-smoke.test', 'a password');
    expect(json.token).toBe('signed in');
    expect(calls.at(-1)).toMatchObject({
      path: '/api/session/code/verify',
      body: { email: 'new@webarchi-smoke.test', code: '12345678', bearer: true },
    });
    expect(calls.map(credentialOf)).toEqual(calls.map(() => [null, null]));
  });
});

describe('the modules of the smoke suite', () => {
  const files = readdirSync(join(REPO_ROOT, MODULES)).map((name) => `${MODULES}/${name}`);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('take their step and their assert from the runner', () => {
    expect(files.length).toBeGreaterThanOrEqual(24);
    for (const file of files) {
      const text = readFileSync(join(REPO_ROOT, file), 'utf8');
      expect(text, file).not.toMatch(/function (assert|step|skip)\(/);
    }
  });

  it('are given clients and mails that never send through the global fetch', async () => {
    vi.stubGlobal('fetch', () => {
      throw new Error('the global fetch was called');
    });
    const { context, results } = suiteOver();
    await roleSteps(context);
    await context.mail.sentTo({ to: 'somebody@webarchi-smoke.test', after: 0 });
    expect(results.map(({ status }) => status)).toEqual(['passed']);
  });
});

describe('the lint rules of the smoke suite', { timeout: 120_000 }, () => {
  // With `CI=true` typescript-eslint would lint the file on disk, not the text that a test gives it
  // (scripts/lib/typecheck-scripts.test.mjs says why).
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfig: {
      files: ['scripts/**/*.mjs', 'tests/integration/**/*.mjs'],
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  });
  const STATE = 'webarchi/no-state-beside-steps';
  const FETCH = 'no-restricted-globals';

  /**
   * What the rules refuse in a text under the name of a file: the rule and the line.
   * @param {string} file
   * @param {readonly string[]} lines
   */
  async function refused(file, lines) {
    const [result] = await eslint.lintText(`${lines.join('\n')}\n`, {
      filePath: join(REPO_ROOT, file),
    });
    expect(
      result?.messages.filter(({ fatal }) => fatal),
      file,
    ).toEqual([]);
    return result?.messages
      .filter(({ ruleId }) => ruleId === STATE || ruleId === FETCH)
      .map(({ ruleId, line }) => [ruleId, line]);
  }

  it('refuse what a step could write at the top of a module, in every form', async () => {
    const forms = [
      'let model;',
      'export let last;',
      'var counted = 0;',
      'const USER = { id: undefined };',
      'export const imported = new Map();',
      'const storedModels = [];',
      'const either = process.env.MODEL ?? {};',
      'const tokens = Object.freeze({ reader: {} });',
      'const seen = Object.freeze(new Set());',
      'const made = Object.create(null);',
      'const one = 1, many = [one];',
      'const chosen = one ? 1 : {};',
      'const part = Object.create(null).part;',
      'if (one) {',
      '  let inside;',
      '}',
    ];
    const lines = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15];
    expect(await refused(`${MODULES}/users.mjs`, forms)).toEqual(
      lines.map((line) => [STATE, line]),
    );
    expect(await refused('tests/integration/smoke-suite.mjs', forms)).toEqual([]);
  });

  it('refuse it beside the steps of a function, also around a function that runs them', async () => {
    const lines = [
      'export async function modelSteps({ step, shared }) {',
      "  let token = '';",
      '  const kept = { model: undefined };',
      "  const user = shared.need('user');",
      "  await step('first', async () => {",
      "    token = 'given';",
      '    kept.model = user.id;',
      '  });',
      "  for (const name of ['a', 'b']) {",
      '    const found = new Map();',
      '    await step(name, () => found.get(token));',
      '  }',
      '}',
      'export async function moreSteps(context, within) {',
      '  const list = [];',
      '  await within(async () => {',
      "    await context.step('second', () => list.push(1));",
      '  });',
      '}',
    ];
    expect(await refused(`${MODULES}/users.mjs`, lines)).toEqual(
      [2, 3, 4, 10, 15].map((line) => [STATE, line]),
    );
  });

  it('allow what is fixed, and what a step or a function without steps keeps to itself', async () => {
    const lines = [
      "const COOKIE = 'webarchi_session_smoke';",
      'const ADDRESS = process.env.ADDRESS ?? `http://${COOKIE}`;',
      'const LIMIT = 24 * 1024;',
      'export const HEADERS = Object.freeze({',
      "  accept: 'application/json',",
      "  methods: Object.freeze(['GET', COOKIE]),",
      '});',
      'export const MORE = Object.freeze({ ...HEADERS, limit: LIMIT });',
      'const cookiesOf = (text) => {',
      '  const cookies = new Map();',
      '  let last = text;',
      '  last += COOKIE;',
      '  return cookies.set(last, text);',
      '};',
      'export async function modelSteps({ step, shared, clients }) {',
      '  const { admin } = clients;',
      '  const method = HEADERS?.methods[0];',
      '  for (let round = 0; round < 2; round += 1) {',
      '    await step(`round ${round}`, async () => {',
      "      let token = '';",
      '      const seen = [];',
      '      token = await admin.fetch(ADDRESS, { method });',
      '      seen.push(cookiesOf(token));',
      "      shared.give('user', seen);",
      '    });',
      '  }',
      '}',
    ];
    expect(await refused(`${MODULES}/users.mjs`, lines)).toEqual([]);
  });

  it('refuse the global fetch in a module, in a measurement, and as the default of a shared helper', async () => {
    const lines = [
      "export const read = () => fetch('http://app.test');",
      'export const other = () => globalThis.fetch;',
      'export const third = () => global.fetch;',
      "export const mails = ({ fetch: doFetch = fetch }) => doFetch('http://mail.test');",
      'export const ready = (options) => options.fetch ?? globalThis.fetch;',
      "export const given = ({ fetch: doFetch }) => doFetch('http://mail.test');",
    ];
    const places = [1, 2, 3, 4, 5].map((line) => [FETCH, line]);
    for (const file of [
      `${MODULES}/users.mjs`,
      'tests/integration/smoke-suite.mjs',
      'tests/integration/measuring.mjs',
      'tests/integration/measure-reads.mjs',
      'tests/integration/make-formatting-model.mjs',
      'scripts/record-web-fixtures.mjs',
      'scripts/lib/mailpit.mjs',
      'scripts/lib/app-api-session.mjs',
    ]) {
      expect(await refused(file, lines), file).toEqual(places);
    }
  });

  it('are switched off in two places, which hand the global fetch to the clients', () => {
    const files = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard', 'tests/integration', 'scripts'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    )
      .split('\n')
      .filter((file) => file.endsWith('.mjs') && existsSync(join(REPO_ROOT, file)));
    const switchedOff = files.flatMap((file) =>
      eslintDirectives(readFileSync(join(REPO_ROOT, file), 'utf8'), file)
        .filter(
          ({ rules }) => rules.length === 0 || rules.some((rule) => [STATE, FETCH].includes(rule)),
        )
        .map(({ kind, rules, reason }) => [file, kind, rules, reason !== '']),
    );
    expect(switchedOff).toEqual([
      ['tests/integration/measuring.mjs', 'disable-next-line', [FETCH], true],
      ['tests/integration/smoke-suite.mjs', 'disable-next-line', [FETCH], true],
    ]);
  });
});
