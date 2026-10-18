// Reads CSV text as Archi's importer reads it: Apache Commons CSV with its default format and `#`
// as the comment marker (com.archimatetool.csv/…/importer/CSVImporter.java, getRecords). The
// behaviour of Commons CSV 1.14 (its Lexer and CSVParser) is rebuilt; no Commons CSV code is used:
// - records end at CRLF, LF, or CR; empty lines are skipped; a line that starts with `#` is a
//   comment;
// - a field that starts with `"` ends at the next `"` that is not doubled; white space may follow
//   it before the delimiter or the end of the line, anything else is the error "Invalid character
//   between encapsulated token and delimiter"; the end of the text inside it is the error "EOF
//   reached before encapsulated token finished";
// - any other field ends at the delimiter or the end of the line, quotes and spaces included;
// - Archi tries the comma, then the semicolon, then the tab, and takes the next delimiter only
//   after the error of a character between a quoted field and the delimiter.

import { DELIMITERS } from './constants.ts';

/** A record of the text, with its number from 1 among the records (comments not counted). */
export interface CsvRecord {
  readonly number: number;
  readonly values: readonly string[];
}

/** Archi's CSVParseException, and the IOException of Commons CSV. */
export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvParseError';
  }
}

export const EXPECTED_ERROR_MESSAGE = 'Invalid character between encapsulated token and delimiter';

/** Java's `Character.isWhitespace`: the separators of Unicode but no-break spaces, and controls. */
const WHITESPACE: ReadonlySet<number> = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x1680, 0x2000, 0x2001, 0x2002,
  0x2003, 0x2004, 0x2005, 0x2006, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x205f, 0x3000,
]);

function isWhitespace(character: string): boolean {
  return WHITESPACE.has(character.charCodeAt(0));
}

/** The records of CSV text with one delimiter. */
export function parseCsvWith(text: string, delimiter: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let position = 0;
  let line = 1;
  const length = text.length;
  const atEol = (index: number) => text[index] === '\n' || text[index] === '\r';
  const skipEol = () => {
    if (text[position] === '\r' && text[position + 1] === '\n') {
      position += 2;
    } else {
      position += 1;
    }
    line += 1;
  };

  while (position < length) {
    // Empty lines are skipped; a comment runs to the end of its line.
    if (atEol(position)) {
      skipEol();
      continue;
    }
    if (text[position] === '#') {
      while (position < length && !atEol(position)) {
        position += 1;
      }
      if (position < length) {
        skipEol();
      }
      continue;
    }
    const values: string[] = [];
    for (;;) {
      let value = '';
      if (text[position] === '"') {
        const startLine = line;
        position += 1;
        for (;;) {
          if (position >= length) {
            throw new CsvParseError(
              `EOF reached before encapsulated token finished at line: ${String(startLine)}`,
            );
          }
          const character = text[position] ?? '';
          if (character === '"') {
            if (text[position + 1] === '"') {
              value += '"';
              position += 2;
              continue;
            }
            position += 1;
            break;
          }
          if (character === '\n' || (character === '\r' && text[position + 1] !== '\n')) {
            line += 1;
          }
          value += character;
          position += 1;
        }
        // After the closing quote: white space, then the delimiter or the end of the line.
        while (
          position < length &&
          text[position] !== delimiter &&
          !atEol(position) &&
          isWhitespace(text[position] ?? '')
        ) {
          position += 1;
        }
        if (position < length && text[position] !== delimiter && !atEol(position)) {
          throw new CsvParseError(
            `${EXPECTED_ERROR_MESSAGE} at line: ${String(line)}, position: ${String(position)}`,
          );
        }
      } else {
        const start = position;
        while (position < length && text[position] !== delimiter && !atEol(position)) {
          position += 1;
        }
        value = text.slice(start, position);
      }
      values.push(value);
      if (position < length && text[position] === delimiter) {
        position += 1;
        continue;
      }
      break;
    }
    records.push({ number: records.length + 1, values });
    if (position < length) {
      skipEol();
    }
  }
  return records;
}

/**
 * The records of CSV text as Archi reads a file: without a byte order mark, with the first of the
 * comma, semicolon, and tab that does not meet a character between a quoted field and the
 * delimiter (`getRecords`).
 */
export function parseCsv(text: string): CsvRecord[] {
  const content = text.startsWith('﻿') ? text.slice(1) : text;
  let failure: CsvParseError = new CsvParseError('Failed to parse CSV!');
  for (const delimiter of DELIMITERS) {
    try {
      return parseCsvWith(content, delimiter);
    } catch (error: unknown) {
      if (!(error instanceof CsvParseError)) {
        throw error;
      }
      failure = error;
      if (!error.message.includes(EXPECTED_ERROR_MESSAGE)) {
        break;
      }
    }
  }
  throw failure;
}

/** Commons CSV's `CSVRecord.toString`, which Archi's message of a wrong record size shows. */
export function recordText(record: CsvRecord): string {
  return `CSVRecord [comment='null', recordNumber=${String(record.number)}, values=[${record.values.join(', ')}]]`;
}
