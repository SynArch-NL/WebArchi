// A context of the smoke suite (tests/integration/smoke/context.mjs, #322) for the unit tests: over the
// `fetch` of a test, in place of a stack.

import { createContext } from '../../tests/integration/smoke/context.mjs';

export const APP = 'http://app.test';
export const WEB = 'https://web.test';
export const TRILIBRE = 'https://trilibre.test';

/** @typedef {Parameters<typeof createContext>[0]} ContextOptions */

/**
 * @param {Pick<ContextOptions, 'step' | 'fetch'> & Partial<ContextOptions>} options what the test does
 *   not leave to these defaults: the limits of a second, an admin with one token, and test scripts
 *   without a certificate
 */
export function contextOver(options) {
  const admin = async () => ({ token: 'admin' });
  return createContext({
    appApiUrl: APP,
    webUrl: WEB,
    healthyDataUrl: TRILIBRE,
    readBudgetMs: 1000,
    writeBudgetMs: 1000,
    caFile: 'no-certificate',
    rootTrusted: true,
    scriptsCertificate: undefined,
    adminSession: { current: admin, renew: admin },
    ...options,
  });
}
