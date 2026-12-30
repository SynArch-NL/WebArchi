// The parts in which `pnpm lint` reads the workspace (#671): ESLint keeps the types of every project
// that it has read until its process ends, so one process for the whole workspace holds them all.

/**
 * The folders that a process of ESLint each lints, without what a folder before it holds: a file
 * belongs to the first that holds it, and the last holds the whole repository, so no file is left
 * out and none is linted twice.
 */
export const LINT_FOLDERS = ['apps/web', 'apps', 'packages', '.'];

/** The arguments of ESLint for each part, in the order in which they run. */
export function lintParts() {
  return LINT_FOLDERS.map((folder, index) => [
    folder,
    ...LINT_FOLDERS.slice(0, index).flatMap((earlier) => ['--ignore-pattern', `${earlier}/`]),
  ]);
}
