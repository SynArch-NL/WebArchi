// What the web does by itself once the app-api answers again after a moment without an answer
// (#580). Two reads tell: the session's (session/SessionGate.tsx) and the open model's
// (model/OpenModel.tsx). While a later read of one of them fails, it is read again every
// `READ_AGAIN_MS`, and the open model's also at the answer of an edit or a change that the event
// stream tells (#607); when it is answered, every read that the screens show as failed is made again,
// once. The model tree, which reads outside a component, does its own part
// (workbench/tree/ModelTree.tsx); and when the model comes with another last change than the one known,
// everything of it is read again (editing/knownChange.ts).
//
// Besides these two reads only the event stream is tried again, 5 to 60 s apart (modelEvents.ts).
// Each try that is refused has the model read, and the open folders of the model tree that were read
// more than a minute ago, each once. So an app-api that starts gets a few calls from each page, and
// then what failed.

import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

/**
 * How long after a read of the session or of the open model that failed it is made again, while the
 * user looks at the page: so the page learns by itself that the app-api answers again. A user who
 * returns to the window has it made at once.
 */
export const READ_AGAIN_MS = 15_000;

/**
 * Makes the reads that the screens show as failed again: they would say otherwise until the user
 * next returns to the window. A read that is under way already, as those that the return to the
 * window started, is left to end.
 */
export function readFailedAgain(client: QueryClient): void {
  void client.refetchQueries(
    { type: 'active', predicate: ({ state }) => state.status === 'error' },
    { cancelRefetch: false },
  );
}

/**
 * Calls `then` when a later read that failed is answered: when `failed`, the `isRefetchError` of its
 * query, goes from true to false. A first read that is tried again counts as pending meanwhile, and
 * not as answered.
 */
export function useAnsweredAgain(failed: boolean, then: () => void): void {
  const before = useRef(failed);
  useEffect(() => {
    const answered = before.current && !failed;
    before.current = failed;
    if (answered) {
      then();
    }
  }, [failed, then]);
}
