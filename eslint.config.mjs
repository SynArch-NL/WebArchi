import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import webarchi from './scripts/lib/lint-rules.mjs';

// The rules that the quality review of 2026-12 asked for (#332). What broke one when it came is
// listed in eslint-suppressions.json, file by file with its number of violations; ESLint fails on
// more than listed and on a listed one that is gone, so the list only shrinks
// (scripts/lib/lint-listing.test.mjs). A violation that has to stay gets a disable comment for its
// line that names the rule and gives its reason, which that test counts per rule; it refuses a
// disable comment that names no rule or holds to the end of the file, a comment that configures
// one of these rules, and any that switches off the rule on invisible characters, which
// `pnpm docs:check` holds as well: such a character is written as an escape.
const APP_AND_PACKAGE_SOURCES = ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'];
/** The size of a function that a reader still takes in as one, in lines of code (#306, #315, #317). */
export const MAX_FUNCTION_LINES = 150;
/** The one module that opens a modal dialog (#305). */
const DIALOG_HOOK = 'apps/web/src/dialog/useModalDialog.ts';

// The identity of a resource is built and read in one place (development agreements §6): the IRIs
// of a model's content in packages/model-rdf/src/iris.ts, those of users, credentials, identities,
// grants, and actors in packages/core/src/access.ts. The app-api neither slices an IRI nor builds
// one by hand. A slice of something else is allowed where it stands, by a disable comment that
// gives its reason.
const IRI_SEGMENTS =
  'metadata|property|feature|bendpoint|entry|image|folder|concept|view|component|profile|identity|credential';
const IRI_MESSAGE =
  'Build and read IRIs with packages/model-rdf/src/iris.ts or packages/core/src/access.ts (development agreements §6).';
const IRI_BY_HAND = [
  // `${model}/metadata`, `${owner}/property/${index}`, `${model}/view/`.
  `TemplateElement[value.raw=/^\\/(${IRI_SEGMENTS})(\\/|$)/]`,
  // `${baseIri}model/${modelId}`, `${baseIri}access/grant/`.
  'TemplateElement[value.raw=/^(model|user|actor|access)\\//]',
  // owner + '/property/', lastIndexOf('/image/').
  `Literal[value=/^\\/(${IRI_SEGMENTS})(\\/|$)/]`,
  'Literal[value=/^(model|user|actor|access)\\/$/]',
  // iri.slice(prefix.length), iri.slice(model.length + 1), iri.replace(prefix, ''): what follows
  // a prefix.
  'CallExpression[callee.property.name=/^(slice|substring|substr)$/][arguments.0.property.name="length"]',
  'CallExpression[callee.property.name=/^(slice|substring|substr)$/][arguments.0.left.property.name="length"]',
  'CallExpression[callee.property.name=/^(replace|replaceAll)$/][arguments.1.value=""]:matches([arguments.0.type="TemplateLiteral"], [arguments.0.name=/iri|prefix|base|model/i], [arguments.0.property.name=/iri|prefix|base|model/i])',
  // iri.split('/'), iri.lastIndexOf('/').
  'CallExpression[callee.property.name=/^(split|indexOf|lastIndexOf)$/][arguments.0.value=/^\\//]',
].map((selector) => ({ selector, message: IRI_MESSAGE }));

// What the web keeps in the browser is read and written in one place, which lists every key as a
// preference or as content of a model that goes when the user's session ends (ADR-0016, #301).
// Everything that the browser loads is held to it: the web's own source and the source of the
// packages that the web bundles (`scripts/lib/architecture-rules.test.mjs` compares this list with
// the web's dependencies).
const BROWSER_STORAGE_OWNER = 'apps/web/src/browserStorage.ts';
const WEB_BUNDLE_SOURCES = [
  'apps/web/src/**/*.{ts,tsx}',
  'packages/{app-api-client,core,diagram,editing,notation,texts}/src/**/*.{ts,tsx}',
];
const STORAGE_MESSAGE = `Keep things in the browser through ${BROWSER_STORAGE_OWNER}, which lists every key (ADR-0016).`;
// The stores by their names, whatever holds them: the bare global, a member of `window`, of a
// variable, or of a parameter, a destructuring, and `window['localStorage']`. `onstorage` is the
// `storage` event as a property.
const STORE_NAMES = 'localStorage|sessionStorage|onstorage|indexedDB|cookieStore';
// The globals that hold a store whose name is also an ordinary word.
const GLOBALS = 'window|self|globalThis';
// The rule reads names, so it also refuses code that touches no store: a member or a key `cookie`
// of anything, a text that equals a store's name, and any call that names `storage` first, as a
// listener of whatever kind does. Such code is rewritten where another name is as good; else its
// line gets a disable comment with its reason, and its file an entry in the list of
// `scripts/lib/architecture-rules.test.mjs`, which refuses every other comment that switches this
// rule off in what the browser loads.
const BROWSER_STORAGE = [
  `Identifier[name=/^(${STORE_NAMES})$/]`,
  `Literal[value=/^(${STORE_NAMES})$/]`,
  // window[`localStorage`].
  `TemplateLiteral[expressions.length=0] > TemplateElement[value.cooked=/^(${STORE_NAMES})$/]`,
  // Cache Storage. `caches` is also what a module calls the caches it keeps in its own memory, so
  // the name alone is not refused: opening or reading a cache through anything called `caches`
  // is, and `caches` taken from a global, as a member or by a destructuring.
  'MemberExpression[property.name=/^(open|match)$/]:matches([object.name="caches"], [object.property.name="caches"], [object.property.value="caches"])',
  `MemberExpression[object.name=/^(${GLOBALS})$/]:matches([property.name="caches"], [property.value="caches"])`,
  `VariableDeclarator[init.name=/^(${GLOBALS})$/] > ObjectPattern > Property[key.name="caches"]`,
  // document.cookie, of whatever holds the document, also as document['cookie'], as
  // document[`cookie`], and by a destructuring.
  'MemberExpression > Identifier.property[name="cookie"]',
  'MemberExpression > Literal.property[value="cookie"]',
  'MemberExpression > TemplateLiteral.property[expressions.length=0] > TemplateElement[value.cooked="cookie"]',
  'Property > Identifier.key[name="cookie"]',
  // navigator.storage, with the files it gives: as a member of `navigator`, bare or of a global,
  // by its name, by a string, or by a template, and by a destructuring of `navigator`.
  'MemberExpression:matches([object.name="navigator"], [object.property.name="navigator"], [object.property.value="navigator"]):matches([property.name="storage"], [property.value="storage"], [property.quasis.0.value.cooked="storage"])',
  'VariableDeclarator:matches([init.name="navigator"], [init.property.name="navigator"]) > ObjectPattern > Property:matches([key.name="storage"], [key.value="storage"])',
  'Property[key.name="navigator"] > ObjectPattern > Property:matches([key.name="storage"], [key.value="storage"])',
  // addEventListener('storage', ...), of `window` or bare, and any other call or construction
  // that names the event first, also as a template or under a type assertion: what another tab
  // wrote.
  ':matches(CallExpression, NewExpression):matches([arguments.0.value="storage"], [arguments.0.expression.value="storage"])',
  ':matches(CallExpression, NewExpression)[arguments.0.type="TemplateLiteral"][arguments.0.quasis.0.value.cooked="storage"]',
].map((selector) => ({ selector, message: STORAGE_MESSAGE }));

/**
 * The setting of `no-restricted-globals` that refuses the `fetch` of the process, by its name and
 * through the objects that hold it.
 * @param {string} message
 */
const noGlobalFetch = (message) => [
  'error',
  ...['fetch', 'globalThis', 'global'].map((name) => ({ name, message })),
];

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '.cache/**',
      'archi-master/**',
      'test-results/**',
      // The API clients that @hey-api/openapi-ts generates (scripts/lib/openapi-client.mjs): its
      // own code, regenerated from the contracts and checked by `pnpm generate:check`.
      'packages/{healthydata,app-api}-client/src/generated/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // The scripts and the suites, with the types of tsconfig.scripts.json (#320): a promise that
    // nothing awaits is refused here as in the TypeScript sources, so that a step, a check, or a
    // stop of a stack cannot be started and left behind. The rule sees a promise by its type, also
    // in a file that scripts/typecheck-pending.json still lists. And no comment switches the type
    // check off, for a file or for a line, so that a file cannot count as checked, or leave that
    // list, without its types; `@ts-expect-error` gives its reason, as in the TypeScript sources.
    files: ['scripts/**/*.mjs', 'tests/integration/**/*.mjs'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: './tsconfig.scripts.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-nocheck': true,
          'ts-ignore': true,
          'ts-expect-error': 'allow-with-description',
          'ts-check': false,
        },
      ],
    },
  },
  {
    // A step of the smoke suite and a measurement call the app-api and Trilibre through the client of
    // their caller, so that the call says who makes it (#322): the global `fetch` would make it as
    // nobody. The two modules that hand it to those clients, smoke-suite.mjs and measuring.mjs, name
    // it once each, with a disable comment (scripts/lib/smoke-context.test.mjs counts them).
    files: ['tests/integration/**/*.mjs', 'scripts/record-web-fixtures.mjs'],
    rules: {
      'no-restricted-globals': noGlobalFetch(
        'Call through a client: of the context of the smoke suite (tests/integration/smoke/clients.mjs), or of measuring.mjs.',
      ),
    },
  },
  {
    // What a step gives to a later one goes through the context.
    files: ['tests/integration/smoke/**/*.mjs'],
    rules: { 'webarchi/no-state-beside-steps': 'error' },
  },
  {
    // A shared helper takes its `fetch` from who calls it and has no default, so that who calls says
    // as whom (#322).
    files: ['scripts/lib/**/*.mjs'],
    ignores: ['scripts/lib/**/*.test.mjs'],
    rules: {
      'no-restricted-globals': noGlobalFetch(
        'Take `fetch` from the caller, without a default: who calls says as whom (tests/integration/smoke/clients.mjs).',
      ),
    },
  },
  {
    // The editing package runs in any shell: its own code names no browser global and no type of
    // the DOM (its tsconfig keeps the DOM library only for the fetch types that the app-api client
    // needs, as packages/app-api-client does), and a shell hands it what it reads from the browser.
    files: ['packages/editing/src/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'window',
        'self',
        'globalThis',
        'document',
        'navigator',
        'location',
        'history',
        'localStorage',
        'sessionStorage',
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'DOMParser',
        'XMLSerializer',
        'FileReader',
        'Image',
        'alert',
        'confirm',
        'prompt',
      ],
    },
  },
  {
    files: ['apps/app-api/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...IRI_BY_HAND],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: WEB_BUNDLE_SOURCES,
    rules: {
      'no-restricted-syntax': ['error', ...BROWSER_STORAGE],
    },
  },
  {
    // The one module that owns the browser's storage.
    files: [BROWSER_STORAGE_OWNER],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  {
    // A spec of the GUI suite takes its `test` from the suite's own module, which holds every page to
    // the web's content security policy (#303); that module hands on all that Playwright's exports.
    files: ['tests/gui/specs/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          name: '@playwright/test',
          message:
            'Import from \'../test.ts\', whose test fails on what the content security policy stops (docs/testing.md, "GUI tests").',
        },
      ],
    },
  },
  {
    // No raw invisible character or non-character in any source that ESLint reads (#330).
    plugins: { webarchi },
    rules: { 'webarchi/no-invisible-characters': 'error' },
  },
  {
    files: APP_AND_PACKAGE_SOURCES,
    rules: {
      'webarchi/no-unknown-cast': 'error',
      'webarchi/no-translate-cast': 'error',
      'max-lines-per-function': [
        'error',
        { max: MAX_FUNCTION_LINES, skipBlankLines: true, skipComments: true, IIFEs: true },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    rules: {
      'webarchi/fetch-in-one-module': 'error',
      'webarchi/show-modal-in-dialog-hook': 'error',
    },
  },
  {
    files: [DIALOG_HOOK],
    rules: { 'webarchi/show-modal-in-dialog-hook': 'off' },
  },
);
