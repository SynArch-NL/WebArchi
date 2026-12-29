// The type check of the scripts and the suites, its list of files that wait, and the lint rules
// against a promise that nothing awaits and against a comment that switches the type check off
// (scripts/lib/typecheck-scripts.mjs, #320).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import {
  CHECKED_FOLDERS,
  PENDING_LIST,
  SCRIPTS_TSCONFIG,
  isChecked,
  judgeTypecheck,
} from './typecheck-scripts.mjs';

/**
 * The number of files that wait for their types. It only goes down: a file that passes leaves the
 * list (the check fails until it does), and no file is added. A new file is written with its types.
 */
const PENDING_FILES = 32;

describe('the list of the files that wait for their types', () => {
  /** @type {string[]} */
  const pending = JSON.parse(readFileSync(join(REPO_ROOT, PENDING_LIST), 'utf8'));

  it('only shrinks', () => {
    expect(pending).toHaveLength(PENDING_FILES);
  });

  it('is sorted, names each file once, and names files of the check that exist', () => {
    expect(pending).toEqual([...new Set(pending)].sort());
    for (const file of pending) {
      expect(isChecked(file), file).toBe(true);
      expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
    }
  });

  it('holds none of the files that guard a merge or judge a run', () => {
    for (const file of [
      'scripts/lib/ci-workflow.test.mjs',
      'scripts/lib/smoke-runner.mjs',
      'scripts/lib/typecheck-scripts.mjs',
      'scripts/typecheck-scripts.mjs',
      'scripts/lib/dependency-audit.mjs',
      'scripts/lib/healthydata-copies.mjs',
    ]) {
      expect(pending, file).not.toContain(file);
    }
  });
});

describe('the configuration of the check', () => {
  it('checks the .mjs files of scripts/ and tests/integration/, strictly, as part of pnpm typecheck', () => {
    const config = JSON.parse(readFileSync(join(REPO_ROOT, SCRIPTS_TSCONFIG), 'utf8'));
    expect(config.extends).toBe('./tsconfig.base.json');
    // Every option, so that none can be added that loosens the check (`noImplicitAny: false`,
    // `strictNullChecks: false`, `skipLibCheck`): the strictness is the base's, and nothing here
    // takes from it.
    expect(config.compilerOptions).toEqual({
      allowJs: true,
      checkJs: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: ['node'],
    });
    expect(Object.keys(config).sort()).toEqual(['compilerOptions', 'extends', 'include']);
    const base = JSON.parse(readFileSync(join(REPO_ROOT, 'tsconfig.base.json'), 'utf8'));
    expect(base.compilerOptions.strict).toBe(true);
    expect(config.include).toEqual(CHECKED_FOLDERS.map((folder) => `${folder}**/*.mjs`));
    expect(config.exclude).toBeUndefined();
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(scripts.typecheck).toBe('pnpm -r --if-present typecheck && pnpm typecheck:scripts');
    expect(scripts['typecheck:scripts']).toBe('node scripts/typecheck-scripts.mjs');
    expect(scripts.check.split(' && ')).toContain('pnpm typecheck');
  });

  it('is about the .mjs files of the two folders', () => {
    expect(isChecked('scripts/stack.mjs')).toBe(true);
    expect(isChecked('scripts/lib/pki.test.mjs')).toBe(true);
    expect(isChecked('tests/integration/smoke-suite.mjs')).toBe(true);
    expect(isChecked('tests/gui/run-suite.mjs')).toBe(false);
    expect(isChecked('packages/core/src/index.ts')).toBe(false);
    expect(isChecked('scripts/stack-lock.sh')).toBe(false);
  });
});

describe('the files of the two folders', () => {
  it('are .mjs files, which the check and the lint rules are about, but for the listed ones', () => {
    // A script as `.js`, `.cjs`, or `.ts` would be in no `include`, in no list, and under no rule
    // of the lint block for these folders.
    const files = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...CHECKED_FOLDERS],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    )
      .split('\0')
      .filter((file) => file !== '' && existsSync(join(REPO_ROOT, file)));
    expect(files.length).toBeGreaterThan(100);
    // Beside the scripts: the recipe of Archi's images (#389), the recorded answers of a test
    // (#319), the lock's shell script, and the lists that two checks read.
    expect(files.filter((file) => !isChecked(file)).sort()).toEqual([
      'scripts/archi-images/Dockerfile',
      'scripts/archi-images/draw.sh',
      'scripts/archi-images/fonts.conf',
      'scripts/lib/base-images.recorded.json',
      'scripts/paragraph-lengths.json',
      'scripts/stack-lock.sh',
      PENDING_LIST,
    ]);
  });
});

describe('the judgement of a run of the checker', () => {
  const files = ['scripts/a.mjs', 'scripts/lib/b.mjs', 'tests/integration/c.mjs'];
  /** @param {string} file */
  const error = (file) => ({ file, line: 3, message: 'TS7006: Parameter implicitly has any' });

  it('passes when the files with errors are the listed ones', () => {
    expect(
      judgeTypecheck({ files, errors: [error('scripts/a.mjs')], pending: ['scripts/a.mjs'] }),
    ).toEqual({
      ok: true,
      problems: [],
      summary:
        '2 of 3 scripts and suites are type-checked; 1 wait in scripts/typecheck-pending.json, with 1 errors',
    });
    expect(judgeTypecheck({ files, errors: [], pending: [] }).ok).toBe(true);
  });

  it('fails for an error in a file that is not listed, with the place', () => {
    const judgement = judgeTypecheck({
      files,
      errors: [error('scripts/a.mjs'), error('scripts/lib/b.mjs')],
      pending: ['scripts/a.mjs'],
    });
    expect(judgement.ok).toBe(false);
    expect(judgement.problems).toEqual([
      'scripts/lib/b.mjs:3: TS7006: Parameter implicitly has any',
    ]);
  });

  it('fails for a listed file that passes, until it leaves the list', () => {
    const judgement = judgeTypecheck({ files, errors: [], pending: ['scripts/a.mjs'] });
    expect(judgement.ok).toBe(false);
    expect(judgement.problems).toEqual([
      'scripts/a.mjs passes the type check now: take it off scripts/typecheck-pending.json',
    ]);
  });

  it('fails for a listed file that is gone or is none of the check', () => {
    for (const file of ['scripts/gone.mjs', 'packages/core/src/index.ts']) {
      const judgement = judgeTypecheck({ files, errors: [error(file)], pending: [file] });
      expect(judgement.ok, file).toBe(false);
      expect(judgement.problems[0], file).toContain('is no file of the check');
    }
  });

  it('leaves an error in an imported file of a package to the check of that package', () => {
    expect(
      judgeTypecheck({ files, errors: [error('apps/app-api/src/app.ts')], pending: [] }).ok,
    ).toBe(true);
  });
});

/**
 * The lines that a rule reports for a text linted as the given file of the repository.
 *
 * With `CI=true`, as in CI, typescript-eslint builds its program once from the files on disk and
 * then lints those, not the text it is given, so every rule would see the clean file itself.
 * `pnpm lint` lints the files on disk and keeps that mode; a test of a text turns it off.
 * @param {string} rule
 * @param {string} file
 * @param {string} text
 */
async function reportedLines(rule, file, text) {
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfig: {
      files: ['scripts/**/*.mjs', 'tests/integration/**/*.mjs'],
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  });
  const [result] = await eslint.lintText(text, { filePath: join(REPO_ROOT, file) });
  const messages = result?.messages ?? [];
  // A text that is not parsed reports no rule at all; say so rather than an empty list.
  const fatal = messages.find((message) => message.fatal);
  if (fatal) throw new Error(`${file} was not parsed: ${fatal.message}`);
  return messages.filter((message) => message.ruleId === rule).map((message) => message.line);
}

describe('the lint rule against a promise that nothing awaits', () => {
  /**
   * @param {string} file
   * @param {string} text
   */
  function floating(file, text) {
    return reportedLines('@typescript-eslint/no-floating-promises', file, text);
  }
  const TEXT = [
    'async function check() {',
    '  return false;',
    '}',
    'check();',
    'await check();',
    'void check();',
    '',
  ].join('\n');

  it(
    'applies to the scripts and the suites, also to a file that waits for its types',
    { timeout: 120_000 },
    async () => {
      expect(await floating('scripts/lib/smoke-runner.mjs', TEXT)).toEqual([4]);
      expect(await floating('tests/integration/smoke-suite.mjs', TEXT)).toEqual([4]);
      expect(await floating('scripts/stack.mjs', TEXT)).toEqual([4]);
    },
  );
});

describe('the lint rule against a comment that switches the type check off', () => {
  /**
   * @param {string} file
   * @param {string} text
   */
  function banned(file, text) {
    return reportedLines('@typescript-eslint/ban-ts-comment', file, text);
  }
  const TEXT = [
    '// @ts-nocheck',
    'const first = 1;',
    '// @ts-ignore',
    'const second = first;',
    '// @ts-expect-error',
    'const third = second;',
    '// @ts-expect-error The mistake that the test is about.',
    'export const fourth = third;',
    '',
  ].join('\n');

  it(
    'refuses @ts-nocheck and @ts-ignore, and @ts-expect-error without its reason, also in a file that waits',
    { timeout: 120_000 },
    async () => {
      // Without it a file would count as type-checked, and could leave the list, by its first line.
      expect(await banned('scripts/lib/smoke-runner.mjs', TEXT)).toEqual([1, 3, 5]);
      expect(await banned('tests/integration/smoke-suite.mjs', TEXT)).toEqual([1, 3, 5]);
      expect(await banned('scripts/stack.mjs', TEXT)).toEqual([1, 3, 5]);
    },
  );
});
