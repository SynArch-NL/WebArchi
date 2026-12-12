// The patterns of the label renderers (issue #500): those of `${if:…}` and `${nvl:…}` find the same
// matches as Archi's (IfRenderer in
// archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/textrender/), and every
// pattern scans a long text that could make a backtracking engine retry without doing so.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CONTENT,
  DOCUMENTATION,
  FILTERED_PROPERTIES,
  IF_THEN,
  IF_THEN_ELSE,
  NAME,
  NVL,
  PROPERTIES,
  PROPERTIES_VALUES,
  PROPERTY_VALUE,
  SPECIALIZATION,
  TYPE,
  WORD_WRAP,
} from '../src/label-patterns.ts';

// Archi's patterns of IfRenderer as they are (ITextRenderer.allPrefixesGroup, startOfExpression,
// notStartOfExpression, acceptedChar, textWithoutExpressions), whose `acceptedChar` also takes an
// escaped colon: the reference, which backtracks exponentially on a run of escaped colons.
const ARCHI_PREFIXES =
  '(mfolder|vfolder|model|view|source|target|parent|' +
  '(?:connection:|triggering:|access:|specialization:|composition:|assignment:|aggregation:|' +
  'realization:|serving:|influence:|flow:|association:)(?:source|target))?';
const ARCHI_NOT_START = String.raw`(?!\$${ARCHI_PREFIXES}\{)`;
const ARCHI_ACCEPTED_CHAR = String.raw`(?:[^:\}\\]|\\:|\\\\)`;
const ARCHI_TEXT = String.raw`(?:\\:|${ARCHI_NOT_START}${ARCHI_ACCEPTED_CHAR})*`;
const ARCHI = {
  ifThenElse: new RegExp(
    String.raw`\$\{if:(?<IF>${ARCHI_TEXT}):(?<THEN>${ARCHI_TEXT}):(?<ELSE>${ARCHI_TEXT})\}`,
    'g',
  ),
  ifThen: new RegExp(String.raw`\$\{if:(?<IF>${ARCHI_TEXT}):(?<THEN>${ARCHI_TEXT})\}`, 'g'),
  nvl: new RegExp(String.raw`\$\{nvl:(?<COND>${ARCHI_TEXT}):(?<ALT>${ARCHI_TEXT})\}`, 'g'),
};
const OURS = { ifThenElse: IF_THEN_ELSE, ifThen: IF_THEN, nvl: NVL };
const KINDS = ['ifThenElse', 'ifThen', 'nvl'] as const;

/** Every match of a pattern in a text: where it starts, what it matched, and its groups. */
const matches = (pattern: RegExp, text: string) =>
  [...text.matchAll(pattern)].map((match) => [match.index, ...match, match.groups]);

// Expressions of Archi's tests and of this repository's tests, with escapes and nesting.
const ORDINARY = [
  '${if:${name}:${name}}',
  '${if:${specialization}:<<${specialization}}>>',
  '${if:${name}:${name}:(${type})}',
  '${if:${property:k1}:${name}:${type}}',
  '${nvl:${name}:Hello}',
  '(${nvl:${specialization}:${type}})',
  '${if:not\\:Empty:Is\\:OK:Not\\:Shown}',
  '${if::Not\\:Shown:Is\\:KO}',
  '${if: \t:yes:no}',
  '${if:a\\\\:b:c}',
  '${if:a\\\\\\:b:c}',
  '${if:a\\b:c}',
  '${if:a$b:c} ${nvl:$:x} ${if:a${b:c}',
  '${if:a$model{b:c}',
  '${if:Concept Name:yes:no}${if:\\:\\::\\:}${nvl::\\:\\:}',
  '${if:x:\\:\\:\\:\\:}${if:x:\\:\\:\\:\\:',
  '${if:a:b:c:d}${nvl:a:b:c}${if:a}{if:a:b}',
];

// Pieces that the patterns care about, so that random texts hold many matches and near misses.
const PIECES = [
  '${if:',
  '${nvl:',
  '${',
  '$model{',
  '$x',
  '\\:',
  '\\\\',
  '\\',
  ':',
  '}',
  '{',
  'a',
  ' ',
];

// Pieces of the text inside an expression, and pieces that end it or make it fail.
const TEXT_PIECES = ['\\:', '\\\\', 'a', ' ', '$x'];
const BREAKING_PIECES = ['\\', '}', '${', '$model{', '${name}'];

describe("the patterns of ${if:…} and ${nvl:…} (issue #500, Archi's IfRenderer)", () => {
  it("find Archi's matches in ordinary expressions", () => {
    let found = 0;
    for (const text of ORDINARY) {
      for (const kind of KINDS) {
        const expected = matches(ARCHI[kind], text);
        found += expected.length;
        expect(matches(OURS[kind], text), `${kind} in ${text}`).toEqual(expected);
      }
    }
    // Nested expressions do not match until the renderers before have replaced them.
    expect(found).toBe(11);
  });

  it("find Archi's matches in random texts", () => {
    // Expressions of random texts between random pieces; short, so that Archi's patterns,
    // exponential on a run of escaped colons, end.
    const piece = fc.oneof(
      { arbitrary: fc.constantFrom(...TEXT_PIECES), weight: 8 },
      { arbitrary: fc.constantFrom(...BREAKING_PIECES), weight: 1 },
    );
    const text = fc.array(piece, { maxLength: 5 }).map((pieces) => pieces.join(''));
    const expression = fc
      .tuple(
        fc.constantFrom('${if:', '${nvl:'),
        fc.array(text, { minLength: 1, maxLength: 4 }),
        fc.constantFrom('}', '}', '}', '', ':}', '\\}'),
      )
      .map(([open, texts, close]) => open + texts.join(':') + close);
    const texts = fc
      .array(fc.oneof(expression, fc.constantFrom(...PIECES)), { maxLength: 6 })
      .map((parts) => parts.join(''));
    let found = 0;
    fc.assert(
      fc.property(texts, (value) => {
        for (const kind of KINDS) {
          const expected = matches(ARCHI[kind], value);
          found += expected.length;
          expect(matches(OURS[kind], value)).toEqual(expected);
        }
      }),
      { numRuns: 20_000 },
    );
    expect(found).toBeGreaterThan(3_000);
  });

  it('match a long run of escaped colons without backtracking', () => {
    // Archi's patterns take 2^n steps here when the expression does not close; these take n.
    const run = '\\:'.repeat(5_000);
    for (const kind of KINDS) {
      const open = kind === 'nvl' ? '${nvl:' : '${if:';
      for (const text of [`${open}${run}`, `${open}x:${run}`, `${open}${run}:${run}:${run}`]) {
        expect(matches(OURS[kind], text)).toEqual([]);
      }
    }
    expect(matches(IF_THEN, `\${if:${run}:x}`)).toHaveLength(1);
    expect(matches(IF_THEN_ELSE, `\${if:x:${run}:${run}}`)).toHaveLength(1);
    expect(matches(NVL, `\${nvl:${run}:${run}}`)).toHaveLength(1);
  });
});

describe('every pattern of the label renderers (issue #500)', () => {
  const ALL = {
    NAME,
    DOCUMENTATION,
    TYPE,
    SPECIALIZATION,
    PROPERTY_VALUE,
    PROPERTIES,
    PROPERTIES_VALUES,
    FILTERED_PROPERTIES,
    CONTENT,
    IF_THEN_ELSE,
    IF_THEN,
    NVL,
    WORD_WRAP,
  };

  it('scans long texts of starts, separators, and escapes that do not close', () => {
    // Texts of 50,000 to 100,000 characters, each at the edge of one or more patterns: a pattern
    // that backtracked over them, or rescanned the text from each start, would not end in the
    // test's time.
    const texts = [
      '$'.repeat(100_000),
      '${'.repeat(50_000),
      '$model{'.repeat(10_000),
      '${property:'.repeat(10_000),
      `\${property:${'$x'.repeat(50_000)}`,
      '${properties:'.repeat(10_000),
      '${properties:a:'.repeat(10_000),
      `\${properties:${'a'.repeat(100_000)}`,
      `\${properties:x:${'$'.repeat(100_000)}`,
      '${wordwrap:1:'.repeat(10_000),
      `\${wordwrap:${'1'.repeat(100_000)}`,
      '${if:'.repeat(20_000),
      '${if:a:'.repeat(20_000),
      '${nvl:a:b:'.repeat(10_000),
      `\${if:${'\\\\'.repeat(50_000)}`,
      `\${if:a:${'\\'.repeat(100_000)}`,
      `\${if:a:b:${'\\:'.repeat(50_000)}`,
      `\${nvl:${'\\:'.repeat(50_000)}`,
    ];
    for (const text of texts) {
      for (const [name, pattern] of Object.entries(ALL)) {
        expect(matches(pattern, text), `${name} in ${text.slice(0, 16)}`).toEqual([]);
      }
    }
  });
});
