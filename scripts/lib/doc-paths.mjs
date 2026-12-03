// The paths that the repository's Markdown names in backticks exist (issue #292), so that no
// document points at a file or folder that was moved or removed. `scripts/check-docs.mjs`
// (`pnpm docs:check`) runs it over the tree; this module holds its rules, with node built-ins only,
// so that CI runs it without installing the dependencies.
//
// A code span is taken as a path of this repository when it starts with a top-level folder or file
// of the repository and goes on with a slash (`docs/testing.md`, `scripts/lib/`, `archi-master/`),
// with no white space, no placeholder (`<name>`, `{a,b}`, `$VAR`, `...`, `…`), no glob (`*`, `?`),
// and no address (`://`). The top-level folders are those of `TOP_LEVEL_FOLDERS` as well as those
// of the tree, so that a top-level folder that is renamed or removed leaves its references
// reported, not unchecked. A span in a document below the root whose first part is no top-level
// entry but an entry of the document's own folder is a path relative to that folder
// (`pki/wait-for-files.sh` in `infra/docker/README.md`). A line number or an anchor after it
// (`:12`, `#ci`) is left off. Not taken, and so not checked:
// - a span in a fenced code block: commands and examples, not references;
// - a span in the text of a link to an address: a file of another repository, such as
//   HealthyData's, is named with its address ([`docs/api/api-layer.md`](https://github.com/...));
// - a span right after the word "branch", with only white space between: the name of a branch,
//   such as `docs/292-status-as-today`;
// - a file that no longer exists, named with a commit that has it (`<commit>:<path>`, as
//   `git show` takes it): its first part is no top-level entry;
// - a name without a slash (`README.md`, `main`, `pnpm`);
// - a path under `.cache/`, `node_modules/`, or anything else that neither a top-level entry nor
//   an entry of the document's folder names (an installation's or another machine's files), and a
//   path that Git ignores, such as a build's output, which exists only after a build (the script
//   asks Git).

/** Folders whose Markdown is not checked: the commit summaries record the tree of their own
 * commit, and `archi-master/` is the Archi reference source. */
export const SKIPPED_FOLDERS = ['docs/commit-summaries/', 'archi-master/'];

/**
 * The repository's top-level folders. A span of one of them with a slash, alone (`tests/`) or with
 * a path below it, is checked also when the folder is gone, so that renaming or removing a
 * top-level folder reports every reference to it in a checked document; a test holds every
 * top-level folder of the checkout in this list. Remove a name only when no document names the
 * folder any more.
 */
export const TOP_LEVEL_FOLDERS = [
  '.claude',
  '.github',
  'apps',
  'archi-master',
  'docs',
  'infra',
  'packages',
  'scripts',
  'tests',
];

/** Whether the check reads the Markdown file `path` (relative to the repository, with `/`). */
export function isCheckedDocument(path) {
  return path.endsWith('.md') && !SKIPPED_FOLDERS.some((folder) => path.startsWith(folder));
}

/** The opening of a fenced code block: up to three spaces, then three or more backticks or
 * tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The text of a link to an address: `[text](https://...)` or `[text](//...)`. */
const LINK_TO_ADDRESS = /\[([^\]]*)\]\((?:[a-z][a-z0-9+.-]*:)?\/\/[^)\s]*\)/gi;

/** The ranges of a line that are the text of a link to an address, as [start, end). */
function linkTextRanges(line) {
  const ranges = [];
  for (const match of line.matchAll(LINK_TO_ADDRESS)) {
    const start = match.index + 1;
    ranges.push([start, start + match[1].length]);
  }
  return ranges;
}

/** The length of the run of backticks at `index` of `line`. */
function backtickRun(line, index) {
  let length = 0;
  while (line[index + length] === '`') {
    length += 1;
  }
  return length;
}

/**
 * The code spans of a Markdown text, outside fenced code blocks, line by line: their text (one
 * space at each end taken off when both are there, as CommonMark does), their line number from 1,
 * whether they are in the text of a link to an address, and the word right before them. A span
 * that runs over a line break is not found; the documents keep a path on one line.
 */
export function codeSpans(text) {
  const spans = [];
  let fence;
  text.split(/\r?\n/).forEach((line, index) => {
    const opening = FENCE.exec(line);
    if (fence !== undefined) {
      // A closing fence: the same character, at least as long, and nothing after it.
      if (
        opening !== null &&
        opening[1][0] === fence[0] &&
        opening[1].length >= fence.length &&
        line.trim() === opening[1]
      ) {
        fence = undefined;
      }
      return;
    }
    if (opening !== null) {
      fence = opening[1];
      return;
    }
    const links = linkTextRanges(line);
    let position = 0;
    while (position < line.length) {
      const open = line.indexOf('`', position);
      if (open < 0) {
        break;
      }
      const length = backtickRun(line, open);
      // The span closes at the next run of exactly as many backticks; without one, the run is text.
      let close = -1;
      let search = open + length;
      while (close < 0) {
        const next = line.indexOf('`', search);
        if (next < 0) {
          break;
        }
        const run = backtickRun(line, next);
        if (run === length) {
          close = next;
        }
        search = next + run;
      }
      if (close < 0) {
        position = open + length;
        continue;
      }
      let content = line.slice(open + length, close);
      if (content.length > 2 && content.startsWith(' ') && content.endsWith(' ')) {
        content = content.slice(1, -1);
      }
      spans.push({
        line: index + 1,
        text: content,
        inLinkToAddress: links.some(([start, end]) => open >= start && close < end),
        // The word right before the span, past white space only: "branch (`docs/a.md`" has none.
        wordBefore: /([A-Za-z]+)\s*$/.exec(line.slice(0, open))?.[1] ?? '',
      });
      position = close + length;
    }
  });
  return spans;
}

/** Characters and sequences that make a span no plain path: white space, placeholders (an elision
 * as `...` or as `…`), globs, an address. */
const NOT_A_PATH = /\s|[<>{}[\]()*?$~|"'`,;!=\\…]|\.\.\.|:\/\//;

/**
 * The repository path that a code span names, or undefined when it names none: see the head of
 * this module. `topLevel` holds the names of the repository's top-level folders and files; `local`,
 * for a document below the root, its folder (`infra/docker`) and the names of that folder's
 * entries, for a path written relative to it.
 */
export function repositoryPath(span, topLevel, local) {
  if (span.inLinkToAddress || /^branch(es)?$/i.test(span.wordBefore ?? '')) {
    return undefined;
  }
  const text = span.text;
  if (NOT_A_PATH.test(text)) {
    return undefined;
  }
  const path = text
    .replace(/#.*$/, '')
    .replace(/:\d+(-\d+)?$/, '')
    .replace(/^\.\//, '');
  const slash = path.indexOf('/');
  // A name without a slash (`README.md`, `main`) is no path: many words and commands are one.
  if (slash <= 0 || path.split('/').some((segment) => segment === '..' || segment === '.')) {
    return undefined;
  }
  const first = path.slice(0, slash);
  if (topLevel.has(first)) {
    return path;
  }
  if (local !== undefined && local.folder !== '' && local.entries.has(first)) {
    return `${local.folder}/${path}`;
  }
  return undefined;
}

/**
 * The names of the entries of every folder that holds one of `files` (relative, with `/`), by the
 * folder's path; the root is `''`.
 */
export function folderEntries(files) {
  const entries = new Map();
  for (const file of files) {
    const parts = file.split('/').filter((part) => part !== '');
    for (let depth = 0; depth < parts.length; depth += 1) {
      const folder = parts.slice(0, depth).join('/');
      if (!entries.has(folder)) {
        entries.set(folder, new Set());
      }
      entries.get(folder).add(parts[depth]);
    }
  }
  return entries;
}

/**
 * The spans of `documents` that name a repository path that does not exist: one entry per span,
 * with the document, the line, the span's text, and the path it was read as. `documents` maps a
 * document's path to its text; `entries` maps a folder to the names of its entries
 * ({@link folderEntries}), for the paths relative to a document's folder; `exists(path)` says
 * whether a path exists in the checkout, and `ignored(paths)` returns the set of the given paths
 * that Git ignores.
 */
export function missingPaths(documents, { topLevel, entries = new Map(), exists, ignored }) {
  const candidates = [];
  for (const [document, text] of documents) {
    const slash = document.lastIndexOf('/');
    const folder = slash < 0 ? '' : document.slice(0, slash);
    const local = { folder, entries: entries.get(folder) ?? new Set() };
    for (const span of codeSpans(text)) {
      const path = repositoryPath(span, topLevel, local);
      if (path !== undefined && !exists(path)) {
        candidates.push({ document, line: span.line, span: span.text, path });
      }
    }
  }
  if (candidates.length === 0) {
    return [];
  }
  // Git matches a pattern for folders only, such as `dist/`, against a path that does not exist
  // only when the path ends in a slash: a path without one is asked with it as well.
  const asked = new Set(
    candidates.flatMap(({ path }) => (path.endsWith('/') ? [path] : [path, `${path}/`])),
  );
  const skipped = ignored([...asked]);
  return candidates.filter(({ path }) => !skipped.has(path) && !skipped.has(`${path}/`));
}
