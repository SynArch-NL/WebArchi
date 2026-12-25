// A handler reached without a session fails, and never answers as if everyone might see everything
// (#316). The hooks of the app keep such a request out with 401 (authorization.test.ts,
// auth-before-body.test.ts); here they are out of the way, as after a change of their order or of a
// route's declaration: the app's own guard then fails every route that is not public, and behind
// it every handler whose answer depends on the caller fails by itself, before it reads or writes.

import type { AppInstance } from '../src/app-instance.ts';
import Fastify, { type InjectOptions } from 'fastify';
import { createModel } from '@webarchi/core';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AccessRequirement } from '../src/access/requirement.ts';
import { registerModelEventRoutes } from '../src/routes/model-events.ts';
import { registerModelRoutes } from '../src/routes/models.ts';
import { registerReadModelRoutes } from '../src/routes/read-models.ts';
import { registerTemplateRoutes } from '../src/routes/templates.ts';
import { ANONYMOUS } from './fixed-owner.ts';
import { BASE_IRI, operationsApp, type OperationsApp } from './operations-app.ts';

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

describe('the handlers whose answer depends on the caller, without the hooks of the app', () => {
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

  const SESSION = 'the route runs without a session';
  const STANDING = "the route runs without the caller's standing on its model or template";

  it.each<[string, InjectOptions, string]>([
    ['the list of models', { url: '/api/models' }, SESSION],
    ['the list of templates', { url: '/api/templates' }, SESSION],
    ['the event stream of a model', { url: '/api/models/m1/events' }, SESSION],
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
