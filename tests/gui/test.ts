// What the specs of the GUI suite import in place of `@playwright/test`: the same names, with a
// `test` that holds every page of every browser context to the web's content security policy
// (#303, ADR-0016). A test in which the browser refused something because of the policy fails at its
// end, with what the browser wrote about it in its console, also when the flow itself passed: what
// a policy stops is often a style or an image that no step of the flow looks at. ESLint refuses a
// spec that takes its `test` from `@playwright/test` (`eslint.config.mjs`).

import { expect, test as base, type BrowserContext, type ConsoleMessage } from '@playwright/test';

export * from '@playwright/test';

/** What a browser writes about anything that a content security policy stops, whatever it was. */
const REFUSED_BY_POLICY = /Content[- ]Security[- ]Policy/i;

export const test = base.extend<{
  /**
   * What the policy stopped so far, as the browser wrote it. A test that has the policy stop
   * something on purpose takes it out (`splice(0)`); whatever is left at the end fails the test.
   */
  readonly policyViolations: string[];
}>({
  policyViolations: [
    async ({ browser }, use) => {
      const violations: string[] = [];
      const onConsole = (message: ConsoleMessage) => {
        const text = message.text();
        if (REFUSED_BY_POLICY.test(text)) {
          violations.push(`${message.page()?.url() ?? 'a page that is gone'}: ${text}`);
        }
      };
      // The contexts that the test makes itself, such as another user's, as well as its own.
      const follow = (context: BrowserContext) => {
        context.on('console', onConsole);
      };
      browser.on('context', follow);
      browser.contexts().forEach(follow);
      try {
        await use(violations);
      } finally {
        browser.off('context', follow);
        for (const context of browser.contexts()) {
          context.off('console', onConsole);
        }
      }
      expect(violations, 'what the content security policy stopped').toEqual([]);
    },
    { auto: true },
  ],
});
