// The notice of what was typed or chosen in a field and dropped (decided by the owner on 2026-12-28,
// #571): a field that goes for another reason than a move of the user sends nothing
// (`model/leaving.ts`), and one short notice of the editing says what went with it, so that the user can
// type it again. What goes at once, in one change of the screen, is told in one notice.
//
// The notices go with the open model. What was dropped as the model itself closed shows in none, so its
// editing leaves it for the screen that comes next, which takes it once and tells it: the library of
// either shell (`model/lostAccess.ts`), or the editing of the next model. When the user lost the model,
// the library also tells what its notices still did, as the user did not leave them. A screen that
// failed says itself that a text is lost (#328), and takes it. After the end of a session, or a change
// of its user, nothing is told: the text was that user's.

import type { TFunction } from 'i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { forgetAtSessionEnd } from '../browserStorage.ts';
import { sessionNow } from '../session/session.ts';

/** What is typed or chosen in a field and not entered yet, with the label of the field. */
export interface Typing {
  readonly field: string;
  readonly text: string;
}

/** The most characters of a text that a notice shows. */
export const SHOWN_TYPING_LENGTH = 80;

/** What the editing of a model leaves as it closes, until the screen that comes next takes it. */
let left:
  | {
      readonly modelId: string;
      /** What its notices that still showed told as dropped there. */
      readonly shown: readonly Typing[];
      /** What was dropped there, and no notice told. */
      readonly untold: readonly Typing[];
    }
  | undefined;
forgetAtSessionEnd(() => {
  left = undefined;
});

/**
 * What the model that closed last leaves to tell, once: what no notice told there, and also what its
 * notices still showed when it is the model `lost`, whose access the user lost.
 */
export function takeDropped(lost?: string): readonly Typing[] {
  const taken = left;
  left = undefined;
  return taken === undefined
    ? []
    : [...(taken.modelId === lost ? taken.shown : []), ...taken.untold];
}

/** The notice of what was dropped: each field with its text, on one line and cut when it is long. */
export function droppedNotice(dropped: readonly Typing[], t: TFunction): string {
  const what = dropped.map(({ field, text }) => {
    // Counted in code points, so that no character is cut in two.
    const characters = Array.from(text.replace(/\s+/g, ' ').trim());
    const cut = characters.length > SHOWN_TYPING_LENGTH;
    return t('editing.typing', {
      field: field.replace(/:$/, ''),
      text: `${characters.slice(0, SHOWN_TYPING_LENGTH).join('')}${cut ? '…' : ''}`,
    });
  });
  return t('editing.typingDropped', { what: what.join(', ') });
}

/**
 * Answers what takes in a text that the open model drops, and has `notify` tell of those that go at
 * once, with the texts. `shown` answers those whose notice still shows.
 */
export function useDroppedTyping(
  modelId: string,
  notify: (text: string, dropped?: readonly Typing[]) => void,
  shown: () => readonly Typing[],
): (typing: Typing) => void {
  const { t } = useTranslation();
  const [session] = useState(sessionNow);
  const untold = useRef<Typing[]>([]);
  const [times, setTimes] = useState(0);
  useEffect(() => {
    // Of the model before, so without the texts: this model dropped none of them.
    const before = takeDropped();
    if (before.length > 0) {
      notify(droppedNotice(before, t));
    }
    return () => {
      if (sessionNow() === session) {
        left = { modelId, shown: shown(), untold: untold.current };
      }
      // A refusal answered later is told nowhere (#415): nothing reads what it still adds here.
      untold.current = [];
    };
  }, [modelId, notify, shown, session, t]);
  useEffect(() => {
    if (untold.current.length > 0) {
      notify(droppedNotice(untold.current, t), untold.current);
      untold.current = [];
    }
  }, [times, notify, t]);
  return useCallback(
    (typing: Typing) => {
      if (sessionNow() === session) {
        untold.current.push(typing);
        setTimes((before) => before + 1);
      }
    },
    [session],
  );
}
