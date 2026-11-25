// MSW handlers that answer the read routes of the app-api from the recorded fixtures, in the same
// shape as the app-api, with its error shape for what the fixtures do not hold.

import { http, HttpResponse } from 'msw';

import { directory, grants } from '../fixtures/access.ts';
import * as fixtures from '../fixtures/archisurance.ts';
import { metamodel } from '../fixtures/metamodel.ts';
import { ADMIN_CODE, ADMIN_PASSWORD, session } from '../fixtures/session.ts';
import { methods } from '../fixtures/sso.ts';
import { validation } from '../fixtures/validation.ts';
import { adminHandlers } from './adminHandlers.ts';

const notFound = (code: string, message: string) =>
  HttpResponse.json({ statusCode: 404, error: 'Not Found', message, code }, { status: 404 });

/** A refusal in the app-api's error shape. */
export const refused = (status: number, code: string, message: string) =>
  HttpResponse.json(
    {
      statusCode: status,
      message,
      code,
      method: 'GET',
      path: '/api',
      timestamp: '2026-10-31T08:00:00.000Z',
    },
    { status },
  );

/** A resolver for a route of the model of the fixtures; any other model is not found. */
const ofModel =
  <Params extends { modelId: string }>(answer: (params: Params, url: URL) => Response) =>
  ({ params, request }: { params: Params; request: Request }) =>
    params.modelId === fixtures.MODEL_ID
      ? answer(params, new URL(request.url))
      : notFound('ModelNotFound', `No model ${params.modelId}`);

interface ModelParams {
  modelId: string;
}

export const handlers = [
  // The administration of users (ADR-0016), with the directory every signed-in user reads.
  ...adminHandlers,
  // The session (ADR-0016, ADR-0017): the admin of the fixtures is signed in; the sign-in takes
  // its address with one password, or with the code ADMIN_CODE, which every code request "mails"
  // and whose session changes the password without the current one.
  http.get('*/api/session', () => HttpResponse.json(session)),
  // The ways to sign in (iteration 20b): the local login alone; a test with a provider overrides it.
  http.get('*/api/session/methods', () => HttpResponse.json(methods)),
  http.post('*/api/session', async ({ request }) => {
    const body = (await request.json()) as { email?: string; password?: string };
    return body.email?.toLowerCase() === session.user.email && body.password === ADMIN_PASSWORD
      ? HttpResponse.json(session)
      : refused(401, 'InvalidCredentials', 'The e-mail address or the password is wrong');
  }),
  http.post('*/api/session/code', () =>
    HttpResponse.json(
      {
        message:
          'If an account has this address, a code is on its way; it is valid for ten minutes.',
      },
      { status: 202 },
    ),
  ),
  http.post('*/api/session/code/verify', async ({ request }) => {
    const body = (await request.json()) as { email?: string; code?: string };
    return body.email?.toLowerCase() === session.user.email && body.code?.trim() === ADMIN_CODE
      ? HttpResponse.json({ ...session, user: { ...session.user, currentPasswordRequired: false } })
      : refused(401, 'InvalidCode', 'The code is wrong or no longer valid');
  }),
  http.delete('*/api/session', () => new HttpResponse(null, { status: 204 })),
  http.post('*/api/session/end-all', () => new HttpResponse(null, { status: 204 })),
  http.post('*/api/session/password', async ({ request }) => {
    const body = (await request.json()) as { currentPassword?: string; newPassword?: string };
    // A session begun with a code sends none; this server cannot tell, and takes it.
    if (body.currentPassword !== undefined && body.currentPassword !== ADMIN_PASSWORD) {
      return refused(401, 'InvalidCredentials', 'The current password is wrong');
    }
    if ((body.newPassword ?? '').length < 12) {
      return refused(400, 'WeakPassword', 'The password must have at least 12 characters');
    }
    return HttpResponse.json({
      ...session,
      user: { ...session.user, mustChangePassword: false, currentPasswordRequired: true },
    });
  }),
  // The access to the model of the fixtures (ADR-0016): the grants, a role given or changed, one
  // taken away, and the directory; the admin is the last owner, whom the app-api keeps.
  http.get<ModelParams>(
    '*/api/models/:modelId/access',
    ofModel(() => HttpResponse.json(grants)),
  ),
  http.put<ModelParams & { userId: string }>(
    '*/api/models/:modelId/access/:userId',
    async ({ params, request }) => {
      const { role } = (await request.json()) as { role: 'reader' | 'editor' | 'owner' };
      if (params.userId === grants.items[0]?.user.id && role !== 'owner') {
        return refused(
          400,
          'LastOwner',
          'The model keeps its last owner; give another user owner first',
        );
      }
      const user =
        directory.items.find((item) => item.id === params.userId) ??
        grants.items.find((item) => item.user.id === params.userId)?.user;
      return user === undefined
        ? notFound('UserNotFound', `No user ${params.userId}`)
        : HttpResponse.json({
            user,
            role,
            grantedBy: grants.items[0]?.user.iri ?? '',
            grantedAt: '2026-10-31T09:00:00.000Z',
          });
    },
  ),
  http.delete<ModelParams & { userId: string }>(
    '*/api/models/:modelId/access/:userId',
    ({ params }) =>
      params.userId === grants.items[0]?.user.id
        ? refused(400, 'LastOwner', 'The model keeps its last owner; give another user owner first')
        : new HttpResponse(null, { status: 204 }),
  ),
  http.get('*/api/health', () =>
    HttpResponse.json({
      status: 'ok',
      service: 'webarchi-app-api',
      revision: 'test',
      dependencies: { healthyData: { status: 'up', durationMs: 3 } },
    }),
  ),
  http.get('*/api/metamodel', () => HttpResponse.json(metamodel)),
  http.get('*/api/models', () => HttpResponse.json(fixtures.models)),
  http.get<ModelParams>(
    '*/api/models/:modelId',
    ofModel(() => HttpResponse.json(fixtures.model)),
  ),
  // The validation of the fixtures, with only the asked checks.
  http.get<ModelParams>(
    '*/api/models/:modelId/validation',
    ofModel((_params, url) => {
      const asked = url.searchParams.getAll('checks');
      const checks =
        asked.length === 0
          ? validation.checks
          : validation.checks.filter((check) => asked.includes(check));
      return HttpResponse.json({
        ...validation,
        checks,
        issues: validation.issues.filter((issue) => checks.includes(issue.check)),
      });
    }),
  ),
  http.get<ModelParams>(
    '*/api/models/:modelId/tree',
    ofModel(() => HttpResponse.json(fixtures.tree)),
  ),
  http.get<ModelParams & { folderId: string }>(
    '*/api/models/:modelId/tree/:folderId',
    ofModel(({ folderId }) => {
      const folder = fixtures.folders[folderId];
      return folder === undefined
        ? notFound('FolderNotFound', `No folder ${folderId}`)
        : HttpResponse.json(folder);
    }),
  ),
  http.get<ModelParams & { conceptId: string }>(
    '*/api/models/:modelId/concepts/:conceptId',
    ofModel(({ conceptId }) => {
      const concept = fixtures.concepts[conceptId];
      return concept === undefined
        ? notFound('ConceptNotFound', `No concept ${conceptId}`)
        : HttpResponse.json(concept);
    }),
  ),
  http.get<ModelParams & { conceptId: string }>(
    '*/api/models/:modelId/concepts/:conceptId/relations',
    ofModel(({ conceptId }) => {
      const relations = fixtures.relations[conceptId];
      return relations === undefined
        ? notFound('ConceptNotFound', `No concept ${conceptId}`)
        : HttpResponse.json(relations);
    }),
  ),
  http.get<ModelParams & { conceptId: string }>(
    '*/api/models/:modelId/concepts/:conceptId/views',
    ofModel(({ conceptId }) => {
      const views = fixtures.conceptViews[conceptId];
      return views === undefined
        ? notFound('ConceptNotFound', `No concept ${conceptId}`)
        : HttpResponse.json(views);
    }),
  ),
  http.get<ModelParams & { viewId: string }>(
    '*/api/models/:modelId/views/:viewId',
    ofModel(({ viewId }) => {
      const view = fixtures.views[viewId];
      return view === undefined
        ? notFound('ViewNotFound', `No view ${viewId}`)
        : HttpResponse.json(view);
    }),
  ),
  // Archisurance holds no images.
  http.get<ModelParams>(
    '*/api/models/:modelId/image',
    ofModel((_params, url) =>
      notFound('ImageNotFound', `No image ${url.searchParams.get('path') ?? ''}`),
    ),
  ),
  // The version of an image's bytes, asked before it loads (`imageLoadUrl`): none here.
  http.head('*/api/models/:modelId/image', () => new HttpResponse(null, { status: 404 })),
  http.get<ModelParams & { objectId: string }>(
    '*/api/models/:modelId/tree-path/:objectId',
    ofModel(({ objectId }) => {
      const path = fixtures.treePaths[objectId];
      return path === undefined
        ? notFound('ObjectNotFound', `No folder, concept, or view ${objectId}`)
        : HttpResponse.json(path);
    }),
  ),
  http.get<ModelParams>(
    '*/api/models/:modelId/property-keys',
    ofModel(() => HttpResponse.json(fixtures.propertyKeys)),
  ),
  http.get<ModelParams>(
    '*/api/models/:modelId/search',
    ofModel((_params, url) => {
      // The recorded searches asked for no limit; one that asks for a larger one answers the same,
      // as every recorded answer is complete.
      const asked = new URLSearchParams(url.searchParams);
      asked.delete('limit');
      const result = fixtures.searches[asked.toString()];
      return result === undefined
        ? HttpResponse.json({ matches: [], total: 0, folders: [] })
        : HttpResponse.json(result);
    }),
  ),
];
