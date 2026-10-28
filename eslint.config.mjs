import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '.cache/**',
      'archi-master/**',
      'test-results/**',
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
    // openapi-typescript writes open headers as index signatures; the file is generated.
    files: ['packages/{healthydata,app-api}-client/src/generated/**/*.ts'],
    rules: { '@typescript-eslint/consistent-indexed-object-style': 'off' },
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
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
);
