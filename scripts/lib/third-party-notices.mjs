// The paths of THIRD_PARTY_NOTICES.md that name Archi's files from the folder of an Archi plugin
// (`src/com/archimatetool/…`, `model/archimate.ecore`; #292, #332): each has to be a file of one
// of Archi's plugins in the Archi reference source, so that a notice does not credit a file that
// Archi does not have. The paths that start with a folder of this repository, `archi-master/`
// included, are checked with the other documents' paths (scripts/lib/doc-paths.mjs).
// `scripts/check-docs.mjs` (`pnpm docs:check`) runs it with Node's built-ins only.

/** The notices. */
export const NOTICES = 'THIRD_PARTY_NOTICES.md';

/** The Archi reference source. */
export const ARCHI = 'archi-master';

/**
 * Whether a folder of the Archi reference source is one of Archi's plugins.
 * @param {string} name
 */
export const isArchiPlugin = (name) => /^(?:com\.archimatetool|org\.opengroup)/u.test(name);

/**
 * The spans in backticks of the notices that name a file from the folder of an Archi plugin, each
 * with its line; a path with an ellipsis, a wildcard, or a choice in braces, and a folder, are
 * left out.
 * @param {string} text
 * @returns {{ line: number, path: string }[]}
 */
export function pluginPaths(text) {
  return text.split('\n').flatMap((content, index) =>
    [...content.matchAll(/`([^`\s]+)`/gu)]
      .map(([, span = '']) => span)
      .filter(
        (span) => /^(?:src|model)\//u.test(span) && !/[…*{]/u.test(span) && !span.endsWith('/'),
      )
      .map((path) => ({ line: index + 1, path })),
  );
}

/**
 * The paths of the notices that are no file of any of the plugins.
 * @param {string} text the notices
 * @param {readonly string[]} plugins the folders of Archi's plugins, from the repository's root
 * @param {(path: string) => boolean} isFile
 * @returns {{ line: number, path: string }[]}
 */
export function missingPluginPaths(text, plugins, isFile) {
  return pluginPaths(text).filter(
    ({ path }) => !plugins.some((plugin) => isFile(`${plugin}/${path}`)),
  );
}
