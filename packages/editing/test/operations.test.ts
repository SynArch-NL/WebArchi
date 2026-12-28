// The operations protocol for any client (operations.ts), against a stub of the app-api client:
// the batches of a read of versions (at most 100 IDs, and a query under the length that proxies
// allow), a refused read or operation as an OperationFailure, and the reads of a selection before
// an edit, with the model's details from the shell's own read.

import type { AppApi, ObjectVersion, Operation, OperationResult } from '@webarchi/app-api-client';
import { describe, expect, it, vi } from 'vitest';

import {
  applyOperation,
  OperationFailure,
  readCurrent,
  readExpected,
  readVersions,
  type EditingReads,
} from '../src/operations.ts';

interface VersionsQuery {
  readonly url: string;
  readonly query: { readonly ids: readonly string[] };
}

interface Answer {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly status: number;
}

/** What the stub answers, as the generated client answers: the body, or the error, with the response. */
type Answered = Answer & { readonly response: { readonly ok: boolean; readonly status: number } };

const MODEL = 'm1';

/**
 * A stub of the app-api client: `get` answers the versions of the IDs asked, but for `missing`,
 * and `post` answers `post`. Every read's query is kept, for the batches.
 */
function stubApi(
  options: {
    readonly missing?: readonly string[];
    readonly post?: Answer;
    readonly get?: Answer;
  } = {},
) {
  const queries: (readonly string[])[] = [];
  const get = vi.fn((init: VersionsQuery) => {
    const ids = init.query.ids;
    queries.push(ids);
    if (options.get !== undefined) {
      return Promise.resolve({
        ...options.get,
        response: { ok: false, status: options.get.status },
      });
    }
    const items: ObjectVersion[] = ids
      .filter((id) => !(options.missing ?? []).includes(id))
      .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}`, name: `n-${id}` }));
    return Promise.resolve({ data: { items }, response: { ok: true, status: 200 } });
  });
  const post = vi.fn<(init: Record<string, unknown>) => Promise<Answered>>(() => {
    const answer = options.post ?? { data: {}, status: 200 };
    return Promise.resolve({
      ...answer,
      response: { ok: answer.status < 400, status: answer.status },
    });
  });
  return { api: { get, post } as unknown as AppApi, get, post, queries };
}

const reads = (api: AppApi, model = vi.fn()): EditingReads => ({
  api,
  modelId: MODEL,
  model: model.mockResolvedValue({ version: 'v-model', name: 'The model' }),
});

describe('reading versions (the versions route)', () => {
  it('reads at most 100 IDs per read, each ID once', async () => {
    const { api, queries } = stubApi();
    const ids = Array.from({ length: 250 }, (_, i) => `id-${String(i)}`);

    const versions = await readVersions(api, MODEL, [...ids, ...ids.slice(0, 20)]);

    expect(queries.map((query) => query.length)).toEqual([100, 100, 50]);
    expect(versions.size).toBe(250);
    expect(versions.get('id-249')).toEqual({
      target: { kind: 'concept', id: 'id-249' },
      version: 'v-id-249',
      name: 'n-id-249',
    });
  });

  it('keeps every read under the length of a URL that proxies allow', async () => {
    const { api, queries } = stubApi();
    const ids = Array.from(
      { length: 60 },
      (_, i) => `${String(i).padStart(4, '0')}${'x'.repeat(96)}`,
    );

    const versions = await readVersions(api, MODEL, ids);

    expect(queries.length).toBeGreaterThan(1);
    for (const query of queries) {
      const length = query.reduce((sum, id) => sum + `ids=${encodeURIComponent(id)}&`.length, 0);
      expect(length).toBeLessThanOrEqual(6000);
    }
    expect(queries.flat()).toEqual(ids);
    expect(versions.size).toBe(60);
  });

  it('leaves out the IDs that the model no longer has', async () => {
    const { api } = stubApi({ missing: ['gone'] });

    const versions = await readVersions(api, MODEL, ['kept', 'gone']);

    expect([...versions.keys()]).toEqual(['kept']);
  });

  it('refuses a read that the app-api refused, with its reason', async () => {
    const { api } = stubApi({
      get: { error: { code: 'StorageUnavailable', message: 'Trilibre is down' }, status: 503 },
    });

    await expect(readVersions(api, MODEL, ['a'])).rejects.toMatchObject({
      name: 'OperationFailure',
      status: 503,
      code: 'StorageUnavailable',
      message: 'Trilibre is down',
    });
  });
});

describe('applying an operation (the operations route)', () => {
  const rename: Operation = {
    type: 'rename',
    target: { kind: 'concept', id: 'c1' },
    expected: 'v1',
    name: 'New name',
  };

  it('sends the operation, and its dry run only when asked', async () => {
    const result = { changed: true } as unknown as OperationResult;
    const { api, post } = stubApi({ post: { data: result, status: 200 } });

    await expect(applyOperation(api, MODEL, rename)).resolves.toBe(result);
    await applyOperation(api, MODEL, rename, { dryRun: true });

    expect(post.mock.calls.map(([{ url, path, body }]) => ({ url, path, body }))).toEqual([
      {
        url: '/api/models/{modelId}/operations',
        path: { modelId: MODEL },
        body: { operation: rename },
      },
      {
        url: '/api/models/{modelId}/operations',
        path: { modelId: MODEL },
        body: { operation: rename, dryRun: true },
      },
    ]);
  });

  it('refuses a conflict with the objects that changed', async () => {
    const conflicts = [{ target: { kind: 'concept', id: 'c1' }, expected: 'v1', current: 'v2' }];
    const { api } = stubApi({
      post: { error: { code: 'ConflictingChange', message: 'c1 changed', conflicts }, status: 409 },
    });

    const failure = await applyOperation(api, MODEL, rename).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(OperationFailure);
    expect(failure).toMatchObject({
      status: 409,
      code: 'ConflictingChange',
      conflicts,
      issues: [],
    });
  });

  it('takes an answer that is no error body, such as a proxy page, as a failure without a reason', async () => {
    const { api } = stubApi({ post: { error: '<html>Bad gateway</html>', status: 502 } });

    await expect(applyOperation(api, MODEL, rename)).rejects.toMatchObject({
      status: 502,
      message: 'The app-api answered 502',
      conflicts: [],
    });
  });
});

describe('the reads before an edit of a selection', () => {
  const selection = [
    { id: MODEL, kind: 'model' },
    { id: 'f1', kind: 'folder' },
    { id: 'e1', kind: 'element' },
    { id: 'r1', kind: 'relationship' },
    { id: 'v1', kind: 'view' },
    { id: 'o1', kind: 'component' },
    { id: 'img', kind: 'image' },
  ];

  it("expects the model's version from the shell's read, and the others' from the versions route", async () => {
    const { api, queries } = stubApi();
    const model = vi.fn();

    const expected = await readExpected(reads(api, model), selection);

    expect(expected).toEqual([
      { target: { kind: 'model' }, expected: 'v-model' },
      { target: { kind: 'folder', id: 'f1' }, expected: 'v-f1' },
      { target: { kind: 'concept', id: 'e1' }, expected: 'v-e1' },
      { target: { kind: 'concept', id: 'r1' }, expected: 'v-r1' },
      { target: { kind: 'view', id: 'v1' }, expected: 'v-v1' },
      { target: { kind: 'component', id: 'o1' }, expected: 'v-o1' },
    ]);
    expect(queries).toEqual([['f1', 'e1', 'r1', 'v1', 'o1']]);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('reads the model only for an edit of the model itself', async () => {
    const { api, queries } = stubApi();
    const model = vi.fn();

    await readExpected(reads(api, model), [{ id: 'f1', kind: 'folder' }]);
    await readExpected(reads(api, model), [{ id: 'img', kind: 'image' }]);

    expect(model).not.toHaveBeenCalled();
    expect(queries).toEqual([['f1']]);
  });

  it('fails for an object that the model no longer has, as the operation would', async () => {
    const { api } = stubApi({ missing: ['gone'] });

    const objects = [
      { id: 'gone', kind: 'view' },
      { id: 'kept', kind: 'element' },
    ];
    await expect(readExpected(reads(api), objects)).rejects.toMatchObject({
      status: 404,
      code: 'ObjectNotFound',
    });
    // Or leaves it out, for an edit that the others get all the same (#571).
    await expect(readExpected(reads(api), objects, { leaveOutGone: true })).resolves.toEqual([
      { target: { kind: 'concept', id: 'kept' }, expected: 'v-kept' },
    ]);
  });

  it('reads the versions with their names by ID, the model by its own ID, and leaves out what is gone', async () => {
    const { api } = stubApi({ missing: ['gone'] });

    const current = await readCurrent(reads(api), [
      { id: MODEL, kind: 'model' },
      { id: 'e1', kind: 'element' },
      { id: 'gone', kind: 'view' },
      { id: 'img', kind: 'image' },
    ]);

    expect([...current.entries()]).toEqual([
      [MODEL, { target: { kind: 'model' }, expected: 'v-model', name: 'The model' }],
      ['e1', { target: { kind: 'concept', id: 'e1' }, expected: 'v-e1', name: 'n-e1' }],
    ]);
  });
});
