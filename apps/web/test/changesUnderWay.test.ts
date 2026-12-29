// What a sign-out of the page waits for of the edits (`src/api/changesUnderWay.ts`, #612): each until it is
// over, and what is asked for as the one before it ends. The sign-out itself is in `signOut.test.tsx` and
// `signOutEdits.test.tsx`.

import { describe, expect, it } from 'vitest';

import { editAsked, editsOver, forAnEdit } from '../src/api/changesUnderWay.ts';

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
    let answer: () => void = () => undefined;
    const read = forAnEdit(
      new Promise<void>((resolve) => {
        answer = resolve;
      }),
    );
    let end: () => void = () => undefined;
    void read.then(async () => {
      for (let step = 0; step < 20; step += 1) {
        await Promise.resolve();
      }
      end = editAsked();
    });
    const wait = editsOver();
    answer();
    expect(await isOver(wait)).toBe(false);
    end();
    expect(await isOver(wait)).toBe(true);
  });

  it('are not over sooner, nor later, for a read that fails', async () => {
    let fail: (error: Error) => void = () => undefined;
    const read = forAnEdit(
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
    );
    const wait = editsOver();
    expect(await isOver(wait)).toBe(false);
    fail(new Error('No answer'));
    await expect(read).rejects.toThrow('No answer');
    expect(await isOver(wait)).toBe(true);
  });
});
