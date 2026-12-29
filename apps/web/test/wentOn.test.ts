// @vitest-environment happy-dom

// What counts as going on (`model/wentOn.ts`, #602). What each place of the shells does with it is in
// `newObjects.test.tsx`, which names the other files.

import { expect, it, onTestFinished } from 'vitest';

import { movedSinceNow, sheetOpened, sinceNow, userWentOn } from '../src/model/wentOn.ts';

const onPage = <K extends keyof HTMLElementTagNameMap>(name: K): HTMLElementTagNameMap[K] => {
  const element = document.createElement(name);
  document.body.append(element);
  onTestFinished(() => {
    element.remove();
  });
  return element;
};

it('is going to something else since, and not before', () => {
  const [wentOn, moved] = [sinceNow(), movedSinceNow()];
  expect([wentOn(), moved()]).toEqual([false, false]);
  userWentOn();
  expect([wentOn(), moved(), sinceNow()(), movedSinceNow()()]).toEqual([true, true, false, false]);
});

it('is a field that has the focus as the object shows, and not one that was left before', () => {
  const field = onPage('input');
  const [wentOn, moved] = [sinceNow(), movedSinceNow()];
  field.focus();
  expect([wentOn(), moved()]).toEqual([true, false]);
  field.blur();
  expect(wentOn()).toBe(false);
});

it('is an open dialog, whatever has the focus', () => {
  const dialog = onPage('dialog');
  const wentOn = sinceNow();
  dialog.setAttribute('open', '');
  expect(wentOn()).toBe(true);
  dialog.removeAttribute('open');
  expect(wentOn()).toBe(false);
});

it('is a sheet that opened since and is open still, and not one that was open before', () => {
  const closesFirst = sheetOpened();
  const [wentOn, moved] = [sinceNow(), movedSinceNow()];
  expect(wentOn()).toBe(false);
  const closesSecond = sheetOpened();
  expect([wentOn(), moved(), sinceNow()()]).toEqual([true, false, false]);
  closesFirst();
  expect(wentOn()).toBe(true);
  closesSecond();
  expect(wentOn()).toBe(false);
});
