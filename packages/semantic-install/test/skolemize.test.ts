import { Parser } from 'n3';
import { describe, expect, it } from 'vitest';

import { SKOLEM_BASE, profileTriples, quadKey, skolemize } from '../src/index.ts';

const PREFIXES =
  '@prefix ex: <https://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .\n';

function parse(turtle: string, prefix = 'b') {
  return new Parser({ blankNodePrefix: prefix }).parse(PREFIXES + turtle);
}

describe('skolemize', () => {
  it('replaces list nodes by IRIs that depend only on the content', () => {
    const first = skolemize(parse('ex:shape sh:in ( ex:a ex:b ) .', 'one-'));
    const second = skolemize(parse('ex:other ex:p 1 .\nex:shape sh:in ( ex:a ex:b ) .', 'two-'));

    expect(first.every((quad) => quad.subject.termType === 'NamedNode')).toBe(true);
    expect(first.filter((quad) => quad.object.value.startsWith(SKOLEM_BASE))).toHaveLength(2);
    const keys = new Set(second.map(quadKey));
    expect(first.map(quadKey).every((key) => keys.has(key))).toBe(true);
  });

  it('gives different lists different IRIs', () => {
    const quads = skolemize(
      parse('ex:s1 sh:in ( ex:a ) .\nex:s2 sh:in ( ex:a ) .\nex:s1 sh:or ( ex:a ) .'),
    );
    const heads = quads.filter((quad) => quad.subject.value.startsWith('https://example.org/'));
    expect(new Set(heads.map((quad) => quad.object.value)).size).toBe(3);
  });

  it('rejects blank nodes that are not list nodes', () => {
    expect(() => skolemize(parse('ex:s ex:p [ ex:q ex:o ] .'))).toThrow(
      'not a well-formed RDF list node',
    );
  });

  it('leaves no blank nodes in the installation profile', () => {
    const terms = profileTriples('empty').flatMap((quad) => [quad.subject, quad.object]);
    expect(terms.filter((term) => term.termType === 'BlankNode')).toEqual([]);
  });
});
