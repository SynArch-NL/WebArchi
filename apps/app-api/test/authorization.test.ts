// The authorization of the routes (ADR-0016, workset 6a): every route declares what it needs and
// the declaration is enforced; the matrix of a user without a grant, a reader, an editor, an owner,
// a model admin, and the admin on the model routes; the lists and details with `access`; the
// owner's grant of a created model and of a template; the template rule under the model routes;
// the access routes with LastOwner; the grants that go with a deleted model and a deleted user;
// and the cleanup. Over HealthyData in memory.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { readTemplate } from '@webarchi/exchange';
import { modelIri } from '@webarchi/model-rdf';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAuthorization } from '../src/access/authorization.ts';
import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { codeFor } from './mail-codes.ts';
import { BASE_IRI, SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const PASSWORD = 'a password of twelve or more';
const USERS = ['owner', 'editor', 'reader', 'nobody', 'solo'] as const;
type Name = (typeof USERS)[number] | 'modeladmin' | 'admin';

let built: OperationsApp | undefined;
let dir: string;
const tokens = new Map<Name, string>();
const ids = new Map<Name, string>();
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

/** The address of a test's user (ADR-0017). */
const emailOf = (name: Name) => `${name}@example.org`;

async function tokenOf(name: Name): Promise<string> {
  const cached = tokens.get(name);
  if (cached !== undefined) {
    return cached;
  }
  let response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: emailOf(name), password: PASSWORD, bearer: true },
  });
  // An address that an admin gave is verified by the code mailed to it at the first sign-in.
  if (response.statusCode === 403) {
    response = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: {
        email: emailOf(name),
        code: await codeFor(appOf().access.mailer, emailOf(name)),
        bearer: true,
      },
    });
  }
  expect(response.statusCode, `the sign-in of ${name}`).toBe(200);
  const token = response.json<{ token: string }>().token;
  tokens.set(name, token);
  return token;
}

async function call(
  name: Name,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  const options: InjectOptions = {
    method,
    url,
    headers: { authorization: `Bearer ${await tokenOf(name)}` },
  };
  if (payload !== undefined) {
    options.payload = payload as NonNullable<InjectOptions['payload']>;
  }
  return appOf().app.inject(options);
}

const rename = (name: string, version: string) => ({
  operation: { type: 'rename', target: { kind: 'model' }, name, expected: version },
});

async function versionOf(name: Name, modelId: string): Promise<string> {
  const response = await call(name, 'GET', `/api/models/${modelId}`);
  expect(response.statusCode).toBe(200);
  return response.json<{ version: string }>().version;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-authorization-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([['m1', archisurance()]], { access: {} });
  const { access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: emailOf('admin'),
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  for (const name of [...USERS, 'modeladmin'] as const) {
    const created = await call('admin', 'POST', '/api/users', {
      email: emailOf(name),
      displayName: name,
      level: name === 'modeladmin' ? 'model-admin' : 'user',
      password: PASSWORD,
      mustChangePassword: false,
    });
    expect(created.statusCode, `the creation of ${name}`).toBe(201);
    ids.set(name, created.json<{ user: { id: string } }>().user.id);
  }
  const me = await call('admin', 'GET', '/api/session');
  ids.set('admin', me.json<{ user: { id: string } }>().user.id);
  for (const [name, role] of [
    ['owner', 'owner'],
    ['editor', 'editor'],
    ['reader', 'reader'],
  ] as const) {
    const given = await call('admin', 'PUT', `/api/models/m1/access/${ids.get(name) ?? ''}`, {
      role,
    });
    expect(given.statusCode, `the grant of ${name}`).toBe(200);
  }
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the declarations', () => {
  it('fail closed: a route without one answers 500 UndeclaredRoute', async () => {
    const { access } = appOf();
    const authorization = createAuthorization({
      grants: access.grants,
      client: { triplesOfSubject: () => Promise.resolve([]) },
      baseIri: BASE_IRI,
    });
    const sent: { code?: number; body?: unknown } = {};
    const reply = {
      code(status: number) {
        sent.code = status;
        return this;
      },
      header() {
        return this;
      },
      send(body: unknown) {
        sent.body = body;
        return Promise.resolve(this);
      },
    };
    const request = {
      routeOptions: { schema: {}, url: '/api/undeclared' },
      method: 'GET',
      url: '/api/undeclared',
      session: undefined,
      modelAccess: undefined,
      log: silentLog,
    };
    await authorization.authorize(
      request as unknown as Parameters<typeof authorization.authorize>[0],
      reply as unknown as Parameters<typeof authorization.authorize>[1],
    );
    expect(sent.code).toBe(500);
    expect(sent.body).toMatchObject({ code: 'UndeclaredRoute' });
  });
});

describe('the matrix on a model', () => {
  it('refuses a user without a grant everything but the list, with what is required', async () => {
    const read = await call('nobody', 'GET', '/api/models/m1');
    expect(read.statusCode).toBe(403);
    expect(read.json()).toMatchObject({ code: 'Forbidden', required: { role: 'reader' } });
    expect((await call('nobody', 'GET', '/api/models/m1/tree')).statusCode).toBe(403);
    expect((await call('nobody', 'GET', '/api/models/m1/export')).statusCode).toBe(403);
    const edit = await call('nobody', 'POST', '/api/models/m1/operations', rename('x', 'v'));
    expect(edit.statusCode).toBe(403);
    expect(edit.json()).toMatchObject({ required: { role: 'editor' } });
    expect((await call('nobody', 'DELETE', '/api/models/m1')).statusCode).toBe(403);
    expect((await call('nobody', 'GET', '/api/models/m1/access')).statusCode).toBe(403);
    const list = await call('nobody', 'GET', '/api/models');
    expect(list.statusCode).toBe(200);
    expect(list.json<{ items: unknown[] }>().items).toEqual([]);
    // A model that is not stored is no different from one the user may not read (decision 5.5).
    expect((await call('nobody', 'GET', '/api/models/no-such-model')).statusCode).toBe(403);
  }, 60_000);

  it('lets a reader read and nothing else, an editor edit, and an owner also delete and manage', async () => {
    const read = await call('reader', 'GET', '/api/models/m1');
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ access: { role: 'reader', manage: false } });
    const readerEdit = await call(
      'reader',
      'POST',
      '/api/models/m1/operations',
      rename('By the reader', await versionOf('reader', 'm1')),
    );
    expect(readerEdit.statusCode).toBe(403);
    expect(readerEdit.json()).toMatchObject({ required: { role: 'editor' } });
    expect((await call('reader', 'GET', '/api/models/m1/access')).statusCode).toBe(403);

    const editorEdit = await call(
      'editor',
      'POST',
      '/api/models/m1/operations',
      rename('By the editor', await versionOf('editor', 'm1')),
    );
    expect(editorEdit.statusCode).toBe(200);
    const editorDelete = await call('editor', 'DELETE', '/api/models/m1');
    expect(editorDelete.statusCode).toBe(403);
    expect(editorDelete.json()).toMatchObject({ required: { role: 'owner' } });
    expect((await call('editor', 'GET', '/api/models/m1/access')).statusCode).toBe(403);

    const grants = await call('owner', 'GET', '/api/models/m1/access');
    expect(grants.statusCode).toBe(200);
    const items = grants.json<{ items: { user: { email: string }; role: string }[] }>().items;
    expect(items.map((item) => [item.user.email.replace('@example.org', ''), item.role])).toEqual([
      ['admin', 'owner'],
      ['editor', 'editor'],
      ['owner', 'owner'],
      ['reader', 'reader'],
    ]);
    const list = await call('owner', 'GET', '/api/models');
    expect(list.json<{ items: { id: string; access: unknown }[] }>().items).toMatchObject([
      { id: 'm1', access: { role: 'owner', manage: true } },
    ]);
    expect((await call('reader', 'GET', '/api/models')).json()).toMatchObject({
      items: [{ id: 'm1', access: { role: 'reader', manage: false } }],
    });
  }, 60_000);

  it('gives each role its own token of a conditional read (F9)', async () => {
    // The access answered is part of the token (performance plan F9, #77): an answer never keeps
    // an access that no longer holds (ADR-0016).
    const owner = await call('owner', 'GET', '/api/models/m1');
    const reader = await call('reader', 'GET', '/api/models/m1');
    expect(owner.statusCode).toBe(200);
    expect(reader.statusCode).toBe(200);
    expect(owner.headers.etag).not.toBe(reader.headers.etag);
    const again = await call('reader', 'GET', '/api/models/m1');
    expect(again.headers.etag).toBe(reader.headers.etag);
  });

  it('lets a grant administrator see every model and its grants, not its content, and gives 404 for a missing one', async () => {
    const list = await call('modeladmin', 'GET', '/api/models');
    expect(list.json()).toMatchObject({
      items: [{ id: 'm1', access: { role: null, manage: true } }],
    });
    const read = await call('modeladmin', 'GET', '/api/models/m1');
    expect(read.statusCode).toBe(403);
    expect((await call('modeladmin', 'GET', '/api/models/m1/access')).statusCode).toBe(200);
    expect((await call('modeladmin', 'GET', '/api/models/no-such-model')).statusCode).toBe(404);
    expect((await call('admin', 'GET', '/api/models/no-such-model/export')).statusCode).toBe(404);
    // Giving themselves access is visible like any other grant (decision 5.11).
    const self = await call(
      'modeladmin',
      'PUT',
      `/api/models/m1/access/${ids.get('modeladmin') ?? ''}`,
      { role: 'reader' },
    );
    expect(self.statusCode).toBe(200);
    expect(self.json()).toMatchObject({
      user: { email: 'modeladmin@example.org' },
      role: 'reader',
    });
    expect((await call('modeladmin', 'GET', '/api/models/m1')).statusCode).toBe(200);
    expect(
      (await call('modeladmin', 'DELETE', `/api/models/m1/access/${ids.get('modeladmin') ?? ''}`))
        .statusCode,
    ).toBe(204);
    // The admin adopted m1 at the bootstrap (decision 5.10).
    expect((await call('admin', 'GET', '/api/models/m1')).json()).toMatchObject({
      access: { role: 'owner', manage: true },
    });
    // A grant for a missing user or model is refused.
    expect(
      (
        await call('admin', 'PUT', '/api/models/m1/access/7c9e6679-7425-40de-944b-e07fc1f90ae7', {
          role: 'reader',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call('admin', 'PUT', `/api/models/no-such-model/access/${ids.get('reader') ?? ''}`, {
          role: 'reader',
        })
      ).statusCode,
    ).toBe(404);
  }, 60_000);
});

describe('the owner of a new model, the last owner, and a deleted model', () => {
  let created: string;

  it('makes the creator the owner, in the batch of the model', async () => {
    const response = await call('nobody', 'POST', '/api/models', { name: 'Mine' });
    expect(response.statusCode).toBe(201);
    created = response.json<{ id: string }>().id;
    const list = await call('nobody', 'GET', '/api/models');
    expect(list.json()).toMatchObject({
      items: [{ id: created, access: { role: 'owner', manage: true } }],
    });
    const grants = await call('nobody', 'GET', `/api/models/${created}/access`);
    const items = grants.json<{
      items: { user: { email: string }; role: string; grantedBy: string }[];
    }>().items;
    expect(items).toMatchObject([{ user: { email: 'nobody@example.org' }, role: 'owner' }]);
    expect(items[0]?.grantedBy).toBe(`${BASE_IRI}user/${ids.get('nobody') ?? ''}`);
    expect((await call('reader', 'GET', `/api/models/${created}`)).statusCode).toBe(403);
  }, 60_000);

  it('never loses its last owner through the access routes', async () => {
    const lowered = await call(
      'admin',
      'PUT',
      `/api/models/${created}/access/${ids.get('nobody') ?? ''}`,
      {
        role: 'reader',
      },
    );
    expect(lowered.statusCode).toBe(400);
    expect(lowered.json()).toMatchObject({ code: 'LastOwner' });
    const taken = await call(
      'admin',
      'DELETE',
      `/api/models/${created}/access/${ids.get('nobody') ?? ''}`,
    );
    expect(taken.statusCode).toBe(400);
    expect(taken.json()).toMatchObject({ code: 'LastOwner' });
    // An owner may give owner (decision 5.17); then the first may step down.
    const second = await call(
      'nobody',
      'PUT',
      `/api/models/${created}/access/${ids.get('reader') ?? ''}`,
      {
        role: 'owner',
      },
    );
    expect(second.statusCode).toBe(200);
    expect(
      (
        await call('nobody', 'PUT', `/api/models/${created}/access/${ids.get('nobody') ?? ''}`, {
          role: 'editor',
        })
      ).statusCode,
    ).toBe(200);
    expect((await call('nobody', 'DELETE', `/api/models/${created}`)).statusCode).toBe(403);
  }, 60_000);

  it('takes the grants along when the model is deleted', async () => {
    const { access } = appOf();
    expect((await access.grants.grantsOfModel(modelIri(BASE_IRI, created))).length).toBe(2);
    expect((await call('reader', 'DELETE', `/api/models/${created}`)).statusCode).toBe(204);
    expect(await access.grants.grantsOfModel(modelIri(BASE_IRI, created))).toEqual([]);
    expect((await call('reader', 'GET', `/api/models/${created}`)).statusCode).toBe(403);
  }, 60_000);
});

describe('templates', () => {
  let templateId: string;

  it('are saved by an owner of the model, who owns the template; everyone reads them', async () => {
    const refused = await call('editor', 'POST', '/api/templates', { modelId: 'm1', name: 'T' });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ required: { role: 'owner' } });
    const saved = await call('owner', 'POST', '/api/templates', { modelId: 'm1', name: 'T' });
    expect(saved.statusCode).toBe(201);
    expect(saved.json()).toMatchObject({ access: { owner: true, manage: true } });
    templateId = saved.json<{ id: string }>().id;
    const list = await call('nobody', 'GET', '/api/templates');
    expect(list.json()).toMatchObject({
      items: [{ id: templateId, access: { owner: false, manage: false } }],
    });
    expect((await call('modeladmin', 'GET', '/api/templates')).json()).toMatchObject({
      items: [{ id: templateId, access: { owner: false, manage: true } }],
    });
    expect((await call('nobody', 'GET', `/api/templates/${templateId}`)).statusCode).toBe(200);
    expect(
      (await call('modeladmin', 'PATCH', `/api/templates/${templateId}`, { name: 'U' })).statusCode,
    ).toBe(403);
    expect(
      (await call('owner', 'PATCH', `/api/templates/${templateId}`, { name: 'U' })).statusCode,
    ).toBe(200);
  }, 60_000);

  it('are downloaded and added from a file by every signed-in user (#560), and by nobody else', async () => {
    const url = `/api/templates/${templateId}/export`;
    const own = await call('owner', 'GET', url);
    expect(own.statusCode).toBe(200);
    for (const name of ['nobody', 'reader', 'editor', 'modeladmin', 'admin'] as const) {
      const response = await call(name, 'GET', url);
      expect(response.statusCode, name).toBe(200);
      expect(response.headers['content-disposition'], name).toBe(
        own.headers['content-disposition'],
      );
      expect(readTemplate(new Uint8Array(response.rawPayload)).manifest.name, name).toBe('U');
    }

    // Who adds a file owns the template, and every signed-in user reads and downloads it.
    const file = Buffer.from(own.rawPayload);
    const add = async (headers: Record<string, string>) =>
      appOf().app.inject({
        method: 'POST',
        url: '/api/templates/import?fileName=shared.architemplate',
        headers: { 'content-type': 'application/octet-stream', ...headers },
        payload: file,
      });
    const added = await add({ authorization: `Bearer ${await tokenOf('nobody')}` });
    expect(added.statusCode, added.body).toBe(201);
    expect(added.json()).toMatchObject({ name: 'U', access: { owner: true, manage: true } });
    const addedUrl = `/api/templates/${added.json<{ id: string }>().id}`;
    expect((await call('reader', 'GET', addedUrl)).json()).toMatchObject({
      name: 'U',
      access: { owner: false, manage: false },
    });
    expect((await call('reader', 'GET', `${addedUrl}/export`)).statusCode).toBe(200);
    expect((await call('reader', 'DELETE', addedUrl)).statusCode).toBe(403);

    // Without a session neither: nothing of the template is answered, and nothing is stored.
    const before = JSON.stringify(appOf().healthyData.stored());
    for (const response of [await appOf().app.inject({ method: 'GET', url }), await add({})]) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: 'Unauthenticated' });
      expect(response.headers['content-disposition']).toBeUndefined();
    }
    expect(JSON.stringify(appOf().healthyData.stored())).toBe(before);
    expect((await call('nobody', 'DELETE', addedUrl)).statusCode).toBe(204);
  }, 60_000);

  it("follow the template rule under the model routes: read for everyone, write for the template's owner", async () => {
    expect((await call('nobody', 'GET', `/api/models/${templateId}`)).statusCode).toBe(200);
    expect((await call('nobody', 'GET', `/api/models/${templateId}/tree`)).statusCode).toBe(200);
    const edit = await call(
      'nobody',
      'POST',
      `/api/models/${templateId}/operations`,
      rename('x', await versionOf('nobody', templateId)),
    );
    expect(edit.statusCode).toBe(403);
    const ownerEdit = await call(
      'owner',
      'POST',
      `/api/models/${templateId}/operations`,
      rename('Renamed template model', await versionOf('owner', templateId)),
    );
    expect(ownerEdit.statusCode).toBe(200);
    // A new model from the template: everyone, and the creator owns the new model.
    const fromTemplate = await call('nobody', 'POST', '/api/models', { templateId });
    expect(fromTemplate.statusCode).toBe(201);
    const newId = fromTemplate.json<{ id: string }>().id;
    expect((await call('nobody', 'GET', `/api/models/${newId}`)).json()).toMatchObject({
      access: { role: 'owner', manage: true },
    });
    expect((await call('nobody', 'DELETE', `/api/models/${newId}`)).statusCode).toBe(204);
    expect((await call('nobody', 'DELETE', `/api/templates/${templateId}`)).statusCode).toBe(403);
    expect((await call('owner', 'DELETE', `/api/templates/${templateId}`)).statusCode).toBe(204);
  }, 60_000);
});

describe('a deleted user and the cleanup', () => {
  it("gives the deleting admin the models the user owned alone, and lists a user's models", async () => {
    const mine = await call('solo', 'POST', '/api/models', { name: 'Solo model' });
    expect(mine.statusCode).toBe(201);
    const soloModel = mine.json<{ id: string }>().id;
    // A template the user owns alone is taken over too, so the admin is told of it as well.
    const saved = await call('solo', 'POST', '/api/templates', {
      modelId: soloModel,
      name: 'Solo template',
    });
    expect(saved.statusCode).toBe(201);
    const soloTemplate = saved.json<{ id: string }>().id;
    const shown = await call('admin', 'GET', `/api/users/${ids.get('solo') ?? ''}`);
    expect(shown.json<{ ownedModels: unknown[] }>().ownedModels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: soloModel, name: 'Solo model', kind: 'model' }),
        expect.objectContaining({ id: soloTemplate, name: 'Solo template', kind: 'template' }),
      ]),
    );
    expect(shown.json<{ ownedModels: unknown[] }>().ownedModels).toHaveLength(2);
    expect((await call('admin', 'DELETE', `/api/users/${ids.get('solo') ?? ''}`)).statusCode).toBe(
      204,
    );
    const grants = await call('admin', 'GET', `/api/models/${soloModel}/access`);
    expect(grants.json()).toMatchObject({
      items: [
        {
          user: { email: 'admin@example.org' },
          role: 'owner',
          grantedBy: `${BASE_IRI}user/${ids.get('admin') ?? ''}`,
        },
      ],
    });
    expect((await call('admin', 'GET', `/api/models/${soloModel}`)).json()).toMatchObject({
      access: { role: 'owner', manage: true },
    });
    expect((await call('admin', 'DELETE', `/api/models/${soloModel}`)).statusCode).toBe(204);
    // The template too: the admin owns it after the takeover, and it is downloaded as before (#560).
    expect((await call('nobody', 'GET', `/api/templates/${soloTemplate}/export`)).statusCode).toBe(
      200,
    );
    expect((await call('admin', 'DELETE', `/api/templates/${soloTemplate}`)).statusCode).toBe(204);
  }, 60_000);

  it('removes the orphans for an admin only', async () => {
    const { access } = appOf();
    await access.grants.setGrant(
      {
        model: modelIri(BASE_IRI, 'gone'),
        user: `${BASE_IRI}user/${ids.get('reader') ?? ''}`,
        role: 'reader',
      },
      SYSTEM_ACTOR,
    );
    expect((await call('modeladmin', 'POST', '/api/access/cleanup')).statusCode).toBe(403);
    const cleaned = await call('admin', 'POST', '/api/access/cleanup');
    expect(cleaned.statusCode).toBe(200);
    expect(cleaned.json()).toEqual({ removed: 1 });
  }, 60_000);
});
