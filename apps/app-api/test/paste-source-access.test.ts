// The model that a paste copies from (#289, ADR-0016): the snapshot names it in the request's
// body, and the one thing the app-api reads of it is the snapshot's images. It reads them only for
// a caller with the role of a copy on that model (the snapshot route's, `COPY_SOURCE_ROLE`), by a
// grant and not by a level. Without the right the images are left out, as those that the model no
// longer holds, so the paste answers the same for a model that is stored and one that is not; as
// a dry run, inside a compound, and after the right was taken away. Over HealthyData in memory,
// with real models of another user.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { relationshipsMatrix, VIEWPOINTS } from '@webarchi/core';
import { modelToTriples } from '@webarchi/model-rdf';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { COPY_SOURCE_ROLE } from '../src/access/requirement.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import type { PasteOperation } from '../src/models/operations-contract.ts';
import { copySourcesOf, createModelEditor } from '../src/models/operations.ts';
import { codeFor } from './mail-codes.ts';
import { memoryHealthyData, type MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { BASE_IRI, SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const PASSWORD = 'a password of twelve or more';
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IMAGE_PATH = 'images/kept.png';
const IMAGE = new Uint8Array([...PNG_START, 1, 2, 3, 4, 5, 6, 7]);
/** The image of the second model, on which only the admin has a role. */
const OTHER_PATH = 'images/other.png';
const OTHER_IMAGE = new Uint8Array([...PNG_START, 7, 6, 5, 4, 3, 2, 1]);
const USERS = ['editor', 'reader', 'nobody', 'modeladmin'] as const;
type Name = (typeof USERS)[number] | 'admin';

let built: OperationsApp | undefined;
let dir: string;
const tokens = new Map<Name, string>();
/** The model of each user, of which the user is the owner, and its first view. */
const own = new Map<Name, { readonly model: string; readonly view: string }>();
const ids = new Map<Name, string>();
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
const pasteFrom = (source: string, view: string, path = IMAGE_PATH): PasteOperation => ({
  type: 'paste',
  view,
  snapshot: {
    model: source,
    viewClass: 'ArchimateDiagramModel',
    objects: [
      {
        eClass: 'DiagramModelImage',
        id: 'x1',
        imagePath: path,
        bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
      },
    ],
    connections: [],
    concepts: [],
    profiles: [],
  },
  offset: { x: 0, y: 0 },
});

/** A paste of a note, which names no image. */
const pasteNoteFrom = (source: string, view: string): PasteOperation => ({
  ...pasteFrom(source, view),
  snapshot: {
    ...pasteFrom(source, view).snapshot,
    objects: [
      {
        eClass: 'DiagramModelNote',
        id: 'n1',
        content: 'A note',
        bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
      },
    ],
  },
});

function ownOf(name: Name): { readonly model: string; readonly view: string } {
  const mine = own.get(name);
  if (mine === undefined) {
    throw new Error(`${name} has no model`);
  }
  return mine;
}

/** A new model of the user, who owns it, with its first view. */
async function newModelOf(name: Name): Promise<{ readonly model: string; readonly view: string }> {
  const mine = await call(name, 'POST', '/api/models', { name: `A model of ${name}` });
  expect(mine.statusCode).toBe(201);
  const model = mine.json<{ id: string }>().id;
  const search = await call(name, 'GET', `/api/models/${model}/search?views=true`);
  const view = search
    .json<{ matches: { id: string; kind: string }[] }>()
    .matches.find((match) => match.kind === 'view');
  if (view === undefined) {
    throw new Error('a new model has a view');
  }
  return { model, view: view.id };
}

const operate = (name: Name, operation: unknown, extra: { readonly dryRun?: boolean } = {}) =>
  call(name, 'POST', `/api/models/${ownOf(name).model}/operations`, { operation, ...extra });

const pasteAs = (name: Name, source: string, extra: { readonly dryRun?: boolean } = {}) =>
  operate(name, pasteFrom(source, ownOf(name).view), extra);

const imageOf = (name: Name, path = IMAGE_PATH) =>
  call(name, 'GET', `/api/models/${ownOf(name).model}/image?path=${path}`);

/** The image paths of the objects that a paste added to the user's view, in the order pasted. */
async function pastedPaths(
  name: Name,
  response: LightMyRequestResponse,
): Promise<(string | undefined)[]> {
  expect(response.statusCode, response.body).toBe(200);
  const { pasted = [] } = response.json<{ pasted?: string[] }>();
  const { model, view } = ownOf(name);
  const read = await call(name, 'GET', `/api/models/${model}/views/${view}`);
  expect(read.statusCode).toBe(200);
  const children = read.json<{
    view: { children?: { id: string; imagePath?: string }[] };
  }>().view.children;
  return pasted.map((id) => children?.find((child) => child.id === id)?.imagePath);
}

/** The pastes that left their image out: the object is there, without an image. */
async function expectLeftOut(name: Name, response: LightMyRequestResponse, path = IMAGE_PATH) {
  expect(await pastedPaths(name, response)).toEqual([undefined]);
  expect((await imageOf(name, path)).statusCode).toBe(404);
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-paste-source-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp(
    [
      ['m1', archisurance()],
      ['m2', archisurance()],
    ],
    {
      access: {},
      images: { m1: new Map([[IMAGE_PATH, IMAGE]]), m2: new Map([[OTHER_PATH, OTHER_IMAGE]]) },
    },
  );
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
    ids.set(name, id);
    if (name === 'editor' || name === 'reader') {
      const given = await call('admin', 'PUT', `/api/models/m1/access/${id}`, { role: name });
      expect(given.statusCode, `the grant of ${name}`).toBe(200);
    }
    // Every signed-in user may create a model, and owns it.
    own.set(name, await newModelOf(name));
  }
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the models an operation reads besides its own', () => {
  const into = (source: string) => pasteFrom(source, 'v1');

  it('are the other model of a paste that names an image, by itself or in a compound, once', () => {
    expect(copySourcesOf(into('m1'), 'm2')).toEqual(['m1']);
    expect(
      copySourcesOf({ type: 'compound', operations: [into('m1'), into('m3'), into('m1')] }, 'm2'),
    ).toEqual(['m1', 'm3']);
  });

  it('are found for an image at any depth, and for the image of a specialization', () => {
    const nested = into('m1');
    const [image] = nested.snapshot.objects;
    nested.snapshot.objects = [
      {
        eClass: 'DiagramModelGroup',
        id: 'g1',
        children: [{ eClass: 'DiagramModelGroup', id: 'g2', children: [image] }],
      },
    ];
    expect(copySourcesOf(nested, 'm2')).toEqual(['m1']);
    const profile = pasteNoteFrom('m1', 'v1');
    profile.snapshot.profiles = [{ eClass: 'Profile', id: 'p1', name: 'P', imagePath: IMAGE_PATH }];
    expect(copySourcesOf(profile, 'm2')).toEqual(['m1']);
  });

  it('are not the model edited, a name that is no model ID, a paste without an image, or another operation', () => {
    expect(copySourcesOf(into('m2'), 'm2')).toEqual([]);
    expect(copySourcesOf(into('no model/../id'), 'm2')).toEqual([]);
    expect(copySourcesOf(pasteNoteFrom('m1', 'v1'), 'm2')).toEqual([]);
    expect(
      copySourcesOf({ type: 'rename', target: { kind: 'model' }, name: 'x', expected: 'v' }, 'm2'),
    ).toEqual([]);
  });

  it('are named by the paste alone: no other request body of the contract names a model unseen', async () => {
    // Every text in a request body of the OpenAPI document whose name speaks of a model or a
    // template. A new one fails this test until it is authorised: by the route's declaration
    // (`from: 'body.modelId'`), by the caller of an operation (`copySourcesOf`), or by a guard
    // of its own. The walk goes by the names of properties, so it is a net and not a proof.
    const document = (await appOf().app.inject({ url: '/api/docs/openapi.json' })).json<{
      paths: Record<
        string,
        Record<string, { requestBody?: { content?: Record<string, { schema?: unknown }> } }>
      >;
    }>();
    interface Schema {
      readonly type?: unknown;
      readonly properties?: Readonly<Record<string, unknown>>;
      readonly items?: unknown;
      readonly additionalProperties?: unknown;
      readonly anyOf?: readonly unknown[];
      readonly oneOf?: readonly unknown[];
      readonly allOf?: readonly unknown[];
    }
    const isSchema = (value: unknown): value is Schema =>
      typeof value === 'object' && value !== null;
    const members = (schema: Schema) => [
      ...(schema.anyOf ?? []),
      ...(schema.oneOf ?? []),
      ...(schema.allOf ?? []),
    ];
    const admitsText = (value: unknown): boolean =>
      isSchema(value) &&
      (value.type === 'string' ||
        (Array.isArray(value.type) && value.type.includes('string')) ||
        members(value).some(admitsText));
    const named = new Set<string>();
    const walk = (value: unknown, path: string) => {
      if (!isSchema(value)) {
        return;
      }
      for (const [key, property] of Object.entries(value.properties ?? {})) {
        if (/model|template/i.test(key) && admitsText(property)) {
          named.add(`${path}.${key}`);
        }
        walk(property, `${path}.${key}`);
      }
      walk(value.items, `${path}[]`);
      walk(value.additionalProperties, `${path}{}`);
      for (const member of members(value)) {
        walk(member, path);
      }
    };
    for (const [path, methods] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        for (const body of Object.values(operation.requestBody?.content ?? {})) {
          walk(body.schema, `${method.toUpperCase()} ${path}`);
        }
      }
    }
    expect([...named].sort()).toEqual([
      // The template whose model a new model copies: the template's mark guards it (templates.ts).
      'POST /api/models.templateId',
      // The paste, by itself and in a compound: `copySourcesOf`.
      'POST /api/models/{modelId}/operations.operation.operations[].snapshot.model',
      'POST /api/models/{modelId}/operations.operation.snapshot.model',
      // The model saved as a template: the route's declaration, `from: 'body.modelId'`.
      'POST /api/templates.modelId',
    ]);
  });
});

describe('a paste from another model', () => {
  it('leaves the image out for a user without a grant on that model', async () => {
    // The model and its image are refused to the user directly.
    expect((await call('nobody', 'GET', '/api/models/m1')).statusCode).toBe(403);
    expect(
      (await call('nobody', 'GET', `/api/models/m1/image?path=${IMAGE_PATH}`)).statusCode,
    ).toBe(403);
    await expectLeftOut('nobody', await pasteAs('nobody', 'm1'));
  }, 60_000);

  it('leaves it out for a reader of that model: a copy needs the role of the snapshot route', async () => {
    expect(COPY_SOURCE_ROLE).toBe('editor');
    expect(
      (await call('reader', 'GET', `/api/models/m1/image?path=${IMAGE_PATH}`)).statusCode,
    ).toBe(200);
    const snapshot = await call('reader', 'POST', '/api/models/m1/views/4056/snapshot', {
      components: ['x'],
    });
    expect(snapshot.statusCode).toBe(403);
    await expectLeftOut('reader', await pasteAs('reader', 'm1'));
  }, 60_000);

  it('leaves it out for a grant administrator without a grant: a level reaches no content', async () => {
    await expectLeftOut('modeladmin', await pasteAs('modeladmin', 'm1'));
  }, 60_000);

  it('answers a dry run the same, and as for a model that is not stored', async () => {
    const stored = await pasteAs('nobody', 'm1', { dryRun: true });
    const missing = await pasteAs('nobody', 'no-such-model', { dryRun: true });
    expect(stored.statusCode, stored.body).toBe(200);
    expect(missing.statusCode, missing.body).toBe(200);
    // A dry run answers what it would store: the same new object and nothing else, for both.
    const shape = (response: LightMyRequestResponse) => {
      const { changed, valid, violations, pasted } = response.json<{
        changed: boolean;
        valid: boolean;
        violations: unknown[];
        pasted?: string[];
      }>();
      return { changed, valid, violations, pasted: pasted?.length };
    };
    expect(shape(stored)).toEqual(shape(missing));
    expect(shape(stored)).toEqual({ changed: true, valid: true, violations: [], pasted: 1 });
    await expectLeftOut('nobody', await pasteAs('nobody', 'no-such-model'));
  }, 60_000);

  it('copies the image for an editor of that model', async () => {
    const pasted = await pasteAs('editor', 'm1');
    expect(await pastedPaths('editor', pasted)).toEqual([IMAGE_PATH]);
    const image = await imageOf('editor');
    expect(image.statusCode).toBe(200);
    expect(new Uint8Array(image.rawPayload)).toEqual(IMAGE);
  }, 60_000);

  it('decides per model inside a compound, after an operation that the caller may do', async () => {
    // The editor of m1 has no role on m2: one compound copies the image of m1 and leaves out
    // that of m2, and the rename before them is stored. Into a new model, which holds no image.
    const { model, view } = await newModelOf('editor');
    const imageIn = (path: string) =>
      call('editor', 'GET', `/api/models/${model}/image?path=${path}`);
    expect((await imageIn(IMAGE_PATH)).statusCode).toBe(404);
    const read = await call('editor', 'GET', `/api/models/${model}`);
    const compound = await call('editor', 'POST', `/api/models/${model}/operations`, {
      operation: {
        type: 'compound',
        operations: [
          {
            type: 'rename',
            target: { kind: 'model' },
            name: 'Renamed in the compound',
            expected: read.json<{ version: string }>().version,
          },
          pasteFrom('m1', view),
          pasteFrom('m2', view, OTHER_PATH),
        ],
      },
    });
    expect(compound.statusCode, compound.body).toBe(200);
    const copied = await imageIn(IMAGE_PATH);
    expect(copied.statusCode).toBe(200);
    expect(new Uint8Array(copied.rawPayload)).toEqual(IMAGE);
    expect((await imageIn(OTHER_PATH)).statusCode).toBe(404);
    const after = await call('editor', 'GET', `/api/models/${model}`);
    expect(after.json<{ name: string }>().name).toBe('Renamed in the compound');
  }, 60_000);

  it('pastes what names no image whatever the role, and asks nothing for a paste within the model', async () => {
    // Everything but the images comes with the snapshot, which the client holds.
    const { view, model } = ownOf('nobody');
    const note = await operate('nobody', pasteNoteFrom('m1', view));
    expect(note.statusCode, note.body).toBe(200);
    expect(note.json<{ pasted?: string[] }>().pasted).toHaveLength(1);
    // Within the model the image has to be the model's own, which is the rule of every component
    // with an image, not a question of access.
    const within = await pasteAs('nobody', model);
    expect(within.statusCode, within.body).toBe(404);
    expect(within.json()).toMatchObject({ code: 'ObjectNotFound' });
  }, 60_000);

  it('leaves the image out once the role on that model is taken away', async () => {
    // The editor copied while an editor; as a reader the same paste gets no image any more.
    const lowered = await call('admin', 'PUT', `/api/models/m1/access/${ids.get('editor') ?? ''}`, {
      role: 'reader',
    });
    expect(lowered.statusCode).toBe(200);
    expect(await pastedPaths('editor', await pasteAs('editor', 'm1'))).toEqual([undefined]);
  }, 60_000);
});

describe('a paste whose write collides with another', () => {
  /**
   * Pastes the image object from m1 into a view of m2 with the editor by itself, over two models
   * in memory, while a write of another client between the dry run and the commit makes the
   * editor build the change again. Answers which models the caller was asked for, and the image
   * paths that m2 holds afterwards.
   */
  async function pasteWithCollision(mayCopyAt: (question: number) => boolean) {
    const target = archisurance();
    const view = target.folders.find((folder) => folder.type === 'diagrams')?.elements[0]?.id;
    if (view === undefined) {
      throw new Error('Archisurance has a view');
    }
    let collisions = 1;
    const memory: MemoryHealthyData = memoryHealthyData(
      [
        ...modelToTriples(archisurance(), {
          baseIri: BASE_IRI,
          modelId: 'm1',
          images: new Map([[IMAGE_PATH, IMAGE]]),
        }),
        ...modelToTriples(target, { baseIri: BASE_IRI, modelId: 'm2' }),
      ],
      {
        afterDryRun: () => {
          if (collisions-- > 0) {
            // Another client changes the model resource, as every edit does with its last change.
            memory.insert([
              {
                subject: `${BASE_IRI}model/m2`,
                predicate: 'https://example.org/touched',
                object: { termType: 'iri', value: 'https://example.org/yes' },
              },
            ]);
          }
        },
      },
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: memory.fetch,
    });
    const editor = createModelEditor({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 1000,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      maxUnpackedBytes: 32 * 1024 * 1024,
      rules: () => Promise.resolve(relationshipsMatrix),
      viewpoints: () => Promise.resolve(VIEWPOINTS.map((viewpoint) => viewpoint.id)),
    });
    const asked: string[] = [];
    const result = await editor.apply(
      'm2',
      { operation: pasteFrom('m1', view) },
      {
        mayCopyFrom: (modelId) => {
          asked.push(modelId);
          return Promise.resolve(mayCopyAt(asked.length));
        },
      },
    );
    expect(result.changed).toBe(true);
    const paths = memory
      .stored()
      .filter(
        (item) =>
          item.triple.subject.startsWith(`${BASE_IRI}model/m2/`) &&
          item.triple.predicate.endsWith('imagePath'),
      )
      .map((item) => item.triple.object.value);
    return { asked, holdsImage: paths.includes(IMAGE_PATH) };
  }

  it('asks the caller again before it builds the change again', async () => {
    // With the right at both builds the image is copied, which shows what the next test looks at.
    expect(await pasteWithCollision(() => true)).toEqual({ asked: ['m1', 'm1'], holdsImage: true });
  }, 60_000);

  it('stores what the second answer allows: no image once the right is gone', async () => {
    expect(await pasteWithCollision((question) => question === 1)).toEqual({
      asked: ['m1', 'm1'],
      holdsImage: false,
    });
  }, 60_000);
});
