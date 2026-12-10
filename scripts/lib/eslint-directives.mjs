// The comments of a source that switch a lint rule off or configure one, read as ESLint reads them,
// for the tests that look for such a comment (scripts/lib/lint-listing.test.mjs and
// scripts/lib/architecture-rules.test.mjs). ESLint's own source code object names the comments
// that are directives, and each is parsed by the parser that ESLint takes for them,
// `ConfigCommentParser` of `@eslint/plugin-kit`, loaded from where ESLint loads it: a rule's name in
// quotes, or written with an escape in a configuration, is the name that ESLint switches off.

import { createRequire } from 'node:module';
import { extname } from 'node:path';

import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

/**
 * The part of `ConfigCommentParser` that ESLint uses for these comments.
 * @typedef {object} CommentParser
 * @property {(text: string) => { label: string, value: string, justification: string } | undefined} parseDirective
 *   the directive's label (`eslint-disable`), what follows it, and the reason after ` -- `
 * @property {(text: string) => Record<string, boolean>} parseListConfig the rules of a disable comment
 * @property {(text: string) => { ok: true, config: Record<string, unknown> } | { ok: false, error: { message: string } }} parseJSONLikeConfig
 *   the rules of a configuration comment
 */

// ESLint depends on `@eslint/plugin-kit` itself; this repository does not, so the parser is the
// very copy that the installed ESLint uses, and cannot drift from it.
const fromEslint = createRequire(createRequire(import.meta.url).resolve('eslint'));
const { ConfigCommentParser } = /** @type {{ ConfigCommentParser: new () => CommentParser }} */ (
  fromEslint('@eslint/plugin-kit')
);
const parser = new ConfigCommentParser();

/**
 * A comment that switches rules off or configures them: `disable` from there on (to an
 * `eslint-enable` or the end of the file), `disable-line` and `disable-next-line` for a line, and
 * `configure` for the whole file.
 * @typedef {object} Directive
 * @property {number} line the comment's first line
 * @property {'disable' | 'disable-line' | 'disable-next-line' | 'configure'} kind
 * @property {string[]} rules the rules it names, as ESLint reads them; none for a disable comment
 *   that names no rule and so means every rule
 * @property {string} reason the text after ` -- `
 */

/**
 * The directive comments of a source text that switch rules off or configure them, as ESLint reads
 * them. A text that holds `eslint` is parsed as its file's extension says, as ESLint parses it: a
 * `.ts` file may hold a generic arrow function, which TSX reads as an element. A text without it
 * holds no directive and is not parsed, so it has none, also when it would not parse.
 * @param {string} text
 * @param {string} [file] the file's path, which names its language and the file in the error for a
 *   text that holds `eslint` and does not parse
 * @returns {Directive[]}
 */
export function eslintDirectives(text, file = 'example.tsx') {
  // Every label of a directive that switches a rule off or configures one begins with `eslint`,
  // which ESLint matches as written: a text without it holds none, and is not parsed. Most source
  // files are such texts, and parsing each made a test that reads them all wait on the speed of
  // the machine (issue #460).
  if (!text.includes('eslint')) {
    return [];
  }
  /** @type {import('eslint').AST.Program['comments']} */
  let comments = [];
  const collector = {
    rules: {
      comments: {
        meta: { schema: [] },
        create: (/** @type {import('eslint').Rule.RuleContext} */ context) => ({
          Program() {
            // The comments that ESLint takes for directives: a block comment, or a line comment
            // for its line or the next, that begins with a directive's label.
            const source = /** @type {{ getInlineConfigNodes?: () => typeof comments }} */ (
              /** @type {unknown} */ (context.sourceCode)
            );
            if (source.getInlineConfigNodes === undefined) {
              throw new Error('ESLint no longer names the directive comments of a source.');
            }
            comments = source.getInlineConfigNodes();
          },
        }),
      },
    },
  };
  const messages = new Linter({ configType: 'flat' }).verify(
    text,
    [
      {
        files: [`**/*${extname(file)}`],
        plugins: { collector },
        languageOptions: { parser: tseslint.parser },
        // No comment of the text configures this run: it is read, not obeyed.
        linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
        rules: { 'collector/comments': 'error' },
      },
    ],
    `example${extname(file)}`,
  );
  const fatal = messages.find((message) => message.fatal);
  if (fatal !== undefined) {
    throw new Error(`${file}:${fatal.line}: the source was not parsed: ${fatal.message}`);
  }
  /** @type {Directive[]} */
  const found = [];
  for (const comment of comments) {
    const directive = parser.parseDirective(comment.value);
    const line = comment.loc?.start.line ?? 0;
    if (directive === undefined) {
      continue;
    }
    const { label, value, justification } = directive;
    const reason = justification.trim();
    if (label === 'eslint') {
      const parsed = parser.parseJSONLikeConfig(value);
      if (!parsed.ok) {
        // ESLint reports such a comment as an error, which fails the lint; it switches nothing.
        throw new Error(`${file}:${line}: ESLint cannot read this configuration: ${value}`);
      }
      found.push({ line, kind: 'configure', rules: Object.keys(parsed.config), reason });
    } else if (/^eslint-disable(?:-line|-next-line)?$/u.test(label)) {
      const kind = /** @type {Directive['kind']} */ (label.slice('eslint-'.length));
      found.push({ line, kind, rules: Object.keys(parser.parseListConfig(value)), reason });
    }
  }
  return found;
}
