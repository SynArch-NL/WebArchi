// @vitest-environment happy-dom

// The rule of the touch shell's moves of the focus that wait (#262): a field that took the focus
// meanwhile keeps it; anything else lets the move take place.

import { afterEach, describe, expect, it } from 'vitest';

import { focusIsFree, focusNow } from '../src/touch/focusMoves.ts';

/** An element of the page, by its markup, which can take the focus. */
function element(markup: string): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  const made = holder.firstElementChild;
  if (!(made instanceof HTMLElement)) {
    throw new Error(`No element of ${markup}`);
  }
  document.body.append(made);
  return made;
}

afterEach(() => {
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.replaceChildren();
});

describe('a move of the focus that waited', () => {
  it('takes place when the focus is where it was, fell to the body, or went to no field', () => {
    const bar = element('<button type="button">Details</button>');
    bar.focus();
    const from = focusNow();
    expect(from).toBe(bar);
    expect(focusIsFree(from)).toBe(true);
    // The bar gave way: the focus fell to the body.
    bar.remove();
    expect(focusIsFree(from)).toBe(true);
    // A closed menu gave the focus back to the canvas.
    const canvas = element('<div tabindex="0">The view</div>');
    canvas.focus();
    expect(focusIsFree(from)).toBe(true);
  });

  it('leaves the focus in a field that took it meanwhile', () => {
    const bar = element('<button type="button">Details</button>');
    bar.focus();
    const from = focusNow();
    for (const markup of [
      '<input type="number" aria-label="Rows per Column">',
      '<textarea aria-label="Documentation"></textarea>',
      '<select aria-label="Specialization"><option>(none)</option></select>',
      '<div contenteditable="true">A label</div>',
    ]) {
      const field = element(markup);
      field.focus();
      expect(focusIsFree(from), markup).toBe(false);
      field.remove();
    }
  });

  it('takes place when the field that held the focus at the start still holds it', () => {
    const field = element('<input aria-label="Name">');
    field.focus();
    expect(focusIsFree(focusNow())).toBe(true);
  });
});
