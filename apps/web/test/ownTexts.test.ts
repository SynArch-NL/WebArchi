// The texts that the user's own edits give, until what is read shows them (#663). What an editor makes
// of them is in `labelEditorEnds.test.tsx`.

import { describe, expect, it } from 'vitest';

import { OwnTexts } from '../src/editing/ownTexts.ts';

const CLIENT = { target: { kind: 'concept', id: 'client' }, field: 'name' } as const;
const NOTE = { target: { kind: 'component', id: 'note' }, field: 'content' } as const;
const expected = 'v1';
const rename = (name: string) =>
  ({ type: 'rename', target: CLIENT.target, name, expected }) as const;
const write = (content: string) =>
  ({ type: 'setContent', target: NOTE.target, content, expected }) as const;

describe('the texts of the own edits', () => {
  it('are those of each part of an edit, by their object', () => {
    const texts = new OwnTexts();
    texts.handedOver({ type: 'compound', operations: [rename('Customer'), write('Noted')] });
    expect(texts.of(CLIENT)).toBe('Customer');
    expect(texts.of(NOTE)).toBe('Noted');
    expect(texts.of({ ...CLIENT, target: { kind: 'concept', id: 'insurant' } })).toBeUndefined();
    texts.forget();
    expect(texts.of(CLIENT)).toBeUndefined();
  });

  it('go when their edit is not made, but not a later one of the same object', () => {
    const texts = new OwnTexts();
    const first = texts.handedOver(rename('Customer'));
    const second = texts.handedOver(rename('Customer'));
    first();
    expect(texts.of(CLIENT)).toBe('Customer');
    second();
    expect(texts.of(CLIENT)).toBeUndefined();
  });

  it('stay while their edit waits to be handed over, whatever is read meanwhile', () => {
    const texts = new OwnTexts();
    const over = texts.asked(CLIENT, 'Customer');
    texts.forget();
    expect(texts.of(CLIENT)).toBe('Customer');
    texts.handedOver(rename('Customer'));
    over();
    expect(texts.of(CLIENT)).toBe('Customer');
    texts.forget();
    expect(texts.of(CLIENT)).toBeUndefined();
  });
});
