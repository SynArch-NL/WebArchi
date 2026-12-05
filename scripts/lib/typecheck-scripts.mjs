// The type check of the scripts and the suites (#320): the `.mjs` files under scripts/ and
// tests/integration/, checked with their JSDoc types by tsconfig.scripts.json. The checker is on for
// all of them; the files that do not pass yet are listed in scripts/typecheck-pending.json, and that
// list only shrinks: a listed file that passes fails the check until it is taken off, and
// scripts/lib/typecheck-scripts.test.mjs holds the number of listed files.

/** The configuration of the check, relative to the repository root. */
export const SCRIPTS_TSCONFIG = 'tsconfig.scripts.json';
/** The files that do not pass yet, relative to the repository root. */
export const PENDING_LIST = 'scripts/typecheck-pending.json';
/** The folders whose `.mjs` files the check is about. */
export const CHECKED_FOLDERS = Object.freeze(['scripts/', 'tests/integration/']);

/**
 * Whether the check is about this file: a `.mjs` file of {@link CHECKED_FOLDERS}.
 * @param {string} file relative to the repository root, with forward slashes
 */
export function isChecked(file) {
  return file.endsWith('.mjs') && CHECKED_FOLDERS.some((folder) => file.startsWith(folder));
}

/**
 * The judgement of one run of the type checker.
 * @param {{ files: string[], errors: { file: string, line: number, message: string }[],
 *   pending: string[] }} run `files`: every file of the check; `errors`: what the checker
 *   reported, also in files that the checked ones import; `pending`: the list
 * @returns {{ ok: boolean, problems: string[], summary: string }}
 */
export function judgeTypecheck({ files, errors, pending }) {
  const listed = new Set(pending);
  const checked = files.filter(isChecked);
  /** @type {Map<string, { line: number, message: string }[]>} */
  const byFile = new Map();
  for (const { file, line, message } of errors) {
    // A file outside the two folders is checked by its own package, with its own configuration.
    if (isChecked(file)) {
      byFile.set(file, [...(byFile.get(file) ?? []), { line, message }]);
    }
  }
  /** @type {string[]} */
  const problems = [];
  for (const [file, found] of byFile) {
    if (!listed.has(file)) {
      problems.push(...found.map(({ line, message }) => `${file}:${line}: ${message}`));
    }
  }
  for (const file of pending) {
    if (!checked.includes(file)) {
      problems.push(`${PENDING_LIST} lists ${file}, which is no file of the check: take it off`);
    } else if (!byFile.has(file)) {
      problems.push(`${file} passes the type check now: take it off ${PENDING_LIST}`);
    }
  }
  const waiting = checked.filter((file) => listed.has(file)).length;
  const pendingErrors = [...byFile]
    .filter(([file]) => listed.has(file))
    .reduce((sum, [, found]) => sum + found.length, 0);
  return {
    ok: problems.length === 0,
    problems,
    summary:
      `${checked.length - waiting} of ${checked.length} scripts and suites are type-checked; ` +
      `${waiting} wait in ${PENDING_LIST}, with ${pendingErrors} errors`,
  };
}
