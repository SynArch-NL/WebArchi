// The details sheet follows a swipe on its head below 1024 px (#226), as a phone's bottom sheets
// do: a finger moved up or down on the head drags the sheet between its three heights, folded (the
// head alone), expanded, and full (the screen under the bar, #229), and on its release the sheet
// settles on the nearest height, or on the next one in the direction of a flick. A tap, and a move
// too short or too sideways to be a swipe, are left to the head's own buttons. Whether the sheet
// is open stays its owner's (`onOpenChange`), as the head's button changes it, so that back (#220)
// and the rest follow it alike; whether an open sheet is full is the sheet's (`onFullChange`).

import { useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/**
 * The folded sheet's height, its head alone: `.sheet`'s `max-height` in `Touch.module.css`, which a
 * test holds equal. The browser answers a percentage of a computed `max-height` as it is, so the
 * heights are not read from the styles.
 */
export const FOLDED_HEIGHT = 56;
/** The expanded sheet's most, `.sheetOpen`'s `min(60%, 520px)`: a share of its container, and a cap. */
export const EXPANDED_SHARE = 0.6;
export const EXPANDED_MOST = 520;
/**
 * How far a finger moves, in pixels, before it swipes: a shorter move is a tap, beyond the browser's
 * own slop of a tap (Chromium's is 15 px), so that a tap on the head's button that wavers still
 * toggles it.
 */
export const SWIPE_SLOP = 16;
/** The speed of a flick, in pixels per millisecond, from which the sheet follows its direction. */
export const FLICK_SPEED = 0.5;
/** The time before the release over which the finger's speed is taken, in milliseconds. */
export const SPEED_WINDOW_MS = 100;

/** The expanded sheet's most height in a container of this height. */
export function expandedHeight(container: number): number {
  return Math.min(container * EXPANDED_SHARE, EXPANDED_MOST);
}

/** The sheet's heights, from the lowest: the head alone, expanded, and the screen under the bar. */
export type SheetHeight = 'folded' | 'expanded' | 'full';

/** Whether a move of a finger by (dx, dy) from where it went down is a swipe of the sheet. */
export function isSwipe(dx: number, dy: number): boolean {
  return Math.abs(dy) >= SWIPE_SLOP && Math.abs(dy) > Math.abs(dx);
}

/**
 * A place of the finger at a time, in milliseconds: the time of its event (`timeStamp`), not of its
 * handling, as the browser may hand several moves and the release over at once.
 */
export interface FingerAt {
  readonly y: number;
  readonly at: number;
}

/**
 * The finger's speed at its release, in pixels per millisecond, downward positive: over the places
 * within the window before the last one. A finger that rested before it lifted has none.
 */
export function speedOf(places: readonly FingerAt[]): number {
  const last = places.at(-1);
  if (last === undefined) {
    return 0;
  }
  const first = places.find((place) => last.at - place.at <= SPEED_WINDOW_MS) ?? last;
  return last.at > first.at ? (last.y - first.y) / (last.at - first.at) : 0;
}

/**
 * Where the sheet settles at this height and speed: a flick goes to the next height above or below
 * the one the finger dragged it to, and a release without one to the nearest height; on a tie, the
 * lower one. With two heights, folded and expanded, it is the rule of #226.
 */
export function settles(
  height: number,
  heights: Readonly<Record<SheetHeight, number>>,
  speed: number,
): SheetHeight {
  const order: readonly SheetHeight[] = ['folded', 'expanded', 'full'];
  if (Math.abs(speed) >= FLICK_SPEED) {
    if (speed < 0) {
      return order.find((each) => heights[each] > height) ?? 'full';
    }
    return [...order].reverse().find((each) => heights[each] < height) ?? 'folded';
  }
  return order.reduce((nearest, each) =>
    Math.abs(heights[each] - height) < Math.abs(heights[nearest] - height) ? each : nearest,
  );
}

/**
 * The heights that a release compares with the height the finger dragged the sheet to. The height
 * the swipe began at is the sheet's own height then. Expanded, when the swipe did not begin there,
 * is its most, unless the sheet stopped growing below the height dragged to, as its body is
 * shorter: then the body's height, at most. Full is the container's, whatever the body (#229).
 */
export function heightsOf({
  began,
  from,
  rendered,
  dragged,
  expanded,
  full,
}: {
  /** The height the swipe began at. */
  began: SheetHeight;
  /** The sheet's height when the swipe began. */
  from: number;
  /** The sheet's height as drawn at the release. */
  rendered: number;
  /** The height that the finger dragged the sheet to. */
  dragged: number;
  /** The expanded sheet's most height. */
  expanded: number;
  /** The full sheet's most height: its container's. */
  full: number;
}): Record<SheetHeight, number> {
  // A body shorter than the height dragged to ends the expanded sheet there.
  const body = rendered < dragged - 1 ? rendered : Number.POSITIVE_INFINITY;
  return {
    folded: FOLDED_HEIGHT,
    expanded: began === 'expanded' ? from : Math.min(expanded, body),
    full: began === 'full' ? from : Math.max(full, expanded),
  };
}

/** The sheet's swipe: the handlers of its head, and whether a finger swipes it now. */
export interface SheetSwipe {
  /** Whether a swipe drags the sheet now, which shows its body and lifts it over the view's controls. */
  readonly swiping: boolean;
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * The swipe of a sheet (`sheet`) by its head, while `enabled`, between folded, expanded (`open`),
 * and full (`full`), which `onOpenChange` and `onFullChange` make the sheet's state on the release.
 * The sheet's height follows the finger on the element itself, so that its body does not render for
 * every move.
 */
export function useSheetSwipe({
  enabled,
  open,
  full,
  sheet,
  onOpenChange,
  onFullChange,
}: {
  enabled: boolean;
  open: boolean;
  /** Whether the open sheet is full (#229). */
  full: boolean;
  sheet: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  onFullChange: (full: boolean) => void;
}): SheetSwipe {
  const [swiping, setSwiping] = useState(false);
  const finger = useRef<
    | {
        readonly id: number;
        readonly x: number;
        readonly y: number;
        readonly began: SheetHeight;
        readonly from: number;
        readonly expanded: number;
        readonly full: number;
        swiping: boolean;
        places: FingerAt[];
        height: number;
      }
    | undefined
  >(undefined);
  const end = () => {
    finger.current = undefined;
    sheet.current?.style.removeProperty('max-height');
    setSwiping(false);
  };
  return {
    swiping,
    onPointerDown: (event) => {
      const element = sheet.current;
      if (!enabled || !event.isPrimary || event.button !== 0 || element === null) {
        return;
      }
      const from = element.getBoundingClientRect().height;
      const container = element.parentElement?.clientHeight ?? 0;
      const expanded = Math.max(expandedHeight(container), FOLDED_HEIGHT);
      finger.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        began: open ? (full ? 'full' : 'expanded') : 'folded',
        from,
        expanded,
        full: Math.max(container, expanded),
        swiping: false,
        places: [{ y: event.clientY, at: event.timeStamp }],
        height: from,
      };
    },
    onPointerMove: (event) => {
      const now = finger.current;
      if (now?.id !== event.pointerId) {
        return;
      }
      // A mouse released outside the head before it swiped leaves no swipe behind.
      if (event.buttons === 0) {
        if (now.swiping) {
          end();
        } else {
          finger.current = undefined;
        }
        return;
      }
      const dx = event.clientX - now.x;
      const dy = event.clientY - now.y;
      if (!now.swiping) {
        if (!isSwipe(dx, dy)) {
          // A sideways move is no swipe, and leaves the finger to the head's buttons.
          if (Math.abs(dx) >= SWIPE_SLOP) {
            finger.current = undefined;
          }
          return;
        }
        // From here the head takes the finger's events, wherever it goes.
        now.swiping = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setSwiping(true);
      }
      const at = event.timeStamp;
      now.places = [
        ...now.places.filter((place) => at - place.at <= SPEED_WINDOW_MS),
        { y: event.clientY, at },
      ];
      now.height = Math.min(Math.max(now.from - dy, FOLDED_HEIGHT), now.full);
      sheet.current?.style.setProperty('max-height', `${String(now.height)}px`);
    },
    onPointerUp: (event) => {
      const now = finger.current;
      if (now?.id !== event.pointerId) {
        return;
      }
      if (now.swiping) {
        // No click toggles the button after a swipe: a finger that moved sends none, and the click
        // of a mouse goes to the head, which captured it.
        const speed = speedOf([...now.places, { y: event.clientY, at: event.timeStamp }]);
        const rendered = sheet.current?.getBoundingClientRect().height ?? now.height;
        const heights = heightsOf({
          began: now.began,
          from: now.from,
          rendered,
          dragged: now.height,
          expanded: now.expanded,
          full: now.full,
        });
        // Where the finger took the sheet, which a short body may have stopped below it.
        const height = settles(now.height, heights, speed);
        onOpenChange(height !== 'folded');
        onFullChange(height === 'full');
      }
      end();
    },
    onPointerCancel: (event) => {
      if (finger.current?.id === event.pointerId) {
        end();
      }
    },
  };
}
