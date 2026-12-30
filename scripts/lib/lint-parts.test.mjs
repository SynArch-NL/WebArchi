// The parts of `pnpm lint` (scripts/lib/lint-parts.mjs, #671) together lint what `eslint .` does.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { lintParts } from './lint-parts.mjs';

describe('the parts of the lint', () => {
  it('are what pnpm lint runs, and pnpm check runs that', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(scripts.lint).toBe('node scripts/lint.mjs');
    expect(scripts.check.split(' && ')).toContain('pnpm lint');
  });

  it('are more than one process, of which none reads the whole workspace', () => {
    // One process for everything held 3,900 of the 4,288 MiB that Node gives it (docs/testing.md).
    expect(lintParts()).toEqual([
      ['apps/web'],
      ['apps', '--ignore-pattern', 'apps/web/'],
      ['packages', '--ignore-pattern', 'apps/web/', '--ignore-pattern', 'apps/'],
      [
        '.',
        ...['--ignore-pattern', 'apps/web/', '--ignore-pattern', 'apps/'],
        ...['--ignore-pattern', 'packages/'],
      ],
    ]);
  });

  // It asks ESLint of every file: some seconds, and more on a busy machine.
  it('lint each file that ESLint reads once', { timeout: 30_000 }, async () => {
    const files = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    )
      .split('\0')
      .filter((file) => /\.(?:[cm]?js|tsx?)$/u.test(file));
    const whole = new ESLint({ cwd: REPO_ROOT });
    const parts = lintParts().map(([folder = '', ...options]) => ({
      folder,
      // The option of the class that `--ignore-pattern` sets.
      eslint: new ESLint({
        cwd: REPO_ROOT,
        ignorePatterns: options.filter((option) => option !== '--ignore-pattern'),
      }),
    }));
    let linted = 0;
    const differing = [];
    for (const file of files) {
      const path = join(REPO_ROOT, file);
      const expected = (await whole.isPathIgnored(path)) ? 0 : 1;
      let times = 0;
      for (const { folder, eslint } of parts) {
        const holds = folder === '.' || file.startsWith(`${folder}/`);
        if (holds && !(await eslint.isPathIgnored(path))) {
          times += 1;
        }
      }
      linted += expected;
      if (times !== expected) {
        differing.push(`${file}: ${String(times)} times`);
      }
    }
    expect(differing).toEqual([]);
    expect(linted).toBeGreaterThan(500);
  });
});

describe('pnpm lint', () => {
  /** What stands in for ESLint: it tells its arguments, and ends as `ENDS` says for its folder. */
  const inPlaceOfEslint = () => {
    if (process.argv[1]?.endsWith('eslint.js') === true) {
      const [folder = '', ...options] = process.argv.slice(2);
      console.log(JSON.stringify([folder, ...options]));
      const end = JSON.parse(process.env['ENDS'] ?? '{}')[folder];
      if (typeof end === 'string') {
        process.kill(process.pid, end);
      }
      process.exit(end ?? 0);
    }
  };
  /**
   * Runs the script with the ends of the parts, by their folder: an exit code, or a signal.
   * @param {Readonly<Record<string, number | NodeJS.Signals>>} ends
   * @param {readonly string[]} options
   */
  const lint = (ends, ...options) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/lint.mjs'), ...options],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          ENDS: JSON.stringify(ends),
          NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`(${String(inPlaceOfEslint)})()`)}`,
        },
      },
    );
    const parts = stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    return { status, parts, stderr };
  };

  it('starts ESLint for every part, with the options that it was given', () => {
    const { status, parts, stderr } = lint({}, '--fix', '--quiet');
    expect(parts).toEqual(lintParts().map((part) => [...part, '--fix', '--quiet']));
    expect([status, stderr]).toEqual([0, '']);
  });

  it.each(lintParts().map(([folder = '']) => folder))(
    'fails when the part %s does, once all parts were linted',
    (folder) => {
      const { status, parts, stderr } = lint({ [folder]: 2 });
      expect(parts).toEqual(lintParts());
      expect([status, stderr]).toEqual([1, '']);
    },
  );

  it('fails when a part was killed, and says which', () => {
    const { status, parts, stderr } = lint({ packages: 'SIGKILL' });
    expect(parts).toEqual(lintParts());
    expect([status, stderr]).toEqual([1, 'pnpm lint: packages was not linted: SIGKILL.\n']);
  });
});
