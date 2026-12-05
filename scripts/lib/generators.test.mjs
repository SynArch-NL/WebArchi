// `pnpm generate:check` and the generators it runs (scripts/lib/generators.mjs, #320).

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkGenerators, generators, generatorsOf } from './generators.mjs';
import { REPO_ROOT } from './healthydata.mjs';

describe('the generators', () => {
  it('are the generate scripts of package.json, and every generator in scripts/ is one of them', () => {
    const list = generators();
    expect(list.map(({ name }) => name)).toEqual([
      'generate:metamodel',
      'generate:healthydata-client',
      'generate:app-api-client',
      'generate:icons',
      'generate:hints',
      'generate:exchange-xsd',
    ]);
    const files = readdirSync(join(REPO_ROOT, 'scripts'))
      .filter((file) => /^generate-.*\.mjs$/.test(file) && file !== 'generate-check.mjs')
      .map((file) => `scripts/${file}`);
    expect(list.map(({ file }) => file).sort()).toEqual(files.sort());
    for (const { file } of list) {
      expect(readFileSync(join(REPO_ROOT, file), 'utf8'), file).toContain("'--check'");
    }
  });

  it('are checked by the one script that pnpm check and the workflow run', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(scripts['generate:check']).toBe('node scripts/generate-check.mjs');
  });

  it('leave the check itself out, and refuse a script that the check could not run', () => {
    expect(
      generatorsOf({
        'generate:a': 'node scripts/generate-a.mjs',
        'generate:check': 'node scripts/generate-check.mjs',
        build: 'pnpm -r build',
      }),
    ).toEqual([{ name: 'generate:a', file: 'scripts/generate-a.mjs' }]);
    expect(() => generatorsOf({ 'generate:b': 'node scripts/generate-b.mjs --all' })).toThrow(
      /generate:b .* cannot check it/,
    );
    expect(() => generatorsOf({ 'generate:c': 'tsx other/c.ts' })).toThrow(/generate:c/);
  });

  it('are each checked in order, until one fails', () => {
    const list = [
      { name: 'generate:a', file: 'a' },
      { name: 'generate:b', file: 'b' },
      { name: 'generate:c', file: 'c' },
    ];
    /** @type {string[]} */
    const ran = [];
    /** @param {string} failing */
    const check = (failing) => (/** @type {string} */ file) => {
      ran.push(file);
      return file === failing ? 1 : 0;
    };
    expect(checkGenerators(list, check('none'))).toEqual({
      checked: ['generate:a', 'generate:b', 'generate:c'],
      failed: null,
    });
    expect(ran.splice(0)).toEqual(['a', 'b', 'c']);
    expect(checkGenerators(list, check('b'))).toEqual({
      checked: ['generate:a', 'generate:b'],
      failed: 'generate:b',
    });
    expect(ran).toEqual(['a', 'b']);
  });
});
