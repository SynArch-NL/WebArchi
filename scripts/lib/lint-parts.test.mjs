// The parts of `pnpm lint` (scripts/lib/lint-parts.mjs, #671) together lint what `eslint .` does.

import { execFileSync } from 'node:child_process';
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
    // One process for everything held 3.9 GB of the 4.2 GB that Node gives it (docs/testing.md).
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

  it('lint each file that ESLint reads once', async () => {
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
