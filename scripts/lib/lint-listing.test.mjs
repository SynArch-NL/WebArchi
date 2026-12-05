// The repository's own lint rules (scripts/lib/lint-rules.mjs) and the rule on the size of a
// function, which the quality review of 2026-12 asked for (#332): what each refuses and allows, on
// examples; where each applies, in the configuration of eslint.config.mjs; and the list of the
// violations that the code had when they came (eslint-suppressions.json), which only shrinks.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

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

/**
 * The disable comments that switch a rule of #332 off for their line or the next, by rule. Each
 * gives its reason after ` -- `, and the number only changes with a review of this list: such a
 * comment is a violation that stays, as the list above holds those that are to go. A comment that
 * switches a rule off from there on is refused, as it would hide every later violation of its
 * file. `webarchi/no-invisible-characters` has no such comment: `pnpm docs:check` reads none and
 * refuses the raw character anyway, so it is written as an escape.
 * @type {Readonly<Record<string, number>>}
 */
const DISABLED = {
  'webarchi/fetch-in-one-module': 0,
  'webarchi/show-modal-in-dialog-hook': 0,
  'webarchi/no-unknown-cast': 0,
  'webarchi/no-translate-cast': 0,
  'max-lines-per-function': 0,
};

/** The files that ESLint reads, as their extensions name them. */
const LINTED = /\.(?:[cm]?js|tsx?)$/u;

/** The module that alone opens a modal dialog (eslint.config.mjs). */
const DIALOG_HOOK = 'apps/web/src/dialog/useModalDialog.ts';

/** The files of the repository that Git tracks or would add, which ESLint may read. */
function lintedFiles() {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => LINTED.test(file) && existsSync(join(REPO_ROOT, file)));
}

/**
 * The comments of a source that switch a rule of #332 off, as ESLint reads them: a disable comment
 * for its line or the next line (`disable`) or from there on (`block`) that names the rule, or that
 * names no rule and so means every rule, with its reason after ` -- `; and a comment that
 * configures the rule. The source is parsed as its file's extension says, as ESLint parses it: a
 * `.ts` file may hold a generic arrow function, which TSX reads as an element.
 * @param {string} text
 * @param {string} [file] the file's path, which names its language and the file in an error
 * @returns {{ line: number, kind: 'disable' | 'block' | 'configure', rules: string[], reason: string }[]}
 */
function switchingOff(text, file = 'example.tsx') {
  /** @type {import('eslint').AST.Program['comments']} */
  let comments = [];
  const collector = {
    rules: {
      comments: {
        meta: { schema: [] },
        create: (/** @type {import('eslint').Rule.RuleContext} */ context) => ({
          Program() {
            comments = context.sourceCode.getAllComments();
          },
        }),
      },
    },
  };
  const messages = new Linter({ configType: 'flat' }).verify(
    text,
    [
      {
        files: [`**/*${extname(file)}`],
        plugins: { collector },
        languageOptions: { parser: tseslint.parser },
        // No comment of the text configures this run: it is read, not obeyed.
        linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
        rules: { 'collector/comments': 'error' },
      },
    ],
    `example${extname(file)}`,
  );
  const fatal = messages.find((message) => message.fatal);
  if (fatal !== undefined) {
    throw new Error(`${file}:${fatal.line}: the source was not parsed: ${fatal.message}`);
  }
  /** @type {ReturnType<typeof switchingOff>} */
  const found = [];
  for (const comment of comments) {
    const value = comment.value.trim();
    const directive = /^eslint(-disable(?:-next-line|-line)?)?\s/u.exec(`${value} `);
    if (directive === null) {
      continue;
    }
    const [body = '', reason = ''] = value.slice(directive[0].length - 1).split(/\s-{2,}\s/u);
    const line = comment.loc?.start.line ?? 0;
    if (directive[1] === undefined) {
      // A configuration: `/* eslint rule: "off" */`.
      const rules = Object.keys(LISTED).filter((rule) => body.includes(rule));
      if (rules.length > 0) {
        found.push({ line, kind: 'configure', rules, reason: reason.trim() });
      }
      continue;
    }
    const named = body
      .split(',')
      .map((rule) => rule.trim())
      .filter((rule) => rule !== '');
    const rules = named.length === 0 ? ['every rule'] : named.filter((rule) => rule in LISTED);
    if (rules.length > 0) {
      // `eslint-disable` holds until an `eslint-enable` or the end of the file: one comment would
      // hide every later violation of its rules there.
      const kind = directive[1] === '-disable' ? 'block' : 'disable';
      found.push({ line, kind, rules, reason: reason.trim() });
    }
  }
  return found;
}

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

  /**
   * Where AGENTS.md ("The checks behind the rules") says each rule applies: the invisible
   * characters in every file that ESLint reads; the casts and the size of a function in the source
   * of the apps and the packages; `fetch` and `showModal` in the web app's, `showModal` but in the
   * dialog hook.
   * @param {string} file
   */
  function expected(file) {
    const source = /^(?:apps|packages)\/[^/]+\/src\/.+\.tsx?$/u.test(file) ? 2 : 0;
    const web = file.startsWith('apps/web/src/') && source === 2 ? 2 : 0;
    return {
      'webarchi/fetch-in-one-module': web,
      'webarchi/show-modal-in-dialog-hook': file === DIALOG_HOOK ? 0 : web,
      'webarchi/no-unknown-cast': source,
      'webarchi/no-translate-cast': source,
      'webarchi/no-invisible-characters': 2,
      'max-lines-per-function': source,
    };
  }

  it('is as AGENTS.md says in every file that ESLint reads, so that no block turns one off', async () => {
    const files = lintedFiles();
    expect(files.length).toBeGreaterThan(500);
    const ignored = [];
    const differing = [];
    for (const file of files) {
      if (await eslint.isPathIgnored(join(REPO_ROOT, file))) {
        ignored.push(file);
      } else if (JSON.stringify(await severities(file)) !== JSON.stringify(expected(file))) {
        differing.push(file);
      }
    }
    expect(differing).toEqual([]);
    // What ESLint leaves out is out of every rule: the generated API clients alone, and the Archi
    // reference source.
    expect(
      ignored.filter(
        (file) =>
          !/^packages\/(?:healthydata|app-api)-client\/src\/generated\//u.test(file) &&
          !file.startsWith('archi-master/'),
      ),
    ).toEqual([]);
  });

  it('holds the dialog hook and examples of each place to the expectation', async () => {
    for (const file of [
      DIALOG_HOOK,
      'apps/web/src/App.tsx',
      'apps/app-api/src/app.ts',
      'packages/core/src/index.ts',
      'apps/web/test/views.test.tsx',
      'scripts/check-docs.mjs',
      'eslint.config.mjs',
    ]) {
      expect(await severities(file), file).toEqual(expected(file));
    }
    expect(expected(DIALOG_HOOK)).toMatchObject({
      'webarchi/show-modal-in-dialog-hook': 0,
      'webarchi/fetch-in-one-module': 2,
    });
    expect(expected('apps/web/src/App.tsx')['webarchi/show-modal-in-dialog-hook']).toBe(2);
    expect(expected('apps/app-api/src/app.ts')['webarchi/no-unknown-cast']).toBe(2);
    expect(expected('apps/app-api/src/app.ts')['webarchi/fetch-in-one-module']).toBe(0);
    expect(expected('apps/web/test/views.test.tsx')['webarchi/no-unknown-cast']).toBe(0);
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

describe('the comments that switch a rule of #332 off', () => {
  /** Every such comment in the files that ESLint reads, with its file. */
  let found = /** @type {({ file: string } & ReturnType<typeof switchingOff>[number])[]} */ ([]);

  beforeAll(async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    for (const file of lintedFiles()) {
      const text = readFileSync(join(REPO_ROOT, file), 'utf8');
      // Only a text that names ESLint can hold a directive of it.
      if (text.includes('eslint') && !(await eslint.isPathIgnored(join(REPO_ROOT, file)))) {
        found.push(...switchingOff(text, file).map((each) => ({ file, ...each })));
      }
    }
  });

  it('name the rule, never every rule, hold for a line, and no comment configures one', () => {
    // A disable comment without a rule, one that holds to the end of its file, or a configuration
    // in a comment, hides the new violations that come after it; ESLint's ignores and the
    // configuration are the places for a folder.
    expect(
      found
        .filter((each) => each.kind !== 'disable' || each.rules.includes('every rule'))
        .map(({ file, line }) => `${file}:${line}`),
    ).toEqual([]);
  });

  it('never switch off the rule on invisible characters, which docs:check holds as well', () => {
    expect(
      found
        .filter((each) => each.rules.includes('webarchi/no-invisible-characters'))
        .map(({ file, line }) => `${file}:${line}`),
    ).toEqual([]);
  });

  it('give their reason', () => {
    expect(
      found.filter((each) => each.reason === '').map(({ file, line }) => `${file}:${line}`),
    ).toEqual([]);
  });

  it('are counted per rule, so that a new one changes this test', () => {
    /** @type {Record<string, number>} */
    const counts = Object.fromEntries(Object.keys(DISABLED).map((rule) => [rule, 0]));
    for (const { rules } of found) {
      for (const rule of rules) {
        counts[rule] = (counts[rule] ?? 0) + 1;
      }
    }
    expect(counts).toEqual(DISABLED);
  });

  it('are known from the comments that do not switch one off, and from text that is no comment', () => {
    const cases = [
      ['// eslint-disable-next-line webarchi/no-unknown-cast -- the type of a library', 'disable'],
      ['/* eslint-disable max-lines-per-function */', 'block'],
      ['/* eslint-disable */', 'block'],
      ['a(); // eslint-disable-line', 'disable'],
      ['// eslint-disable-next-line no-console, webarchi/fetch-in-one-module', 'disable'],
      ['/* eslint-disable\n  webarchi/no-invisible-characters -- a fixture */', 'block'],
      ['/* eslint-disable-line webarchi/no-unknown-cast -- a reason */', 'disable'],
      ["/* eslint webarchi/show-modal-in-dialog-hook: 'off' */", 'configure'],
      ['// eslint-disable-next-line react-hooks/exhaustive-deps', undefined],
      [
        '/* eslint-disable no-control-regex -- control characters are what it removes */',
        undefined,
      ],
      ['/* eslint-enable */', undefined],
      ["const a = '/* eslint-disable */';", undefined],
      ['const b = `// eslint-disable-next-line webarchi/no-unknown-cast`;', undefined],
      ['// The rule webarchi/no-unknown-cast refuses a cast through unknown.', undefined],
    ];
    for (const [code, kind] of cases) {
      expect(switchingOff(code ?? '')[0]?.kind, code).toBe(kind);
    }
    expect(
      switchingOff('// eslint-disable-next-line webarchi/no-unknown-cast -- a reason'),
    ).toEqual([
      { line: 1, kind: 'disable', rules: ['webarchi/no-unknown-cast'], reason: 'a reason' },
    ]);
    expect(switchingOff('/* eslint-disable */')[0]?.rules).toEqual(['every rule']);
  });

  it('are read from each file as its extension says, and a file that is not read is named', () => {
    // A generic arrow function, which a `.ts` file may hold and TSX refuses.
    const generic = [
      '// eslint-disable-next-line webarchi/no-unknown-cast -- a reason',
      'const read = <T>(call: () => Promise<T>) => call();',
    ].join('\n');
    expect(switchingOff(generic, 'apps/app-api/src/a.ts')[0]?.kind).toBe('disable');
    expect(switchingOff('/* eslint-disable */\nmodule.exports = {};', 'a.cjs')[0]?.kind).toBe(
      'block',
    );
    expect(switchingOff('// eslint-disable\nconst a = <b>c</b>;', 'apps/web/src/a.tsx')).toEqual([
      { line: 1, kind: 'block', rules: ['every rule'], reason: '' },
    ]);
    expect(() => switchingOff(generic, 'apps/web/src/a.tsx')).toThrow(
      /^apps\/web\/src\/a\.tsx:2: the source was not parsed: /u,
    );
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
    expect(refused(rule, "await self.fetch('/api/models');")).toEqual([1]);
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
    // The other non-characters: the block U+FDD0–U+FDEF and the last two of every plane.
    expect(
      refused(
        rule,
        [
          `const a = '${raw(0xfdd0)}';`,
          `const b = '${raw(0xfdef)}';`,
          `const c = '${raw(0x1fffe)}';`,
          `const d = '${raw(0x10ffff)}';`,
        ].join('\n'),
      ),
    ).toEqual([1, 2, 3, 4]);
    // The line and paragraph separators, which also end a line for ESLint.
    expect(refused(rule, `// a line separator:${raw(0x2028)}`)).toEqual([1]);
    expect(refused(rule, `// a paragraph separator:${raw(0x2029)}`)).toEqual([1]);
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
