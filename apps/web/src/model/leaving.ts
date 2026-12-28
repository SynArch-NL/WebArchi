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
// - What the app does by itself is no such choice: it goes from a view that is gone (`navigate`),
//   takes what is gone out of the selection, follows a new ID, or selects a new object once it shows.
//   That last one still takes the user's own selection away, and what is typed there with it (#602).
// - A field that goes while its places are as they were, or together with them, sends nothing. A short
//   notice says that what was typed there was dropped, and what it was (decided by the owner on
//   2026-12-28, `editing/droppedTyping.ts`): its object was deleted, the user may only read by now or
//   not even that, or the app moved. When the screen failed, the session ended, or it is another user's,
//   the notices go too, and nothing is told here.
// - So does a field that goes, for whatever reason, while its panel could not be read again
//   (`KeptContent.tsx`, #596): nothing can be changed there. The panel keeps its fields until then.
// - Whatever ended the typing before leaves nothing here, and no notice: Enter, a blur, and Escape or
//   back in the touch shell. A text that a refusal gave back is not being typed either.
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

import type { Typing } from '../editing/droppedTyping.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { useKept } from '../KeptContent.tsx';
import { wentByItself } from '../routing.ts';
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
 * and the keys of its fields. A selection that the app makes by itself is `kept`: the key stays, and
 * so do the fields of the objects that are left when one goes, as one that another tab deletes, with
 * what is typed in them. The user's next selection has another key, also when it is of the same
 * objects. `fields` is `made`, but another key when nothing is left of the selection before, as when a
 * new object is selected: for fields that no key of the object shown tells apart. `keyOf` names an
 * object, and is the same function at every render.
 */
export function useUserSelection<T>(keyOf: (object: T) => string): {
  readonly selection: readonly T[];
  readonly made: string;
  readonly fields: string;
  readonly select: (selection: readonly T[], kept?: boolean) => void;
} {
  const [{ selection, made, fields }, setState] = useState<{
    readonly selection: readonly T[];
    readonly made: string;
    readonly fields: string;
    /** How often it was kept. */
    readonly times: number;
  }>({ selection: [], made: '', fields: '', times: 0 });
  const select = useCallback(
    (next: readonly T[], kept = false) => {
      setState((before) => {
        const keys = next.map(keyOf);
        if (!kept) {
          const key = [before.times, ...keys].join(' ');
          return { ...before, selection: next, made: key, fields: key };
        }
        const times = before.times + 1;
        const left = before.selection.some((each) => keys.includes(keyOf(each)));
        return {
          ...before,
          selection: next,
          fields: left ? before.fields : `kept ${times}`,
          times,
        };
      });
    },
    [keyOf],
  );
  return { selection, made, fields, select };
}

/** A field as its last render gave it, so with the object that it was for. */
interface LeftField {
  /** What is typed or chosen in it and would be an edit; nothing when it would be none. */
  readonly held: () => Typing | undefined;
  /** Applies that. */
  readonly leave: () => void;
}

/**
 * Applies what a field holds when the field goes, or shows another object, because the user went to
 * something else, as the edit of a field that goes (`EditingActions.leaving`). When the field goes for
 * another reason, or in a panel that could not be read again, a notice says that it is dropped.
 */
export function useLeaving(field: LeftField, of = ''): void {
  const { leaving, dropTyping } = useEditingActions();
  const outer = useContext(PlacesContext);
  const kept = useKept();
  const now = usePlace(of);
  const drawn = useRef<{
    readonly last: LeftField;
    readonly places: Places;
    readonly kept: boolean;
  }>({ last: field, places: outer, kept });
  // Of a render, every cleanup comes before the effects: this one still finds what the render before
  // left. A cleanup of a layout effect runs before the element leaves the page.
  useLayoutEffect(
    () => () => {
      const { last, places, kept: waits } = drawn.current;
      const typing = last.held();
      if (typing === undefined) {
        return;
      }
      if (!waits && places.some((place) => place.now.shows && place.now.at !== place.at)) {
        leaving(last.leave, typing);
      } else {
        dropTyping(typing);
      }
    },
    [leaving, dropTyping, of],
  );
  useLayoutEffect(() => {
    drawn.current = { last: field, places: [...outer, { now, at: of }], kept };
  });
}

/**
 * A field in which something is typed while `typed`; `giveUp` ends the typing without applying it.
 * Back gives it up while the screen stays (#220). A move to another screen, such as a view that opens
 * after the user created it, comes to the layers of back in the same way, before the address is a
 * place that changed, and leaves the field. A move of the app itself does neither: the typing goes on
 * where its sheet stays, as that of an object over a view that is gone.
 */
export function useTyping(
  typed: boolean,
  { giveUp, ...field }: LeftField & { readonly giveUp: () => void },
): void {
  const { leaving } = useEditingActions();
  useLeaving(field);
  /** The address of the screen on which the typing began. */
  const screen = useRef('');
  useLayoutEffect(() => {
    if (typed) {
      screen.current = window.location.href;
    }
  }, [typed]);
  useBackLayer(typed, () => {
    if (wentByItself()) {
      screen.current = window.location.href;
      return;
    }
    const typing = window.location.href === screen.current ? undefined : field.held();
    if (typing === undefined) {
      giveUp();
    } else {
      leaving(field.leave, typing);
    }
  });
}
