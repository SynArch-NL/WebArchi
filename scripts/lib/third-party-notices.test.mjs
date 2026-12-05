// The paths of THIRD_PARTY_NOTICES.md (#292, #332). `pnpm docs:check` checks the paths that start
// with a folder of this repository, `archi-master/` included; the notices also name Archi's files
// from the folder of an Archi plugin (`src/com/archimatetool/…`, `model/archimate.ecore`), and
// each of those has to be a file of one of Archi's plugins, so that a notice does not credit a file
// that Archi does not have. A path with an ellipsis, a wildcard, or a choice in braces is left out.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';

const ARCHI = join(REPO_ROOT, 'archi-master');

/** The spans of the notices that name a file from the folder of an Archi plugin. */
function pluginPaths() {
  const text = readFileSync(join(REPO_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  return [
    ...new Set(
      [...text.matchAll(/`([^`\s]+)`/gu)]
        .map(([, span = '']) => span)
        .filter(
          (span) => /^(src|model)\//u.test(span) && !/[…*{]/u.test(span) && !span.endsWith('/'),
        ),
    ),
  ].sort();
}

describe('the paths of the third-party notices', () => {
  it('name files of one of the plugins of the Archi source', () => {
    const plugins = readdirSync(ARCHI).filter((name) =>
      /^(com\.archimatetool|org\.opengroup)/u.test(name),
    );
    const paths = pluginPaths();
    expect(paths.length).toBeGreaterThan(10);
    expect(
      paths.filter((path) => !plugins.some((plugin) => existsSync(join(ARCHI, plugin, path)))),
    ).toEqual([]);
  });
});
