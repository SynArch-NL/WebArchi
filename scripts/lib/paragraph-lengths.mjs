// The length of the paragraphs and table cells of the reference documents (#310, #332): a
// paragraph that a reader has to replay to find the current rule is split or shortened.
// `scripts/check-docs.mjs` (`pnpm docs:check`) runs it over the tree, with Node's built-ins only.

/** The most characters of a paragraph, a list item, or a table cell. */
export const MAX_PARAGRAPH_LENGTH = 1000;

/**
 * The list of the reference documents, each with the number of its paragraphs and cells over the
 * length that it had when this check came (`{ "AGENTS.md": 1, … }`). The numbers only go down:
 * #310 shortens them, a document that gets shorter paragraphs lowers its number in the same
 * change, and a new paragraph keeps to the length (scripts/lib/paragraph-lengths.test.mjs).
 */
export const OVER_LONG_LIST = 'scripts/paragraph-lengths.json';

/**
 * The paragraphs of a Markdown text, each with its first line and its length in characters: a run
 * of lines between blank lines, a list item, a heading, and a cell of a table each count as one;
 * fenced code blocks and a table's separator row are left out.
 * @param {string} markdown
 * @returns {{ line: number, length: number }[]}
 */
export function paragraphsOf(markdown) {
  /** @type {{ line: number, length: number }[]} */
  const paragraphs = [];
  /** @type {{ line: number, length: number } | undefined} */
  let current;
  let fenced = false;
  const close = () => {
    if (current !== undefined) {
      paragraphs.push(current);
      current = undefined;
    }
  };
  markdown.split(/\r?\n/u).forEach((text, index) => {
    const line = index + 1;
    if (/^\s*(```|~~~)/u.test(text)) {
      close();
      fenced = !fenced;
      return;
    }
    if (fenced) {
      return;
    }
    const trimmed = text.trim();
    if (trimmed === '') {
      close();
    } else if (trimmed.startsWith('|')) {
      close();
      if (!/^\|[\s|:-]+\|$/u.test(trimmed)) {
        for (const cell of trimmed
          .slice(1, trimmed.endsWith('|') ? -1 : undefined)
          .split(/(?<!\\)\|/u)) {
          paragraphs.push({ line, length: cell.trim().length });
        }
      }
    } else if (/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/u.test(trimmed)) {
      close();
      current = { line, length: trimmed.length };
    } else if (current === undefined) {
      current = { line, length: trimmed.length };
    } else {
      // A line that goes on with the paragraph, as a wrapped line or the next line of an item.
      current.length += 1 + trimmed.length;
    }
  });
  close();
  return paragraphs;
}

/**
 * The paragraphs over the length in each listed document, and the documents whose number differs
 * from the listed one.
 * @param {Readonly<Record<string, number>>} listed the list of {@link OVER_LONG_LIST}
 * @param {ReadonlyMap<string, string>} documents the listed documents' texts, by path
 * @returns {{ overLong: { document: string, line: number, length: number }[],
 *   problems: string[] }}
 */
export function paragraphProblems(listed, documents) {
  /** @type {{ document: string, line: number, length: number }[]} */
  const overLong = [];
  /** @type {string[]} */
  const problems = [];
  for (const [document, count] of Object.entries(listed)) {
    const text = documents.get(document);
    if (text === undefined) {
      problems.push(`${document}: the document is gone; take it off ${OVER_LONG_LIST}`);
      continue;
    }
    const found = paragraphsOf(text)
      .filter(({ length }) => length > MAX_PARAGRAPH_LENGTH)
      .map(({ line, length }) => ({ document, line, length }));
    overLong.push(...found);
    if (found.length > count) {
      problems.push(
        `${document}: ${found.length} paragraphs or cells over ${MAX_PARAGRAPH_LENGTH} characters, ` +
          `${count} listed: shorten the new ones (#310)`,
      );
    } else if (found.length < count) {
      problems.push(
        `${document}: ${found.length} paragraphs or cells over ${MAX_PARAGRAPH_LENGTH} characters, ` +
          `${count} listed: lower its number in ${OVER_LONG_LIST}`,
      );
    }
  }
  return { overLong, problems };
}
