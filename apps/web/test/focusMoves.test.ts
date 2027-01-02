// @vitest-environment happy-dom

// The rule of the web's moves of the focus that wait (#262): where the focus was, at the body, or
// where a menu that left gave it back, the move takes place; where the user moved it, it stays. And the
// focus that a press gives a view, with the mark by which a view gets no ring for a focus that a press
// brought, whoever gave it (#686).

import { afterEach, describe, expect, it } from 'vitest';

import {
  focusIsFree,
  focusNow,
  focusPressed,
  isField,
  markPressedFocus,
} from '../src/focusMoves.ts';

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

  it('takes the ring of a view that had the focus by the keys', () => {
    const view = element('<div tabindex="0">The view</div>');
    view.focus();
    expect(view.dataset.focusFromPress).toBeUndefined();
    focusPressed(view);
    expect(view.dataset.focusFromPress).toBe('');
  });
});

describe('the ring of a view, which the mark of a press takes away (#686)', () => {
  /** A view that is marked by the rule, with a button beside it; the last call ends the rule. */
  let end: () => void = () => undefined;
  afterEach(() => {
    end();
  });
  function marked() {
    const view = element('<div tabindex="0">The view</div>');
    const button = element('<button type="button">New</button>');
    end = markPressedFocus(view);
    const press = (on: HTMLElement) => {
      on.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    };
    const key = (on: HTMLElement) => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    };
    return { view, button, press, key, isMarked: () => view.dataset.focusFromPress !== undefined };
  }

  it('is not shown from a press on the view until the focus goes elsewhere', () => {
    const { view, button, press, key, isMarked } = marked();
    press(view);
    focusPressed(view);
    // Another press, and the keys of the view.
    press(view);
    focusPressed(view);
    key(view);
    expect(isMarked()).toBe(true);
    button.focus();
    expect(isMarked()).toBe(false);
    // By the keys, which moved the focus there last.
    view.focus();
    expect(isMarked()).toBe(false);
  });

  it('is not shown when a script gives the view the focus after a press elsewhere, and is after a key', () => {
    const { view, button, press, key, isMarked } = marked();
    // As a menu does, whose entry was chosen with the mouse, and then one by Enter or closed by Escape.
    button.focus();
    press(button);
    view.focus();
    expect(isMarked()).toBe(true);
    button.focus();
    key(button);
    view.focus();
    expect(isMarked()).toBe(false);
  });

  it('is not shown after typing in a field that a press opened, and is after Tab there', () => {
    const { view, press, isMarked } = marked();
    const field = element('<textarea aria-label="Label"></textarea>');
    press(view);
    focusPressed(view);
    for (const [key, marks] of [
      ['Enter', true],
      ['Tab', false],
    ] as const) {
      field.focus();
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      view.focus();
      expect(isMarked(), key).toBe(marks);
    }
  });

  it('is known of a press or a key that goes no further on the page', () => {
    const { view, button, press, key, isMarked } = marked();
    const stop = (event: Event) => {
      event.stopPropagation();
    };
    button.addEventListener('pointerdown', stop);
    button.addEventListener('keydown', stop);
    button.focus();
    press(button);
    view.focus();
    expect(isMarked()).toBe(true);
    button.focus();
    key(button);
    view.focus();
    expect(isMarked()).toBe(false);
  });

  it('comes not back with a window that lost the focus and has it again', () => {
    const { view, button, press, key, isMarked } = marked();
    press(view);
    focusPressed(view);
    // The keys that go to another window: the view stays the page's active element.
    key(view);
    view.dispatchEvent(new FocusEvent('blur'));
    expect(document.activeElement).toBe(view);
    view.dispatchEvent(new FocusEvent('focus'));
    expect(isMarked()).toBe(true);
    button.focus();
    expect(isMarked()).toBe(false);
  });

  it('is left to the browser once the view is gone', () => {
    const { view, press, isMarked } = marked();
    end();
    press(view);
    view.focus();
    expect(isMarked()).toBe(false);
  });
});
