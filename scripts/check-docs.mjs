// Checks that the documents match the tree (issue #292):
// - every path of this repository that its Markdown names in backticks exists, in every Markdown
//   file that Git tracks or would add but the commit summaries and the Archi reference source
//   (the rules of what counts as such a path: scripts/lib/doc-paths.mjs);
// - the layout lists of README.md and the development agreements name every folder under apps/
//   and packages/, and none that is gone (scripts/lib/repository-layout.mjs);
// - no file that Git tracks or would add, but the Archi reference source, holds an installation's
//   e-mail address, private network address, or host path (issue #291; the patterns and the
//   allow-lists: scripts/lib/installation-values.mjs), commit summaries included;
// - no paragraph, list item, or table cell of the reference documents is longer than its limit,
//   beyond the number that each document had when the check came, which only goes down (issues
//   #310 and #332; scripts/lib/paragraph-lengths.mjs, scripts/paragraph-lengths.json);
// - the notices name files of Archi that exist, also those named from the folder of an Archi
//   plugin (issues #292 and #332; scripts/lib/third-party-notices.mjs);
// - no text file holds a raw invisible character or non-character beyond what the lint rule's list
//   allows it (issues #330 and #332; scripts/lib/invisible-characters.mjs).
// Exits 1 and names each document, line, and problem when one fails.
//
//   pnpm docs:check
//
// Node built-ins only: CI runs it for a pull request that changes documentation only, without
// installing the dependencies.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  folderEntries,
  isCheckedDocument,
  missingPaths,
  TOP_LEVEL_FOLDERS,
} from './lib/doc-paths.mjs';
import { invisibleCharacters, SUPPRESSIONS } from './lib/invisible-characters.mjs';
import {
  composeSubnets,
  installationValues,
  isComposeFile,
  isSearched,
} from './lib/installation-values.mjs';
import {
  MAX_PARAGRAPH_LENGTH,
  OVER_LONG_LIST,
  paragraphProblems,
} from './lib/paragraph-lengths.mjs';
import { foldersOf, LAYOUT_LISTS, layoutProblems } from './lib/repository-layout.mjs';
import { ARCHI, isArchiPlugin, missingPluginPaths, NOTICES } from './lib/third-party-notices.mjs';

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

  // Every text file, a commit summary too; a folder (the Archi submodule's entry) and a binary file
  // (one with a NUL byte near its start, as Git judges) are left out.
  /** @type {Map<string, string>} */
  const texts = new Map();
  for (const file of files) {
    if (isSearched(file) && statSync(join(ROOT, file)).isFile()) {
      const bytes = readFileSync(join(ROOT, file));
      if (!bytes.subarray(0, 8000).includes(0)) {
        texts.set(file, bytes.toString('utf8'));
      }
    }
  }
  const subnets = composeSubnets(
    [...texts].filter(([file]) => isComposeFile(file)).map(([, t]) => t),
  );
  const values = installationValues(texts, subnets);
  for (const { file, line, column, kind } of values) {
    console.error(`${file}:${line}:${column}: ${kind}`);
  }
  if (values.length > 0) {
    console.error(
      `${values.length} value(s) of an installation, by their pattern. Write a placeholder ` +
        '(`<preview-name>`, `<sender>`) or a name reserved for examples (`example.org`, `.test`) ' +
        'instead; what the repository defines itself goes on an allow-list of ' +
        'scripts/lib/installation-values.mjs, with its reason (docs/testing.md, "Test layers").',
    );
  }

  /** @type {Record<string, number>} */
  const overLongListed = JSON.parse(read(OVER_LONG_LIST));
  const referenceDocuments = new Map(
    Object.keys(overLongListed)
      .filter((document) => existsSync(join(ROOT, document)))
      .map((document) => [document, read(document)]),
  );
  const paragraphs = paragraphProblems(overLongListed, referenceDocuments);
  if (paragraphs.problems.length > 0) {
    for (const { document, line, length } of paragraphs.overLong) {
      console.error(`${document}:${line}: ${length} characters`);
    }
    for (const problem of paragraphs.problems) {
      console.error(problem);
    }
  }

  const plugins = existsSync(join(ROOT, ARCHI))
    ? readdirSync(join(ROOT, ARCHI))
        .filter(isArchiPlugin)
        .map((plugin) => `${ARCHI}/${plugin}`)
    : [];
  const notices = documents.has(NOTICES)
    ? missingPluginPaths(
        documents.get(NOTICES) ?? '',
        plugins,
        // A file, not a folder: a notice credits a file of Archi (#332).
        (path) => existsSync(join(ROOT, path)) && statSync(join(ROOT, path)).isFile(),
      )
    : [];
  for (const { line, path } of notices) {
    console.error(`${NOTICES}:${line}: \`${path}\` is no file of a plugin of ${ARCHI}/`);
  }

  /** @type {Parameters<typeof invisibleCharacters>[1]} */
  const suppressions = existsSync(join(ROOT, SUPPRESSIONS)) ? JSON.parse(read(SUPPRESSIONS)) : {};
  const invisible = invisibleCharacters(texts, suppressions);
  for (const { file, line, column, code } of invisible) {
    console.error(`${file}:${line}:${column}: raw U+${code}`);
  }
  if (invisible.length > 0) {
    console.error(
      `${invisible.length} raw invisible character(s) or non-character(s): write each as an ` +
        'escape or an entity, or take it out (#330).',
    );
  }

  if (
    missing.length > 0 ||
    layout.length > 0 ||
    values.length > 0 ||
    paragraphs.problems.length > 0 ||
    notices.length > 0 ||
    invisible.length > 0
  ) {
    process.exitCode = 1;
  } else {
    console.log(
      `The paths in backticks of ${documents.size} Markdown files exist, and the layout lists ` +
        `of ${LAYOUT_LISTS.length} documents name the folders under apps/ and packages/.`,
    );
    console.log(
      `No e-mail address, private network address, or host path of an installation in ` +
        `${texts.size} files.`,
    );
    console.log(
      `The paragraphs of ${referenceDocuments.size} reference documents keep to ` +
        `${MAX_PARAGRAPH_LENGTH} characters, but the ${paragraphs.overLong.length} listed.`,
    );
    console.log(
      `No raw invisible character beyond the lint rule's list in ${texts.size} files, and the ` +
        `notices name files of Archi that exist.`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
