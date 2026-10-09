import { describe, expect, it } from 'vitest';

import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri } from '../src/index.ts';

describe('isSemanticBaseIri', () => {
  it('accepts absolute IRIs that end with a slash, the default among them', () => {
    expect(isSemanticBaseIri(DEFAULT_SEMANTIC_BASE_IRI)).toBe(true);
    expect(isSemanticBaseIri('https://example.org/data/')).toBe(true);
    expect(isSemanticBaseIri('urn:example:models/')).toBe(true);
  });

  it('refuses relative IRIs, IRIs without a final slash, and white space', () => {
    expect(isSemanticBaseIri('example.org/data/')).toBe(false);
    expect(isSemanticBaseIri('https://example.org/data')).toBe(false);
    expect(isSemanticBaseIri('https://example.org/my data/')).toBe(false);
    expect(isSemanticBaseIri('')).toBe(false);
  });
});
