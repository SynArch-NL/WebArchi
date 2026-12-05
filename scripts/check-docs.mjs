// Checks that the documents match the tree (issue #292):
// - every path of this repository that its Markdown names in backticks exists, in every Markdown
//   file that Git tracks or would add but the commit summaries and the Archi reference source
//   (the rules of what counts as such a path: scripts/lib/doc-paths.mjs);
// - the layout lists of README.md and the development agreements name every folder under apps/
//   and packages/, and none that is gone (scripts/lib/repository-layout.mjs).
// Exits 1 and names each document, line, and problem when one fails.
//
//   pnpm docs:check
//
// Node built-ins only: CI runs it for a pull request that changes documentation only, without
// installing the dependencies.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  folderEntries,
  isCheckedDocument,
  missingPaths,
  TOP_LEVEL_FOLDERS,
} from './lib/doc-paths.mjs';
import { foldersOf, LAYOUT_LISTS, layoutProblems } from './lib/repository-layout.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Runs git in the repository; returns its standard output, or throws with its error.
 * @param {string[]} args
 * @param {{ input?: string, okStatuses?: number[] }} [options]
 */
function git(args, { input, okStatuses = [0] } = {}) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', input });
  if (result.error !== undefined || !okStatuses.includes(result.status ?? -1)) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`);
  }
  return result.stdout;
}

const read = (/** @type {string} */ file) => readFileSync(join(ROOT, file), 'utf8');

try {
  // The files Git tracks or would add: what the repository holds, without what it ignores. A file
  // deleted in the working tree but not yet in the index is left out.
  const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(ROOT, file)));
  const entries = folderEntries(files);
  // The fixed top-level folders as well, so that one that was renamed or removed is still checked.
  const topLevel = new Set([...TOP_LEVEL_FOLDERS, ...(entries.get('') ?? [])]);
  const documents = new Map(
    files.filter((file) => isCheckedDocument(file)).map((file) => [file, read(file)]),
  );

  const missing = missingPaths(documents, {
    topLevel,
    entries,
    exists: (/** @type {string} */ path) => existsSync(join(ROOT, path)),
    // git check-ignore exits 1 when it ignores none of them.
    ignored: (/** @type {string[]} */ paths) =>
      new Set(
        git(['check-ignore', '--no-index', '--stdin'], {
          input: `${paths.join('\n')}\n`,
          okStatuses: [0, 1],
        })
          .split('\n')
          .filter((path) => path !== ''),
      ),
  });
  for (const { document, line, span, path } of missing) {
    // A path relative to the document's folder is named as it was read as well.
    const readAs = span.includes(path) ? '' : ` (${path})`;
    console.error(
      `${document}:${line}: \`${span}\`${readAs} is no file or folder of the repository`,
    );
  }
  if (missing.length > 0) {
    console.error(
      `${missing.length} path(s) in backticks do not exist. Correct the path; name a file of ` +
        'another repository with a link to it, and one that was removed with a commit that has ' +
        'it (`<commit>:<path>`; docs/testing.md, "Test layers").',
    );
  }

  const layout = layoutProblems(documents, foldersOf(files));
  for (const { document, problem } of layout) {
    console.error(`${document}: ${problem}`);
  }

  if (missing.length > 0 || layout.length > 0) {
    process.exitCode = 1;
  } else {
    console.log(
      `The paths in backticks of ${documents.size} Markdown files exist, and the layout lists ` +
        `of ${LAYOUT_LISTS.length} documents name the folders under apps/ and packages/.`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
