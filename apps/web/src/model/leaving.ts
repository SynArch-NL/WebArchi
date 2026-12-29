// What was typed or chosen in a field and is not applied yet when the field goes, for both shells
// (#571). Where a press changes the selection before the field loses the focus, the field leaves the page
// with what it holds, and React hears no blur of a field that it removes.
//
// - An edit is made only as the user goes to something else. It is then made once, for the object
//   that it was typed for, as leaving the field does in Archi's property sections
//   (PropertySectionTextControl applies on FocusOut).
// - What says that the user went is a place that changed: a choice of the user that decides which
//   fields show. The places are the address and the shell (`App.tsx`), the selection as the user
//   made it (`useUserSelection`), the tab of the panel or the sheet, the object of a sheet over the
//   page, the label that is edited in a view, and the open group of the default colours; a control that
//   stays for several objects names the one that it shows by `of`.
// - A press on the diagram leaves the focused field in both shells, though the engine keeps the browser
//   from moving the focus there (#663): the host of the diagram moves the focus itself, also for a press
//   that then moves or pinches the view. The touch shell does so before the engine takes the press
//   (`TouchView.tsx`), so the field applies by its blur. In the classic shell the engine takes the press
//   first (`ViewEditor.tsx`): one on another figure changes the selection, and the field goes with it.
// - The dock of the classic shell takes the panel of a view out of the page before React ends what is
//   in it, so the editor of a label hears a blur there, and its text counts as one that was entered.
// - What the app does by itself is no such choice: it goes from a view that is gone (`navigate`),
//   takes what is gone out of the selection, follows a new ID, or selects a new object or opens a new view
//   once that is there, which it does only when the user did not go on since (`wentOn.ts`, #602).
// - A field that goes while its places are as they were, or together with them, sends nothing. A short
//   notice says that what was typed there was dropped, and what it was (decided by the owner on
//   2026-12-28, `editing/droppedTyping.ts`): its object was deleted, the user may only read by now or
//   not even that, or the app moved. When the screen failed, the session ended, or it is another user's,
//   the notices go too, and nothing is told here. Of what was entered in a panel that waits (next), the
//   sign-in screen says that it may not be stored, but not what it was (#612).
// - Nothing applies in a panel that could not be read again (`KeptContent.tsx`, #596). It keeps its
//   fields: one that still has the focus is typed in again after the next answer. What was left there
//   (a blur, Enter, the choice of a picker) is done with once the panel is read again and no own edit is
//   under way, or as its field goes after the answer, as the user went to something else already. It
//   applies then when the stored value is still the one that it was typed or chosen over. Otherwise, as
//   after someone else's change or a newer edit of the user's own, it is dropped with that notice, and the
//   field shows the stored value. A field that goes before the answer drops what it holds too, also when
//   the user went to something else.
// - It is sent at the version that it was typed on, as ever. So another change of its object meanwhile is a
//   conflict with its message.
// - Whatever ended the typing before leaves nothing here, and no notice: Enter, a blur, and Escape or
//   back in the touch shell, but those two tell of a text that was left and still waits. A text that a
//   refusal gave back is not being typed either.
//
// The text fields (`model/draft.ts`), the number fields (`model/numberField.ts`), the colour pickers
// (`model/colourPicker.ts`), the cells of the classic Properties tab, the rename in the model tree
// (`model/treeRename.ts`), and the editor of a label in a view (`views/LabelEditor.tsx`) leave by it.

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { Typing } from '../editing/droppedTyping.ts';
import { useEditingActions, useEditingRest } from '../editing/EditingContext.tsx';
import { useKept } from '../KeptContent.tsx';
import { wentByItself } from '../routing.ts';
import { useBackLayer } from '../shells/backLayers.tsx';
import { userWentOn } from './wentOn.ts';

/** A place as it is now: the user's choice, and whether the place itself still shows. */
interface PlaceNow {
  at: unknown;
  shows: boolean;
}

/** The places around a field, each with the choice that the field was drawn for. */
type Places = readonly { readonly now: PlaceNow; readonly at: unknown }[];

const PlacesContext = createContext<Places>([]);

/**
 * A place at the user's choice `at`. It knows another choice as it is drawn, so before the fields of
 * the choice before go; and it goes before the fields within it, as React ends what it takes away
 * from the outside in, so that a place that goes along with its fields tells of no choice.
 */
function usePlace(at: unknown): PlaceNow {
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
 * object, and is the same function at every render. `closes` when nothing selected is a sheet that closed,
 * by which the user went to nothing else (`wentOn.ts`).
 */
export function useUserSelection<T>(
  keyOf: (object: T) => string,
  closes = false,
): {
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
      if (!kept && (next.length > 0 || !closes)) {
        userWentOn();
      }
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
    [keyOf, closes],
  );
  return { selection, made, fields, select };
}

/** A field as its last render gave it, so with the object that it was for. */
export interface LeftField {
  /** What is typed or chosen in it and would be an edit; nothing when it would be none. */
  readonly held: () => Typing | undefined;
  /** Applies that. */
  readonly leave: () => void;
  /** Ends it without applying it, so that the field shows the stored value. */
  readonly giveUp: () => void;
  /** Whether the user left it while the panel could not be read again, so that it did not apply (#596). */
  readonly left: () => boolean;
  /** Whether the value that it was typed or chosen over is still the stored one. */
  readonly stands: () => boolean;
}

/**
 * Applies what a field holds when the field goes, or shows another object (`of`), because the user went
 * to something else, as the edit of a field that goes (`EditingActions.leaving`). When the field goes for
 * another reason, or in a panel that could not be read again, a notice says that it is dropped. What was
 * left in such a panel ends as the panel is read again, or as its field goes after that (see the header).
 * Answers what gives the field up, with that notice for what was left.
 */
export function useLeaving(field: LeftField, of?: unknown): () => void {
  const { leaving, dropTyping, mayBeLost, mayEdit, atRest } = useEditingActions();
  const outer = useContext(PlacesContext);
  const kept = useKept();
  useEditingRest();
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
      const applies = last.left()
        ? last.stands()
        : places.some((place) => place.now.shows && place.now.at !== place.at);
      if (applies && !waits) {
        leaving(last.leave, typing);
      } else {
        dropTyping(typing);
        if (last.left()) {
          // Entered, and not only typed: at the end of the session, the sign-in screen tells (#612).
          mayBeLost();
        }
      }
    },
    [leaving, dropTyping, mayBeLost, of],
  );
  useLayoutEffect(() => {
    drawn.current = { last: field, places: [...outer, { now, at: of }], kept };
  });
  const giveUp = () => {
    const typing = field.left() ? field.held() : undefined;
    if (typing !== undefined) {
      dropTyping(typing);
    }
    field.giveUp();
  };
  // At rest, what is read is what is stored: an own edit still under way can be of the same value.
  useEffect(() => {
    if (kept || !field.left() || !atRest()) {
      return;
    }
    const typing = field.held();
    if (typing !== undefined && mayEdit() && field.stands()) {
      leaving(field.leave, typing);
    } else {
      giveUp();
    }
  });
  return giveUp;
}

/**
 * A field that is only a part of a component for as long as this shows, such as a cell of its table;
 * `of` is another one for each edit in it.
 */
export function Leave({ of, ...field }: LeftField & { readonly of?: unknown }) {
  useLeaving(field, of);
  return null;
}

/**
 * A field in which something is typed while `typed`. Back gives it up while the screen stays (#220). A
 * move to another screen, such as a view that a link opens, comes to the layers of back in the same way,
 * before the address is a place that changed, and leaves the field. A move of the app itself does neither:
 * the typing goes on where its sheet stays, as that of an object over a view that is gone. Answers what
 * gives a typing up, as Escape does.
 */
export function useTyping(typed: boolean, field: LeftField): () => void {
  const { leaving } = useEditingActions();
  const giveUp = useLeaving(field);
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
  return () => {
    if (typed) {
      giveUp();
    }
  };
}
