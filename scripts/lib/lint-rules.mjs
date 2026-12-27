// The repository's own lint rules (#332), as the ESLint plugin `webarchi` that eslint.config.mjs
// loads: each refuses a habit that a review found more than once, by the syntax that shows it.
// Code that broke a rule when it came is listed in eslint-suppressions.json, file by file with its
// number of violations, and that list only shrinks: ESLint fails on a file with more violations
// than listed, and on a listed violation that is gone (scripts/lib/lint-listing.test.mjs holds the
// totals). The issue that removes them is named with each rule. A violation that has to stay gets
// a disable comment for its line that names the rule and gives its reason; the same test counts
// those per rule. A raw invisible character gets none, as `pnpm docs:check` reads no comment: it
// is written as an escape.

import { INVISIBLE } from './invisible-characters.mjs';

/**
 * @typedef {import('eslint').Rule.RuleModule} RuleModule
 * @typedef {import('eslint').Rule.RuleContext} RuleContext
 * @typedef {NonNullable<Parameters<import('eslint').SourceCode['getText']>[0]>} SyntaxNode any node
 *   of the syntax tree, for which ESLint exports no name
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

/**
 * Whether what a declaration holds is fixed where it stands, so that no step can give it something
 * else: a literal, a function, what another name holds already, what an operator makes of such
 * values, or a frozen object or array of them. The answer of a call is not, nor what `new` makes: a
 * frozen Map still takes a value.
 * @param {SyntaxNode | null | undefined} node
 * @returns {boolean}
 */
function isFixed(node) {
  switch (node?.type) {
    case 'Literal':
    case 'TemplateLiteral':
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
    case 'Identifier':
    case 'UnaryExpression':
    case 'BinaryExpression':
      return true;
    case 'MemberExpression':
      return isFixed(node.object);
    case 'ChainExpression':
      return isFixed(node.expression);
    case 'LogicalExpression':
      return isFixed(node.left) && isFixed(node.right);
    case 'ConditionalExpression':
      return isFixed(node.consequent) && isFixed(node.alternate);
    case 'CallExpression': {
      const { callee } = node;
      const freezes =
        callee.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'Object' &&
        callee.property.type === 'Identifier' &&
        callee.property.name === 'freeze';
      return freezes && holdsFixed(node.arguments[0]);
    }
    default:
      return false;
  }
}

/**
 * Whether every value of an object or an array that is written out is fixed (`isFixed`).
 * @param {SyntaxNode | undefined} node
 */
function holdsFixed(node) {
  const values =
    node?.type === 'ObjectExpression'
      ? node.properties.map((each) => (each.type === 'Property' ? each.value : each.argument))
      : node?.type === 'ArrayExpression'
        ? node.elements.map((each) => (each?.type === 'SpreadElement' ? each.argument : each))
        : [undefined];
  return values.every(isFixed);
}

/** The globals through which the browser's `fetch` is also called. */
const GLOBALS = 'window|self|globalThis';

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
  // A modal dialog opens in one way for both shells (#305), and is cancelled and keeps its keys in one
  // way (#595). An `onCancel` on the element would also take the `cancel` of a file input or a question
  // in it; an `onKeyDown`, or a `ref` without the rest of what the hook gives, would let its keys out.
  'show-modal-in-dialog-hook': syntaxRule(
    'refuses showModal(), and an onCancel, an onKeyDown, and a ref on a <dialog>, outside the dialog hook apps/web/src/dialog/useModalDialog.ts (#305, #595)',
    [
      'CallExpression[callee.property.name="showModal"]',
      'JSXOpeningElement[name.name="dialog"] > JSXAttribute[name.name=/^(onCancel|onKeyDown|ref)$/]',
    ],
    'Open a modal dialog, and take its Cancel and its keys, with useModalDialog, and spread what it gives (apps/web/src/dialog/useModalDialog.ts, #305, #595).',
  ),
  // `as unknown as` turns any type into any other: a contract that changes then compiles and
  // fails at run time (#314). One that has to stay gives its reason in a disable comment.
  'no-unknown-cast': syntaxRule(
    'refuses a cast through unknown (`as unknown as`) (#314)',
    [
      'TSAsExpression[expression.type="TSAsExpression"][expression.typeAnnotation.type="TSUnknownKeyword"]',
    ],
    'No cast through unknown: type the value where it comes from (#314). One that must stay gets a disable comment with the rule and its reason, counted in scripts/lib/lint-listing.test.mjs.',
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
  // A module of the smoke suite keeps nothing for a later step in a variable of its own (#322): not
  // at its top, and not in a function that runs steps, beside them. What a step does inside itself is
  // free, and so is a function that runs no step.
  'no-state-beside-steps': {
    meta: {
      type: 'problem',
      docs: {
        description:
          'refuses a variable at the top of a module, or beside the steps that a function runs, that a step could write (#322)',
      },
      schema: [],
      messages: {
        refused:
          'Give a value to a later step through `shared` of the context (tests/integration/smoke/context.mjs). What is declared beside the steps is a `const` with a literal, a function, a name for something else, or a frozen object or array of those (#322).',
      },
    },
    create(context) {
      /**
       * The module and the functions around the node that is visited, each with what it declares
       * itself and whether a step runs in it, also deeper in it.
       * @type {{ declared: import('eslint').Rule.Node[], runsSteps: boolean }[]}
       */
      const around = [];
      const enter = () => {
        around.push({ declared: [], runsSteps: false });
      };
      const leave = () => {
        const { declared = [], runsSteps = false } = around.pop() ?? {};
        const outer = around.at(-1);
        if (outer === undefined || runsSteps) {
          for (const node of declared) {
            context.report({ node, messageId: 'refused' });
          }
        }
        if (outer !== undefined) {
          outer.runsSteps ||= runsSteps;
        }
      };
      return {
        Program: enter,
        'Program:exit': leave,
        ':function': enter,
        ':function:exit': leave,
        CallExpression({ callee }) {
          const name = callee.type === 'MemberExpression' ? callee.property : callee;
          const inner = around.at(-1);
          if (inner !== undefined && name.type === 'Identifier' && name.name === 'step') {
            inner.runsSteps = true;
          }
        },
        VariableDeclaration(node) {
          // The variable of a loop is new in each round.
          const ofLoop = /^For(?:In|Of)?Statement$/.test(node.parent.type);
          const fixed =
            node.kind === 'const' && node.declarations.every(({ init }) => isFixed(init));
          if (!ofLoop && !fixed) {
            around.at(-1)?.declared.push(node);
          }
        },
      };
    },
  },
  // Raw invisible characters and non-characters (#330), in code, strings, and comments alike
  // (scripts/lib/invisible-characters.mjs, which `pnpm docs:check` applies to the other files).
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
