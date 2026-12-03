// The model that a paste copies from (#289, ADR-0016): the snapshot names it in the request's
// body, and the app-api reads the snapshot's images from it. The caller needs the role of a copy
// on that model (the snapshot route's, `COPY_SOURCE_ROLE`), by a grant and not by a level; without
// it the paste answers 403 Forbidden before anything is read, the same for a model that is stored
// and one that is not, as a dry run, and inside a compound. Over HealthyData in memory, with a
// real model of another user.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { COPY_SOURCE_ROLE } from '../src/access/requirement.ts';
import type { PasteOperation } from '../src/models/operations-contract.ts';
import { copySourcesOf } from '../src/models/operations.ts';
import { codeFor } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const PASSWORD = 'a password of twelve or more';
const IMAGE_PATH = 'images/kept.png';
const IMAGE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7]);
const USERS = ['editor', 'reader', 'nobody', 'modeladmin'] as const;
type Name = (typeof USERS)[number] | 'admin';

let built: OperationsApp | undefined;
let dir: string;
const tokens = new Map<Name, string>();
/** The model of each user, of which the user is the owner, and its first view. */
const own = new Map<Name, { readonly model: string; readonly view: string }>();
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
}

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
  method: 'GET' | 'POST' | 'PUT',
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

/** A paste of one image object whose snapshot names `source` as the model copied from. */
const pasteFrom = (source: string, view: string): PasteOperation => ({
  type: 'paste',
  view,
  snapshot: {
    model: source,
    viewClass: 'ArchimateDiagramModel',
    objects: [
      {
        eClass: 'DiagramModelImage',
        id: 'x1',
        imagePath: IMAGE_PATH,
        bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
      },
    ],
    connections: [],
    concepts: [],
    profiles: [],
  },
  offset: { x: 0, y: 0 },
});

function ownOf(name: Name): { readonly model: string; readonly view: string } {
  const mine = own.get(name);
  if (mine === undefined) {
    throw new Error(`${name} has no model`);
  }
  return mine;
}

const pasteAs = (name: Name, source: string, extra: { readonly dryRun?: boolean } = {}) =>
  call(name, 'POST', `/api/models/${ownOf(name).model}/operations`, {
    operation: pasteFrom(source, ownOf(name).view),
    ...extra,
  });

const imageOf = (name: Name) =>
  call(name, 'GET', `/api/models/${ownOf(name).model}/image?path=${IMAGE_PATH}`);

/** A refusal without what differs per request: the path, the time, and the model's ID. */
function refusalOf(response: LightMyRequestResponse, source: string): unknown {
  const body = response.json<Record<string, unknown>>();
  return {
    ...body,
    path: undefined,
    timestamp: undefined,
    message: String(body.message).replace(source, '<source>'),
  };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-paste-source-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([['m1', archisurance()]], {
    access: {},
    images: { m1: new Map([[IMAGE_PATH, IMAGE]]) },
  });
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
  for (const name of USERS) {
    const created = await call('admin', 'POST', '/api/users', {
      email: emailOf(name),
      displayName: name,
      level: name === 'modeladmin' ? 'model-admin' : 'user',
      password: PASSWORD,
      mustChangePassword: false,
    });
    expect(created.statusCode, `the creation of ${name}`).toBe(201);
    const id = created.json<{ user: { id: string } }>().user.id;
    if (name === 'editor' || name === 'reader') {
      const given = await call('admin', 'PUT', `/api/models/m1/access/${id}`, { role: name });
      expect(given.statusCode, `the grant of ${name}`).toBe(200);
    }
    // Every signed-in user may create a model, and owns it.
    const mine = await call(name, 'POST', '/api/models', { name: `The model of ${name}` });
    expect(mine.statusCode).toBe(201);
    const model = mine.json<{ id: string }>().id;
    const search = await call(name, 'GET', `/api/models/${model}/search?views=true`);
    const view = search
      .json<{ matches: { id: string; kind: string }[] }>()
      .matches.find((match) => match.kind === 'view');
    if (view === undefined) {
      throw new Error('a new model has a view');
    }
    own.set(name, { model, view: view.id });
  }
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the models an operation copies from', () => {
  const into = (source: string) => pasteFrom(source, 'v1');

  it('are the other model of a paste, by itself or in a compound, once', () => {
    expect(copySourcesOf(into('m1'), 'm2')).toEqual(['m1']);
    expect(
      copySourcesOf({ type: 'compound', operations: [into('m1'), into('m3'), into('m1')] }, 'm2'),
    ).toEqual(['m1', 'm3']);
  });

  it('are not the model edited, a name that is no model ID, or another operation', () => {
    expect(copySourcesOf(into('m2'), 'm2')).toEqual([]);
    expect(copySourcesOf(into('no model/../id'), 'm2')).toEqual([]);
    expect(
      copySourcesOf({ type: 'rename', target: { kind: 'model' }, name: 'x', expected: 'v' }, 'm2'),
    ).toEqual([]);
  });
});

describe('a paste from another model', () => {
  it('is refused without a grant on that model, and copies nothing of it', async () => {
    // The model and its image are refused to the user directly.
    expect((await call('nobody', 'GET', '/api/models/m1')).statusCode).toBe(403);
    expect(
      (await call('nobody', 'GET', `/api/models/m1/image?path=${IMAGE_PATH}`)).statusCode,
    ).toBe(403);
    const pasted = await pasteAs('nobody', 'm1');
    expect(pasted.statusCode, pasted.body).toBe(403);
    expect(pasted.json()).toMatchObject({
      code: 'Forbidden',
      required: { role: COPY_SOURCE_ROLE },
    });
    expect((await imageOf('nobody')).statusCode).toBe(404);
  }, 60_000);

  it('is refused to a reader of that model: a copy needs the role of the snapshot route', async () => {
    expect(
      (await call('reader', 'GET', `/api/models/m1/image?path=${IMAGE_PATH}`)).statusCode,
    ).toBe(200);
    const snapshot = await call('reader', 'POST', '/api/models/m1/views/4056/snapshot', {
      components: ['x'],
    });
    expect(snapshot.statusCode).toBe(403);
    const pasted = await pasteAs('reader', 'm1');
    expect(pasted.statusCode, pasted.body).toBe(403);
    expect(pasted.json()).toMatchObject({ code: 'Forbidden', required: { role: 'editor' } });
    expect((await imageOf('reader')).statusCode).toBe(404);
  }, 60_000);

  it('is refused to a grant administrator without a grant: a level reaches no content', async () => {
    const pasted = await pasteAs('modeladmin', 'm1');
    expect(pasted.statusCode, pasted.body).toBe(403);
    expect((await imageOf('modeladmin')).statusCode).toBe(404);
  }, 60_000);

  it('is refused as a dry run and inside a compound too', async () => {
    expect((await pasteAs('nobody', 'm1', { dryRun: true })).statusCode).toBe(403);
    const { model, view } = ownOf('nobody');
    const compound = await call('nobody', 'POST', `/api/models/${model}/operations`, {
      operation: { type: 'compound', operations: [pasteFrom('m1', view)] },
    });
    expect(compound.statusCode, compound.body).toBe(403);
    expect((await imageOf('nobody')).statusCode).toBe(404);
  }, 60_000);

  it('answers the same for a model that is not stored', async () => {
    const stored = await pasteAs('nobody', 'm1');
    const missing = await pasteAs('nobody', 'no-such-model');
    expect(missing.statusCode).toBe(403);
    expect(refusalOf(missing, 'no-such-model')).toEqual(refusalOf(stored, 'm1'));
  }, 60_000);

  it('copies the image for an editor of that model', async () => {
    const pasted = await pasteAs('editor', 'm1');
    expect(pasted.statusCode, pasted.body).toBe(200);
    const image = await imageOf('editor');
    expect(image.statusCode).toBe(200);
    expect(new Uint8Array(image.rawPayload)).toEqual(IMAGE);
  }, 60_000);

  it('asks nothing for a paste within the model, or with a name that is no model', async () => {
    // Within the model the image has to be the model's own, which is the rule of every component
    // with an image, not a question of access.
    const within = await pasteAs('nobody', ownOf('nobody').model);
    expect(within.statusCode, within.body).toBe(404);
    expect(within.json()).toMatchObject({ code: 'ObjectNotFound' });
    // A name that is no model ID names no model: nothing is read for it, and the image is left
    // out, as one that the model copied from no longer holds.
    const unnamed = await pasteAs('nobody', 'no model/../id');
    expect(unnamed.statusCode, unnamed.body).toBe(200);
    expect((await imageOf('nobody')).statusCode).toBe(404);
  }, 60_000);
});
