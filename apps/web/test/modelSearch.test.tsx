// @vitest-environment happy-dom

// The search of the touch shell's pickers (`touch/modelSearch.ts`): a text finds the same matches in
// a model whose matches are one answer of the search, where the browser finds them, as in one with
// more, where the app-api does (#307).

import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { SearchNode } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { createQueryClient } from '../src/api/queryClient.ts';
import { useModelSearch } from '../src/touch/modelSearch.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { readsSettled, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(cleanup);

const KINDS = ['element', 'relationship'] as const;
const BASE = { types: ['BusinessRole', 'ServingRelationship'] };

/** A node as the app-api answers it: its label is not the name that is stored. */
const node = (id: string, name: string, label: string): SearchNode => ({
  id,
  kind: label === 'Serving relation' ? 'relationship' : 'element',
  type: label === 'Serving relation' ? 'ServingRelationship' : 'BusinessRole',
  name,
  label,
  text: label,
  path: [],
});
const NODES = [
  node('unnamed', '', 'Serving relation'),
  node('named', 'Serving desk', 'Serving desk'),
  node('unnamed-role', '', 'Business Role'),
  node('lines', 'Claim\nhandler', 'Claim handler'),
  node('inside', 'The observing role', 'The observing role'),
];

/**
 * Answers the search as the app-api does, which finds a text in the stored name (`reader.test.ts` of
 * the app-api), with `most` matches at most in the answer without a text.
 */
function answerSearch(most: number): string[] {
  const asked: string[] = [];
  server.use(
    http.get('*/api/models/:modelId/search', ({ request }) => {
      const text = new URL(request.url).searchParams.get('text') ?? '';
      asked.push(text);
      const found = NODES.filter(
        ({ name }) => text === '' || name.toLowerCase().includes(text.toLowerCase()),
      );
      const matches = text === '' ? found.slice(0, most) : found;
      return HttpResponse.json({ matches, total: found.length, folders: [] });
    }),
  );
  return asked;
}

/** The IDs that each text finds, in a model of which one answer holds `most` matches. */
async function findsOf(texts: readonly string[], most: number) {
  const asked = answerSearch(most);
  const client = createQueryClient({ retry: false });
  const { result, rerender } = renderHook(
    ({ text }) => useModelSearch(fixtures.MODEL_ID, BASE, KINDS, text, true),
    {
      initialProps: { text: '' },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(result.current.search.isSuccess).toBe(true);
  });
  const finds: Record<string, readonly string[]> = {};
  for (const text of texts) {
    rerender({ text });
    await waitFor(() => {
      expect(result.current.search.isSuccess).toBe(true);
    });
    await readsSettled();
    finds[text] = result.current.shown.map(({ id }) => id);
  }
  return { asked, finds };
}

describe("the search of the touch shell's pickers", () => {
  it('finds the same matches for a text below and above one answer of the search (#307)', async () => {
    const texts = ['serving', ' SERVING ', 'business role', 'claim', 'claim handler', 'handler'];
    const below = await findsOf(texts, NODES.length);
    const above = await findsOf(texts, 1);
    // The browser finds them in the one answer, and the app-api in the model that has more.
    expect(below.asked).toEqual(['']);
    expect(above.asked).toEqual(['', 'serving', 'SERVING', 'business role', ...texts.slice(3)]);
    expect(below.finds).toEqual(above.finds);
    // In the stored name: an object without one has no text to be found by, as in the model tree.
    expect(below.finds).toEqual({
      serving: ['named', 'inside'],
      ' SERVING ': ['named', 'inside'],
      'business role': [],
      claim: ['lines'],
      'claim handler': [],
      handler: ['lines'],
    });
  });
});
