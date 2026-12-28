// What the measurements and the two scripts that write fixtures share (tests/integration/measuring.mjs,
// #322): who calls, what a duration holds, how a refusal is told, and how the numbers are summed up.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  answered,
  createMeasuring,
  foundBy,
  inventory,
  largeModel,
  readsOf,
  summaryOf,
  timesOf,
  trilibrePart,
} from '../../tests/integration/measuring.mjs';

const APP = 'http://app.test';
const TRILIBRE = 'https://trilibre.test';

/** @typedef {import('../../tests/integration/measuring.mjs').Answer} Answer */
/** @typedef {{ method: string, url: string, headers: Headers, body: any, dispatcher: unknown }} Call */

/** The clock of the durations: it stands still, but for what a call takes. */
let clock = 0;
beforeEach(() => {
  clock = 1_000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The callers over a `fetch` that signs the admin in, which takes 500 ms, and answers any other call
 * with what `answer` says: its headers after 12.34 ms, and its body, if it has one, 100 ms later.
 * @param {(call: Call) => Response} answer
 */
function measuringOver(answer) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {typeof fetch} */
  const send = async (input, init) => {
    const call = {
      method: init?.method ?? 'GET',
      url: String(input),
      headers: new Headers(init?.headers),
      body: init?.body,
      dispatcher: init?.dispatcher,
    };
    calls.push(call);
    if (call.url === `${APP}/api/session`) {
      clock += 500;
      return Response.json({ token: 'the admin' });
    }
    clock += 12.34;
    const response = answer(call);
    // The rest of an answer comes after its headers, and takes 100 ms.
    return response.body === null
      ? response
      : new Response(
          response.body.pipeThrough(
            new TransformStream({
              transform(chunk, controller) {
                clock += 100;
                controller.enqueue(chunk);
              },
            }),
          ),
          response,
        );
  };
  return { calls, ...createMeasuring({ fetch: send, appApiUrl: APP }) };
}

/** What the script says in its log, without the time. */
const logged = () => vi.mocked(console.log).mock.calls.map(([line]) => String(line).slice(9));

describe('the admin of the measurements', () => {
  it('signs in once, before the clock of the first request starts, and stops it with the last of the body', async () => {
    const { admin, calls } = measuringOver(() => Response.json({ items: [] }));
    const first = await admin.read('/api/models');
    const second = await admin.read('/api/models');
    expect([first.ms, second.ms]).toEqual([112.3, 112.3]);
    expect(calls.map(({ url, headers }) => [url, headers.get('authorization')])).toEqual([
      [`${APP}/api/session`, null],
      [`${APP}/api/models`, 'Bearer the admin'],
      [`${APP}/api/models`, 'Bearer the admin'],
    ]);
  });

  it('sends bytes as a file and anything else as JSON, within the limit of a read or a write', async () => {
    const limits = vi.spyOn(AbortSignal, 'timeout');
    const { admin, calls } = measuringOver(() => Response.json({}));
    const file = new Uint8Array([1, 2]);
    await admin.request('GET', '/api/models');
    await admin.request('POST', '/api/models/one/import', file);
    await admin.request('POST', '/api/models', { name: 'Measured' });
    expect(calls.slice(1).map(({ headers, body }) => [headers.get('content-type'), body])).toEqual([
      [null, undefined],
      ['application/octet-stream', file],
      ['application/json', '{"name":"Measured"}'],
    ]);
    expect(limits.mock.calls.slice(1)).toEqual([[30_000], [330_000], [330_000]]);
  });

  it("answers the body, the JSON of one, and Trilibre's part of the time", async () => {
    const { admin } = measuringOver(({ url }) =>
      url.endsWith('/export')
        ? new Response('<xml/>', { headers: { 'content-type': 'application/octet-stream' } })
        : Response.json(
            { id: 'one' },
            { headers: { 'server-timing': 'healthydata;dur=10.6;desc="4 calls", app;dur=12' } },
          ),
    );
    const model = await admin.read('/api/models/one');
    expect([model.json, model.trilibre]).toEqual([{ id: 'one' }, { ms: 10.6, calls: 4 }]);
    expect(trilibrePart(model)).toBe('Trilibre 11 ms in 4 calls');
    const file = await admin.read('/api/models/one/export');
    expect([file.json, file.trilibre, new TextDecoder().decode(file.bytes)]).toEqual([
      undefined,
      undefined,
      '<xml/>',
    ]);
    expect(trilibrePart(file)).toBe('Trilibre ?');
  });

  it('answers a request whatever its status, and fails anything else that is refused', async () => {
    const { admin } = measuringOver(() =>
      Response.json({ code: 'ConflictingChange', message: 'It changed since' }, { status: 409 }),
    );
    expect((await admin.request('GET', '/api/models')).status).toBe(409);
    const refused = 'answered HTTP 409: {"code":"ConflictingChange","message":"It changed since"}';
    await expect(admin.read('/api/models')).rejects.toThrow(`GET /api/models ${refused}`);
    await expect(admin.operate('one', { type: 'rename' })).rejects.toThrow(`rename ${refused}`);
    await expect(admin.operate('one', { type: 'rename' }, { what: 'a view' })).rejects.toThrow(
      `a view (rename) ${refused}`,
    );
    await expect(admin.importFile(new Uint8Array(), 'a.xml')).rejects.toThrow(
      `the import of a.xml ${refused}`,
    );
    await expect(admin.deleteModel('one')).rejects.toThrow(`the delete of model one ${refused}`);
  });

  it('takes only the status that it asks for as success', () => {
    const answer = /** @type {Answer} */ ({ status: 200, json: undefined });
    expect(answered(answer, 200, 'the read')).toBe(answer);
    expect(() => answered(answer, 201, 'the import')).toThrow('the import answered HTTP 200');
    const long = { ...answer, json: { issues: 'x'.repeat(5_000) } };
    expect(() => answered(long, 201, 'the import')).toThrow(
      /^the import answered HTTP 200: .{998}$/,
    );
  });

  it('applies an operation, also as a dry run', async () => {
    const { admin, calls } = measuringOver(() => Response.json({ changed: true }));
    const operation = { type: 'rename', name: 'New' };
    await admin.operate('one', operation);
    await admin.operate('one', operation, { dryRun: true, what: 'only for an error' });
    expect(calls.slice(1).map(({ method, url, body }) => [method, url, JSON.parse(body)])).toEqual([
      ['POST', `${APP}/api/models/one/operations`, { operation }],
      ['POST', `${APP}/api/models/one/operations`, { operation, dryRun: true }],
    ]);
  });

  it('imports a model as its file and deletes it, and says both', async () => {
    const { admin, calls } = measuringOver(({ method }) =>
      method === 'DELETE'
        ? new Response(null, { status: 204 })
        : Response.json({ id: 'one', counts: { triples: 7 } }, { status: 201 }),
    );
    const imported = await admin.importModel(largeModel(0.001), 'a model.archimate');
    expect(imported.json.id).toBe('one');
    expect(await admin.deleteModel('one')).toBe(12.3);
    const [, post, remove] = calls;
    expect(post?.url).toBe(`${APP}/api/models/import?fileName=a%20model.archimate`);
    expect(new TextDecoder().decode(post?.body)).toContain('<archimate:model');
    expect([remove?.method, remove?.url]).toEqual(['DELETE', `${APP}/api/models/one`]);
    // A call without a body names no type of one: the app-api answers a DELETE that does with 400.
    expect(remove?.headers.get('content-type')).toBeNull();
    expect(logged()).toEqual([
      `import of a model.archimate (${post?.body.length} bytes)`,
      'imported 7 triples in 112 ms',
      'deleted model one in 12.3 ms',
    ]);
  });
});

describe('the test scripts as a caller of Trilibre', () => {
  it('bring their certificate, asked anew at each call, and no session of the app-api', async () => {
    const { trilibre, calls } = measuringOver(() => Response.json({ valid: true }));
    let renewed = 0;
    const certificate = { dispatcher: () => /** @type {any} */ ({ renewed: ++renewed }) };
    const scripts = trilibre(TRILIBRE, certificate);
    await scripts.read('/validation/capabilities');
    const { json, ms } = await scripts.request('POST', '/validation/dataset');
    expect([json, ms]).toEqual([{ valid: true }, 112.3]);
    expect(calls.map(({ url, headers }) => [url, headers.get('authorization')])).toEqual([
      [`${TRILIBRE}/validation/capabilities`, null],
      [`${TRILIBRE}/validation/dataset`, null],
    ]);
    expect(calls.map(({ dispatcher }) => dispatcher)).toEqual([{ renewed: 1 }, { renewed: 2 }]);
  });
});

describe('the numbers of a measurement', () => {
  it('are the least, the median, the 95th percentile, and the greatest', () => {
    const twenty = Array.from({ length: 20 }, (_, index) => 20 - index);
    expect(summaryOf(twenty)).toEqual({ count: 20, min: 1, median: 11, p95: 20, max: 20 });
    expect(summaryOf([10, 9, 100])).toEqual({ count: 3, min: 9, median: 10, p95: 100, max: 100 });
    expect(twenty[0]).toBe(20);
    expect(() => summaryOf([])).toThrow('nothing was measured');
  });

  it('leave the 95th percentile out of a few requests, and name each number of calls once', () => {
    expect(timesOf([3, 1, 2])).toEqual({ times: 3, ms: { min: 1, median: 2, max: 3 } });
    const reads = [
      { ms: 5, trilibre: { ms: 1, calls: 4 } },
      { ms: 7, trilibre: { ms: 1, calls: 4 } },
      { ms: 6, trilibre: { ms: 1, calls: 5 } },
    ].map((read) => /** @type {Answer} */ (/** @type {any} */ (read)));
    expect(readsOf(reads)).toEqual({
      times: 3,
      ms: { min: 5, median: 6, max: 7 },
      calls: [4, 5],
    });
  });

  it('count what a search found, not the page that it answered (#322)', () => {
    const page = Array.from({ length: 1000 }, (_, index) => ({ id: String(index) }));
    expect(foundBy({ total: 3646, matches: page })).toEqual({ matches: 3646, answered: 1000 });
  });
});

describe('what the edits are measured on', () => {
  it('has the elements by folder, the most related one, and what each view holds', () => {
    /** @type {(id: string, elements: object[], folders?: object[]) => object} */
    const folder = (id, elements, folders = []) => ({ eClass: 'Folder', id, elements, folders });
    const model = /** @type {any} */ ({
      folders: [
        folder(
          'business',
          [{ eClass: 'BusinessActor', id: 'actor' }],
          [folder('inner', [{ eClass: 'BusinessRole', id: 'role' }])],
        ),
        folder('other', [{ eClass: 'Junction', id: 'junction' }]),
        folder('relations', [
          { eClass: 'AssignmentRelationship', id: 'r1', source: 'actor', target: 'role' },
          { eClass: 'AssociationRelationship', id: 'r2', source: 'role', target: 'junction' },
        ]),
        folder('diagrams', [
          { eClass: 'SketchModel', id: 'sketch', children: [{ id: 'sticky' }] },
          {
            eClass: 'ArchimateDiagramModel',
            id: 'view',
            children: [
              { id: 'a', sourceConnections: [{ id: 'c1' }], children: [{ id: 'b' }] },
              { id: 'c', sourceConnections: [{ id: 'c2' }, { id: 'c3' }] },
            ],
          },
        ]),
      ],
    });
    const { elements, views, hub, degree } = inventory(model);
    expect(elements).toEqual([
      { id: 'actor', type: 'BusinessActor', top: 'business' },
      { id: 'role', type: 'BusinessRole', top: 'business' },
      { id: 'junction', type: 'Junction', top: 'other' },
    ]);
    expect(views).toEqual([{ id: 'view', objects: 3, connections: 3 }]);
    expect([hub.id, degree('role'), degree('actor'), degree('nobody')]).toEqual(['role', 2, 1, 0]);
    expect(() => inventory(/** @type {any} */ ({ folders: [] }))).toThrow('has no element');
  });

  it('is the largest model within the capacity, or a fraction of it', () => {
    const { elements, views } = inventory(largeModel(0.1));
    expect([elements.length, views.length]).toEqual([330, 13]);
  });
});
