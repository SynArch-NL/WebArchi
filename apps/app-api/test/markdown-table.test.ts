// The app-api's rule of Markdown tables (issue #475) against markdown-it's own: the same tokens,
// but for the empty cells at the ends of rows beyond the bound per text, which it leaves out as the
// web's preview of documentation does (`apps/web/src/markdown.ts`, ADR-0022 choice 10).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { MARKDOWN_EMPTY_END_CELLS } from '@webarchi/core';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';
import { describe, expect, it } from 'vitest';

import { boundTables } from '../src/models/markdown-table.ts';
import { markdownText } from '../src/models/markdown-text.ts';

type Token = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number];

const parser = () => new MarkdownIt({ html: true, linkify: true }).use(insert);

const bounded = parser();
boundTables(bounded);

/**
 * markdown-it's own tables with the web's bound after the block rules, as `apps/web/src/markdown.ts`
 * has it: the oracle of what the web shows of a text whole.
 */
const oracle = parser();
oracle.core.ruler.after('block', 'bounded_empty_cells', (state) => {
  let left = MARKDOWN_EMPTY_END_CELLS;
  const kept: Token[] = [];
  const isEmptyCell = (at: number) =>
    at >= 0 &&
    kept[at]?.type === 'td_open' &&
    kept[at + 1]?.type === 'inline' &&
    kept[at + 1]?.content === '' &&
    kept[at + 2]?.type === 'td_close';
  for (const token of state.tokens) {
    if (token.type === 'tr_close') {
      let empty = 0;
      while (isEmptyCell(kept.length - 3 * (empty + 1))) {
        empty += 1;
      }
      if (empty > 0 && kept[kept.length - 3 * empty - 1]?.type === 'tr_open') {
        empty -= 1;
      }
      const dropped = Math.max(0, empty - left);
      left -= empty - dropped;
      kept.length -= 3 * dropped;
    }
    kept.push(token);
  }
  state.tokens = kept;
});

const tokens = (markdown: ReturnType<typeof parser>, source: string) =>
  JSON.stringify(markdown.parse(source, {}));

/** Where two parses first differ, with a little around it: a failure shows that, not megabytes. */
function difference(first: string, second: string): string | undefined {
  if (first === second) return undefined;
  let at = 0;
  while (first[at] === second[at]) at += 1;
  return `at ${String(at)}: ${first.slice(at - 80, at + 80)} / ${second.slice(at - 80, at + 80)}`;
}

const head = (columns: number) => `|${'h|'.repeat(columns)}\n|${'-|'.repeat(columns)}\n`;

/** Tables of every shape that markdown-it's rule tells apart, each within the bound of empty cells. */
const TABLES = [
  '| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |',
  'a | b\n--|--\n1 | 2',
  '|a|b|c|\n|:-|:-:|-:|\n|x\n|x|y|z|w|\n||\n| | |\n',
  '|a\\|b|c|\n|-|-|\n|x\\|y|\\\\|z|\n|`p|q`|r|\n',
  'text\n|a|b|\n|-|-|\n|1|2|\nafter',
  '[r]: /u\n|a|b|\n|-|-|\n',
  '|a|b|\n|-|-|\n|1|2|\n> quote\n',
  '|a|b|\n|-|-|\n|1|2|\n    code\n',
  '- |a|b|\n  |-|-|\n  |1|\n- item',
  '> |a|b|\n> |-|-|\n> |1|\n> |2|3|\n',
  '|a|b|\n|-|-|\n|1|2|\n\n|c|\n|-|\n|3|\n',
  '|a|b|\n|-|\n|1|2|',
  '|a|b|\n- |-|\n',
  '|a|\n|-|-|\n',
  '|a|b|\n|-|x|\n',
  '    |a|b|\n    |-|-|\n',
  '|a|b|\n|-|-|\n  |1|2|\n',
  'a\n|-|\n',
  '|a|b|\n|-|-|\n|1|2|\n# heading\n',
  // A head indented as code, a delimiter row outdented below a list item's head or indented as
  // code, and a body row outdented out of a list item: none of them is a line of the table.
  '    |a|b|\n|-|-|\n',
  '- |a|b|\n|-|-|\n',
  '|a|b|\n    |-|-|\n',
  '- |a|b|\n  |-|-|\n|1|2|\n',
];

/**
 * Tables that fill more than the bound of empty cells, two of them up to markdown-it's own bound
 * per table, where it ends: 256 rows of one cell under a head of 257 columns fill exactly 65,536
 * cells and keep the full row after them; 255 such rows and a row without cells fill 65,537, and
 * that row ends the table.
 */
const FILLED = [
  `${head(300)}${'|x\n'.repeat(218)}`,
  `${head(300)}${'|x\n'.repeat(220)}|after the cut|\n`,
  `${head(257)}${'|x\n'.repeat(256)}|${'y|'.repeat(257)}\nafter\n`,
  `${head(257)}${'|x\n'.repeat(255)}|\n|${'y|'.repeat(257)}\n`,
];

/** The cases of Archi's text conversion, whose expected text the other test file holds. */
const CASES = readFileSync(
  new URL('fixtures/markdown-text/cases.md', import.meta.url),
  'utf8',
).split('\n=====\n');

describe("the app-api's rule of Markdown tables", () => {
  it.each([...TABLES, ...FILLED].map((source, index) => [index, source]))(
    'makes the tokens of markdown-it, with the bound of the web, for table %i',
    (_index, source) => {
      expect(difference(tokens(bounded, source), tokens(oracle, source))).toBeUndefined();
    },
  );

  it("makes the tokens of markdown-it for the cases of Archi's conversion", () => {
    for (const source of CASES) {
      expect(difference(tokens(bounded, source), tokens(parser(), source))).toBeUndefined();
    }
    // Within the bound, the web's tokens are markdown-it's own.
    for (const source of TABLES) {
      expect(difference(tokens(oracle, source), tokens(parser(), source))).toBeUndefined();
    }
  });

  it('leaves out the empty cells at the ends of rows beyond 10,000 per text, as the web does', () => {
    // 39 rows of the first table are filled up (39 × 255 empty cells), and the 40th up to the
    // bound; every other row ends with its text, and a cell that is empty in the text stays.
    const short = '|x\n'.repeat(100);
    const source = `${head(256)}${short}\n${head(256)}${short}|x||z\n`;
    expect(difference(tokens(bounded, source), tokens(oracle, source))).toBeUndefined();
    const cells = bounded
      .parse(source, {})
      .reduce<number[]>((rows, token) => {
        if (token.type === 'tr_open') rows.push(0);
        if (token.type === 'td_open') rows[rows.length - 1] = (rows.at(-1) ?? 0) + 1;
        return rows;
      }, [])
      .filter((count) => count > 0);
    expect(cells).toHaveLength(201);
    expect(cells.slice(0, 39)).toEqual(Array.from({ length: 39 }, () => 256));
    expect(cells[39]).toBe(1 + MARKDOWN_EMPTY_END_CELLS - 39 * 255);
    expect(cells.slice(40)).toEqual([...Array.from({ length: 160 }, () => 1), 3]);
  });

  it('keeps the first cell of a row whose cells are all empty, and counts per text', () => {
    const spent = `${head(256)}${'|x\n'.repeat(40)}\n`;
    const source = `${spent}|a|b|\n|-|-|\n|x|y|\n||\n| | |\n|z|w|\n\n> ${spent.replaceAll('\n', '\n> ')}`;
    expect(difference(tokens(bounded, source), tokens(oracle, source))).toBeUndefined();
    // A second text has the whole bound again.
    expect(difference(tokens(bounded, spent), tokens(oracle, spent))).toBeUndefined();
  });

  it('counts the bound per text also when a parse has no environment', () => {
    const source = `${head(256)}${'|x\n'.repeat(50)}`;
    // markdown-it's own `parse` leaves the environment undefined when a caller gives none, which
    // its types do not allow but JavaScript does.
    const alone: unknown = Reflect.apply(bounded.parse.bind(bounded), undefined, [source]);
    expect(difference(JSON.stringify(alone), tokens(oracle, source))).toBeUndefined();
  });

  it('writes the text of the cells it keeps', () => {
    // The first 39 rows of one cell are filled up to the head's 256 columns; the rest end with x.
    const text = markdownText(`${head(256)}${'|x\n'.repeat(100)}`);
    const rows = text.split('\n').slice(1);
    expect(rows.slice(0, 39)).toEqual(Array.from({ length: 39 }, () => `x${'| '.repeat(255)}`));
    expect(rows.slice(40)).toEqual(Array.from({ length: 60 }, () => 'x'));
  });

  it('was ported from the rule of tables of the markdown-it that is installed', () => {
    // The port follows `src/rules_block/table.ts` of markdown-it 15.0.3. An update of markdown-it
    // that changes that rule, in its tokens or only in its cost, fails here: compare the new rule
    // with the port, bring the port up to date, and then pin the new rule's hash here.
    const bundle = createRequire(import.meta.url).resolve('markdown-it');
    const map = JSON.parse(readFileSync(`${bundle}.map`, 'utf8')) as {
      sources: string[];
      sourcesContent: string[];
    };
    const rule = map.sourcesContent[map.sources.indexOf('../src/rules_block/table.ts')];
    expect(rule).toBeDefined();
    expect(
      createHash('sha256')
        .update(rule ?? '')
        .digest('hex'),
    ).toBe('14abf7febcfbe8a6e1d6659725f6f6eb65510cea11e2ed1c284c11900afd822e');
  });
});
