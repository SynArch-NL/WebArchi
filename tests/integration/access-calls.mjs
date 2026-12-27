// The calls of the access matrix (smoke/access-matrix.mjs) as the roles that the reviewed table lets in
// (apps/app-api/test/access-table.ts, #322): what each route is sent, and what it answers then. The
// calls use the IDs of what the matrix made, so a permitted call does what the route is for, and
// answers 2xx. The few that cannot, or that would take something away from the steps after them, are
// answered as listed, with the reason (`why`); in each of those the answer comes after the
// authorization, so it still shows that the role was let in.
//
// scripts/lib/access-matrix.test.mjs holds that every route of the table has its call here, that a
// call without a reason expects 2xx, and that any other answer, a 500 included, fails the matrix.

import { writeTemplate } from '../../packages/exchange/src/index.ts';
import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_ADMIN_PASSWORD,
  SMOKE_MAIL_DOMAIN,
  SMOKE_OIDC_ISSUER,
  SMOKE_ROLE_PASSWORD,
} from '../../scripts/lib/app-api-secrets.mjs';

/** The image of the matrix model: a PNG by its first bytes, with other bytes than any other step's. */
export const MATRIX_IMAGE = {
  path: 'images/smoke-matrix.png',
  data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString(
    'base64',
  ),
};

/** The IDs of the matrix model's own objects, by the parameters of the routes that take them. */
export const MATRIX_OBJECTS = {
  conceptId: 'id-smoke-matrix-actor',
  folderId: 'id-smoke-matrix-business',
  objectId: 'id-smoke-matrix-actor',
  viewId: 'id-smoke-matrix-view',
};
const MATRIX_COMPONENT = 'id-smoke-matrix-box';
const MATRIX_PROPERTY = 'Smoke key';

/**
 * The file of the matrix model: two related concepts, one with a property, on one view, so that
 * every read of its content has something to answer.
 */
export function matrixModelFile() {
  return new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Smoke matrix model" id="id-smoke-matrix" version="5.0.0">
  <folder name="Business" id="${MATRIX_OBJECTS.folderId}" type="business">
    <element xsi:type="archimate:BusinessActor" name="Smoke actor" id="${MATRIX_OBJECTS.conceptId}">
      <property key="${MATRIX_PROPERTY}" value="Smoke value"/>
    </element>
    <element xsi:type="archimate:BusinessRole" name="Smoke role" id="id-smoke-matrix-role"/>
  </folder>
  <folder name="Relations" id="id-smoke-matrix-relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="id-smoke-matrix-assignment" source="${MATRIX_OBJECTS.conceptId}" target="id-smoke-matrix-role"/>
  </folder>
  <folder name="Views" id="id-smoke-matrix-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Smoke view" id="${MATRIX_OBJECTS.viewId}">
      <child xsi:type="archimate:DiagramObject" id="${MATRIX_COMPONENT}" archimateElement="${MATRIX_OBJECTS.conceptId}">
        <bounds x="24" y="24" width="120" height="55"/>
      </child>
    </element>
  </folder>
</archimate:model>
`);
}

/** The file of a template of the matrix model, as Archi's Save As Template writes it. */
function matrixTemplateFile() {
  return writeTemplate({
    manifest: { name: 'Smoke matrix template from a file', description: '' },
    modelFile: matrixModelFile(),
    thumbnails: new Map(),
  });
}

/**
 * The IDs that the paths and the bodies of the calls name, by the name of the path's parameter.
 * @typedef {Record<string, string | undefined>} MatrixIds
 */

/**
 * One permitted call of a route.
 * @typedef {{
 *   status: number,
 *   why?: string,
 *   code?: string,
 *   query?: Record<string, string>,
 *   json?: (ids: MatrixIds, role: string) => unknown,
 *   file?: () => Uint8Array,
 *   gives?: (answer: any) => MatrixIds,
 *   undo?: string,
 *   on?: string,
 *   endsSession?: true,
 * }} PermittedCall
 * - `status`: what the call answers, 2xx unless `why` says why it cannot be, with the `code` of the
 *   error then, when it answers one;
 * - `query`, `json`, `file`: what it sends;
 * - `gives`: the IDs of what it made, for the calls after it, or for `undo` alone, when it has one;
 * - `undo`: the route by which the same role takes away again what the call made;
 * - `on`: the route that makes what this call takes away, called first by the same role;
 * - `endsSession`: the role's token is refused after it, so the role signs in again, also when the
 *   call answered something else than listed.
 */

/** A name that no other run uses, for what a run makes. */
const stamp = Date.now().toString(36);

const MODEL_MADE = {
  status: 201,
  gives: (/** @type {{ id: string }} */ { id }) => ({ modelId: id }),
  undo: 'DELETE /api/models/{modelId}',
};
const TEMPLATE_MADE = {
  status: 201,
  gives: (/** @type {{ id: string }} */ { id }) => ({ templateId: id }),
  undo: 'DELETE /api/templates/{templateId}',
};
/** A body that the validation refuses, which comes after the authorization. */
const REFUSED_BODY = { status: 400, code: 'InvalidRequest', json: () => ({}) };

/**
 * The permitted call of every route, in the order in which the matrix makes them: the guest, a user
 * that the calls on users and grants change, is made before them and deleted after them, and what
 * ends the caller's own session comes last.
 * @type {Readonly<Record<string, PermittedCall>>}
 */
export const PERMITTED_CALLS = {
  'GET /api/health': { status: 200 },
  'GET /api/docs/openapi.json': { status: 200 },
  'GET /api/session/methods': { status: 200 },
  'POST /api/session': {
    status: 200,
    json: () => ({ email: SMOKE_ADMIN_EMAIL, password: SMOKE_ADMIN_PASSWORD, bearer: true }),
  },
  'POST /api/session/code': {
    ...REFUSED_BODY,
    why:
      'every request for a code counts towards the twenty that one client address may make in ' +
      'fifteen minutes, which the steps on codes and the GUI tests need; a step of its own asks for one',
  },
  'POST /api/session/code/verify': {
    ...REFUSED_BODY,
    why: 'a 2xx takes a code from a mail, which takes a request for one; a step of its own does both',
  },
  'GET /api/session/oidc/start': {
    status: 303,
    why: 'the route answers nothing but a redirect: it sends the browser to the provider',
  },
  'GET /api/session/oidc/callback': {
    status: 303,
    why: 'the route answers nothing but a redirect: without a sign-in under way, to the sign-in screen',
  },

  'GET /api/session': { status: 200 },
  // The cookie is cleared, and a bearer token stays valid: a session is no more than its token.
  'DELETE /api/session': { status: 204 },
  'GET /api/metamodel': { status: 200 },
  'GET /api/users': { status: 200 },

  'POST /api/users': {
    status: 201,
    json: () => ({
      email: `smoke-matrix-${stamp}@${SMOKE_MAIL_DOMAIN}`,
      displayName: 'Smoke matrix guest',
      level: 'user',
    }),
    gives: (/** @type {{ user: { id: string } }} */ { user }) => ({ userId: user.id }),
  },
  'GET /api/users/{userId}': { status: 200 },
  'PATCH /api/users/{userId}': {
    status: 200,
    json: () => ({ displayName: 'Smoke matrix guest, renamed' }),
  },
  'POST /api/users/{userId}/password': { status: 200, json: () => ({}) },
  'POST /api/users/{userId}/sessions/end': { status: 204 },
  'POST /api/users/{userId}/identities': {
    status: 201,
    json: () => ({ issuer: SMOKE_OIDC_ISSUER, subject: `smoke-matrix-${stamp}` }),
    gives: (/** @type {{ index: number }} */ { index }) => ({ index: String(index) }),
  },
  'GET /api/users/{userId}/identities': { status: 200 },
  'DELETE /api/users/{userId}/identities/{index}': { status: 204 },
  'GET /api/session/oidc/attempts': { status: 200 },
  'GET /api/models/{modelId}/access': { status: 200 },
  'PUT /api/models/{modelId}/access/{userId}': {
    status: 200,
    json: () => ({ role: 'reader' }),
    undo: 'DELETE /api/models/{modelId}/access/{userId}',
  },
  'DELETE /api/models/{modelId}/access/{userId}': {
    status: 204,
    on: 'PUT /api/models/{modelId}/access/{userId}',
  },
  'DELETE /api/users/{userId}': { status: 204 },
  'POST /api/access/cleanup': { status: 200 },

  'GET /api/models': { status: 200 },
  'POST /api/models': { ...MODEL_MADE, json: () => ({ name: 'Smoke matrix: a new model' }) },
  'POST /api/models/import': { ...MODEL_MADE, file: matrixModelFile },
  'DELETE /api/models/{modelId}': { status: 204, on: 'POST /api/models' },

  'GET /api/models/{modelId}': { status: 200 },
  'GET /api/models/{modelId}/concepts/{conceptId}': { status: 200 },
  'GET /api/models/{modelId}/concepts/{conceptId}/relations': { status: 200 },
  'GET /api/models/{modelId}/concepts/{conceptId}/views': { status: 200 },
  // Its answer does not end by itself (ADR-0019): the status is the answer.
  'GET /api/models/{modelId}/events': { status: 200 },
  'GET /api/models/{modelId}/export': { status: 200 },
  'GET /api/models/{modelId}/find': { status: 200, query: { text: 'Smoke' } },
  'GET /api/models/{modelId}/image': { status: 200, query: { path: MATRIX_IMAGE.path } },
  'GET /api/models/{modelId}/images': { status: 200 },
  'GET /api/models/{modelId}/profiles': { status: 200 },
  'GET /api/models/{modelId}/property-key-usage': { status: 200 },
  'GET /api/models/{modelId}/property-keys': { status: 200 },
  'GET /api/models/{modelId}/property-values': { status: 200, query: { key: MATRIX_PROPERTY } },
  'GET /api/models/{modelId}/search': { status: 200, query: { text: 'Smoke' } },
  'GET /api/models/{modelId}/tree': { status: 200 },
  'GET /api/models/{modelId}/tree-path/{objectId}': { status: 200 },
  'GET /api/models/{modelId}/tree/{folderId}': { status: 200 },
  'GET /api/models/{modelId}/tree/{folderId}/label-preview': {
    status: 200,
    query: { expression: '${name}' },
  },
  'GET /api/models/{modelId}/validation': { status: 200 },
  'GET /api/models/{modelId}/versions': { status: 200, query: { ids: MATRIX_OBJECTS.conceptId } },
  'GET /api/models/{modelId}/views/{viewId}': { status: 200 },
  'GET /api/models/{modelId}/views/{viewId}/image': { status: 200 },
  'GET /api/models/{modelId}/views/{viewId}/label-preview': {
    status: 200,
    query: { component: MATRIX_COMPONENT, expression: '${name}' },
  },
  'POST /api/models/{modelId}/views/{viewId}/snapshot': {
    status: 200,
    json: () => ({ components: [MATRIX_COMPONENT] }),
  },
  // Dry runs, which write nothing: the matrix model stays as the calls of the next role need it.
  'POST /api/models/{modelId}/operations': {
    status: 200,
    json: () => ({
      dryRun: true,
      operation: { type: 'createFolder', parent: MATRIX_OBJECTS.folderId, name: 'Smoke folder' },
    }),
  },
  'POST /api/models/{modelId}/import': {
    status: 200,
    query: { dryRun: 'true' },
    file: matrixModelFile,
  },

  'GET /api/templates': { status: 200 },
  'GET /api/templates/{templateId}': { status: 200 },
  'GET /api/templates/{templateId}/thumbnails/{number}': { status: 200 },
  'GET /api/templates/{templateId}/export': { status: 200 },
  'PATCH /api/templates/{templateId}': {
    status: 200,
    json: () => ({ description: 'Described by the access matrix' }),
  },
  'POST /api/templates': {
    ...TEMPLATE_MADE,
    json: ({ modelId }) => ({ modelId, name: 'Smoke matrix: a new template' }),
  },
  'POST /api/templates/import': { ...TEMPLATE_MADE, file: matrixTemplateFile },
  'DELETE /api/templates/{templateId}': { status: 204, on: 'POST /api/templates' },

  // The same password again, so that the role still signs in with it.
  'POST /api/session/password': {
    status: 200,
    endsSession: true,
    json: (_ids, role) => {
      const password = role === 'admin' ? SMOKE_ADMIN_PASSWORD : SMOKE_ROLE_PASSWORD;
      return { currentPassword: password, newPassword: password };
    },
  },
  'POST /api/session/end-all': { status: 204, endsSession: true },
};
