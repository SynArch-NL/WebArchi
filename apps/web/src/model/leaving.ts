// What was typed or chosen in a field and is not applied yet when the field goes, for both shells
// (#571). A press on another object in a view changes the selection before the field loses the focus:
// the field leaves the page with what it holds, and React hears no blur of a field that it removes.
//
// - An edit is made only as the user goes to something else. It is then made once, for the object
//   that it was typed for, as leaving the field does in Archi's property sections
//   (PropertySectionTextControl applies on FocusOut).
// - What says that the user went is a place that changed: a choice of the user that decides which
//   fields show. The places are the address and the shell (`App.tsx`), the selection as the user
//   made it (`useUserSelection`), the tab of the panel or the sheet, the object of a sheet over the
//   page, and the open group of the default colours; a control that stays for several objects names
//   the one that it shows by `of`.
// - A field that goes while its places are as they were, or together with them, sends nothing and
//   says nothing. Its object was deleted, a read or a screen failed, the user may only read by now, or
//   the session ended or is another user's.
// - Whatever ended the typing before leaves nothing here: Enter, a blur, and Escape or back in the
//   touch shell. A text that a refusal gave back is not being typed either.
//
// The text fields (`model/draft.ts`), the number fields (`model/numberField.ts`), the colour pickers
// (`model/colourPicker.ts`), and the cells of the classic Properties tab leave by it.

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useEditingActions } from '../editing/EditingContext.tsx';
import { useBackLayer } from '../shells/backLayers.tsx';

/** A place as it is now: the user's choice, and whether the place itself still shows. */
interface PlaceNow {
  at: string;
  shows: boolean;
}

/** The places around a field, each with the choice that the field was drawn for. */
type Places = readonly { readonly now: PlaceNow; readonly at: string }[];

const PlacesContext = createContext<Places>([]);

/**
 * A place at the user's choice `at`. It knows another choice as it is drawn, so before the fields of
 * the choice before go; and it goes before the fields within it, as React ends what it takes away
 * from the outside in, so that a place that goes along with its fields tells of no choice.
 */
function usePlace(at: string): PlaceNow {
  const { current: now } = useRef<PlaceNow>({ at, shows: true });
  now.at = at;
  useLayoutEffect(() => {
    now.shows = true;
    return () => {
      now.shows = false;
    };
  }, [now]);
  return now;
}

/** Holds the fields that show for the user's choice `at`, which another choice leaves. */
export function Place({ at, children }: { readonly at: string; readonly children?: ReactNode }) {
  const outer = useContext(PlacesContext);
  const now = usePlace(at);
  const places = useMemo(() => [...outer, { now, at }], [outer, now, at]);
  return createElement(PlacesContext.Provider, { value: places }, children);
}

/**
 * The selection of a shell, and `made`: a key of the selection as the user made it, for the place
 * and the keys of its fields. What is left of that selection when an object goes, as one that another
 * tab deletes, is `kept`: the key stays, and so do the fields of the other objects, with what is
 * typed in them. The user's next selection has another key, also when it is of the same objects.
 * `keyOf` names an object, and is the same function at every render.
 */
export function useUserSelection<T>(keyOf: (object: T) => string): {
  readonly selection: readonly T[];
  readonly made: string;
  readonly select: (selection: readonly T[], kept?: boolean) => void;
} {
  const [{ selection, made }, setState] = useState<{
    readonly selection: readonly T[];
    readonly made: string;
    /** How often it was kept. */
    readonly times: number;
  }>({ selection: [], made: '', times: 0 });
  const select = useCallback(
    (next: readonly T[], kept = false) => {
      setState((before) =>
        kept
          ? { selection: next, made: before.made, times: before.times + 1 }
          : { ...before, selection: next, made: [before.times, ...next.map(keyOf)].join(' ') },
      );
    },
    [keyOf],
  );
  return { selection, made, select };
}

/**
 * Calls `leave` as the last render gave it, so with the object that the field was for, when the field
 * goes, or shows another object, because the user went to something else. It applies what is typed or
 * chosen, if anything is, as the edit of a field that goes (`EditingActions.leaving`). Answers a
 * function that does so at once.
 */
export function useLeaving(leave: () => void, of = ''): () => void {
  const { leaving } = useEditingActions();
  const outer = useContext(PlacesContext);
  const now = usePlace(of);
  const drawn = useRef<{ readonly last: () => void; readonly places: Places }>({
    last: leave,
    places: outer,
  });
  // Of a render, every cleanup comes before the effects: this one still finds what the render before
  // left. A cleanup of a layout effect runs before the element leaves the page.
  useLayoutEffect(
    () => () => {
      const { last, places } = drawn.current;
      if (places.some((place) => place.now.shows && place.now.at !== place.at)) {
        leaving(last);
      }
    },
    [leaving, of],
  );
  useLayoutEffect(() => {
    drawn.current = { last: leave, places: [...outer, { now, at: of }] };
  });
  return () => {
    leaving(leave);
  };
}

/**
 * A field in which something is typed while `typed`: `leave` applies it, and `giveUp` ends the typing
 * without applying it. Back gives it up while the screen stays (#220). A move to another screen, such
 * as a view that opens by itself after the user created it, comes to the layers of back in the same
 * way, before the address is a place that changed, and leaves the field.
 */
export function useTyping(
  typed: boolean,
  { leave, giveUp }: { readonly leave: () => void; readonly giveUp: () => void },
): void {
  const leaveNow = useLeaving(leave);
  /** The address of the screen on which the typing began. */
  const screen = useRef('');
  useLayoutEffect(() => {
    if (typed) {
      screen.current = window.location.href;
    }
  }, [typed]);
  useBackLayer(typed, () => {
    if (window.location.href === screen.current) {
      giveUp();
    } else {
      leaveNow();
    }
  });
}
