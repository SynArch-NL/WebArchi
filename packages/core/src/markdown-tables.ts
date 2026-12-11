/**
 * The most empty cells that end the rows of the Markdown tables of one documentation text (ADR-0022
 * choice 10, issues #354 and #475): one definition for the web's preview (`apps/web/src/markdown.ts`)
 * and the app-api's text of documentation for a label (`apps/app-api/src/models/markdown-table.ts`),
 * so that a label shows the rows that the preview shows.
 *
 * markdown-it fills each row of a table up to the columns of its head, so a row of two characters
 * under a head of hundreds of columns makes hundreds of cells: up to 65,536 per table, which
 * markdown-it bounds per table and not per text. Beyond this bound a row ends with its last cell
 * that holds text, so nothing of the text is lost and no cell moves to another column; the cells
 * left out are empty, and only their borders are missing. A row whose cells are all empty keeps its
 * first cell, so the row still shows; that is one cell more per such row, which the length of the
 * text bounds.
 */
export const MARKDOWN_EMPTY_END_CELLS = 10_000;
