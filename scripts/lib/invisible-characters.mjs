// Raw invisible characters and non-characters (#330, #332). The lint rule
// `webarchi/no-invisible-characters` (scripts/lib/lint-rules.mjs) refuses them in the files that
// ESLint reads; `scripts/check-docs.mjs` (`pnpm docs:check`) refuses them in every text file that
// Git tracks or would add, documents, styles, HTML, compose files, and shell scripts among them,
// with Node's built-ins only, so that a pull request of documents alone is checked as well. A file
// may hold as many as the lint rule's list allows it. A disable comment does not count here, so the
// rule has none (scripts/lib/lint-listing.test.mjs refuses one): a character that has to stay is
// written as an escape or an entity.

/**
 * Characters that show nothing, or not what they are, in an editor and a diff: the format
 * characters (a byte order mark, zero-width spaces and joiners, the controls of the text's
 * direction, a soft hyphen), the code points that Unicode keeps out of text for good, the line and
 * paragraph separators, and every space but the plain one. Written as an escape (`\uFEFF`), a
 * source says what it holds; raw, a formatter or a copy can change it without a visible diff.
 */
export const INVISIBLE = /[\p{Cf}\p{Noncharacter_Code_Point}\u2028\u2029]|[[\p{Zs}]--[ ]]/gv;

/** The list of the lint rule's violations, which also allows them here. */
export const SUPPRESSIONS = 'eslint-suppressions.json';

/** The rule whose listed violations are allowed. */
export const RULE = 'webarchi/no-invisible-characters';

/**
 * The raw invisible characters of the texts, each with its file, line, column, and code point, in
 * the files that hold more of them than the lint rule's list allows (a byte order mark counts as
 * one, as ESLint counts it).
 * @param {Map<string, string>} texts the text of each file, by its path
 * @param {Readonly<Record<string, Readonly<Record<string, { count: number }>>>>} suppressions
 *   ESLint's list of suppressed violations
 * @returns {{ file: string, line: number, column: number, code: string }[]}
 */
export function invisibleCharacters(texts, suppressions) {
  /** @type {{ file: string, line: number, column: number, code: string }[]} */
  const found = [];
  for (const [file, text] of texts) {
    const matches = [...text.matchAll(INVISIBLE)];
    if (matches.length <= (suppressions[file]?.[RULE]?.count ?? 0)) {
      continue;
    }
    for (const match of matches) {
      const before = text.slice(0, match.index);
      const lineStart = before.lastIndexOf('\n') + 1;
      found.push({
        file,
        line: before.split('\n').length,
        column: match.index - lineStart + 1,
        code: (match[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0'),
      });
    }
  }
  return found;
}
