// The keys of the text catalogue against the sources that use them (scripts/lib/text-keys.mjs,
// #318, #332).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { en } from '../../packages/texts/src/index.ts';
import { judgeKeys, keysOf, textSourceFolders, textSources } from './text-keys.mjs';

/**
 * The texts that no source used when this check came. The list only shrinks: #318 uses each or
 * removes it, and a text that loses its last use is removed with it.
 */
const UNUSED_LISTED = [
  'templates.newModel.creating',
  'templates.newModel.errorTitle',
  'templates.newModel.ok',
  'validator.noModel',
  'validator.ok.explanation',
  'views.tools',
];

describe('the keys of the text catalogue', () => {
  it('are found as strings, as plurals, and under the prefixes of template literals', () => {
    const keys = [
      'app.title',
      'app.count_one',
      'app.count_other',
      'views.menu.open',
      'views.menu.close',
      'library.unused',
    ];
    const sources = [
      't(\'app.title\'); t("app.count", { count });',
      'const label = t(`views.menu.${id}`);',
      'const other = t(`library.gone.${id}`); const scoped = c(`arrows.${arrow}`);',
    ];
    expect(judgeKeys(keys, sources)).toEqual({
      unused: ['library.unused'],
      prefixesWithoutText: ['library.gone.'],
    });
  });

  it('are each used by a source, but for the listed ones', () => {
    expect(judgeKeys(keysOf(en), textSources()).unused).toEqual(UNUSED_LISTED);
  });

  it('are read from the packages that have sources, not from a folder that another branch left', () => {
    const root = mkdtempSync(join(tmpdir(), 'webarchi-text-keys-'));
    try {
      mkdirSync(join(root, 'packages/core/src'), { recursive: true });
      mkdirSync(join(root, 'packages/old-package/node_modules'), { recursive: true });
      writeFileSync(join(root, 'packages/README.md'), '# Packages\n');
      expect(textSourceFolders(root)).toEqual(['apps/web/src', 'packages/core/src']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('give a text to every prefix of the catalogue that a source builds keys from', () => {
    expect(judgeKeys(keysOf(en), textSources()).prefixesWithoutText).toEqual([]);
  });
});
