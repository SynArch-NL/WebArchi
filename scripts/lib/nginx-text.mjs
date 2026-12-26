// Reads the directives of an nginx configuration file as text, for the unit tests that hold what
// it says where. It knows the form of the file (words, quotes, comments, blocks) and none of its
// meaning: `nginx -t` at the start of the web says whether the configuration is a valid one.

/**
 * One directive: its name, its arguments without their quotes, and the blocks that it stands in,
 * the outermost first.
 * @typedef {{ readonly name: string, readonly args: readonly string[], readonly within: readonly NginxDirective[] }} NginxDirective
 */

/** A comment, a quoted word, a word without quotes, or the end of a directive or a block. */
const TOKEN = /#[^\n]*|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([;{}])|([^\s;{}"']+)/g;

/**
 * Every directive of the file in its order, a block's own before what it holds.
 * @param {string} text
 * @returns {readonly NginxDirective[]}
 */
export function nginxDirectives(text) {
  /** @type {NginxDirective[]} */
  const found = [];
  /** @type {NginxDirective[]} */
  let within = [];
  /** @type {string[]} */
  let words = [];
  for (const [token, double, single, mark, word] of text.matchAll(TOKEN)) {
    if (token.startsWith('#')) {
      continue;
    }
    if (mark === undefined) {
      words.push(double ?? single ?? word ?? '');
      continue;
    }
    if (mark === '}') {
      within = within.slice(0, -1);
    } else {
      const [name = '', ...args] = words;
      const directive = { name, args, within };
      found.push(directive);
      if (mark === '{') {
        within = [...within, directive];
      }
    }
    words = [];
  }
  return found;
}
