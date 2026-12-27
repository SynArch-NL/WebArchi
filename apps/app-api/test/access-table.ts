// The access that every route of the app-api has to require (#322): written by hand and reviewed by
// a person, never generated from the app, so that a declaration that is loosened by mistake differs
// from it. It is the oracle of two checks:
//
// - route-table.test.ts, in `pnpm check`: every route has its row here, and what the route declares
//   (`'x-access'`, ADR-0016) in the committed OpenAPI document is what its row requires;
// - the 401/403 matrix of the smoke suite (tests/integration/smoke/access-matrix.mjs): every route, called
//   as every role, answers what its row says.
//
// How to read it: each group says who gets in, and lists its routes, each with the reason why that
// is right. To review a change, ask of every line that is new or moved whether everyone the group
// lets in may do that, by the matrix of docs/end-user-authentication-plan.md, section 2.2. A number
// in brackets is a decision of that plan, or a section of it where it says so; the number of an
// issue (#) is a question about the row that the owner has yet to decide. A route moves to another
// group only when the access it needs was decided anew, never to make a check pass.
//
// Fastify answers HEAD on every GET route under the same declaration, so HEAD has no rows. What the
// table does not show, because it is no property of a route: the ID of a template under the model
// routes follows the template rule (decision 5.16), a grant administrator gets 404 for a model that
// is not stored, and a model that a body names beside the one in the path has the rule of what is
// done with it (ADR-0021).

import { isDeepStrictEqual } from 'node:util';

import type { AccessRequirement } from '../src/access/requirement.ts';

/**
 * The roles that the matrix calls every route as. The reader, the editor, and the owner hold that
 * grant on the model of the call, and the owner owns the template of the call too; `nobody`, the
 * model admin, and the admin hold no grant on either.
 */
export const ACCESS_ROLES = [
  'anonymous',
  'nobody',
  'reader',
  'editor',
  'owner',
  'modeladmin',
  'admin',
] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

const SIGNED_IN = ['nobody', 'reader', 'editor', 'owner', 'modeladmin', 'admin'] as const;

export interface AccessGroup {
  /** Who gets in, in words. */
  readonly who: string;
  /** Who gets in, of the roles; any other is refused: 401 without a session, else 403. */
  readonly permitted: readonly AccessRole[];
  /** What a route of the group declares (`'x-access'`). */
  readonly declaration: AccessRequirement;
  /** The routes, as the OpenAPI document writes them, each with why this group may call it. */
  readonly routes: Readonly<Record<string, string>>;
}

export const ACCESS_TABLE: readonly AccessGroup[] = [
  {
    who: 'anyone, without a session',
    permitted: ACCESS_ROLES,
    declaration: { public: true },
    routes: {
      'GET /api/health': 'the health check of the container and the scripts; no secret in it (5.9)',
      'GET /api/docs/openapi.json': 'the contract, which holds no data (5.9)',
      'GET /api/session/methods':
        'the sign-in screen asks it before there is a session (section 10.3)',
      'POST /api/session': 'the sign-in with a password; it asks for the password itself',
      'POST /api/session/code':
        'mails a sign-in code, and tells nobody whether the address is known (section 9.3)',
      'POST /api/session/code/verify':
        'the sign-in with that code; it asks for the code itself (9.3)',
      'GET /api/session/oidc/start':
        'the way to the sign-in provider, before there is a session (section 2.9)',
      'GET /api/session/oidc/callback':
        'the return from it, bound to the state of the start (section 2.9)',
    },
  },
  {
    who: 'every signed-in user',
    permitted: SIGNED_IN,
    declaration: { signedIn: true },
    routes: {
      'GET /api/session': 'who one is oneself',
      'DELETE /api/session': 'signs oneself out',
      'POST /api/session/password':
        "changes one's own password; it asks for the current one, but not in a session begun with " +
        'a code, or for a user without a password (9.5)',
      'POST /api/session/end-all': "ends one's own sessions, everywhere",
      'GET /api/users':
        'the directory, to share a model with; levels and states for admins only (5.8, 9.2)',
      'GET /api/metamodel': 'the ArchiMate metamodel, which holds nothing of a model',
      'GET /api/models':
        "only the models one may read; a grant administrator's own view of all (5.11)",
      'POST /api/models':
        'creates a model, whose owner one becomes (5.3), also from a template (5.16)',
      'POST /api/models/import': 'imports a file as a new model, whose owner one becomes (5.3)',
      'GET /api/templates': 'templates are for everyone who makes a model (5.16)',
      'POST /api/templates/import':
        "adds a template from a file, which is the user's own to share, as its owner; every " +
        'signed-in user then reads it, as with POST /api/templates (5.16)',
    },
  },
  {
    who: 'an admin',
    permitted: ['admin'],
    declaration: { level: 'admin' },
    routes: {
      'POST /api/users': 'creates a user, with a level',
      'GET /api/users/{userId}': 'the level, the state, and the models of a user (5.8)',
      'PATCH /api/users/{userId}':
        'changes the name, the address, the level, or the state of a user; the route asks for the ' +
        "current password before it changes the admin's own address (ADR-0017), and refuses their " +
        'own level and state (400 OwnAccount); a new address ends the sessions of the user',
      'DELETE /api/users/{userId}':
        'deletes a user and takes over the models they owned alone (5.12)',
      'POST /api/users/{userId}/password':
        "sets the password of any other user (5.18); the route refuses the admin's own account " +
        '(400 OwnAccount)',
      'POST /api/users/{userId}/sessions/end':
        "ends the sessions of any user, the admin's own included",
      'GET /api/users/{userId}/identities':
        'the identities a user signs in with at the provider (10.6)',
      'POST /api/users/{userId}/identities':
        'links one, which then signs in as that user (10.13); the route asks for the current ' +
        "password before it links one to the admin's own account (ADR-0017)",
      'DELETE /api/users/{userId}/identities/{index}':
        "unlinks one, and ends the sessions of the user; the admin's own too, without the current " +
        'password, as it gives no way to sign in',
      'GET /api/session/oidc/attempts':
        'the names and addresses of refused sign-ins, to link (10.6)',
      'POST /api/access/cleanup': 'removes the grants whose model or user is gone, on any model',
    },
  },
  {
    who: 'a reader, an editor, or an owner of the model',
    permitted: ['reader', 'editor', 'owner'],
    declaration: { model: 'reader' },
    routes: {
      'GET /api/models/{modelId}': 'content of the model',
      'GET /api/models/{modelId}/concepts/{conceptId}': 'content of the model',
      'GET /api/models/{modelId}/concepts/{conceptId}/relations': 'content of the model',
      'GET /api/models/{modelId}/concepts/{conceptId}/views': 'content of the model',
      'GET /api/models/{modelId}/events':
        'who changed the model and when, while it is open (ADR-0019)',
      'GET /api/models/{modelId}/export': 'content of the model, all of it, as a file',
      'GET /api/models/{modelId}/find': 'content of the model',
      'GET /api/models/{modelId}/image': 'content of the model',
      'GET /api/models/{modelId}/images': 'content of the model',
      'GET /api/models/{modelId}/profiles': 'content of the model',
      'GET /api/models/{modelId}/property-key-usage': 'content of the model',
      'GET /api/models/{modelId}/property-keys': 'content of the model',
      'GET /api/models/{modelId}/property-values': 'content of the model',
      'GET /api/models/{modelId}/search': 'content of the model',
      'GET /api/models/{modelId}/tree': 'content of the model',
      'GET /api/models/{modelId}/tree-path/{objectId}': 'content of the model',
      'GET /api/models/{modelId}/tree/{folderId}': 'content of the model',
      'GET /api/models/{modelId}/validation':
        'what the Validator finds in the content; it only reads',
      'GET /api/models/{modelId}/versions': 'content of the model: the versions of its objects',
      'GET /api/models/{modelId}/views/{viewId}': 'content of the model',
      'GET /api/models/{modelId}/views/{viewId}/image': 'content of the model, drawn',
    },
  },
  {
    who: 'an editor or an owner of the model',
    permitted: ['editor', 'owner'],
    declaration: { model: 'editor' },
    routes: {
      'POST /api/models/{modelId}/operations': 'every edit of the model',
      'POST /api/models/{modelId}/import': 'adds another file to the model, or updates it from one',
      'POST /api/models/{modelId}/views/{viewId}/snapshot':
        'what a copy takes along, for a paste (ADR-0021)',
      'GET /api/models/{modelId}/views/{viewId}/label-preview':
        'a label while its expression is edited',
      'GET /api/models/{modelId}/tree/{folderId}/label-preview':
        'a label while its expression is edited',
    },
  },
  {
    who: 'an owner of the model',
    permitted: ['owner'],
    declaration: { model: 'owner' },
    routes: {
      'DELETE /api/models/{modelId}':
        'deletes the model with its grants; no level gives this right (5.11)',
    },
  },
  {
    who: 'an owner of the model that the body names',
    permitted: ['owner'],
    declaration: { model: 'owner', from: 'body.modelId' },
    routes: {
      'POST /api/templates': 'publishes the content of that model to every signed-in user (5.16)',
    },
  },
  {
    who: 'an owner of the model, or a grant administrator (a model admin or an admin)',
    permitted: ['owner', 'modeladmin', 'admin'],
    declaration: { model: 'manage' },
    routes: {
      'GET /api/models/{modelId}/access': 'who has access to the model (5.11)',
      'PUT /api/models/{modelId}/access/{userId}': 'gives or changes a role, visibly (5.11, 5.17)',
      'DELETE /api/models/{modelId}/access/{userId}':
        "takes a role away, but the last owner's (5.17)",
    },
  },
  {
    who: 'every signed-in user, for a template',
    permitted: SIGNED_IN,
    declaration: { template: 'reader' },
    routes: {
      'GET /api/templates/{templateId}': 'templates are for everyone who makes a model (5.16)',
      'GET /api/templates/{templateId}/thumbnails/{number}':
        'the pictures by which one chooses (5.16)',
      'GET /api/templates/{templateId}/export':
        'downloads the template as a file: every signed-in user reads its content already (5.16)',
    },
  },
  {
    who: 'the owner of the template',
    permitted: ['owner'],
    declaration: { template: 'owner' },
    routes: {
      'PATCH /api/templates/{templateId}': 'renames or describes the template (5.16)',
      'DELETE /api/templates/{templateId}': 'deletes the template with its grants (5.16)',
    },
  },
];

/** The routes that the OpenAPI document leaves out (`hide`), so that it has no declaration of them. */
export const HIDDEN_ROUTES: readonly string[] = ['GET /api/docs/openapi.json'];

export interface AccessRow {
  /** The method and the path, as the OpenAPI document writes it. */
  readonly route: string;
  readonly method: string;
  readonly path: string;
  readonly group: AccessGroup;
}

/** The rows of the table, one for each route, in the order of the table. */
export const ACCESS_ROWS: readonly AccessRow[] = ACCESS_TABLE.flatMap((group) =>
  Object.keys(group.routes).map((route) => {
    const [method = '', path = ''] = route.split(' ');
    return { route, method, path, group };
  }),
);

/** What a role must get on a route of a group: in, or the status of the refusal. */
export function expectedAnswer(group: AccessGroup, role: AccessRole): 'permitted' | 401 | 403 {
  if (group.permitted.includes(role)) {
    return 'permitted';
  }
  return role === 'anonymous' ? 401 : 403;
}

/** What the check reads of an OpenAPI document. */
export interface AccessDocument {
  readonly paths: Readonly<Record<string, Readonly<Record<string, { 'x-access'?: unknown }>>>>;
}

/**
 * Where an OpenAPI document and the table differ: an operation without a row, one that declares
 * something else than its row requires, a row without an operation, and a route with two rows.
 */
export function accessProblems(
  document: AccessDocument,
  rows: readonly AccessRow[] = ACCESS_ROWS,
): string[] {
  const problems: string[] = [];
  const byRoute = new Map<string, AccessRow>();
  for (const row of rows) {
    if (byRoute.has(row.route)) {
      problems.push(`${row.route} has more than one row in the access table`);
    }
    byRoute.set(row.route, row);
  }
  const described = new Set<string>();
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const route = `${method.toUpperCase()} ${path}`;
      const declared = operation['x-access'];
      described.add(route);
      const row = byRoute.get(route);
      if (row === undefined) {
        problems.push(
          `${route} has no row in the access table; it declares ${JSON.stringify(declared)}`,
        );
      } else if (!isDeepStrictEqual(declared, row.group.declaration)) {
        problems.push(
          `${route} declares ${JSON.stringify(declared)}, and the access table requires ` +
            `${JSON.stringify(row.group.declaration)}: ${row.group.who}`,
        );
      }
    }
  }
  for (const { route } of rows) {
    if (!described.has(route) && !HIDDEN_ROUTES.includes(route)) {
      problems.push(`${route} has a row in the access table, and is no operation of the document`);
    }
  }
  return problems;
}
