// What a panel, a list, or a dialog shows of its reads when one of them fails, for both shells
// (#596):
//
// - A first read that fails: the failure, as there is nothing else to show.
// - A later read with an answer about its object, that the user may not read it (403) or that it is
//   gone (404): that answer, and not the content from before.
// - A later read with no answer about its object, such as no connection, a 5xx, or a 429: the content
//   stays, with what is typed there, the focus, and a dialog that is open, and `KeptContent.tsx` says
//   below it that it may be out of date. A 401 is the session's, which takes the screens away.
//
// Nothing here reads again. A read that failed is made again as any read of the screens is: once
// the session or the open model is answered after a failure (`answeredAgain.ts`), when the user
// returns to the window, after an edit or a change by someone else that concerns it, and when it is
// next shown. The note goes with the answer.
//
// What stays may be old. An edit made on it carries the versions that it shows, as ever, so the
// app-api refuses it when they are not the stored ones. An action that names its object by a number
// that another one can have by now waits for an answer (`users/IdentitiesDialog.tsx`).

import type { UseQueryResult } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';

/** What this asks of a query. */
type Read = Pick<UseQueryResult<object>, 'data' | 'error'>;

/** What a panel shows of its reads besides their content. */
export interface PanelReads {
  /** Shown in place of the content. */
  readonly failed: Error | undefined;
  /** Why the content that stays could not be read again; empty when all of it could. */
  readonly unanswered: readonly Error[];
}

/** Whether a failure answers about the object that was asked for: not for the user, or gone. */
const isAboutObject = (error: Error) =>
  error instanceof AppApiError && (error.status === 403 || error.status === 404);

/**
 * The content that an answer about its object overtook, with that answer: a read after it that gets
 * no answer at all does not bring the content back.
 */
const overtaken = new WeakMap<object, Error>();

function failureOf({ data, error }: Read): Error | undefined {
  if (data === undefined) {
    return error ?? undefined;
  }
  if (error === null) {
    // Answered again, perhaps with the same content, which keeps its identity then.
    overtaken.delete(data);
    return undefined;
  }
  if (isAboutObject(error)) {
    overtaken.set(data, error);
  }
  return overtaken.get(data);
}

/** What a panel shows of its reads: the first failure that takes its content's place, or none. */
export function panelReads(...reads: readonly Read[]): PanelReads {
  const failed = reads.map(failureOf).find((failure) => failure !== undefined);
  return {
    failed,
    unanswered: failed === undefined ? reads.flatMap(({ error }) => error ?? []) : [],
  };
}
