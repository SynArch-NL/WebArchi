// The limits on signing in (ADR-0016, ADR-0017, #296): the failed logins of one client at one address,
// also behind a forged X-Forwarded-For, and the way on the host that clears them.

import { execFile, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { SMOKE_MAIL_DOMAIN } from '../../../scripts/lib/app-api-secrets.mjs';
import { REPO_ROOT, serviceContainer } from '../../../scripts/lib/healthydata.mjs';
import { assert } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/**
 * The steps of the limits.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function signInLimitSteps({
  step,
  appApiUrl,
  readBudgetMs,
  adminSession,
  clients: { anonymous },
  withToken,
}) {
  await step(
    'five wrong passwords at a throw-away address refuse their client for the minute, also behind a forged X-Forwarded-For, and no other client',
    async () => {
      const email = `smoke-throwaway-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      const attempt = (headers = {}) =>
        anonymous.fetch(`${appApiUrl}/api/session`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, ...headers },
          body: JSON.stringify({ email, password: 'not the password', bearer: true }),
          signal: AbortSignal.timeout(readBudgetMs),
        });
      for (let count = 1; count <= 5; count++) {
        const response = await attempt();
        const json = /** @type {any} */ (await response.json());
        assert(
          response.status === 401 && json.code === 'InvalidCredentials',
          `attempt ${count} answered HTTP ${response.status} ${json.code ?? ''}`,
        );
      }
      const sixth = await attempt();
      const sixthJson = /** @type {any} */ (await sixth.json());
      // Retry-After counts the seconds left of the minute, so it may already be below 60.
      const retryAfter = Number(sixth.headers.get('retry-after'));
      assert(
        sixth.status === 429 &&
          sixthJson.code === 'TooManyAttempts' &&
          retryAfter >= 1 &&
          retryAfter <= 60,
        `the sixth attempt answered HTTP ${sixth.status} ${sixthJson.code ?? ''} (Retry-After ${sixth.headers.get('retry-after')})`,
      );
      const forged = await attempt({ 'x-forwarded-for': '203.0.113.7' });
      assert(
        forged.status === 429,
        `the attempt behind a forged X-Forwarded-For answered HTTP ${forged.status}`,
      );
      // Another client, as the smoke stack's trusted proxy, the web container's loopback, names it:
      // its attempts are its own, whatever the first one did at the address (#296). Its address is
      // this step's own, as the web's rate and the app-api's limits count by it.
      const web = serviceContainer('test', 'web');
      assert(web !== null, 'the smoke stack runs no web');
      const elsewhere = execFileSync(
        'docker',
        [
          'exec',
          web,
          'curl',
          '--silent',
          '--insecure',
          '--output',
          '/dev/null',
          '--write-out',
          '%{http_code}',
          '--header',
          'X-Forwarded-For: 203.0.113.30',
          '--header',
          'Content-Type: application/json',
          '--data',
          JSON.stringify({ email, password: 'not the password', bearer: true }),
          'https://127.0.0.1/api/session',
        ],
        { encoding: 'utf8', timeout: 30_000 },
      ).trim();
      assert(elsewhere === '401', `the attempt of another client answered HTTP ${elsewhere}`);
      return `5 x 401 InvalidCredentials, then 429 TooManyAttempts with Retry-After ${String(retryAfter)}, also when forged; 401 for another client`;
    },
  );

  // The way on the host (#296): the app-api alone restarts, and its limits are gone with its memory.
  await step(
    'pnpm stack:test:clear-limits clears the limits on signing in, and ends no session',
    async () => {
      const email = `smoke-cleared-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      // Three code requests refuse the fourth for a quarter of an hour, longer than this step takes.
      const request = async () => {
        const response = await anonymous.fetch(`${appApiUrl}/api/session/code`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ email }),
          signal: AbortSignal.timeout(readBudgetMs),
        });
        await response.json();
        return response.status;
      };
      const before = [await request(), await request(), await request(), await request()];
      assert(
        before.join(',') === '202,202,202,429',
        `the code requests before answered HTTP ${before.join(', ')}`,
      );
      const { token } = await adminSession.current();
      // Not a synchronous call, which would keep this process from seeing that the app-api closes the
      // connections it holds open: the next call would then go out on a closed one. A command that
      // fails rejects with what it said.
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [join(REPO_ROOT, 'scripts', 'stack.mjs'), 'test', 'clear-limits'],
        { timeout: 180_000 },
      );
      const after = await request();
      assert(after === 202, `the code request after answered HTTP ${after}`);
      const from = withToken('the admin signed in before the restart', token);
      const session = await from.fetch(`${appApiUrl}/api/session`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(session.status === 200, `the session from before answered HTTP ${session.status}`);
      return `3 x 202 and 429 before, 202 after; ${stdout.trim().split('\n').at(-1)}`;
    },
  );
}
