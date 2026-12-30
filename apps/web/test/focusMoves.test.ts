// @vitest-environment happy-dom

// The rule of the web's moves of the focus that wait (#262): where the focus was, at the body, or
// where a menu that left gave it back, the move takes place; where the user moved it, it stays. And the
// focus that a press gives a view, with the mark by which the view gets no ring (#686).

import { afterEach, describe, expect, it } from 'vitest';

import { focusIsFree, focusNow, focusPressed, isField } from '../src/focusMoves.ts';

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
  it('takes place where the focus was, at the body, or where a menu gave it back', () => {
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

  it('leaves the focus where the user moved it while what held it stayed', () => {
    const button = element('<button type="button">New</button>');
    button.focus();
    const from = focusNow();
    // A row's menu, opened meanwhile.
    const item = element('<div role="menuitem" tabindex="-1">Move Up</div>');
    item.focus();
    expect(focusIsFree(from)).toBe(false);
  });

  it('leaves the focus in a field that took it, also once what held it left', () => {
    for (const leaves of [false, true]) {
      const bar = element('<button type="button">Details</button>');
      bar.focus();
      const from = focusNow();
      if (leaves) {
        bar.remove();
      }
      for (const markup of [
        '<input type="number" aria-label="Rows per Column">',
        '<textarea aria-label="Documentation"></textarea>',
        '<select aria-label="Specialization"><option>(none)</option></select>',
        '<div contenteditable="true">A label</div>',
      ]) {
        const field = element(markup);
        field.focus();
        expect(focusIsFree(from), `${markup}, the bar ${leaves ? 'gone' : 'kept'}`).toBe(false);
        field.remove();
      }
      bar.remove();
    }
  });

  it('takes place when the field that held the focus at the start still holds it', () => {
    const field = element('<input aria-label="Name">');
    field.focus();
    expect(focusIsFree(focusNow())).toBe(true);
  });

  it('tells a field from anything else', () => {
    expect(isField(element('<input>'))).toBe(true);
    expect(isField(element('<div contenteditable="false">Text</div>'))).toBe(false);
    expect(isField(element('<button type="button">Go</button>'))).toBe(false);
  });
});

describe('a press on a view (#686)', () => {
  it('gives it the focus, and takes it from a field, which applies its text then', () => {
    const view = element('<div tabindex="0">The view</div>');
    const field = element('<input aria-label="Name">');
    let applied = 0;
    field.addEventListener('blur', () => {
      applied += 1;
    });
    field.focus();
    focusPressed(view);
    expect(document.activeElement).toBe(view);
    expect(applied).toBe(1);
  });

  it('marks the view for as long as it has the focus, so that it shows no ring', () => {
    const view = element('<div tabindex="0">The view</div>');
    const button = element('<button type="button">New</button>');
    focusPressed(view);
    focusPressed(view);
    expect(view.dataset.focusFromPress).toBe('');
    button.focus();
    expect(view.dataset.focusFromPress).toBeUndefined();
    // By the keys: with a ring.
    view.focus();
    expect(view.dataset.focusFromPress).toBeUndefined();
    // A press on a view that had the focus by the keys takes the ring away.
    focusPressed(view);
    expect(view.dataset.focusFromPress).toBe('');
  });

  it('keeps the mark while the window has lost the focus, and drops it at the next move', () => {
    const view = element('<div tabindex="0">The view</div>');
    const button = element('<button type="button">New</button>');
    focusPressed(view);
    // The window's: the view stays the page's active element.
    view.dispatchEvent(new FocusEvent('blur'));
    expect(document.activeElement).toBe(view);
    expect(view.dataset.focusFromPress).toBe('');
    button.focus();
    expect(view.dataset.focusFromPress).toBeUndefined();
  });
});
