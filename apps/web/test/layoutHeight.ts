// happy-dom lays nothing out, so every element is 0 px high. The tree's virtualiser reads the height
// of its rows (`offsetHeight`) and of its scroll element (`clientHeight` since
// @tanstack/virtual-core 3.19, `offsetHeight` before), and renders no row in a scroll element of
// 0 px. This gives every element the `offsetHeight` given, and the tree's scroll element, the
// element with a child of the role `tree`, the same `clientHeight`. The touch shell's pickers and
// lists are virtual too: their scroll element (`pickerBody`) gets that `clientHeight`, and their
// rows (`virtualRow`) the height of a row on a phone, 48 px, so that a list of a few dozen rows is
// in the page whole, as on a screen. Other elements keep a `clientHeight` of 0, as the view's zoom
// and fit centre on it.

import { afterAll, beforeAll } from 'vitest';

/** The height of a row of the touch shell's virtual lists on a phone. */
const TOUCH_ROW = 48;

/** Whether an element has a class of a CSS module by its local name (`_name_hash` in the tests). */
const hasClass = (element: HTMLElement, name: string) =>
  [...element.classList].some((each) => each === name || each.startsWith(`_${name}_`));

const descriptorOf = (property: string) =>
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, property) ??
  Object.getOwnPropertyDescriptor(Element.prototype, property);

/** Gives every element of the tests of the calling file this height in pixels, as above. */
export function useLayoutHeight(height: number): void {
  const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  beforeAll(() => {
    const inherited = descriptorOf('clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement): number {
        return hasClass(this, 'virtualRow') ? TOUCH_ROW : height;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement): number {
        if (this.querySelector(':scope > [role="tree"]') !== null || hasClass(this, 'pickerBody')) {
          return height;
        }
        return (inherited?.get?.call(this) as number | undefined) ?? 0;
      },
    });
  });
  afterAll(() => {
    for (const [property, original] of [
      ['offsetHeight', offsetHeight],
      ['clientHeight', clientHeight],
    ] as const) {
      if (original === undefined) {
        Reflect.deleteProperty(HTMLElement.prototype, property);
      } else {
        Object.defineProperty(HTMLElement.prototype, property, original);
      }
    }
  });
}
