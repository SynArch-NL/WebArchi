// The 401/403 matrix (ADR-0016; docs/end-user-authentication-plan.md, section 2.8): every
// operation of the app-api's OpenAPI document, with its declaration `x-access`, called as every
// role: anonymous, a user without a grant, a reader, an editor, and an owner of the matrix model,
// a model admin, and the admin. The expected answer follows from the declaration and the role
// alone (the plan's section 2.2). A read as a sufficient role must not be refused (anything but
// 401 and 403); a mutation is called only as the roles that must be refused, so the matrix changes
// nothing. The app-api authorizes before it validates, so no request needs a body. The oracle
// (`expectedAnswer`) and the IDs in the paths live in scripts/lib/access-expectations.mjs, with
// their unit test against the plan's matrix.

import { expectedAnswer, pathWithIds } from '../../scripts/lib/access-expectations.mjs';

/**
 * Runs the matrix as one step. `roles` maps a role to its bearer token (`anonymous` to nothing);
 * `ids` names the matrix model, the template the owner saved from it, and a user.
 * @param {{
 *   step: import('../../scripts/lib/smoke-runner.mjs').Step,
 *   assert: (condition: boolean, message: string) => void,
 *   anonymous: (init?: RequestInit) => RequestInit,
 *   appApiUrl: string,
 *   readBudgetMs: number,
 *   roles: Record<string, string | undefined>,
 *   ids: Record<string, string>,
 * }} options
 */
export async function accessMatrix({
  step,
  assert,
  anonymous,
  appApiUrl,
  readBudgetMs,
  roles,
  ids,
}) {
  await step(
    'the 401/403 matrix: every operation of the OpenAPI document as every role answers as its declaration says',
    async () => {
      const response = await fetch(
        `${appApiUrl}/api/docs/openapi.json`,
        anonymous({
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(readBudgetMs),
        }),
      );
      assert(response.status === 200, `the OpenAPI document answered HTTP ${response.status}`);
      const document =
        /** @type {{ paths: Record<string, Record<string, { 'x-access'?: Record<string, unknown> }>> }} */ (
          await response.json()
        );
      /** @type {string[]} */
      const failures = [];
      let checks = 0;
      let operations = 0;
      for (const [path, methods] of Object.entries(document.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
          operations += 1;
          const declaration = operation['x-access'];
          assert(declaration !== undefined, `${method.toUpperCase()} ${path} declares no x-access`);
          const read = method === 'get' || method === 'head';
          for (const [role, token] of Object.entries(roles)) {
            const expected = expectedAnswer(
              /** @type {Record<string, unknown>} */ (declaration),
              role,
            );
            if (expected === 'ok' && !read) {
              continue; // a mutation as a role that may do it would do it
            }
            checks += 1;
            const url = `${appApiUrl}${pathWithIds(path, ids)}`;
            const init = {
              method: method.toUpperCase(),
              headers: {
                accept: 'application/json',
                ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
              },
              signal: AbortSignal.timeout(readBudgetMs),
            };
            const answer = await fetch(url, token === undefined ? anonymous(init) : init);
            // An event stream does not end by itself (ADR-0019): its status is the answer.
            if (answer.headers.get('content-type')?.startsWith('text/event-stream')) {
              await answer.body?.cancel();
            } else {
              await answer.arrayBuffer();
            }
            const refused = answer.status === 401 || answer.status === 403;
            const matches = expected === 'ok' ? !refused : answer.status === expected;
            if (!matches) {
              failures.push(
                `${method.toUpperCase()} ${path} as ${role}: HTTP ${answer.status}, expected ${expected}`,
              );
            }
          }
        }
      }
      assert(
        failures.length === 0,
        `${failures.length} of ${checks} answers differ:\n  ${failures.join('\n  ')}`,
      );
      return `${checks} answers over ${operations} operations as ${Object.keys(roles).length} roles`;
    },
  );
}
