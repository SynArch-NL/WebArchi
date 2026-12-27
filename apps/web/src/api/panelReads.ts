// What a panel, a list, or a dialog shows of its reads when one of them fails, for both shells
// (#596):
//
// - A first read that fails: the failure, as there is nothing else to show.
// - A later read with an answer about its object, that the user may not read it (403) or that it is
//   gone (404): that answer, and not the content from before.
// - A later read with no answer about its object, such as no connection, a 5xx, or a 429: the content
//   stays, with what is typed there, the focus, and a dialog that is open, and `KeptContent.tsx` says
//   below it that it may be out of date. So it does for every other refusal, such as a 400 or a 409: it
//   does not say that the object is gone or not for the user. A 401 is the session's, which takes the
//   screens away.
//
// After a 403 or a 404, a read without an answer does not bring the content back, whoever made the
// read that got it: the query client of the app remembers it for the query (`keepAnswer`).
//
// Nothing here reads again. A read that failed is made again as any read of the screens is: once
// the session or the open model is answered after a failure (`answeredAgain.ts`), when the user
// returns to the window, after an edit or a change by someone else that concerns it, and when it is
// next shown. The note goes with the answer.
//
// What stays may be old. An edit made on it that carries versions carries those that it shows, so that
// it conflicts with a change by someone else, and with an own edit that is not read yet when it would
// take that one back (`own-versions.ts` of `@webarchi/editing`); a field goes on showing what was
// applied in it until the read after it is answered (`model/appliedValue.ts`). An action that names its
// object by a number that another one can have by now waits for an answer (`users/IdentitiesDialog.tsx`).

import type { Query, UseQueryResult } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';

/** What this asks of a query. */
type Read = Pick<UseQueryResult, 'data' | 'error'>;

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

/** The last answer about its object that a query got, and how many contents it had got before that. */
const answers = new WeakMap<object, { readonly answer: Error; readonly contents: number }>();
/** The answer about its object that a query got before a failure without one, and not a content since. */
const answeredBefore = new WeakMap<Error, Error>();

/** Keeps what a failed read of a query says about its object, for the failures after it. */
export function keepAnswer(error: Error, query: Query<unknown, unknown, unknown>): void {
  const contents = query.state.dataUpdateCount;
  const last = answers.get(query);
  if (isAboutObject(error)) {
    answers.set(query, { answer: error, contents });
  } else if (last?.contents === contents) {
    answeredBefore.set(error, last.answer);
  }
}

function failureOf({ data, error }: Read): Error | undefined {
  if (data === undefined || error === null) {
    return error ?? undefined;
  }
  return isAboutObject(error) ? error : answeredBefore.get(error);
}

/** Whether the content of a read stays because a later read of it got no answer about its object. */
export const isUnanswered = (read: Read): boolean =>
  read.data !== undefined && read.error !== null && failureOf(read) === undefined;

/**
 * Why the content of a read that has one could not be read again, whatever the answer: for a dialog
 * that a panel opened, which leaves what an answer about the object means to the panel.
 */
export const laterFailures = ({ data, error }: Read): readonly Error[] =>
  data === undefined || error === null ? [] : [error];

/** What a panel shows of its reads: the first failure that takes its content's place, or none. */
export function panelReads(...reads: readonly Read[]): PanelReads {
  const failed = reads.map(failureOf).find((failure) => failure !== undefined);
  return {
    failed,
    unanswered: failed === undefined ? reads.flatMap(({ error }) => error ?? []) : [],
  };
}
