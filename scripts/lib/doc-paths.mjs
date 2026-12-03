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
// - a span in a fenced code block, also in one indented as the text of its list item: commands
//   and examples, not references (a fence in a block quote is not seen as one);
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

/** The opening of a fenced code block after its indentation: three or more backticks with no
 * backtick after them, as CommonMark has a backtick fence's info string, or three or more tildes.
 * A line that starts with a code span of three backticks so opens none. */
const FENCE_OPENING = /^(?:(`{3,})[^`]*|(~{3,}).*)$/;

/** A closing fence after its indentation: the run alone, with white space after it at most. */
const FENCE_CLOSING = /^(`{3,}|~{3,})[ \t]*$/;

/** The marker of a list item after its indentation, with the white space and the text after it. */
const LIST_MARKER = /^([-+*]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;

/** An ATX heading after its indentation. */
const HEADING = /^#{1,6}(?:[ \t]|$)/;

/** The column after `whitespace` from `column`, a tab to the next multiple of four. */
function columnAfter(column, whitespace) {
  let result = column;
  for (const character of whitespace) {
    result = character === '\t' ? result + 4 - (result % 4) : result + 1;
  }
  return result;
}

/**
 * Whether each of `lines` belongs to a fenced code block, its fences included. As in CommonMark, a
 * fence stands at most three columns right of the text of the list item it is in, or of the line's
 * start outside a list, and a fence further right is indented code; a non-blank line left of a list
 * item's text ends the item and the fenced code block in it, but for a lazy line, which goes on
 * with the item's paragraph. A block quote is not followed: a fence in one is not seen as one.
 */
function fencedLines(lines) {
  const fenced = [];
  // The column of the text of each open list item, the innermost last.
  const items = [];
  // The open fenced code block: its run of backticks or tildes, and the column of its container.
  let fence;
  // Whether the line before was a paragraph's text, which a lazy line goes on with.
  let paragraph = false;
  for (const line of lines) {
    const [, space, rest] = /^([ \t]*)(.*)$/.exec(line);
    const column = columnAfter(0, space);
    if (fence !== undefined) {
      if (rest === '' || column >= fence.container) {
        // A closing fence: the same character, at least as long, and nothing after it.
        const closing = FENCE_CLOSING.exec(rest);
        if (
          closing !== null &&
          column - fence.container <= 3 &&
          closing[1][0] === fence.run[0] &&
          closing[1].length >= fence.run.length
        ) {
          fence = undefined;
        }
        fenced.push(true);
        continue;
      }
      fence = undefined;
    }
    fenced.push(false);
    if (rest === '') {
      paragraph = false;
      continue;
    }
    const marker = LIST_MARKER.exec(rest);
    const opening = FENCE_OPENING.exec(rest);
    // A heading and a block quote start a block of their own, so are no lazy line.
    const lazy =
      paragraph &&
      marker === null &&
      opening === null &&
      !HEADING.test(rest) &&
      !rest.startsWith('>');
    while (!lazy && items.length > 0 && column < items.at(-1)) {
      items.pop();
    }
    const container = items.at(-1) ?? 0;
    if (lazy || column - container > 3) {
      // A lazy line, or a line that goes on with a paragraph or is indented code.
      continue;
    }
    if (marker !== null) {
      const markerEnd = column + marker[1].length;
      const textColumn = columnAfter(markerEnd, marker[2] ?? '');
      const text = marker[3] ?? '';
      // An item whose text is empty or starts five columns or more after the marker has its text
      // one column after the marker; text that far after it is indented code.
      if (text === '' || textColumn - markerEnd > 4) {
        items.push(markerEnd + 1);
        paragraph = false;
        continue;
      }
      items.push(textColumn);
      const inner = FENCE_OPENING.exec(text);
      if (inner !== null) {
        fence = { run: inner[1] ?? inner[2], container: textColumn };
        fenced[fenced.length - 1] = true;
      }
      paragraph = inner === null;
      continue;
    }
    if (opening !== null) {
      fence = { run: opening[1] ?? opening[2], container };
      fenced[fenced.length - 1] = true;
      paragraph = false;
      continue;
    }
    paragraph = !HEADING.test(rest);
  }
  return fenced;
}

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
  const lines = text.split(/\r?\n/);
  const fenced = fencedLines(lines);
  lines.forEach((line, index) => {
    if (fenced[index]) {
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
