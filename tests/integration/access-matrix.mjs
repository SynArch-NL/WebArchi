// The 401/403 matrix (ADR-0016; docs/end-user-authentication-plan.md, section 2.8): every route of
// the app-api called as every role: anonymous, a user without a grant, a reader, an editor, and an
// owner of the matrix model, a model admin, and the admin. Who gets in is what the reviewed table
// says (apps/app-api/test/access-table.ts, #322), never the running app's own declarations.
//
// - A role that the table keeps out gets 401 without a session and else 403. These calls name the
//   same model and template, in the path or in the body, and carry nothing else, as the app-api
//   authorizes before it validates.
// - A role that the table lets in makes the call of access-calls.mjs with the IDs of what the matrix
//   made, and gets the answer listed there: 2xx, but for the exceptions with their reasons. Any
//   other answer, a 404 or a 500 included, fails.

import { ACCESS_ROLES, ACCESS_ROWS, expectedAnswer } from '../../apps/app-api/test/access-table.ts';
import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import { PERMITTED_CALLS } from './access-calls.mjs';

/** @typedef {import('./access-calls.mjs').MatrixIds} MatrixIds */
/** @typedef {import('./access-calls.mjs').PermittedCall} PermittedCall */
/** @typedef {import('../../apps/app-api/test/access-table.ts').AccessRole} AccessRole */
/** @typedef {{ status: number, code?: string | undefined }} Expected */

/** @param {string} route */
const rolesLetIn = (route) => ACCESS_ROWS.find((row) => row.route === route)?.group.permitted ?? [];

/** The refusals with their codes, so that another error of the same status does not count as one. */
const REFUSALS = {
  401: { status: 401, code: 'Unauthenticated' },
  403: { status: 403, code: 'Forbidden' },
};

/** @param {unknown} error */
const textOf = (error) => (error instanceof Error ? error.message : String(error));

/** @param {Expected} answer */
const shown = ({ status, code }) => `HTTP ${status}${code === undefined ? '' : ` ${code}`}`;

/**
 * The path of a route with an ID in the place of each parameter.
 * @param {string} template
 * @param {MatrixIds} ids
 */
function pathWithIds(template, ids) {
  return template.replace(/\{(\w+)\}/g, (_match, name) => {
    const id = ids[name];
    if (id === undefined) {
      throw new Error(`the matrix has no ${name}`);
    }
    return encodeURIComponent(id);
  });
}

/**
 * The status of a response, the code of its error, and its JSON, when it has them.
 * @param {Response} response
 * @returns {Promise<Expected & { json?: any }>}
 */
async function read(response) {
  const { status } = response;
  const type = response.headers.get('content-type') ?? '';
  // An event stream does not end by itself (ADR-0019): its status is the answer.
  if (type.startsWith('text/event-stream')) {
    await response.body?.cancel();
    return { status };
  }
  if (!type.startsWith('application/json')) {
    await response.arrayBuffer();
    return { status };
  }
  const json = /** @type {{ code?: unknown }} */ (await response.json());
  return { status, json, ...(typeof json.code === 'string' ? { code: json.code } : {}) };
}

/**
 * Runs the matrix as two steps. `roles` maps a role to its bearer token (`anonymous` to nothing),
 * and is read at every call, as `signInAgain` puts a role's new token there; `ids` names the matrix
 * model, its objects, the template that the owner saved from it with its thumbnail, and a user.
 * @param {{
 *   step: import('../../scripts/lib/smoke-runner.mjs').Step,
 *   assert: (condition: boolean, message: string) => void,
 *   anonymous: (init?: RequestInit) => RequestInit,
 *   signInAgain: (role: string) => Promise<unknown>,
 *   appApiUrl: string,
 *   readBudgetMs: number,
 *   writeBudgetMs: number,
 *   roles: Readonly<Record<string, string | undefined>>,
 *   ids: MatrixIds,
 * }} options
 */
export async function accessMatrix({
  step,
  assert,
  anonymous,
  signInAgain,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  roles,
  ids,
}) {
  /**
   * Sends one request to a route as a role, and answers the JSON of the answer; an answer that is
   * not the expected one, or none within the budget, is an error that names the call.
   * @param {string} route
   * @param {AccessRole} role
   * @param {MatrixIds} pathIds
   * @param {Expected} expected
   * @param {Pick<PermittedCall, 'query' | 'json' | 'file'>} [sent] what a permitted call sends
   */
  async function call(route, role, pathIds, expected, { query, json, file } = {}) {
    let answer;
    try {
      const [method = '', template = ''] = route.split(' ');
      const token = roles[role];
      if (token === undefined && role !== 'anonymous') {
        throw new Error('the suite has no token of the role');
      }
      /** @type {RequestInit} */
      const init = {
        method,
        redirect: 'manual',
        headers: {
          accept: 'application/json',
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...(json === undefined ? {} : { 'content-type': 'application/json' }),
          ...(file === undefined ? {} : { 'content-type': 'application/octet-stream' }),
        },
        ...(json === undefined ? {} : { body: JSON.stringify(json(pathIds, role)) }),
        ...(file === undefined ? {} : { body: new Uint8Array(file()) }),
        signal: AbortSignal.timeout(method === 'GET' ? readBudgetMs : writeBudgetMs),
      };
      const search = query === undefined ? '' : `?${new URLSearchParams(query)}`;
      answer = await read(
        await fetch(
          `${appApiUrl}${pathWithIds(template, pathIds)}${search}`,
          token === undefined ? anonymous(init) : init,
        ),
      );
    } catch (error) {
      throw new Error(`${route} as ${role}: ${textOf(error)}`, { cause: error });
    }
    if (
      answer.status !== expected.status ||
      (expected.code !== undefined && answer.code !== expected.code)
    ) {
      throw new Error(`${route} as ${role}: ${shown(answer)}, expected ${shown(expected)}`);
    }
    return answer.json;
  }

  /**
   * Runs every check, one after the other, whatever became of the one before it, and fails with all
   * that failed.
   * @param {(() => Promise<unknown>)[]} checks
   */
  async function all(checks) {
    /** @type {string[]} */
    const failures = [];
    for (const check of checks) {
      try {
        await check();
      } catch (error) {
        failures.push(textOf(error));
      }
    }
    assert(
      failures.length === 0,
      `${failures.length} of ${checks.length} calls differ:\n  ${failures.join('\n  ')}`,
    );
    return checks.length;
  }

  await step(
    'the access matrix: every route refuses every role that the reviewed access table keeps out',
    async () => {
      const count = await all(
        ACCESS_ROWS.flatMap(({ route, group: { declaration }, group }) => {
          // A body without a model is refused whoever sends it, so it would show nothing.
          const inBody = 'from' in declaration && declaration.from === 'body.modelId';
          const sent = inBody ? { json: () => ({ modelId: ids.modelId }) } : {};
          return ACCESS_ROLES.flatMap((role) => {
            const expected = expectedAnswer(group, role);
            return expected === 'permitted'
              ? []
              : [() => call(route, role, ids, REFUSALS[expected], sent)];
          });
        }),
      );
      return `${count} refusals over ${ACCESS_ROWS.length} routes and ${ACCESS_ROLES.length} roles`;
    },
  );

  await step(
    'the access matrix: every route answers every role that the reviewed access table lets in',
    async () => {
      // The users that these calls change are the ones that they make, never a role's own.
      /** @type {MatrixIds} */
      const known = { ...ids };
      delete known.userId;
      delete known.index;

      /**
       * The permitted call of a route, and the IDs of what it made.
       * @param {string} route
       * @param {AccessRole} role
       * @param {MatrixIds} pathIds
       * @returns {Promise<MatrixIds>}
       */
      const permitted = async (route, role, pathIds) => {
        const listed = PERMITTED_CALLS[route];
        if (listed === undefined) {
          throw new Error(`${route} has no call in access-calls.mjs`);
        }
        const json = await call(route, role, pathIds, listed, listed);
        return listed.gives?.(json) ?? {};
      };

      const count = await all(
        Object.entries(PERMITTED_CALLS).flatMap(([route, { on, undo, endsSession }]) =>
          rolesLetIn(route).map((role) => {
            const check = async () => {
              const target = on === undefined ? {} : await permitted(on, role, known);
              const made = await permitted(route, role, { ...known, ...target });
              if (undo === undefined) {
                Object.assign(known, made);
              } else {
                await permitted(undo, role, { ...known, ...made });
              }
            };
            // The session may have ended whatever the call answered, and the steps after the matrix
            // use the role's token: without a new sign-in one failure here would fail them all.
            return endsSession === true ? () => withCleanUp(check, () => signInAgain(role)) : check;
          }),
        ),
      );
      const exceptions = Object.values(PERMITTED_CALLS).filter(({ why }) => why !== undefined);
      return `${count} permitted calls, 2xx but for ${exceptions.length} routes listed with a reason`;
    },
  );
}
