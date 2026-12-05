// The repository's own lint rules (scripts/lib/lint-rules.mjs) and the rule on the size of a
// function, which the quality review of 2026-12 asked for (#332): what each refuses and allows, on
// examples; where each applies, in the configuration of eslint.config.mjs; and the list of the
// violations that the code had when they came (eslint-suppressions.json), which only shrinks.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { beforeAll, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import webarchi from './lint-rules.mjs';

/** The list of the violations that ESLint suppresses, as `eslint --suppress-rule` writes it. */
const SUPPRESSIONS = 'eslint-suppressions.json';

/**
 * The violations of each rule that the list holds. They only go down: a fix that removes one takes
 * it off the list (`pnpm exec eslint . --prune-suppressions`) and lowers its number here, and
 * nothing is added. The issue that removes them is named with each.
 * @type {Readonly<Record<string, number>>}
 */
const LISTED = {
  // #318: the web calls the app-api through its generated client, and bytes through one module.
  'webarchi/fetch-in-one-module': 7,
  // #305: the dialogs call useModalDialog.
  'webarchi/show-modal-in-dialog-hook': 8,
  // #314 (the read model and the scene), #315 (the editor of the app-api), and #318.
  'webarchi/no-unknown-cast': 172,
  // #318: typed prefix helpers for the keys that are built.
  'webarchi/no-translate-cast': 10,
  // #330: written as escapes.
  'webarchi/no-invisible-characters': 10,
  // #306 (the web's view editors), #315 (the app-api's editor and reader), #317 (the engine).
  'max-lines-per-function': 82,
};

/**
 * @typedef {Record<string, Record<string, { count: number }>>} Suppressions
 */

/** @type {Suppressions} */
const suppressions = JSON.parse(readFileSync(join(REPO_ROOT, SUPPRESSIONS), 'utf8'));

describe('the list of the violations that the lint rules had when they came', () => {
  it('holds the rules of #332 only, so that no other rule is switched off by it', () => {
    const rules = new Set(Object.values(suppressions).flatMap((byRule) => Object.keys(byRule)));
    expect([...rules].filter((rule) => !(rule in LISTED))).toEqual([]);
  });

  it('only shrinks', () => {
    /** @type {Record<string, number>} */
    const totals = Object.fromEntries(Object.keys(LISTED).map((rule) => [rule, 0]));
    for (const byRule of Object.values(suppressions)) {
      for (const [rule, { count }] of Object.entries(byRule)) {
        totals[rule] = (totals[rule] ?? 0) + count;
      }
    }
    expect(totals).toEqual(LISTED);
  });

  it('names files that ESLint lints with the rule on, so that ESLint sees an entry that is gone', async () => {
    // ESLint reports a listed violation that is gone only for a file that it lints; an entry of a
    // file that was removed, renamed, or taken out of the rule's scope would stay unnoticed.
    const eslint = new ESLint({ cwd: REPO_ROOT });
    for (const [file, byRule] of Object.entries(suppressions)) {
      expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
      expect(await eslint.isPathIgnored(join(REPO_ROOT, file)), file).toBe(false);
      const config = await eslint.calculateConfigForFile(join(REPO_ROOT, file));
      for (const rule of Object.keys(byRule)) {
        expect(config.rules?.[rule]?.[0], `${rule} in ${file}`).toBe(2);
      }
    }
  });
});

describe('where the rules apply', () => {
  /** @type {ESLint} */
  let eslint;
  beforeAll(() => {
    eslint = new ESLint({ cwd: REPO_ROOT });
  });

  /**
   * The severity of each rule of #332 for a file of the repository: 2 is an error, which fails
   * `pnpm lint`; 0 is off.
   * @param {string} file
   */
  async function severities(file) {
    const { rules = {} } = await eslint.calculateConfigForFile(join(REPO_ROOT, file));
    return Object.fromEntries(
      Object.keys(LISTED).map((rule) => [rule, /** @type {number} */ (rules[rule]?.[0] ?? 0)]),
    );
  }

  it('refuses all of them in the source of the web app', async () => {
    expect(await severities('apps/web/src/App.tsx')).toEqual({
      'webarchi/fetch-in-one-module': 2,
      'webarchi/show-modal-in-dialog-hook': 2,
      'webarchi/no-unknown-cast': 2,
      'webarchi/no-translate-cast': 2,
      'webarchi/no-invisible-characters': 2,
      'max-lines-per-function': 2,
    });
  });

  it('lets the dialog hook open a modal dialog', async () => {
    expect(await severities('apps/web/src/dialog/useModalDialog.ts')).toMatchObject({
      'webarchi/show-modal-in-dialog-hook': 0,
      'webarchi/fetch-in-one-module': 2,
    });
  });

  it('refuses the casts and the long functions in the app-api and the packages, not fetch', async () => {
    for (const file of [
      'apps/app-api/src/app.ts',
      'packages/core/src/index.ts',
      'packages/diagram/src/index.ts',
    ]) {
      expect(await severities(file), file).toEqual({
        'webarchi/fetch-in-one-module': 0,
        'webarchi/show-modal-in-dialog-hook': 0,
        'webarchi/no-unknown-cast': 2,
        'webarchi/no-translate-cast': 2,
        'webarchi/no-invisible-characters': 2,
        'max-lines-per-function': 2,
      });
    }
  });

  it('refuses invisible characters in the tests and the scripts too, and nothing else of #332', async () => {
    for (const file of [
      'apps/web/test/views.test.tsx',
      'apps/app-api/test/authorization.test.ts',
      'scripts/check-docs.mjs',
      'tests/integration/smoke-suite.mjs',
      'eslint.config.mjs',
    ]) {
      expect(await severities(file), file).toEqual({
        'webarchi/fetch-in-one-module': 0,
        'webarchi/show-modal-in-dialog-hook': 0,
        'webarchi/no-unknown-cast': 0,
        'webarchi/no-translate-cast': 0,
        'webarchi/no-invisible-characters': 2,
        'max-lines-per-function': 0,
      });
    }
  });

  it('counts the lines of a function without blank lines and comments, up to 150', async () => {
    const { rules = {} } = await eslint.calculateConfigForFile(
      join(REPO_ROOT, 'apps/web/src/App.tsx'),
    );
    expect(rules['max-lines-per-function']).toEqual([
      2,
      { max: 150, skipBlankLines: true, skipComments: true, IIFEs: true },
    ]);
  });
});

describe('what the rules refuse', () => {
  const linter = new Linter({ configType: 'flat' });

  /**
   * The lines of a text that a rule refuses, linted as TypeScript with the rule on alone.
   * @param {string} rule
   * @param {string} text
   */
  function refused(rule, text) {
    const messages = linter.verify(
      text,
      [
        {
          files: ['**/*.tsx'],
          plugins: { webarchi },
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: { disallowAutomaticSingleRunInference: true },
          },
          rules: { [rule]: 'error' },
        },
      ],
      'apps/web/src/example.tsx',
    );
    const fatal = messages.find((message) => message.fatal);
    if (fatal !== undefined) {
      throw new Error(`The example was not parsed: ${fatal.message}`);
    }
    return messages.filter((message) => message.ruleId === rule).map((message) => message.line);
  }

  it('fetch, also through a global, but not a method of that name', () => {
    const rule = 'webarchi/fetch-in-one-module';
    expect(refused(rule, "await fetch('/api/models');")).toEqual([1]);
    expect(refused(rule, "await window.fetch('/api/models');")).toEqual([1]);
    expect(refused(rule, "await globalThis.fetch?.('/api/models');")).toEqual([1]);
    expect(refused(rule, 'await query.fetch();\nawait client.fetch();')).toEqual([]);
  });

  it('showModal on whatever holds the dialog', () => {
    const rule = 'webarchi/show-modal-in-dialog-hook';
    expect(refused(rule, 'element.showModal();\nref.current?.showModal();')).toEqual([1, 2]);
    expect(refused(rule, 'element.show();\nelement.close();')).toEqual([]);
  });

  it('a cast through unknown, not a cast to unknown or another cast', () => {
    const rule = 'webarchi/no-unknown-cast';
    expect(refused(rule, 'const a = value as unknown as View;')).toEqual([1]);
    expect(refused(rule, 'const a = (value as unknown) as View;')).toEqual([1]);
    expect(refused(rule, 'const a = value as unknown;\nconst b = value as View;')).toEqual([]);
  });

  it('a cast of the translate function, of t or of a member t', () => {
    const rule = 'webarchi/no-translate-cast';
    expect(
      refused(
        rule,
        [
          'const a = t as unknown as (key: string) => string;',
          'const b = (t as (key: string) => string)(`x.${key}`);',
          'const c = i18n.t as unknown as (key: string) => string;',
        ].join('\n'),
      ),
    ).toEqual([1, 2, 3]);
    expect(refused(rule, "const a = t('app.title');\nconst b = text as string;")).toEqual([]);
  });

  it('raw invisible characters and non-characters, in code, strings, and comments, not escapes', () => {
    const rule = 'webarchi/no-invisible-characters';
    const raw = (/** @type {number} */ code) => String.fromCodePoint(code);
    expect(
      refused(
        rule,
        [
          `const bom = '${raw(0xfeff)}';`,
          `// a zero-width space:${raw(0x200b)}.`,
          `const pattern = /[${raw(0xfffe)}${raw(0xffff)}]/;`,
          `const space = 'a${raw(0xa0)}b';`,
          `const direction = 'a${raw(0x202e)}b';`,
          `const hyphen = 'a${raw(0xad)}b';`,
        ].join('\n'),
      ),
    ).toEqual([1, 2, 3, 3, 4, 5, 6]);
    expect(
      refused(
        rule,
        [
          "const bom = '\\uFEFF';",
          'const pattern = /[\\uFFFE\\uFFFF]/u;',
          "const text = 'Ünïcödé, “quotes”, and an ellipsis…';",
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('a byte order mark at the start of a file', () => {
    expect(
      refused('webarchi/no-invisible-characters', `${String.fromCodePoint(0xfeff)}const a = 1;`),
    ).toEqual([1]);
  });
});
