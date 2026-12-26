// The template routes and a real model that is no template (ADR-0016, decision 5.16; issue #323).
// Every signed-in user reads and downloads every template and makes a model from one, so the mark of
// a template is all that keeps those routes from a model: a model of another user, named as a template, is
// not found on any of them, is not copied, and is not listed, exactly as an ID that is not stored;
// and the owner of a model, whom the authorization of a template's owner lets through for the
// model's ID, changes and deletes nothing of it through the template routes. Each test has its
// control: the same request for a template that the same user saved. Over HealthyData in memory.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { ARCHI_MODEL_VERSION } from '@webarchi/core';
import { readTemplate } from '@webarchi/exchange';
import { modelIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { hashPassword } from '../src/access/password.ts';
import { issueToken } from '../src/access/session-token.ts';
import { BASE_IRI, SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const MODEL = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/models/model_zipped.archimate',
  import.meta.url,
);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PASSWORD = 'a password of twelve or more';
const UNKNOWN = 'not-stored';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

type Name = 'owner' | 'other';
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const original = loadArchimateFile(new Uint8Array(readFileSync(MODEL)));

let built: OperationsApp | undefined;
let dir: string;
const tokens = new Map<Name, string>();
/** The template that the owner saved of the model: the control of every test. */
let templateId: string;

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

function call(name: Name, method: Method, url: string, payload?: Record<string, unknown>) {
  return appOf().app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${tokens.get(name) ?? ''}` },
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Everything that is stored, to show that a refused request wrote nothing. */
function stored(): string {
  return JSON.stringify(appOf().healthyData.stored());
}

async function modelIds(name: Name): Promise<string[]> {
  const response = await call(name, 'GET', '/api/models');
  expect(response.statusCode).toBe(200);
  return response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
}

function expectNoTemplate(
  response: { statusCode: number; json(): unknown },
  id: string,
  label: string,
) {
  expect(response.statusCode, label).toBe(404);
  expect(response.json(), label).toMatchObject({
    code: 'TemplateNotFound',
    message: `No template ${id} is stored`,
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-template-mark-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([['m1', { ...original.model, version: ARCHI_MODEL_VERSION }]], {
    // The model holds an image under the path of a template's first thumbnail, which nothing
    // but the mark keeps from the thumbnail route.
    images: { m1: new Map([...original.images, ['Thumbnails/1.png', new Uint8Array(PNG)]]) },
    access: {},
  });
  const { access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: 'admin@example.org',
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  const passwordHash = await hashPassword(PASSWORD);
  for (const name of ['owner', 'other'] as const) {
    const user = await access.store.createUser(
      {
        email: `${name}@example.org`,
        displayName: name,
        level: 'user',
        emailVerified: true,
        passwordHash,
        mustChangePassword: false,
      },
      SYSTEM_ACTOR,
    );
    tokens.set(
      name,
      issueToken(
        access.keys,
        { userId: user.id, credentialVersion: user.credentialVersion },
        Math.floor(Date.now() / 1000),
      ).token,
    );
    if (name === 'owner') {
      // The model is the owner's alone: the other user holds no grant on it.
      await access.grants.setGrant(
        { model: modelIri(BASE_IRI, 'm1'), user: user.iri, role: 'owner' },
        SYSTEM_ACTOR,
      );
    }
  }
  const saved = await call('owner', 'POST', '/api/templates', {
    modelId: 'm1',
    name: 'The control',
    thumbnails: [{ number: 1, png: PNG.toString('base64') }],
  });
  expect(saved.statusCode, saved.body).toBe(201);
  templateId = saved.json<{ id: string }>().id;
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('a model of another user, named as a template (issue #323)', { timeout: 60_000 }, () => {
  it('is a model that the other user may not read, and the owner may', async () => {
    // What the tests below stand on: a real model, stored, and closed to the other user.
    expect((await call('owner', 'GET', '/api/models/m1')).statusCode).toBe(200);
    const refused = await call('other', 'GET', '/api/models/m1');
    expect(refused.statusCode).toBe(403);
    expect(await modelIds('other')).toEqual([]);
    expect(await modelIds('owner')).toEqual(['m1']);
  });

  it('is not copied into a new model, as an ID that is not stored is not', async () => {
    const before = stored();
    for (const id of ['m1', UNKNOWN]) {
      const response = await call('other', 'POST', '/api/models', { templateId: id });
      expectNoTemplate(response, id, `a new model from ${id}`);
    }
    expect(stored()).toBe(before);
    expect(await modelIds('other')).toEqual([]);
    // The owner of the model does not copy it that way either: it is no template.
    expectNoTemplate(
      await call('owner', 'POST', '/api/models', { templateId: 'm1' }),
      'm1',
      'a new model from m1, as its owner',
    );
    expect(stored()).toBe(before);
  });

  it('is copied when it is a template: the control', async () => {
    const response = await call('other', 'POST', '/api/models', { templateId });
    expect(response.statusCode, response.body).toBe(201);
    const id = response.json<{ id: string }>().id;
    expect(await modelIds('other')).toEqual([id]);
    expect((await call('other', 'DELETE', `/api/models/${id}`)).statusCode).toBe(204);
  });

  it('answers nothing of itself on the template routes that every user reads', async () => {
    for (const id of ['m1', UNKNOWN]) {
      expectNoTemplate(
        await call('other', 'GET', `/api/templates/${id}`),
        id,
        `the template ${id}`,
      );
      expectNoTemplate(
        await call('other', 'GET', `/api/templates/${id}/thumbnails/1`),
        id,
        `the thumbnail of ${id}`,
      );
      // The download is open to every signed-in user as well (#560).
      expectNoTemplate(
        await call('other', 'GET', `/api/templates/${id}/export`),
        id,
        `the download of ${id}`,
      );
    }
    // The same routes answer the template, with its thumbnail and its file.
    const summary = await call('other', 'GET', `/api/templates/${templateId}`);
    expect(summary.statusCode).toBe(200);
    expect(summary.json()).toMatchObject({ id: templateId, name: 'The control' });
    const thumbnail = await call('other', 'GET', `/api/templates/${templateId}/thumbnails/1`);
    expect(thumbnail.statusCode).toBe(200);
    expect(Buffer.from(thumbnail.rawPayload)).toEqual(PNG);
    const download = await call('other', 'GET', `/api/templates/${templateId}/export`);
    expect(download.statusCode).toBe(200);
    expect(readTemplate(new Uint8Array(download.rawPayload)).manifest.name).toBe('The control');
  });

  it('is not in the list of templates, for the other user or for its owner', async () => {
    for (const name of ['other', 'owner'] as const) {
      const response = await call(name, 'GET', '/api/templates');
      expect(response.statusCode).toBe(200);
      expect(response.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
        templateId,
      ]);
    }
  });

  it("is refused to the other user on the routes of a template's owner, as a real template is", async () => {
    const before = stored();
    for (const id of ['m1', templateId]) {
      for (const [method, url, payload] of [
        ['PATCH', `/api/templates/${id}`, { name: 'Taken' }],
        ['DELETE', `/api/templates/${id}`, undefined],
      ] as const) {
        const response = await call('other', method, url, payload);
        expect(response.statusCode, `${method} ${url}`).toBe(403);
        expect(response.json(), `${method} ${url}`).toMatchObject({
          code: 'Forbidden',
          required: { role: 'owner' },
        });
      }
    }
    expect(stored()).toBe(before);
  });
});

describe(
  "a model named as a template by the model's owner (issue #323)",
  { timeout: 60_000 },
  () => {
    // The owner of a model holds the owner's grant on its IRI, which is what the authorization of a
    // template's owner asks: the routes themselves refuse the model, by its mark.
    it('is not exported, changed, or deleted through the template routes', async () => {
      const before = stored();
      expectNoTemplate(
        await call('owner', 'GET', '/api/templates/m1/export'),
        'm1',
        'the export as a template',
      );
      expectNoTemplate(
        await call('owner', 'PATCH', '/api/templates/m1', {
          name: 'Now a template',
          description: 'It is not',
        }),
        'm1',
        'the name of a template',
      );
      expectNoTemplate(await call('owner', 'DELETE', '/api/templates/m1'), 'm1', 'the delete');
      expect(stored()).toBe(before);
      expect((await call('owner', 'GET', '/api/models/m1')).statusCode).toBe(200);
    });

    it('is exported, changed, and deleted when it is a template: the control', async () => {
      const saved = await call('owner', 'POST', '/api/templates', {
        modelId: 'm1',
        name: 'Another',
      });
      expect(saved.statusCode).toBe(201);
      const id = saved.json<{ id: string }>().id;
      expect((await call('owner', 'GET', `/api/templates/${id}/export`)).statusCode).toBe(200);
      const changed = await call('owner', 'PATCH', `/api/templates/${id}`, { name: 'Renamed' });
      expect(changed.statusCode).toBe(200);
      expect(changed.json()).toMatchObject({ name: 'Renamed' });
      expect((await call('owner', 'DELETE', `/api/templates/${id}`)).statusCode).toBe(204);
      expectNoTemplate(await call('owner', 'GET', `/api/templates/${id}`), id, 'the deleted one');
    });
  },
);

describe('the template rule under the model routes (issue #323)', { timeout: 60_000 }, () => {
  it('opens a template to every user and a model to its grants only', async () => {
    // The rule reads the same mark: a model without it stays closed to a user without a grant
    // on every read of the model, while the template of the same model is read.
    for (const path of ['', '/tree', '/export', '/events']) {
      const response = await call('other', 'GET', `/api/models/m1${path}`);
      expect(response.statusCode, `m1${path}`).toBe(403);
      expect(response.json(), `m1${path}`).toMatchObject({
        code: 'Forbidden',
        required: { role: 'reader' },
      });
    }
    for (const path of ['', '/tree']) {
      const response = await call('other', 'GET', `/api/models/${templateId}${path}`);
      expect(response.statusCode, `the template${path}`).toBe(200);
    }
  });
});
