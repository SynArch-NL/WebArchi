import { describe, expect, it } from 'vitest';

import {
  AppApiError,
  createAppApi,
  expectData,
  expectOk,
  type FolderResponse,
  getApiModelsByModelIdTreeByFolderId,
  getApiModelsByModelId,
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
});
