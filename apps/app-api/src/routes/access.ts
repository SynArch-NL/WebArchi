// The access routes (ADR-0016; docs/end-user-authentication-plan.md, section 2.5): who has which
// role on a model, for its owners and the grant administrators (decision 5.11); giving and taking
// `reader`, `editor`, and `owner` (decision 5.17), never the last owner (`400 LastOwner`); and the
// admin's cleanup of the grants whose model or user is gone.

import { ACCESS_ID_PATTERN, userIri } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import { Type, type Static } from 'typebox';

import { AccessError } from '../access/access-error.ts';
import type { Grant } from '../access/grant-triples.ts';
import type { GrantStore } from '../access/grants.ts';
import { AccessErrorResponse, accessFailure, sessionOf } from '../access/route-guards.ts';
import type { AccessStore, User } from '../access/store.ts';
import type { AppInstance } from '../app-instance.ts';
import { ModelParams } from '../models/read-contract.ts';

const UUID = ACCESS_ID_PATTERN;

export const GrantRole = Type.Union(
  [Type.Literal('reader'), Type.Literal('editor'), Type.Literal('owner')],
  { description: 'owner includes editor, which includes reader (ADR-0016, section 2.2).' },
);

export const GrantRecord = Type.Object(
  {
    user: Type.Object({
      id: Type.String(),
      iri: Type.String(),
      email: Type.Optional(Type.String({ description: 'The address the user signs in with.' })),
      displayName: Type.String(),
    }),
    role: GrantRole,
    grantedBy: Type.String({
      description: 'The actor that gave the grant, as an IRI: a user, or the system actor.',
    }),
    grantedAt: Type.String({ format: 'date-time' }),
  },
  { description: 'A grant on the model, with the user it names.' },
);
export type GrantRecord = Static<typeof GrantRecord>;

export const GrantListResponse = Type.Object({
  items: Type.Array(GrantRecord, { description: 'The grants on the model, by address.' }),
});

export const GrantRequest = Type.Object({ role: GrantRole });

const GrantParams = Type.Object({
  ...ModelParams.properties,
  userId: Type.String({ pattern: UUID }),
});

export const CleanupResponse = Type.Object({
  removed: Type.Integer({ description: 'How many orphan grants were removed.' }),
});

export interface AccessRouteDependencies {
  readonly grants: Pick<
    GrantStore,
    'grantsOfModel' | 'setGrant' | 'removeGrant' | 'modelExists' | 'cleanupOrphans'
  >;
  readonly store: Pick<AccessStore, 'userById' | 'listUsers'>;
  readonly baseIri: string;
}

function toRecord(grant: Grant, user: User): GrantRecord {
  return {
    user: {
      id: user.id,
      iri: user.iri,
      ...(user.email === undefined ? {} : { email: user.email }),
      displayName: user.displayName,
    },
    role: grant.role,
    grantedBy: grant.grantedBy,
    grantedAt: grant.grantedAt,
  };
}

export function registerAccessRoutes(app: AppInstance, deps: AccessRouteDependencies): void {
  const modelIriOf = (modelId: string) => modelIri(deps.baseIri, modelId);

  /** The user of a grant, or a 404 for one that is missing or deleted. */
  async function liveUser(userId: string): Promise<User> {
    const user = await deps.store.userById(userId);
    if (user === undefined || user.deletedAt !== undefined) {
      throw new AccessError('UserNotFound', `No user ${userId} is stored`);
    }
    return user;
  }

  app.get(
    '/api/models/:modelId/access',
    {
      schema: {
        'x-access': { model: 'manage' },
        summary: 'Who has access to a model',
        description:
          'The grants on the model with the users they name, for its owners and the grant ' +
          'administrators. A grant whose user is gone is left out; the cleanup removes it.',
        tags: ['access'],
        params: ModelParams,
        response: {
          200: GrantListResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        const [grants, users] = await Promise.all([
          deps.grants.grantsOfModel(modelIriOf(request.params.modelId)),
          deps.store.listUsers(),
        ]);
        const byIri = new Map(users.map((user) => [user.iri, user]));
        const items = grants
          .flatMap((grant) => {
            const user = byIri.get(grant.user);
            return user === undefined ? [] : [toRecord(grant, user)];
          })
          .sort((a, b) =>
            (a.user.email ?? a.user.displayName).localeCompare(b.user.email ?? b.user.displayName),
          );
        return await reply.code(200).send({ items });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.put(
    '/api/models/:modelId/access/:userId',
    {
      schema: {
        'x-access': { model: 'manage' },
        summary: 'Give a user a role on a model, or change it',
        description:
          'For the owners and the grant administrators: reader, editor, or owner. The last owner ' +
          'keeps the role (400 LastOwner): give another user owner first.',
        tags: ['access'],
        params: GrantParams,
        body: GrantRequest,
        response: {
          200: GrantRecord,
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          404: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const model = modelIriOf(request.params.modelId);
      try {
        if (!(await deps.grants.modelExists(model))) {
          throw new AccessError('ModelNotFound', `No model ${request.params.modelId} is stored`);
        }
        const user = await liveUser(request.params.userId);
        const grant = await deps.grants.setGrant(
          { model, user: user.iri, role: request.body.role },
          session.user.iri,
        );
        request.log.info(
          {
            modelId: request.params.modelId,
            userId: user.id,
            role: grant.role,
            by: session.user.id,
          },
          'grant given',
        );
        return await reply.code(200).send(toRecord(grant, user));
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.delete(
    '/api/models/:modelId/access/:userId',
    {
      schema: {
        'x-access': { model: 'manage' },
        summary: "Take a user's access to a model away",
        description:
          'For the owners and the grant administrators; 204 also when the user had none. The last ' +
          'owner keeps the role (400 LastOwner).',
        tags: ['access'],
        params: GrantParams,
        response: {
          204: Type.Null(),
          400: AccessErrorResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      try {
        const removed = await deps.grants.removeGrant(
          modelIriOf(request.params.modelId),
          userIri(deps.baseIri, request.params.userId),
          session.user.iri,
        );
        if (removed) {
          request.log.info(
            { modelId: request.params.modelId, userId: request.params.userId, by: session.user.id },
            'grant taken away',
          );
        }
        return await reply.code(204).send(null);
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/access/cleanup',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'Remove the orphan grants',
        description:
          'For admins: the grants whose model or user is gone (a model deleted while a grant was ' +
          'given, a demo model removed by the installer, a deleted user) are removed; their count ' +
          'is answered.',
        tags: ['access'],
        response: {
          200: CleanupResponse,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
          409: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      try {
        const removed = await deps.grants.cleanupOrphans(session.user.iri);
        request.log.info({ removed, by: session.user.id }, 'orphan grants removed');
        return await reply.code(200).send({ removed });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );
}
