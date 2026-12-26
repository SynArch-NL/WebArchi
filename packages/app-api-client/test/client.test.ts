import { describe, expect, it } from 'vitest';

import {
  AppApiError,
  createAppApi,
  expectData,
  expectOk,
  type FolderResponse,
  getApiModelsByModelIdTreeByFolderId,
  getApiModelsByModelId,
  getApiModelsByModelIdViewsByViewId,
  isDotSegment,
  pathSegment,
  postApiModelsByModelIdViewsByViewIdSnapshot,
  UnaddressableIdError,
} from '../src/index.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the app-api client', () => {
  it('calls the typed routes with their path parameters', async () => {
    const urls: string[] = [];
    const folder: FolderResponse = {
      folder: {
        id: 'f',
        kind: 'folder',
        type: 'Folder',
        name: 'Business',
        label: 'Business',
        text: 'Business',
      },
      documentation: '',
      properties: [],
      items: [],
      version: '0123456789abcdef0123456789abcdef',
    };
    const api = createAppApi({
      baseUrl: 'http://app-api.test/',
      fetch: (request) => {
        urls.push(new Request(request).url);
        return Promise.resolve(json(200, folder));
      },
    });
    const data = await expectData(
      getApiModelsByModelIdTreeByFolderId({ client: api, path: { modelId: 'm 1', folderId: 'f' } }),
    );
    expect(data).toEqual(folder);
    expect(urls).toEqual(['http://app-api.test/api/models/m%201/tree/f']);
  });

  it('takes the slashes at the end off the base URL, and no other, in one pass', async () => {
    const urls: string[] = [];
    const calledAt = async (baseUrl: string) => {
      const api = createAppApi({
        baseUrl,
        fetch: (request) => {
          urls.push(new Request(request).url);
          return Promise.resolve(json(200, {}));
        },
      });
      await expectData(getApiModelsByModelId({ client: api, path: { modelId: 'm' } }));
    };
    // More of them than the generated client takes off itself, one at each merge of its settings.
    await calledAt('http://app-api.test////////');
    await calledAt('http://app-api.test//web//archi//');
    expect(urls).toEqual([
      'http://app-api.test/api/models/m',
      'http://app-api.test//web//archi/api/models/m',
    ]);
    // It takes some milliseconds. The limit is far above that, for a busy machine.
    const started = performance.now();
    createAppApi({ baseUrl: `http://app-api.test/${'/'.repeat(160_000)}a` });
    expect(performance.now() - started).toBeLessThan(2_500);
  });

  it("turns a failure into an error with the app-api's reason", async () => {
    const api = createAppApi({
      baseUrl: 'http://app-api.test',
      fetch: () =>
        Promise.resolve(
          json(404, { statusCode: 404, message: 'No model nope', code: 'ModelNotFound' }),
        ),
    });
    const failure = expectData(getApiModelsByModelId({ client: api, path: { modelId: 'nope' } }));
    await expect(failure).rejects.toBeInstanceOf(AppApiError);
    await expect(failure).rejects.toMatchObject({
      status: 404,
      code: 'ModelNotFound',
      message: 'No model nope',
    });
  });

  it('tells the seconds to wait that a refusal names, and none when it names none (#296)', async () => {
    const refusedWith = (headers: Record<string, string>) =>
      expectOk(
        getApiModelsByModelId({
          client: createAppApi({
            baseUrl: 'http://app-api.test',
            fetch: () =>
              Promise.resolve(
                new Response(JSON.stringify({ message: 'Later', code: 'TooManyAttempts' }), {
                  status: 429,
                  headers: { 'content-type': 'application/json', ...headers },
                }),
              ),
          }),
          path: { modelId: 'm' },
        }),
      );
    await expect(refusedWith({ 'retry-after': '900' })).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 900,
    });
    for (const headers of [{}, { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }]) {
      await expect(refusedWith(headers as Record<string, string>)).rejects.toMatchObject({
        retryAfterSeconds: undefined,
      });
    }
  });

  describe('a call without an answer rejects with the error a plain fetch gives', () => {
    const call = (fetch: typeof globalThis.fetch) =>
      expectData(
        getApiModelsByModelId({
          client: createAppApi({ baseUrl: 'http://app-api.test', fetch }),
          path: { modelId: 'm' },
        }),
      );

    it('a network failure', async () => {
      const failure = new TypeError('fetch failed');
      await expect(call(() => Promise.reject(failure))).rejects.toBe(failure);
    });

    it('an abort, as React Query aborts a read', async () => {
      const controller = new AbortController();
      controller.abort();
      const read = getApiModelsByModelId({
        client: createAppApi({
          baseUrl: 'http://app-api.test',
          fetch: (input, init) => globalThis.fetch(input, init),
        }),
        path: { modelId: 'm' },
        signal: controller.signal,
      });
      await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('a successful answer that is not JSON', async () => {
      await expect(
        call(() => Promise.resolve(new Response('<html>proxy</html>', { status: 200 }))),
      ).rejects.toBeInstanceOf(SyntaxError);
    });

    it('a successful answer with an empty body and no length', async () => {
      const empty = () => {
        const body = new ReadableStream<Uint8Array>({
          start: (stream) => {
            stream.close();
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      };
      await expect(call(empty)).rejects.toBeInstanceOf(SyntaxError);
    });

    it('a successful answer with an empty body of length 0', async () => {
      await expect(
        call(() =>
          Promise.resolve(new Response('', { status: 200, headers: { 'content-length': '0' } })),
        ),
      ).rejects.toBeInstanceOf(SyntaxError);
    });

    it('but not a 204, which has no content to parse', async () => {
      const api = createAppApi({
        baseUrl: 'http://app-api.test',
        fetch: () => Promise.resolve(new Response(null, { status: 204 })),
      });
      await expect(
        expectOk(getApiModelsByModelId({ client: api, path: { modelId: 'm' } })),
      ).resolves.toBeUndefined();
    });

    it('a body whose read fails after a successful status', async () => {
      const broken = () => {
        const body = new ReadableStream<Uint8Array>({
          start: (stream) => {
            stream.enqueue(new TextEncoder().encode('{"items":'));
            stream.error(new TypeError('terminated'));
          },
        });
        return Promise.resolve(
          new Response(body, { status: 200, headers: { 'content-length': '100' } }),
        );
      };
      await expect(call(broken)).rejects.toThrow('terminated');
    });
  });

  it('expectOk passes any success and refuses an error status with its reason', async () => {
    const api = (status: number, body: unknown) =>
      createAppApi({
        baseUrl: 'http://app-api.test',
        fetch: () => Promise.resolve(json(status, body)),
      });
    await expect(
      expectOk(getApiModelsByModelId({ client: api(200, {}), path: { modelId: 'm' } })),
    ).resolves.toBeUndefined();
    await expect(
      expectOk(
        getApiModelsByModelId({
          client: api(403, { statusCode: 403, message: 'No access', code: 'Forbidden' }),
          path: { modelId: 'm' },
        }),
      ),
    ).rejects.toMatchObject({ status: 403, code: 'Forbidden', message: 'No access' });
  });

  // The URL standard reads `.` and `..` as steps in the path, also percent-encoded (issue #489).
  it('sends no call with . or .. as a parameter of its path, which would name another resource', async () => {
    const urls: string[] = [];
    const api = createAppApi({
      baseUrl: 'http://app-api.test',
      fetch: (request) => {
        urls.push(new Request(request).url);
        return Promise.resolve(json(200, {}));
      },
    });
    for (const viewId of ['..', '.']) {
      const read = getApiModelsByModelIdViewsByViewId({
        client: api,
        path: { modelId: 'm', viewId },
      });
      await expect(read).rejects.toBeInstanceOf(UnaddressableIdError);
      await expect(read).rejects.toMatchObject({ parameter: 'viewId', id: viewId });
      await expect(
        postApiModelsByModelIdViewsByViewIdSnapshot({
          client: api,
          path: { modelId: 'm', viewId },
          body: { components: ['c'] },
        }),
      ).rejects.toBeInstanceOf(UnaddressableIdError);
    }
    await expect(
      getApiModelsByModelId({ client: api, path: { modelId: '..' } }),
    ).rejects.toMatchObject({ parameter: 'modelId' });
    expect(urls).toEqual([]);
    // An ID that only holds dots beside other characters is an ID like any other.
    await getApiModelsByModelIdViewsByViewId({
      client: api,
      path: { modelId: 'm', viewId: '...' },
    });
    await getApiModelsByModelIdViewsByViewId({ client: api, path: { modelId: 'm', viewId: '.a' } });
    expect(urls).toEqual([
      'http://app-api.test/api/models/m/views/...',
      'http://app-api.test/api/models/m/views/.a',
    ]);
  });

  it('refuses such a call with the message that its caller gives, as the web gives its catalogue text', async () => {
    const api = createAppApi({
      baseUrl: 'http://app-api.test',
      fetch: () => Promise.reject(new Error('sent')),
      describeUnaddressable: (id) => `No address for ${id}`,
    });
    await expect(
      getApiModelsByModelIdViewsByViewId({ client: api, path: { modelId: 'm', viewId: '..' } }),
    ).rejects.toMatchObject({ name: 'UnaddressableIdError', message: 'No address for ..' });
  });

  it('puts an ID into a path that it builds itself, but . and ..', () => {
    expect(pathSegment('a b/c')).toBe('a%20b%2Fc');
    expect(pathSegment('...')).toBe('...');
    expect(() => pathSegment('..', 'modelId')).toThrow(UnaddressableIdError);
    expect(() => pathSegment('.')).toThrow(/New ID/);
    expect(['.', '..', '...', '.a', '%2E'].map(isDotSegment)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
