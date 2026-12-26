// A handler reached without a session fails, and never answers as if everyone might see everything
// (#316). The hooks of the app keep such a request out with 401 (authorization.test.ts,
// auth-before-body.test.ts); here they are out of the way, as after a change of their order or of a
// route's declaration: the app's own guard then fails every route that is not public, and behind
// it every handler whose answer depends on the caller, or that stores what the caller will own,
// fails by itself, before it reads or writes. A model or a template is not stored without an owner
// either when its handler has a session and the request's actor is not known.

import type { AppInstance } from '../src/app-instance.ts';
import Fastify, { type InjectOptions } from 'fastify';
import { createModel } from '@webarchi/core';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Session } from '../src/access/authentication.ts';
import type { AccessRequirement } from '../src/access/requirement.ts';
import { registerModelEventRoutes } from '../src/routes/model-events.ts';
import { registerModelRoutes } from '../src/routes/models.ts';
import { registerOperationRoutes } from '../src/routes/operations.ts';
import { registerReadModelRoutes } from '../src/routes/read-models.ts';
import { registerTemplateRoutes } from '../src/routes/templates.ts';
import { ANONYMOUS } from './fixed-owner.ts';
import { BASE_IRI, OWNER, operationsApp, type OperationsApp } from './operations-app.ts';

describe('the app without its authentication and authorization', () => {
  let built: OperationsApp;

  beforeAll(async () => {
    built = await operationsApp([['m1', createModel('Secret')]]);
    await built.app.ready();
    const { authentication, authorization } = built.access;
    vi.spyOn(authentication, 'authenticate').mockResolvedValue();
    vi.spyOn(authentication, 'confirm').mockResolvedValue();
    vi.spyOn(authorization, 'authorize').mockResolvedValue();
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await built.app.close();
  });

  /** The routes of the OpenAPI document that are not public, each as a request. */
  function guardedRoutes() {
    const { paths } = built.app.swagger() as unknown as {
      paths: Record<string, Record<string, { readonly 'x-access': AccessRequirement }>>;
    };
    return Object.entries(paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(([, operation]) => !('public' in operation['x-access']))
        .map(([method]) => ({
          method: method.toUpperCase() as 'GET',
          url: path.replaceAll('{modelId}', 'm1').replaceAll(/\{\w+\}/g, '1'),
          headers: ANONYMOUS,
          ...(['post', 'put', 'patch'].includes(method) ? { payload: {} } : {}),
        })),
    );
  }

  it('fails on every route that is not public, and reads and writes nothing', async () => {
    const calls = built.healthyData.calls();
    const answers: Record<string, number> = {};
    const routes = guardedRoutes();
    for (const route of routes) {
      const response = await built.app.inject(route);
      answers[`${route.method} ${route.url}`] = response.statusCode;
      expect(response.body).not.toContain('Secret');
    }
    expect(routes.length).toBeGreaterThan(45);
    expect(Object.entries(answers).filter(([, status]) => status !== 500)).toEqual([]);
    expect(built.healthyData.calls()).toBe(calls);
  });

  it('answers a public route', async () => {
    const response = await built.app.inject({ url: '/api/health', headers: ANONYMOUS });
    expect(response.statusCode).toBe(200);
  });
});

/** A request whose body is a file, as an import takes it. */
const upload = (url: string, payload: Buffer): InjectOptions => ({
  method: 'POST',
  url,
  headers: { 'content-type': 'application/octet-stream' },
  payload,
});

describe('a new model or template of a request whose user is not known as its actor', () => {
  it('is not stored, where one of a signed-in user is: the four routes that make one', async () => {
    const built = await operationsApp([['m1', createModel('Kept')]]);
    const { app, healthyData } = built;
    try {
      const saved: InjectOptions = {
        method: 'POST',
        url: '/api/templates',
        payload: { modelId: 'm1', name: 'Saved' },
      };
      const template = (await app.inject(saved)).json<{ id: string }>().id;
      const bytesOf = async (url: string) => (await app.inject({ url })).rawPayload;
      const requests: InjectOptions[] = [
        { method: 'POST', url: '/api/models', payload: { name: 'New' } },
        upload('/api/models/import', await bytesOf('/api/models/m1/export')),
        saved,
        upload('/api/templates/import', await bytesOf(`/api/templates/${template}/export`)),
      ];
      const statuses = async () => {
        const answered: number[] = [];
        for (const request of requests) {
          answered.push((await app.inject(request)).statusCode);
        }
        return answered;
      };
      expect(await statuses()).toEqual([201, 201, 201, 201]);

      // A session, and no user in the place that the grant and the provenance take the actor from.
      const { authentication, authorization } = built.access;
      vi.spyOn(authentication, 'authenticate').mockImplementation((request) => {
        request.session = { user: { iri: OWNER, level: 'user' } } as unknown as Session;
        return Promise.resolve();
      });
      vi.spyOn(authentication, 'confirm').mockResolvedValue();
      vi.spyOn(authentication, 'reissue').mockReturnValue();
      vi.spyOn(authorization, 'authorize').mockResolvedValue();
      const stored = healthyData.stored().length;
      expect(await statuses()).toEqual([500, 500, 500, 500]);
      expect(healthyData.stored()).toHaveLength(stored);
    } finally {
      vi.restoreAllMocks();
      await app.close();
    }
  }, 30_000);
});

describe('the handlers that depend on the caller, without the hooks of the app', () => {
  /** Dependencies that a handler without a session must not reach: any use of one is an error. */
  const untouched = new Proxy(
    {},
    {
      get: (_target, name) => () => {
        throw new Error(`the handler used ${String(name)} before it had a session`);
      },
    },
  ) as never;

  let app: AppInstance;
  let failure: string | undefined;

  beforeAll(async () => {
    app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    app.decorateRequest('session', undefined);
    app.decorateRequest('modelAccess', undefined);
    app.setErrorHandler((error: Error, _request, reply) => {
      failure = error.message;
      return reply.code(500).send({});
    });
    registerModelRoutes(app, {
      importer: untouched,
      catalog: untouched,
      templates: untouched,
      importMaxBytes: 1024,
      grants: untouched,
    });
    registerTemplateRoutes(app, { templates: untouched, bodyLimit: 1024, grants: untouched });
    registerReadModelRoutes(app, { reader: untouched, release: 'test' });
    registerOperationRoutes(app, {
      editor: untouched,
      bodyLimit: 1024,
      mayCopyFrom: () => Promise.reject(new Error('the paste asked before it had a session')),
    });
    registerModelEventRoutes(app, {
      changes: untouched,
      reader: untouched,
      baseIri: BASE_IRI,
      allowed: () => Promise.reject(new Error('the stream asked before it had a session')),
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const FILE = Buffer.from('a file');
  const SESSION = 'the route runs without a session';
  const STANDING = "the route runs without the caller's standing on its model or template";

  it.each<[string, InjectOptions, string]>([
    ['the list of models', { url: '/api/models' }, SESSION],
    ['the list of templates', { url: '/api/templates' }, SESSION],
    ['the event stream of a model', { url: '/api/models/m1/events' }, SESSION],
    ['a new model', { method: 'POST', url: '/api/models', payload: { name: 'New' } }, SESSION],
    ['the import of a model', upload('/api/models/import', FILE), SESSION],
    [
      'a model saved as a template',
      { method: 'POST', url: '/api/templates', payload: { modelId: 'm1', name: 'Saved' } },
      SESSION,
    ],
    ['the import of a template', upload('/api/templates/import', FILE), SESSION],
    [
      'an operation, such as a paste from another model',
      {
        method: 'POST',
        url: '/api/models/m1/operations',
        payload: {
          operation: { type: 'rename', target: { kind: 'model' }, name: 'New', expected: 'any' },
        },
      },
      SESSION,
    ],
    ['the import into a model', upload('/api/models/m1/import', FILE), SESSION],
    ['a model', { url: '/api/models/m1' }, STANDING],
    ['the tree of a model', { url: '/api/models/m1/tree' }, STANDING],
    ['a view', { url: '/api/models/m1/views/v1' }, STANDING],
    ['a template', { url: '/api/templates/t1' }, STANDING],
    [
      'the change of a template',
      { method: 'PATCH', url: '/api/templates/t1', payload: { name: 'Mine' } },
      STANDING,
    ],
  ])('fails before it reads or writes: %s', async (_what, request, reason) => {
    failure = undefined;
    const response = await app.inject(request);
    expect(response.statusCode).toBe(500);
    expect(failure).toBe(reason);
  });
});
