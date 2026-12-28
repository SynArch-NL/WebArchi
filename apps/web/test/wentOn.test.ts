// @vitest-environment happy-dom

// What counts as going on (`model/wentOn.ts`, #602). What each place of the shells does with it is in
// `newObjects.test.tsx`, which names the other files.

import { expect, it, onTestFinished } from 'vitest';

import { followTyping, movedSinceNow, sinceNow, userWentOn } from '../src/model/wentOn.ts';

const input = (event: Event) => {
  const field = document.createElement('input');
  document.body.append(field);
  field.dispatchEvent(event);
  field.remove();
};

it('is going to something else or typing, and not what was done before', () => {
  onTestFinished(followTyping());
  const ask = () => ({ wentOn: sinceNow(), moved: movedSinceNow() });
  const [first, tell] = [ask(), (each: ReturnType<typeof ask>) => [each.wentOn(), each.moved()]];
  expect(tell(first)).toEqual([false, false]);
  input(new InputEvent('input', { bubbles: true }));
  expect(tell(first)).toEqual([true, false]);
  const second = ask();
  userWentOn();
  expect([tell(first), tell(second), tell(ask())]).toEqual([
    [true, true],
    [true, true],
    [false, false],
  ]);
});

it('is no choice, check box, or colour, whose event is no typing', () => {
  onTestFinished(followTyping());
  const wentOn = sinceNow();
  input(new Event('input', { bubbles: true }));
  expect(wentOn()).toBe(false);
});
