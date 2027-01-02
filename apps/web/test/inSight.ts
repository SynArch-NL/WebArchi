// What of the page is in sight in a test, for what the touch shell reads only while it shows
// (`src/touch/inSight.ts`). happy-dom and jsdom lay nothing out, so no part ever comes in sight in them: here
// all of the page is, but what is under `hidden`, and what a test says is scrolled away.

import { act } from '@testing-library/react';

const observers = new Set<FakeIntersectionObserver>();
const nothing = () => false;
/** Whether a part is scrolled out of sight. */
let scrolledAway: (part: Element) => boolean = nothing;

const isInSight = (part: Element) =>
  part.isConnected && part.closest('[hidden]') === null && !scrolledAway(part);

/** Tells of a part once it is observed, and after that when it comes in sight or goes out of it. */
class FakeIntersectionObserver {
  private readonly parts = new Map<Element, boolean>();
  private readonly hiding = new MutationObserver(() => {
    act(() => {
      this.look();
    });
  });

  private readonly tell: (seen: readonly { isIntersecting: boolean }[]) => void;

  constructor(tell: (seen: readonly { isIntersecting: boolean }[]) => void) {
    this.tell = tell;
  }

  observe(part: Element): void {
    observers.add(this);
    this.hiding.observe(document, { attributeFilter: ['hidden'], subtree: true });
    this.parts.set(part, isInSight(part));
    this.tell([{ isIntersecting: isInSight(part) }]);
  }

  look(): void {
    for (const [part, before] of this.parts) {
      const now = isInSight(part);
      if (now !== before) {
        this.parts.set(part, now);
        this.tell([{ isIntersecting: now }]);
      }
    }
  }

  disconnect(): void {
    observers.delete(this);
    this.hiding.disconnect();
    this.parts.clear();
  }
}

/** Gives the page of every test file its observer (`setup.ts`). */
export function observeSight(): void {
  Object.assign(globalThis, { IntersectionObserver: FakeIntersectionObserver });
}

/** Scrolls the page so that these parts are out of sight, until the next call; none without them. */
export function scrollAway(away: (part: Element) => boolean = nothing): void {
  scrolledAway = away;
  act(() => {
    observers.forEach((observer) => {
      observer.look();
    });
  });
}
