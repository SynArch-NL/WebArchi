import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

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
const BROWSER_STORAGES = ['localStorage', 'sessionStorage'];
const STORAGE_MESSAGE =
  'Keep things in the browser through apps/web/src/browserStorage.ts, which lists every key (ADR-0016).';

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
      'no-restricted-globals': [
        'error',
        ...BROWSER_STORAGES.map((name) => ({ name, message: STORAGE_MESSAGE })),
      ],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].flatMap((object) =>
          BROWSER_STORAGES.map((property) => ({ object, property, message: STORAGE_MESSAGE })),
        ),
      ],
      'no-restricted-syntax': [
        'error',
        {
          // window.addEventListener('storage', ...): what another tab wrote.
          selector:
            'CallExpression[callee.property.name="addEventListener"][arguments.0.value="storage"]',
          message: STORAGE_MESSAGE,
        },
      ],
    },
  },
  {
    // The one module that owns the browser's storage.
    files: ['apps/web/src/browserStorage.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
      'no-restricted-syntax': 'off',
    },
  },
);
