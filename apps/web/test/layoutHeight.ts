// happy-dom lays nothing out, so every element is 0 px high. The tree's virtualiser reads the height
// of its rows (`offsetHeight`) and of its scroll element (`clientHeight` since
// @tanstack/virtual-core 3.19, `offsetHeight` before), and renders no row in a scroll element of
// 0 px. This gives every element the `offsetHeight` given, and the tree's scroll element, the
// element around the one with the role `tree`, the same `clientHeight`. Other elements keep a
// `clientHeight` of 0, as the view's zoom and fit centre on it.

import { afterAll, beforeAll } from 'vitest';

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
      get: () => height,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement): number {
        if (this.firstElementChild?.getAttribute('role') === 'tree') {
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
