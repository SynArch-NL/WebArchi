// What a view that opens waits for of the edits of the model (`modelEdits.ts`, #587, #599). What the views do
// with it is in `viewOpenedAgain.test.tsx` and `unseenQuestions.test.tsx`.

import { describe, expect, it, vi } from 'vitest';

import { editAsked } from '../src/api/changesUnderWay.ts';
import { ModelEdits } from '../src/editing/modelEdits.ts';

const counts = () => true;

describe('the edits that a view that opens waits for (#587, #599)', () => {
  it('has any read show all while nothing was made', () => {
    const edits = new ModelEdits(editAsked);
    expect(edits.atRest()).toBe(true);
    expect(edits.shownBy(0)).toBe(true);
    expect(edits.shownBy(undefined)).toBe(true);
  });

  it('has no read show all until every edit ended, and then only one that began after the last answer', () => {
    const edits = new ModelEdits(editAsked);
    const ends = [edits.began(counts), edits.began(counts)];
    edits.answered(5);
    ends[0]?.();
    ends[0]?.(); // counts once
    expect(edits.atRest()).toBe(false);
    expect(edits.shownBy(9)).toBe(false);
    expect(edits.shownBy(undefined)).toBe(false);
    ends[1]?.();
    expect(edits.shownBy(4)).toBe(false);
    expect(edits.shownBy(6)).toBe(true);
    expect(edits.shownBy(undefined)).toBe(true);
  });

  it('leaves out an edit that stepped aside, for as long as it is (#573)', () => {
    const edits = new ModelEdits(editAsked);
    let aside = false;
    const end = edits.began(() => !aside);
    expect(edits.atRest()).toBe(false);
    aside = true;
    expect(edits.shownBy(0)).toBe(true);
    aside = false;
    expect(edits.atRest()).toBe(false);
    end();
    expect(edits.atRest()).toBe(true);
  });

  it('tells who follows each time that none is waited for any more, until they leave', () => {
    const edits = new ModelEdits(editAsked);
    const follower = vi.fn();
    const leave = edits.follow(follower);
    let aside = false;
    const ends = [edits.began(() => !aside), edits.began(counts)];
    ends[1]?.();
    edits.look();
    expect(follower).not.toHaveBeenCalled();
    aside = true;
    edits.look();
    expect(follower).toHaveBeenCalledTimes(1);
    ends[0]?.();
    expect(follower).toHaveBeenCalledTimes(2);
    leave();
    edits.began(counts)();
    expect(follower).toHaveBeenCalledTimes(2);
  });
});
