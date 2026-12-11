// markdown-it's block rule of tables (`src/rules_block/table.ts` of markdown-it 15.0.3, MIT,
// THIRD_PARTY_NOTICES.md), ported with one change: the rows of one text's tables get at most
// `MARKDOWN_EMPTY_END_CELLS` empty cells at their ends, the bound of the web's preview of
// documentation (`apps/web/src/markdown.ts`, ADR-0022 choice 10, issues #354 and #475).
//
// markdown-it fills each row of a table up to the columns of its head, so a row of two characters
// under a head of hundreds of columns makes hundreds of cells, up to 65,536 per table and without a
// bound per text. The web removes the cells beyond its bound after the block rules, from a text
// that its preview cuts to 10,000 characters. The app-api renders the whole text for a label's
// `${documentation}`, where creating those cells took 0.1 s per kilobyte of such tables and 200 kB
// ran the app-api out of memory, so here the cells beyond the bound are never made. The rule
// otherwise makes the tokens that markdown-it's own makes (`test/markdown-table.test.ts`, which also
// fails when the installed markdown-it's rule is no longer the one ported here).

import { MARKDOWN_EMPTY_END_CELLS } from '@webarchi/core';
import type { MarkdownIt, StateBlock } from 'markdown-it';

/** markdown-it's bound on the cells that it adds to the rows of one table. */
const MAX_AUTOCOMPLETED_CELLS = 0x10000;

/**
 * The empty end cells that a text has left, by the block state of its parse: markdown-it makes one
 * per text and parses the blocks inside a quote or a list item with it too, and it is an object
 * also when the caller gives the parse no environment.
 */
const leftOf = new WeakMap<StateBlock, { cells: number }>();

const isSpace = (code: number) => code === 0x09 || code === 0x20;

function getLine(state: StateBlock, line: number): string {
  const pos = (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0);
  return state.src.slice(pos, state.eMarks[line]);
}

/** The cells of a row, split at each `|` that no backslash escapes. */
function escapedSplit(text: string): string[] {
  const result: string[] = [];
  let isEscaped = false;
  let lastPos = 0;
  let current = '';
  for (let pos = 0; pos < text.length; pos += 1) {
    const ch = text.charCodeAt(pos);
    if (ch === 0x7c) {
      if (isEscaped) {
        // The backslash goes, the bar stays.
        current += text.substring(lastPos, pos - 1);
        lastPos = pos;
      } else {
        result.push(current + text.substring(lastPos, pos));
        current = '';
        lastPos = pos + 1;
      }
    }
    isEscaped = ch === 0x5c;
  }
  result.push(current + text.substring(lastPos));
  return result;
}

/** The cells of a row without the empty ones outside its first and last bar. */
function cellsOf(text: string): string[] {
  const columns = escapedSplit(text);
  if (columns.length > 0 && columns[0] === '') {
    columns.shift();
  }
  if (columns.length > 0 && columns.at(-1) === '') {
    columns.pop();
  }
  return columns;
}

/** The alignments of the delimiter row under the head, or none when it is no delimiter row. */
function alignsOf(state: StateBlock, line: number): string[] | undefined {
  if ((state.sCount[line] ?? 0) < state.blkIndent) return undefined;
  if ((state.sCount[line] ?? 0) - state.blkIndent >= 4) return undefined;
  let pos = (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0);
  const end = state.eMarks[line] ?? 0;
  if (pos >= end) return undefined;
  const firstCh = state.src.charCodeAt(pos++);
  if (firstCh !== 0x7c && firstCh !== 0x2d && firstCh !== 0x3a) return undefined;
  if (pos >= end) return undefined;
  const secondCh = state.src.charCodeAt(pos++);
  if (secondCh !== 0x7c && secondCh !== 0x2d && secondCh !== 0x3a && !isSpace(secondCh)) {
    return undefined;
  }
  // A "-" followed by a space is a list item, not a delimiter row.
  if (firstCh === 0x2d && isSpace(secondCh)) return undefined;
  for (; pos < end; pos += 1) {
    const ch = state.src.charCodeAt(pos);
    if (ch !== 0x7c && ch !== 0x2d && ch !== 0x3a && !isSpace(ch)) return undefined;
  }
  const columns = getLine(state, line).split('|');
  const aligns: string[] = [];
  for (const [index, column] of columns.entries()) {
    const delimiter = column.trim();
    if (delimiter === '') {
      // An empty column only before the first bar or after the last one.
      if (index === 0 || index === columns.length - 1) continue;
      return undefined;
    }
    if (!/^:?-+:?$/.test(delimiter)) return undefined;
    if (delimiter.endsWith(':')) {
      aligns.push(delimiter.startsWith(':') ? 'center' : 'right');
    } else {
      aligns.push(delimiter.startsWith(':') ? 'left' : '');
    }
  }
  return aligns;
}

/** One cell: its opening with its alignment, its inline text, and its closing. */
function pushCell(state: StateBlock, tag: 'th' | 'td', align: string | undefined, text: string) {
  const open = state.push(`${tag}_open`, tag, 1);
  if (align !== undefined && align !== '') {
    open.attrs = [['style', `text-align:${align}`]];
  }
  const inline = state.push('inline', '', 0);
  inline.content = text;
  inline.children = [];
  state.push(`${tag}_close`, tag, -1);
}

/**
 * The cells of a body row that it keeps: every cell up to the head's columns, but the empty cells
 * at its end beyond what the text has left of the bound, and always its first.
 */
function keptCells(columns: readonly string[], columnCount: number, left: { cells: number }) {
  let empty = columnCount - Math.min(columns.length, columnCount);
  for (let i = Math.min(columns.length, columnCount) - 1; i >= 0; i -= 1) {
    if (columns[i]?.trim() !== '') break;
    empty += 1;
  }
  if (empty === columnCount) {
    empty -= 1;
  }
  const dropped = Math.max(0, empty - left.cells);
  left.cells -= empty - dropped;
  return columnCount - dropped;
}

/** Whether the line ends the table: a block that may interrupt it, a blank line, or code. */
function endsTable(state: StateBlock, line: number, endLine: number, terminators: Rule[]) {
  if ((state.sCount[line] ?? 0) < state.blkIndent) return true;
  if (terminators.some((terminator) => terminator(state, line, endLine, true))) return true;
  return getLine(state, line).trim() === '' || (state.sCount[line] ?? 0) - state.blkIndent >= 4;
}

type Rule = (state: StateBlock, startLine: number, endLine: number, silent: boolean) => boolean;

/** markdown-it's rule of tables, with the bound on the empty cells at the ends of rows. */
const table: Rule = (state, startLine, endLine, silent) => {
  if (startLine + 2 > endLine) return false;
  const aligns = alignsOf(state, startLine + 1);
  if (aligns === undefined) return false;
  const headText = getLine(state, startLine).trim();
  if (!headText.includes('|')) return false;
  if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return false;
  const head = cellsOf(headText);
  const columnCount = head.length;
  if (columnCount === 0 || columnCount !== aligns.length) return false;
  if (silent) return true;

  const left = leftOf.get(state) ?? { cells: MARKDOWN_EMPTY_END_CELLS };
  leftOf.set(state, left);
  const oldParentType = state.parentType;
  state.parentType = 'table';
  const terminators = state.md.block.ruler.getRules('blockquote');

  const tableOpen = state.push('table_open', 'table', 1);
  const tableLines: [number, number] = [startLine, 0];
  tableOpen.map = tableLines;
  state.push('thead_open', 'thead', 1).map = [startLine, startLine + 1];
  state.push('tr_open', 'tr', 1).map = [startLine, startLine + 1];
  head.forEach((cell, i) => {
    pushCell(state, 'th', aligns[i], cell.trim());
  });
  state.push('tr_close', 'tr', -1);
  state.push('thead_close', 'thead', -1);

  let bodyLines: [number, number] | undefined;
  let autocompletedCells = 0;
  let nextLine = startLine + 2;
  for (; nextLine < endLine; nextLine += 1) {
    if (endsTable(state, nextLine, endLine, terminators)) break;
    const columns = cellsOf(getLine(state, nextLine).trim());
    autocompletedCells += columnCount - columns.length;
    if (autocompletedCells > MAX_AUTOCOMPLETED_CELLS) break;
    if (nextLine === startLine + 2) {
      bodyLines = [startLine + 2, 0];
      state.push('tbody_open', 'tbody', 1).map = bodyLines;
    }
    state.push('tr_open', 'tr', 1).map = [nextLine, nextLine + 1];
    const kept = keptCells(columns, columnCount, left);
    for (let i = 0; i < kept; i += 1) {
      pushCell(state, 'td', aligns[i], columns[i]?.trim() ?? '');
    }
    state.push('tr_close', 'tr', -1);
  }
  if (bodyLines !== undefined) {
    state.push('tbody_close', 'tbody', -1);
    bodyLines[1] = nextLine;
  }
  state.push('table_close', 'table', -1);
  tableLines[1] = nextLine;
  state.parentType = oldParentType;
  state.line = nextLine;
  return true;
};

/**
 * The parser's rule of tables replaced by the one above, which bounds the empty end cells. A table
 * interrupts a paragraph and ends a reference, as markdown-it's own (`at` forgets that otherwise).
 */
export function boundTables(markdown: MarkdownIt): void {
  markdown.block.ruler.at('table', table, { alt: ['paragraph', 'reference'] });
}
