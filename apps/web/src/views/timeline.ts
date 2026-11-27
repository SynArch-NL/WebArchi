// The app's own timings in the browser's performance timeline (User Timing), which the
// measurements read (`pnpm measure:view`, `pnpm measure:drag`). Only the latest timing of each name
// is kept, so that the timeline does not grow over a session.

/** Times what ran from `start` until now as `name`, keeping only the latest timing of it. */
export function measuredSince(name: string, start: number): void {
  performance.clearMeasures(name);
  performance.measure(name, { start, end: performance.now() });
}

/**
 * The timings of an edit of a view (performance plan D6): from its release, or from the moment it
 * was asked for when no gesture made it, to its answer, and to the first read of the view shown
 * after that answer, which holds the edit. Both include the wait behind the view's edits before it
 * and the edit's preparation, such as ARM's: what the user waits for.
 */
export const EDIT_ANSWER_MEASURE = 'webarchi:edit-answer';
export const EDIT_SHOWN_MEASURE = 'webarchi:edit-shown';
