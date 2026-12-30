// The texts that the user's own edits give, until what is read shows them (#663). What an editor makes
// of them is in `labelEditorEnds.test.tsx`.

import { describe, expect, it } from 'vitest';

import { OwnTexts } from '../src/editing/ownTexts.ts';

const CLIENT = {
  target: { kind: 'concept', id: 'client' },
  field: 'name',
  text: 'As read',
} as const;
const NOTE = {
  target: { kind: 'component', id: 'note' },
  field: 'content',
  text: 'As read',
} as const;
const expected = 'v1';
const rename = (name: string) =>
  ({ type: 'rename', target: CLIENT.target, name, expected }) as const;
const write = (content: string) =>
  ({ type: 'setContent', target: NOTE.target, content, expected }) as const;

const EDIT = {};

describe('the texts of the own edits', () => {
  /** What an editor begins with that opens on a read that began then, by default before every edit. */
  const of = (
    texts: OwnTexts,
    text: Parameters<OwnTexts['of']>[0],
    began: number | undefined = 0,
  ) => texts.of(text, began).at(-1);

  it('are those of each part of an edit, by their object', () => {
    const texts = new OwnTexts();
    texts.given(EDIT, { type: 'compound', operations: [rename('Customer'), write('Noted')] });
    expect(of(texts, CLIENT)).toBe('Customer');
    expect(of(texts, NOTE)).toBe('Noted');
    expect(of(texts, { ...CLIENT, target: { kind: 'concept', id: 'insurant' } })).toBeUndefined();
    texts.made(EDIT, 5);
    texts.forget();
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('go when their edit is not made, but not a later one of the same object', () => {
    const texts = new OwnTexts();
    const later = {};
    texts.given(EDIT, rename('Customer'));
    texts.given(later, rename('Customer'));
    texts.notMade(EDIT);
    expect(of(texts, CLIENT)).toBe('Customer');
    texts.notMade(later);
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('stay while their edit waits, for a read or in its place, whatever is read meanwhile', () => {
    const texts = new OwnTexts();
    const over = texts.asked(CLIENT, 'Customer');
    texts.forget();
    expect(of(texts, CLIENT, 9)).toBe('Customer');
    texts.given(EDIT, rename('Customer'));
    over();
    texts.forget();
    expect(of(texts, CLIENT, 9)).toBe('Customer');
    texts.made(EDIT, 5);
    texts.forget();
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('count for a read that began before the answer, and not for one that began after it', () => {
    const texts = new OwnTexts();
    texts.given(EDIT, rename('Customer'));
    // Nothing read by now can hold what is not answered yet.
    expect(of(texts, CLIENT, 9)).toBe('Customer');
    texts.made(EDIT, 5);
    expect(texts.of(CLIENT, undefined)).toEqual(['Customer']);
    expect(of(texts, CLIENT, 4)).toBe('Customer');
    expect(of(texts, CLIENT, 6)).toBeUndefined();
    // Another view may show what was read before it still.
    expect(of(texts, CLIENT, 4)).toBe('Customer');
    texts.given({}, rename('Customers'));
    expect(of(texts, CLIENT, 9)).toBe('Customers');
    expect(texts.of(CLIENT, 4)).toEqual(['Customer', 'Customers']);
    expect(texts.of(CLIENT, 6)).toEqual(['Customers']);
  });

  it('are those of an Undo too, after the edits before it and before those that wait behind it', () => {
    const texts = new OwnTexts();
    const [step, later] = [{}, {}];
    texts.given(EDIT, rename('Customer'));
    texts.made(EDIT, 5);
    texts.given({}, write('Noted'));
    texts.asked(CLIENT, 'Our customers');
    texts.stepAsked(step, { edit: EDIT, reverse: rename('Client') });
    texts.given(later, rename('Customers'));
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Client', 'Customers', 'Our customers']);
    // Only what the step gives another text changes.
    expect(texts.of(NOTE, 0)).toEqual(['Noted']);
    texts.made(step, 7);
    expect(texts.of(CLIENT, 6)).toEqual(['Client', 'Customers', 'Our customers']);
    expect(texts.of(CLIENT, 8)).toEqual(['Customers', 'Our customers']);
    texts.notMade(later);
    expect(texts.of(CLIENT, 6)).toEqual(['Client', 'Our customers']);
  });

  it('are not those of an Undo that is refused', () => {
    const texts = new OwnTexts();
    const step = {};
    texts.given(EDIT, rename('Customer'));
    texts.made(EDIT, 5);
    texts.stepAsked(step, { edit: EDIT, reverse: rename('Client') });
    texts.notMade(step);
    expect(texts.of(CLIENT, 0)).toEqual(['Customer']);
  });

  it('are the one from before the edit for an Undo that waits for the answer to it, until it is sent', () => {
    const texts = new OwnTexts();
    const [later, undo, redo] = [{}, {}, {}];
    texts.given(EDIT, rename('Customer'));
    texts.given(later, rename('Customers'));
    texts.stepAsked(undo, { edit: later });
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Customer']);
    texts.stepAsked(redo, { edit: later });
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Customer', 'Customers']);
    texts.stepSent(undo, rename('Buyer'));
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Buyer', 'Customers']);
  });

  it('are the text as read for an Undo of the first own edit of it that waits for the answer', () => {
    const texts = new OwnTexts();
    texts.given(EDIT, { type: 'compound', operations: [rename('Customer'), write('Noted')] });
    texts.stepAsked({}, { edit: EDIT });
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'As read']);
    expect(texts.of(NOTE, 0)).toEqual(['Noted', 'As read']);
    // There may be nothing to undo.
    texts.stepAsked({}, undefined);
    expect(texts.of(NOTE, 0)).toEqual(['Noted', 'As read']);
  });

  it('are the last one asked for, also while an earlier one is handed over before it', () => {
    const texts = new OwnTexts();
    const overs = ['Customer', 'Customers'].map((text) => texts.asked(CLIENT, text));
    // An edit of another control, whose text the editor of the view did not ask for.
    texts.given({}, rename('Buyer'));
    texts.given(EDIT, rename('Customer'));
    expect(texts.of(CLIENT, 0)).toEqual(['Buyer', 'Customer', 'Customers']);
    // The last one meets a conflict before it is handed over.
    overs[1]?.();
    expect(of(texts, CLIENT)).toBe('Customer');
    overs[0]?.();
    expect(of(texts, CLIENT)).toBe('Customer');
    texts.notMade(EDIT);
    expect(texts.of(CLIENT, 0)).toEqual(['Buyer']);
  });
});
