// How the reads that several edits made stale go together (`editing/staleReads.ts`): what one edit alone
// asks for is not lost by another one, in whichever order they come. An editing reads them once,
// and hands them to the next one of the model when it has ended (#423).

import { describe, expect, it } from 'vitest';

import { staleTogether, staleViews, type Stale } from '../src/editing/staleReads.ts';

/** A move in a view, which only confirms what its gesture shows. */
const MOVE: Stale = {
  kinds: new Set(['view']),
  views: new Set(['a']),
  allViews: false,
  confirmsOnly: true,
};
/** An edit of a relationship, whose type every view shows. */
const RELATIONSHIP: Stale = {
  kinds: new Set(['tree', 'concept']),
  views: new Set(['b']),
  allViews: true,
  confirmsOnly: false,
  relationships: true,
};

describe('the stale reads of several edits', () => {
  it.each([
    ['the one before the other', MOVE, RELATIONSHIP],
    ['the other way round', RELATIONSHIP, MOVE],
  ])('are those of each of them: %s', (_order, before, now) => {
    const both = staleTogether(before, now);
    expect([...both.kinds].sort()).toEqual(['concept', 'tree', 'view']);
    expect([...both.views].sort()).toEqual(['a', 'b']);
    expect(both).toMatchObject({ allViews: true, confirmsOnly: false, relationships: true });
  });

  it('say no more than the two do', () => {
    const both = staleTogether(MOVE, { ...MOVE, views: new Set(['b']) });
    expect([...both.kinds]).toEqual(['view']);
    expect([...both.views].sort()).toEqual(['a', 'b']);
    expect(both).toMatchObject({ allViews: false, confirmsOnly: true, relationships: false });
  });

  it('are those of the one alone without an earlier one', () => {
    expect(staleTogether(undefined, MOVE)).toBe(MOVE);
  });
});

describe('the views whose reads an edit made stale', () => {
  it('are the one that it was made in, when it says so', () => {
    const changed = {
      kinds: new Set(['view'] as const),
      ownViewOnly: true,
      confirmsGesture: false,
    };
    expect(staleViews(changed, 'a')).toEqual({ views: new Set(['a']), allViews: false });
    expect(staleViews(changed)).toEqual({ views: new Set(), allViews: true });
  });

  it('are all of them otherwise, and none when it changes no view', () => {
    const changed = {
      kinds: new Set(['view'] as const),
      ownViewOnly: false,
      confirmsGesture: false,
    };
    expect(staleViews(changed, 'a')).toEqual({ views: new Set(), allViews: true });
    const inTree = { kinds: new Set(['tree'] as const), ownViewOnly: true, confirmsGesture: false };
    expect(staleViews(inTree, 'a')).toEqual({ views: new Set(), allViews: false });
  });
});
