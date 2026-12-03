// The layout lists of README.md ("Repository layout") and of the development agreements (§5, the
// block after "Layout:") name every folder under apps/ and packages/, and no folder that is gone
// (issue #292). `scripts/check-docs.mjs` (`pnpm docs:check`) runs it over the tree, with node
// built-ins only.

/** The documents with a layout list, and the line that the list's fenced block follows. */
export const LAYOUT_LISTS = [
  { document: 'README.md', marker: /^## Repository layout/ },
  { document: 'docs/development-agreements.md', marker: /^Layout:/ },
];

/** The top-level folders whose folders a layout list names, one level down. */
export const LISTED_FOLDERS = ['apps', 'packages'];

/** The lines of the first fenced block after the line that `marker` matches, or undefined. */
export function layoutBlock(markdown, marker) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => marker.test(line));
  if (start < 0) {
    return undefined;
  }
  const open = lines.findIndex((line, index) => index > start && line.startsWith('```'));
  const close =
    open < 0 ? -1 : lines.findIndex((line, index) => index > open && line.startsWith('```'));
  return close < 0 ? undefined : lines.slice(open + 1, close);
}

/**
 * The folders that a layout block lists under the top-level folder `top`: the lines indented below
 * its own line `top/`, each starting with a name and a slash. Undefined when the block has no line
 * `top/`.
 */
export function listedUnder(block, top) {
  const start = block.findIndex((line) => line.startsWith(`${top}/`));
  if (start < 0) {
    return undefined;
  }
  const names = [];
  for (const line of block.slice(start + 1)) {
    if (!line.startsWith(' ')) {
      break;
    }
    const entry = /^\s+([^\s/]+)\//.exec(line);
    if (entry !== null) {
      names.push(entry[1]);
    }
  }
  return names;
}

/**
 * The folders directly under each of `LISTED_FOLDERS`, from the paths of the repository's files
 * (relative, with `/`): a folder counts when it holds a file.
 */
export function foldersOf(files) {
  const folders = new Map(LISTED_FOLDERS.map((top) => [top, new Set()]));
  for (const file of files) {
    const parts = file.split('/');
    if (parts.length > 2) {
      folders.get(parts[0])?.add(parts[1]);
    }
  }
  return folders;
}

/**
 * What the layout lists of `documents` (a map of a document's path to its text) get wrong against
 * `folders` ({@link foldersOf}): one problem per list and top-level folder, with the folders it
 * misses and those it names that do not exist, or the reason it could not be read.
 */
export function layoutProblems(documents, folders) {
  const problems = [];
  for (const { document, marker } of LAYOUT_LISTS) {
    const text = documents.get(document);
    const block = text === undefined ? undefined : layoutBlock(text, marker);
    if (block === undefined) {
      problems.push({ document, problem: `no layout block after a line that matches ${marker}` });
      continue;
    }
    for (const top of LISTED_FOLDERS) {
      const listed = listedUnder(block, top);
      if (listed === undefined) {
        problems.push({ document, problem: `the layout block names no ${top}/` });
        continue;
      }
      const actual = folders.get(top) ?? new Set();
      const missing = [...actual].filter((name) => !listed.includes(name)).sort();
      const gone = listed.filter((name) => !actual.has(name)).sort();
      const parts = [
        ...(missing.length > 0 ? [`not listed: ${missing.join(', ')}`] : []),
        ...(gone.length > 0 ? [`listed but gone: ${gone.join(', ')}`] : []),
      ];
      if (parts.length > 0) {
        problems.push({ document, problem: `the layout list under ${top}/, ${parts.join('; ')}` });
      }
    }
  }
  return problems;
}
