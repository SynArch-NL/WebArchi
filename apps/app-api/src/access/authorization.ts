// The authorization of every route (ADR-0016; docs/end-user-authentication-plan.md, sections 2.2
// and 2.5): a route declares what it needs in its schema, `'x-access'`, which the OpenAPI document
// shows, and `preValidation` enforces it after the authentication. It fails closed: a route without
// a declaration answers 500 UndeclaredRoute, and the app refuses to register one (app.ts). A
// request for which no route exists has nothing to enforce: it answers 404 in the error shape, to
// an anonymous caller as to a signed-in one, which the app's hook gives at the headers (#295,
// #298). The
// levels administer grants and users; a model's content is reached through a grant only, which
// a grant administrator may give themselves (decision 5.11). A template's model under the model
// routes follows the template rule: read for every signed-in user, write and delete for the
// template's owner (decision 5.16). A model the caller may not read answers 403, not 404
// (decision 5.5); a grant administrator, who sees every model in the list anyway, gets 404 for a
// model that is not stored.

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { Level, Role } from '@webarchi/core';
import { isModelId, isTemplate, modelIri } from '@webarchi/model-rdf';

import { errorBody, sendFailure } from '../errors.ts';
import type { HealthyDataClient } from '../healthydata/client.ts';
import type { Session } from './authentication.ts';
import { hasRole } from './grant-triples.ts';
import type { GrantStore } from './grants.ts';
import { accessOf, COPY_SOURCE_ROLE, type ModelAccess } from './requirement.ts';

export { accessOf, isPublic, type AccessRequirement, type ModelAccess } from './requirement.ts';

/** The standing of a caller when the app runs without end users: a test of something else. */
export const FULL_ACCESS: ModelAccess = { role: 'owner', manage: true };

/** `access` as the contracts carry it: no role is `null`. */
export function accessResponse(access: ModelAccess | undefined): {
  role: Role | null;
  manage: boolean;
} {
  const standing = access ?? FULL_ACCESS;
  return { role: standing.role ?? null, manage: standing.manage };
}

/** The levels that administer grants (decision 5.11). */
export function isGrantAdministrator(level: Level): boolean {
  return level === 'admin' || level === 'model-admin';
}

export interface AuthorizationOptions {
  readonly grants: Pick<GrantStore, 'roleOf' | 'modelExists'>;
  readonly client: Pick<HealthyDataClient, 'triplesOfSubject'>;
  readonly baseIri: string;
}

export interface Authorization {
  /** Fastify's `preValidation` hook, after the authentication's `onRequest` hook (app.ts). */
  authorize(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  /** The caller's standing on a model, for the lists and details that carry `access`. */
  accessTo(session: Session, modelIri: string): Promise<ModelAccess>;
  /**
   * Whether the user may still read a model, by the rule of `{ model: 'reader' }`: a grant, or a
   * template's model; for a response that outlives the request (an event stream, ADR-0019).
   */
  mayRead(session: Session, modelIri: string): Promise<boolean>;
  /**
   * Whether the user may copy from a model, by the rule of the snapshot route
   * (`COPY_SOURCE_ROLE`): a grant of that role, never a level; for a paste, whose snapshot names
   * the model it was copied from in the request's body (#289).
   */
  mayCopyFrom(session: Session, modelIri: string): Promise<boolean>;
}

function paramOf(request: FastifyRequest, name: string): string | undefined {
  const params = request.params as Readonly<Record<string, unknown>> | undefined;
  const value = params?.[name];
  return typeof value === 'string' ? value : undefined;
}

function bodyModelId(request: FastifyRequest): string | undefined {
  const body = request.body as Readonly<Record<string, unknown>> | undefined;
  const value = body?.modelId;
  return typeof value === 'string' ? value : undefined;
}

export function createAuthorization(options: AuthorizationOptions): Authorization {
  async function isTemplateModel(iri: string): Promise<boolean> {
    return isTemplate(await options.client.triplesOfSubject(iri));
  }

  /**
   * The rule of `{ model: 'reader' }`, for a request and for a stream that outlives it: a grant,
   * or a template's model, which every signed-in user reads (decision 5.16).
   */
  async function readable(access: ModelAccess, iri: string): Promise<boolean> {
    return (
      hasRole(access.role, 'reader') || (access.role === undefined && (await isTemplateModel(iri)))
    );
  }

  async function accessTo(session: Session, iri: string): Promise<ModelAccess> {
    const role = await options.grants.roleOf(session.user.iri, iri);
    return { role, manage: role === 'owner' || isGrantAdministrator(session.user.level) };
  }

  async function forbidden(
    request: FastifyRequest,
    reply: FastifyReply,
    message: string,
    required: { readonly level?: string; readonly role?: string },
  ): Promise<void> {
    await reply.code(403).send({ ...errorBody(request, 403, message, 'Forbidden'), required });
  }

  return {
    async authorize(request, reply) {
      request.modelAccess = undefined;
      // No route exists for the request: nothing is behind it to enforce, and it answers 404
      // (#295). The app's hook answers it before this runs (app.ts); this guard keeps the answer
      // 404 if the authorization is ever called for one. It is no route without a declaration,
      // which fails closed.
      if (request.is404) {
        return;
      }
      const requirement = accessOf(request);
      if (requirement === undefined) {
        // Through the one function that answers from 500 up, with its line in the log (#308).
        await sendFailure(request, reply, {
          statusCode: 500,
          code: 'UndeclaredRoute',
          message: 'The route declares no access requirement',
          error: new Error(
            `The route ${request.method} ${request.routeOptions.url ?? ''} declares no access requirement`,
          ),
        });
        return;
      }
      if ('public' in requirement) {
        return;
      }
      const session = request.session;
      if (session === undefined) {
        // The authentication answered 401 already; nothing but a public route gets here without one.
        await reply
          .code(401)
          .header('www-authenticate', 'Bearer')
          .send(errorBody(request, 401, 'Sign in first', 'Unauthenticated'));
        return;
      }
      if ('signedIn' in requirement) {
        return;
      }
      const level = session.user.level;
      if ('level' in requirement) {
        const allowed =
          requirement.level === 'admin' ? level === 'admin' : isGrantAdministrator(level);
        if (!allowed) {
          await forbidden(
            request,
            reply,
            requirement.level === 'admin'
              ? 'Only an admin may do this'
              : 'Only an admin or a model admin may do this',
            { level: requirement.level },
          );
        }
        return;
      }
      if ('model' in requirement) {
        const modelId =
          requirement.from === 'body.modelId' ? bodyModelId(request) : paramOf(request, 'modelId');
        if (modelId === undefined || !isModelId(modelId)) {
          // The schema refuses a malformed ID; a missing one is a defect of the route.
          await forbidden(request, reply, 'The request names no model', {
            role: requirement.model,
          });
          return;
        }
        const iri = modelIri(options.baseIri, modelId);
        const access = await accessTo(session, iri);
        request.modelAccess = access;
        if (requirement.model === 'manage') {
          if (!access.manage) {
            await forbidden(request, reply, 'Only an owner or a grant administrator may do this', {
              role: 'owner',
            });
          }
          return;
        }
        if (
          requirement.model === 'reader'
            ? await readable(access, iri)
            : hasRole(access.role, requirement.model)
        ) {
          return;
        }
        // A grant administrator sees every model in the list, so a missing one is no secret.
        if (
          access.role === undefined &&
          isGrantAdministrator(level) &&
          !(await options.grants.modelExists(iri))
        ) {
          await reply
            .code(404)
            .send(errorBody(request, 404, `No model ${modelId} is stored`, 'ModelNotFound'));
          return;
        }
        await forbidden(
          request,
          reply,
          access.role === undefined
            ? 'You have no access to this model'
            : `You are ${access.role === 'editor' ? 'an editor' : 'a reader'} of this model, not ${
                requirement.model === 'owner' ? 'an owner' : 'an editor'
              }`,
          { role: requirement.model },
        );
        return;
      }
      const templateId = paramOf(request, 'templateId');
      if (templateId === undefined || !isModelId(templateId)) {
        await forbidden(request, reply, 'The request names no template', { role: 'owner' });
        return;
      }
      const access = await accessTo(session, modelIri(options.baseIri, templateId));
      request.modelAccess = access;
      if (requirement.template === 'reader') {
        return;
      }
      const allowed =
        requirement.template === 'owner'
          ? access.role === 'owner'
          : access.role === 'owner' || isGrantAdministrator(level);
      if (!allowed) {
        await forbidden(
          request,
          reply,
          requirement.template === 'owner'
            ? "Only the template's owner may do this"
            : "Only the template's owner or a grant administrator may do this",
          { role: 'owner' },
        );
      }
    },
    accessTo,

    async mayRead(session, iri) {
      return readable(await accessTo(session, iri), iri);
    },

    async mayCopyFrom(session, iri) {
      return hasRole((await accessTo(session, iri)).role, COPY_SOURCE_ROLE);
    },
  };
}
