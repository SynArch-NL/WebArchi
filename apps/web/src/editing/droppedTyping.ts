// The notice of what was typed or chosen in a field and dropped (decided by the owner on 2026-12-28,
// #571): a field that goes for another reason than a move of the user sends nothing
// (`model/leaving.ts`), and one short notice of the editing says what went with it, so that the user can
// type it again. What goes at once, in one change of the screen, is told in one notice.
//
// The notices go with the open model. When the user lost the model itself, the library tells of the text
// beside that (`model/lostAccess.ts`). A screen that failed says itself that a text is lost (#328), and
// after the end of a session, or a change of its user, nothing is told: the text was that user's.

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

/** What the open model dropped last, until the user puts a notice away. */
let last: readonly Typing[] | undefined;
export const forgetDropped = (): void => {
  last = undefined;
};
forgetAtSessionEnd(forgetDropped);

/** What the open model dropped last, for the library. */
export const lastDropped = (): readonly Typing[] | undefined => last;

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

/** Answers what takes in a text that is dropped, and has `notify` tell of those that go at once. */
export function useDroppedTyping(notify: (text: string) => void): (typing: Typing) => void {
  const { t } = useTranslation();
  const [session] = useState(sessionNow);
  const together = useRef<Typing[]>([]);
  const [times, setTimes] = useState(0);
  useEffect(forgetDropped, []);
  useEffect(() => {
    if (together.current.length > 0) {
      notify(droppedNotice(together.current, t));
      together.current = [];
    }
  }, [times, notify, t]);
  return useCallback(
    (typing: Typing) => {
      if (sessionNow() === session) {
        together.current.push(typing);
        last = together.current;
        setTimes((before) => before + 1);
      }
    },
    [session],
  );
}
