// The texts that the user's own edits give, until what is read shows them (#663). What an editor makes
// of them is in `labelEditorEnds.test.tsx`.

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { keepContentOf } from '../src/browserStorage.ts';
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

/** The own texts of a model of its own, as what was answered is kept for each model of the page. */
let models = 0;
const ownTexts = () => {
  models += 1;
  return new OwnTexts(`model-${String(models)}`);
};

describe('the texts of the own edits', () => {
  /** What an editor begins with that opens on a read that began then, by default before every edit. */
  const of = (
    texts: OwnTexts,
    text: Parameters<OwnTexts['of']>[0],
    began: number | undefined = 0,
  ) => texts.of(text, began).at(-1);

  it('are those of each part of an edit, by their object', () => {
    const texts = ownTexts();
    texts.placed(EDIT, { type: 'compound', operations: [rename('Customer'), write('Noted')] });
    expect(of(texts, CLIENT)).toBe('Customer');
    expect(of(texts, NOTE)).toBe('Noted');
    expect(of(texts, { ...CLIENT, target: { kind: 'concept', id: 'insurant' } })).toBeUndefined();
    texts.made(EDIT, 5);
    texts.forget();
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('go when their edit is not made, but not a later one of the same object', () => {
    const texts = ownTexts();
    const later = {};
    texts.placed(EDIT, rename('Customer'));
    texts.placed(later, rename('Customer'));
    texts.notMade(EDIT);
    expect(of(texts, CLIENT)).toBe('Customer');
    texts.notMade(later);
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('stay while their edit waits, whatever is read meanwhile', () => {
    const texts = ownTexts();
    texts.placed(EDIT, rename('Customer'));
    texts.forget();
    expect(of(texts, CLIENT, 9)).toBe('Customer');
    texts.made(EDIT, 5);
    texts.forget();
    expect(of(texts, CLIENT)).toBeUndefined();
  });

  it('count for a read that began before the answer, and not for one that began after it', () => {
    const texts = ownTexts();
    texts.placed(EDIT, rename('Customer'));
    // Nothing read by now can hold what is not answered yet.
    expect(of(texts, CLIENT, 9)).toBe('Customer');
    texts.made(EDIT, 5);
    expect(texts.of(CLIENT, undefined)).toEqual(['Customer']);
    expect(of(texts, CLIENT, 4)).toBe('Customer');
    expect(of(texts, CLIENT, 6)).toBeUndefined();
    // Another view may show what was read before it still.
    expect(of(texts, CLIENT, 4)).toBe('Customer');
    texts.placed({}, rename('Customers'));
    expect(of(texts, CLIENT, 9)).toBe('Customers');
    expect(texts.of(CLIENT, 4)).toEqual(['Customer', 'Customers']);
    expect(texts.of(CLIENT, 6)).toEqual(['Customers']);
  });

  it('are those of an Undo too, after the edits before it and before those that wait behind it', () => {
    const texts = ownTexts();
    const [step, later] = [{}, {}];
    texts.placed(EDIT, rename('Customer'));
    texts.made(EDIT, 5);
    texts.placed({}, write('Noted'));
    texts.placed(step, rename('Client'), EDIT);
    texts.placed(later, rename('Customers'));
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Client', 'Customers']);
    // Only what the step gives another text changes.
    expect(texts.of(NOTE, 0)).toEqual(['Noted']);
    texts.made(step, 7);
    expect(texts.of(CLIENT, 6)).toEqual(['Client', 'Customers']);
    expect(texts.of(CLIENT, 8)).toEqual(['Customers']);
    texts.notMade(later);
    expect(texts.of(CLIENT, 6)).toEqual(['Client']);
  });

  it('are not those of an Undo that is refused', () => {
    const texts = ownTexts();
    const step = {};
    texts.placed(EDIT, rename('Customer'));
    texts.made(EDIT, 5);
    texts.placed(step, rename('Client'), EDIT);
    texts.notMade(step);
    expect(texts.of(CLIENT, 0)).toEqual(['Customer']);
  });

  it('are the one from before the edit for an Undo that waits for the answer to it, until it is sent', () => {
    const texts = ownTexts();
    const [later, undo, redo] = [{}, {}, {}];
    texts.placed(EDIT, rename('Customer'));
    texts.placed(later, rename('Customers'));
    texts.placed(undo, undefined, later);
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Customer']);
    texts.placed(redo, undefined, later);
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Customer', 'Customers']);
    texts.sent(undo, rename('Buyer'));
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Buyer', 'Customers']);
  });

  it('are the text as read for an Undo of the first own edit of it that waits for the answer', () => {
    const texts = ownTexts();
    texts.placed(EDIT, { type: 'compound', operations: [rename('Customer'), write('Noted')] });
    texts.placed({}, undefined, EDIT);
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'As read']);
    expect(texts.of(NOTE, 0)).toEqual(['Noted', 'As read']);
  });

  it('come in the order of the line, also when an edit tells them only as it is sent (#567)', () => {
    const texts = ownTexts();
    const [first, undo, later, laterUndo] = [{}, {}, {}, {}];
    texts.placed(first, rename('Buyer'));
    texts.made(first, 5);
    // The texts of this edit are known in its turn, and those of its Undo follow from the order.
    texts.placed(EDIT, undefined);
    texts.placed(undo, undefined, EDIT);
    texts.placed(later, rename('Customers'));
    texts.placed(laterUndo, undefined, later);
    expect(texts.of(CLIENT, 0)).toEqual(['Buyer', 'Customers', 'Buyer']);
    texts.sent(EDIT, rename('Customer'));
    expect(texts.of(CLIENT, 0)).toEqual(['Buyer', 'Customer', 'Buyer', 'Customers', 'Buyer']);
    // An Undo of what is dropped gives nothing either.
    texts.notMade(EDIT);
    expect(texts.of(CLIENT, 0)).toEqual(['Buyer', 'Customers', 'Buyer']);
  });

  it('are those from before the edit for an Undo of it, also when the edit before tells them late (#567)', () => {
    const texts = ownTexts();
    const [replace, undo] = [{}, {}];
    texts.placed(replace, undefined);
    texts.placed(EDIT, rename('Customers'));
    texts.placed(undo, undefined, EDIT);
    texts.sent(replace, rename('Customer'));
    expect(texts.of(CLIENT, 0)).toEqual(['Customer', 'Customers', 'Customer']);
    texts.made(replace, 5);
    texts.made(EDIT, 7);
    texts.sent(undo, rename('Customer'));
    texts.made(undo, 9);
    expect(texts.of(CLIENT, 8)).toEqual(['Customer']);
    expect(texts.stored(CLIENT, 8)).toBe('Customer');
  });

  it('tell the one that was stored last, also once what is read shows it, but to no later read', () => {
    const texts = ownTexts();
    const [step, later] = [{}, {}];
    expect(texts.stored(CLIENT, 0)).toBeUndefined();
    texts.placed(EDIT, rename('Customer'));
    texts.placed(later, rename('Customers'));
    texts.made(EDIT, 5);
    expect(texts.stored(CLIENT, 4)).toBe('Customer');
    texts.notMade(later);
    texts.forget();
    expect(texts.stored(CLIENT, 4)).toBe('Customer');
    expect(texts.stored(CLIENT, 6)).toBeUndefined();
    expect(texts.stored(CLIENT, undefined)).toBeUndefined();
    expect(texts.stored(NOTE, 4)).toBeUndefined();
    texts.placed(step, rename('Client'), EDIT);
    expect(texts.stored(CLIENT, 4)).toBe('Customer');
    texts.made(step, 7);
    expect(texts.stored(CLIENT, 4)).toBe('Client');
  });

  describe('can be what a read holds that a row does not show (#677)', () => {
    /** Whether a read that began then can have the name by the own edits, where a row was read before all. */
    const own = (texts: OwnTexts, name: string, read: number, shown: number | undefined = 1) =>
      texts.mayHaveGiven({ ...CLIENT, text: name }, shown, read);
    /** Edits that were answered at 5, 7, and so on. */
    const made = (...operations: Operation[]) => {
      const texts = ownTexts();
      operations.forEach((operation, index) => {
        const edit = {};
        texts.placed(edit, undefined);
        texts.sent(edit, operation);
        texts.made(edit, 5 + 2 * index);
      });
      return texts;
    };
    const IMPORTS: readonly Operation[] = [
      { type: 'importCsv', elements: 'its names' },
      { type: 'importModel', file: 'its bytes', update: true, updateAll: true },
    ];

    it('when the read held the last one, or one that was answered since', () => {
      const texts = made(rename('Buyer'), rename('Customer'), write('Noted'));
      texts.forget();
      expect(['Buyer', 'Customer', 'Theirs'].map((name) => own(texts, name, 8))).toEqual([
        false,
        true,
        false,
      ]);
      expect(own(texts, 'Buyer', 6)).toBe(true);
      expect(own(texts, 'Customer', 6)).toBe(true);
      expect(own(texts, 'Customer', 2)).toBe(true);
      expect(own(texts, 'Theirs', 2)).toBe(false);
    });

    it('but not one that the row was read after', () => {
      const texts = made(rename('Buyer'), rename('Customer'));
      expect(own(texts, 'Customer', 9, 6)).toBe(true);
      expect(own(texts, 'Customer', 9, 8)).toBe(false);
      // The start of a read that nothing keeps counts as before every edit.
      expect(texts.mayHaveGiven({ ...CLIENT, text: 'Customer' }, undefined, 9)).toBe(true);
    });

    // An answer does not name an object that the import adds, such as one that was deleted before.
    it.each(IMPORTS)('whatever its name, after an $type, until the row is read', (imports) => {
      const texts = made(imports);
      expect(own(texts, 'Of the file', 6)).toBe(true);
      expect(own(texts, 'Of the file', 7, 6)).toBe(false);
      expect(own(made(imports, rename('Buyer')), 'Of the file', 8)).toBe(false);
      expect(own(made(imports, rename('Buyer')), 'Of the file', 6)).toBe(true);
      expect(own(made(write('Noted')), 'Theirs', 6)).toBe(false);
    });

    it('also by the edits of a workbench of the model that is closed, but not of another model', () => {
      const [closed, edit] = [new OwnTexts('opened twice'), {}];
      closed.placed(edit, rename('Buyer'));
      const again = new OwnTexts('opened twice');
      expect(own(again, 'Buyer', 6)).toBe(false);
      closed.made(edit, 5);
      expect(own(again, 'Buyer', 6)).toBe(true);
      expect(own(again, 'Theirs', 6)).toBe(false);
      expect(own(ownTexts(), 'Buyer', 6)).toBe(false);
      closed.lost(7);
      expect(own(again, 'Theirs', 8)).toBe(true);
    });

    it('but not by those of the user before, also when they are answered after the session', () => {
      keepContentOf('alice');
      const [before, edit] = [new OwnTexts('opened by both'), {}];
      before.placed(edit, rename('Buyer'));
      before.made(edit, 5);
      const late = {};
      before.placed(late, rename('Customer'));
      keepContentOf(undefined);
      keepContentOf('bob');
      const next = new OwnTexts('opened by both');
      before.made(late, 7);
      before.lost(9);
      expect(['Buyer', 'Customer', 'Theirs'].map((name) => own(next, name, 10))).toEqual([
        false,
        false,
        false,
      ]);
    });

    it('whatever its name, when an answer was lost since the row was read', () => {
      const texts = made(rename('Buyer'));
      texts.lost(9);
      expect(own(texts, 'Of the lost edit', 10)).toBe(true);
      expect(own(texts, 'Of the lost edit', 11, 10)).toBe(false);
    });
  });
});
