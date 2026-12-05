// The paths of THIRD_PARTY_NOTICES.md that name Archi's files from the folder of an Archi plugin
// (scripts/lib/third-party-notices.mjs, #292, #332), which `pnpm docs:check` checks; the script
// itself is run in check-docs.test.mjs.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import {
  ARCHI,
  isArchiPlugin,
  missingPluginPaths,
  NOTICES,
  pluginPaths,
} from './third-party-notices.mjs';

describe('the paths of the third-party notices', () => {
  it('are the spans from the folder of a plugin, with their lines, not a pattern or a folder', () => {
    const text = [
      '# Notices',
      '',
      '- `src/com/archimatetool/model/util/Relationships.java` and `model/archimate.ecore`',
      '- `src/com/archimatetool/editor/…`, `src/**/*.java`, `model/{a,b}.xml`, `src/com/`',
      '- `archi-master/com.archimatetool.model/model/archimate.ecore`, `docs/testing.md`',
    ].join('\n');
    expect(pluginPaths(text)).toEqual([
      { line: 3, path: 'src/com/archimatetool/model/util/Relationships.java' },
      { line: 3, path: 'model/archimate.ecore' },
    ]);
  });

  it('are missing when no plugin has the file', () => {
    const text = '`model/archimate.ecore` and `src/com/archimatetool/Gone.java`\n';
    const files = new Set(['archi-master/com.archimatetool.model/model/archimate.ecore']);
    expect(
      missingPluginPaths(
        text,
        ['archi-master/com.archimatetool.editor', 'archi-master/com.archimatetool.model'],
        (path) => files.has(path),
      ),
    ).toEqual([{ line: 1, path: 'src/com/archimatetool/Gone.java' }]);
  });

  it("are files of the plugins of this repository's Archi source", () => {
    const plugins = readdirSync(join(REPO_ROOT, ARCHI))
      .filter(isArchiPlugin)
      .map((plugin) => `${ARCHI}/${plugin}`);
    const text = readFileSync(join(REPO_ROOT, NOTICES), 'utf8');
    expect(pluginPaths(text).length).toBeGreaterThan(10);
    expect(
      missingPluginPaths(
        text,
        plugins,
        (path) => existsSync(join(REPO_ROOT, path)) && statSync(join(REPO_ROOT, path)).isFile(),
      ),
    ).toEqual([]);
  });
});
