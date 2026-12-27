// Waits until the app-api has loaded the installed metamodel (GET /api/health reports
// dependencies.metamodel.status). The Docker healthcheck only checks that the app-api lives, so
// a metamodel problem degrades the app-api instead of blocking the web service.

/**
 * @typedef {object} Readiness
 * @property {boolean} ok true when the metamodel is loaded
 * @property {string} status the last metamodel status, or `unreachable`
 * @property {string | undefined} detail the reason code of the last failed load (the health
 *   answer names no more; the app-api's log has the reason), or why the app-api was not reached
 * @property {number} waitedMs
 */

/**
 * @param {string} appApiUrl for example http://localhost:3201
 * @param {{ timeoutMs?: number, intervalMs?: number,
 *   fetch: (url: URL, init?: RequestInit) => Promise<Response>,
 *   now?: () => number, sleep?: (ms: number) => Promise<void> }} options `fetch` has no default:
 *   the caller says with which session it calls (#322)
 * @returns {Promise<Readiness>}
 */
export async function waitForMetamodel(appApiUrl, options) {
  const timeoutMs = options.timeoutMs ?? 120_000;
  const intervalMs = options.intervalMs ?? 2000;
  const doFetch = options.fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const started = now();
  /** @type {Readiness} */
  let last;

  for (;;) {
    try {
      const response = await doFetch(new URL('/api/health', appApiUrl), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(Math.max(intervalMs, 5000)),
      });
      const health =
        /** @type {{ dependencies?: { metamodel?: { status?: string, code?: string } } } | null} */ (
          await response.json()
        );
      const metamodel = health?.dependencies?.metamodel;
      last = {
        ok: metamodel?.status === 'loaded',
        status: metamodel?.status ?? 'unknown',
        detail: metamodel?.code,
        waitedMs: now() - started,
      };
    } catch (error) {
      last = {
        ok: false,
        status: 'unreachable',
        detail: error instanceof Error ? error.message : String(error),
        waitedMs: now() - started,
      };
    }
    if (last.ok || now() - started >= timeoutMs) {
      return last;
    }
    await sleep(intervalMs);
  }
}
