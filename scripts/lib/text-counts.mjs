// The texts with a count of the catalogue (`packages/texts/src/en.ts`, ADR-0013), each written one
// way (#367): a text whose words depend on a number has a text of its own for one beside it, with
// the suffix `One`, or a comment above it states the smallest count that it can show, as
// `Smallest count: 2`. A number that stands apart from the words, as in `Views ({{count}})`, needs
// neither. What a text means is not read: a number is known by the name of its value, and every name
// is listed here, so that a new one is judged once.

import ts from 'typescript';

/** The names of the values that count something. */
export const COUNTS = [
  'count',
  'done',
  'hours',
  'limit',
  'max',
  'minutes',
  'number',
  'shown',
  'total',
];

/** The names of the other values: names, messages, places, and measures. */
export const OTHER_VALUES = (
  'a address b c child column date details durationMs email field fileName font id key kind label ' +
  'labels line message model name object parent path percent position reason reverse revision role ' +
  'scale sentence service source sourceType start subject target targetType text time title type ' +
  'verified view viewpoint what'
).split(' ');

const COUNT = `\\{\\{(?:${COUNTS.join('|')})\\}\\}`;

/** A number apart from the words: alone in parentheses, after a colon at the end, or before "more". */
const APART = new RegExp(`\\(${COUNT}\\)|: ${COUNT}\\.?$|${COUNT} more$`, 'gu');

/** "1 items": a text for one whose noun is still the plural. */
const ONE_OF_SEVERAL = /\b1 [a-z]*[a-rt-z]s\b/iu;

/**
 * A text of the catalogue, with the smallest count that the comment above it states.
 * @typedef {{ key: string, text: string, smallest: number | undefined }} CatalogueText
 */

/**
 * The texts of the source of a catalogue: nested objects of strings.
 * @param {string} source
 * @returns {CatalogueText[]}
 */
export function textsIn(source) {
  const file = ts.createSourceFile('catalogue.ts', source, ts.ScriptTarget.Latest, true);
  /** @type {CatalogueText[]} */
  const texts = [];
  /** @param {ts.PropertyAssignment} property */
  const smallestOf = (property) => {
    const above = (ts.getLeadingCommentRanges(source, property.getFullStart()) ?? [])
      .map(({ pos, end }) => source.slice(pos, end))
      .join('\n');
    const stated = /Smallest count: (\d[\d,]*)/u.exec(above)?.[1];
    return stated === undefined ? undefined : Number(stated.replaceAll(',', ''));
  };
  /**
   * @param {ts.Node} node
   * @param {string} prefix
   */
  const visit = (node, prefix) => {
    if (!ts.isPropertyAssignment(node)) {
      ts.forEachChild(node, (child) => {
        visit(child, prefix);
      });
      return;
    }
    const key = `${prefix}${/** @type {ts.Identifier | ts.StringLiteral} */ (node.name).text}`;
    if (ts.isStringLiteralLike(node.initializer)) {
      texts.push({ key, text: node.initializer.text, smallest: smallestOf(node) });
    } else {
      visit(node.initializer, `${key}.`);
    }
  };
  visit(file, '');
  return texts;
}

/** @param {string} text */
const valuesOf = (text) => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map(([, name = '']) => name);

/** @param {string} text */
const countsOf = (text) =>
  valuesOf(text.replaceAll(APART, '')).filter((name) => COUNTS.includes(name));

/**
 * What breaks the rule in the texts of a catalogue, a line for each.
 * @param {readonly CatalogueText[]} texts
 * @returns {string[]}
 */
export function judgeCounts(texts) {
  const byKey = new Map(texts.map((each) => [each.key, each]));
  return texts.flatMap(({ key, text, smallest }) => {
    const problems = valuesOf(text)
      .filter((name) => !COUNTS.includes(name) && !OTHER_VALUES.includes(name))
      .map((name) => `{{${name}}} is listed neither as a count nor as another value`);
    if (text.replaceAll(/\{\{\w+\}\}/gu, '').includes('{{')) {
      problems.push(
        'has a value that is not written as `{{name}}`, which this check does not read',
      );
    }
    if (/several$/iu.test(key)) {
      problems.push('is named for several: the text for one has the suffix, `One`');
    }
    if (key.endsWith('One')) {
      const several = byKey.get(key.slice(0, -'One'.length));
      if (several === undefined) {
        problems.push('has no text for several beside it');
      } else if (text === several.text || ONE_OF_SEVERAL.test(text)) {
        problems.push('reads as the text for several');
      } else if (
        countsOf(several.text).length > 0 &&
        countsOf(text).length >= countsOf(several.text).length
      ) {
        problems.push('has the count as a value, where a text for one writes it out');
      }
    } else if (countsOf(text).length > 0 && !byKey.has(`${key}One`) && !((smallest ?? 0) > 1)) {
      problems.push(
        'has a count, and neither a text for one beside it nor a smallest count above 1',
      );
    }
    return problems.map((problem) => `${key}: ${problem}`);
  });
}
