// The repository's own lint rules (#332), as the ESLint plugin `webarchi` that eslint.config.mjs
// loads: each refuses a habit that a review found more than once, by the syntax that shows it.
// Code that broke a rule when it came is listed in eslint-suppressions.json, file by file with its
// number of violations, and that list only shrinks: ESLint fails on a file with more violations
// than listed, and on a listed violation that is gone (scripts/lib/lint-listing.test.mjs holds the
// totals). The issue that removes them is named with each rule.

/**
 * @typedef {import('eslint').Rule.RuleModule} RuleModule
 * @typedef {import('eslint').Rule.RuleContext} RuleContext
 */

/**
 * A rule that refuses every node that one of the selectors matches, with one message.
 * @param {string} description what the rule refuses, with the issue that removes what is listed
 * @param {readonly string[]} selectors esquery selectors, as `no-restricted-syntax` takes them
 * @param {string} message
 * @returns {RuleModule}
 */
function syntaxRule(description, selectors, message) {
  return {
    meta: { type: 'problem', docs: { description }, schema: [], messages: { refused: message } },
    create(context) {
      return Object.fromEntries(
        selectors.map((selector) => [
          selector,
          (/** @type {import('eslint').Rule.Node} */ node) => {
            context.report({ node, messageId: 'refused' });
          },
        ]),
      );
    },
  };
}

/** The globals through which the browser's `fetch` is also called. */
const GLOBALS = 'window|self|globalThis';

/**
 * Characters that show nothing, or not what they are, in an editor and a diff: the format
 * characters (a byte order mark, zero-width spaces and joiners, the controls of the text's
 * direction, a soft hyphen), the code points that Unicode keeps out of text for good, the line and
 * paragraph separators, and every space but the plain one. Written as an escape (`\uFEFF`), a
 * source says what it holds; raw, a formatter or a copy can change it without a visible diff.
 */
export const INVISIBLE = /[\p{Cf}\p{Noncharacter_Code_Point}\u2028\u2029]|[[\p{Zs}]--[ ]]/gv;

/** @type {Record<string, RuleModule>} */
export const rules = {
  // The web calls the app-api in one way (#318): through the generated client, and for bytes
  // through one module, which #318 makes and exempts from this rule.
  'fetch-in-one-module': syntaxRule(
    'refuses a call of fetch in the web app outside the one module that may make it (#318)',
    [
      'CallExpression[callee.type="Identifier"][callee.name="fetch"]',
      `CallExpression[callee.object.name=/^(${GLOBALS})$/][callee.property.name="fetch"]`,
    ],
    'Call the app-api through its generated client (@webarchi/app-api-client), not with fetch (#318).',
  ),
  // A modal dialog opens in one way for both shells (#305).
  'show-modal-in-dialog-hook': syntaxRule(
    'refuses showModal() outside the dialog hook apps/web/src/dialog/useModalDialog.ts (#305)',
    ['CallExpression[callee.property.name="showModal"]'],
    'Open a modal dialog with useModalDialog (apps/web/src/dialog/useModalDialog.ts, #305).',
  ),
  // `as unknown as` turns any type into any other: a contract that changes then compiles and
  // fails at run time (#314). One that has to stay gives its reason in a disable comment.
  'no-unknown-cast': syntaxRule(
    'refuses a cast through unknown (`as unknown as`) (#314)',
    [
      'TSAsExpression[expression.type="TSAsExpression"][expression.typeAnnotation.type="TSUnknownKeyword"]',
    ],
    'No cast through unknown: type the value where it comes from (#314). One that must stay gets a disable comment with its reason.',
  ),
  // The translate function's keys are typed so that a missing text fails the typecheck
  // (ADR-0013); a cast of it to a function of any string undoes that (#318).
  'no-translate-cast': syntaxRule(
    'refuses a cast of the translate function t (ADR-0013, #318)',
    [
      'TSAsExpression[expression.type="Identifier"][expression.name="t"]',
      'TSAsExpression[expression.property.name="t"]',
    ],
    'Do not cast the translate function: its keys are typed (ADR-0013); build a key with a typed helper (#318).',
  ),
  // Raw invisible characters and non-characters (#330), in code, strings, and comments alike.
  'no-invisible-characters': {
    meta: {
      type: 'problem',
      docs: {
        description: 'refuses raw invisible characters and non-characters in a source (#330)',
      },
      schema: [],
      messages: {
        refused:
          'Raw U+{{code}} in a source: write it as an escape (\\u{{code}}) so that it shows (#330).',
      },
    },
    create(context) {
      const { sourceCode } = context;
      return {
        Program() {
          if (sourceCode.hasBOM) {
            context.report({
              loc: { line: 1, column: 0 },
              messageId: 'refused',
              data: { code: 'FEFF' },
            });
          }
          for (const match of sourceCode.text.matchAll(INVISIBLE)) {
            const start = sourceCode.getLocFromIndex(match.index);
            const code = (match[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
            context.report({
              loc: {
                start,
                end: sourceCode.getLocFromIndex(match.index + match[0].length),
              },
              messageId: 'refused',
              data: { code },
            });
          }
        },
      };
    },
  },
};

/** The plugin, as eslint.config.mjs loads it. */
export default { meta: { name: 'webarchi' }, rules };
