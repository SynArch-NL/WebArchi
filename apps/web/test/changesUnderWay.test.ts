// What a sign-out of the page waits for of the edits (`src/api/changesUnderWay.ts`, #612): each until it is
// over, and what is asked for as the one before it ends. The sign-out itself is in `signOut.test.tsx` and
// `signOutEdits.test.tsx`.

import { describe, expect, it } from 'vitest';

import { editAsked, editsOver } from '../src/api/changesUnderWay.ts';

/** Whether a wait is over by now, a few tasks later. */
const isOver = async (wait: Promise<unknown> | undefined) => {
  let over = false;
  void wait?.then(() => {
    over = true;
  });
  for (let task = 0; task < 5; task += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return over;
};

describe('the edits that a sign-out waits for (#612)', () => {
  it('are none when none was asked for, or each is over', () => {
    expect(editsOver()).toBeUndefined();
    editAsked()();
    expect(editsOver()).toBeUndefined();
  });

  it('are all that were asked for, and those asked for meanwhile', async () => {
    const [first, second] = [editAsked(), editAsked()];
    const wait = editsOver();
    first();
    expect(await isOver(wait)).toBe(false);
    const third = editAsked();
    second();
    expect(await isOver(wait)).toBe(false);
    third();
    expect(await isOver(wait)).toBe(true);
    expect(editsOver()).toBeUndefined();
  });

  it('are the one that is asked for within the task in which what it waited for ended', async () => {
    const first = editAsked();
    const wait = editsOver();
    let end: () => void = () => undefined;
    const second = async () => {
      for (let step = 0; step < 20; step += 1) {
        await Promise.resolve();
      }
      end = editAsked();
    };
    first();
    void second();
    expect(await isOver(wait)).toBe(false);
    end();
    expect(await isOver(wait)).toBe(true);
  });
});
