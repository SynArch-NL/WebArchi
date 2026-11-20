import { describe, expect, it } from 'vitest';

import {
  AppApiError,
  createAppApi,
  expectData,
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
});
