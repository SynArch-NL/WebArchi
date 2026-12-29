// What a view that opens waits for of the edits of the model (`modelEdits.ts`, #587, #599). What the views do
// with it is in `viewOpenedAgain.test.tsx` and `unseenQuestions.test.tsx`.

import { describe, expect, it, vi } from 'vitest';

import { editAsked } from '../src/api/changesUnderWay.ts';
import { ModelEdits } from '../src/editing/modelEdits.ts';

/** The edits of a model, and the views that ask a question out of sight. */
const start = () => {
  const asking = new Set<object>();
  return { asking, edits: new ModelEdits((view) => asking.has(view), editAsked) };
};

describe('the edits that a view that opens waits for (#587, #599)', () => {
  it('has any read show all while nothing was made', () => {
    const { edits } = start();
    expect(edits.atRest()).toBe(true);
    expect(edits.shownBy(0)).toBe(true);
    expect(edits.shownBy(undefined)).toBe(true);
  });

  it('has no read show all until every edit ended, and then only one that began after the last answer', () => {
    const { edits } = start();
    const ends = [edits.began(), edits.began([{}])];
    edits.answered(5);
    ends[0]?.end();
    ends[0]?.end(); // counts once
    expect(edits.atRest()).toBe(false);
    expect(edits.shownBy(9)).toBe(false);
    expect(edits.shownBy(undefined)).toBe(false);
    ends[1]?.end();
    expect(edits.shownBy(4)).toBe(false);
    expect(edits.shownBy(6)).toBe(true);
    expect(edits.shownBy(undefined)).toBe(true);
  });

  it('leaves out an edit that waits behind a view that asks out of sight, for as long as it does (#573)', () => {
    const { asking, edits } = start();
    const [asks, other] = [{}, {}];
    const edit = edits.began([other, asks]);
    expect(edits.atRest()).toBe(false);
    asking.add(asks);
    expect(edits.shownBy(0)).toBe(true);
    asking.delete(asks);
    expect(edits.atRest()).toBe(false);
    asking.add(asks);
    expect(edits.atRest()).toBe(true);
    edit.waitsNoMore(); // handed over
    expect(edits.atRest()).toBe(false);
    edit.end();
    expect(edits.atRest()).toBe(true);
  });

  it('tells who follows each time that none is waited for any more, until they leave', () => {
    const { asking, edits } = start();
    const follower = vi.fn();
    const leave = edits.follow(follower);
    const asks = {};
    const ends = [edits.began([asks]), edits.began()];
    ends[1]?.end();
    edits.look();
    expect(follower).not.toHaveBeenCalled();
    asking.add(asks);
    edits.look();
    expect(follower).toHaveBeenCalledTimes(1);
    ends[0]?.end();
    expect(follower).toHaveBeenCalledTimes(2);
    leave();
    edits.began().end();
    expect(follower).toHaveBeenCalledTimes(2);
  });
});
