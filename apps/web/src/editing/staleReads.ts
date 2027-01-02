// The reads that the edits made stale and that are still to be read again, and what scopes them
// (`EditingContext.tsx`): several edits make one read.

import type { ReadKind, ReadsChanged } from '@webarchi/editing';

/** The reads marked stale by the edits since the last flush, and what scopes them. */
export interface Stale {
  readonly kinds: ReadonlySet<ReadKind>;
  /** The views whose reads can have changed, when not every view's. */
  readonly views: ReadonlySet<string>;
  readonly allViews: boolean;
  /** Whether every edit since the last flush only confirms a gesture. */
  readonly confirmsOnly: boolean;
  /** Whether an edit changed a relationship (#609). */
  readonly relationships?: boolean;
}

/** What is stale already, if anything, and what is so now. */
export const staleTogether = (before: Stale | undefined, now: Stale): Stale =>
  before === undefined
    ? now
    : {
        kinds: new Set([...before.kinds, ...now.kinds]),
        views: new Set([...before.views, ...now.views]),
        allViews: before.allViews || now.allViews,
        confirmsOnly: before.confirmsOnly && now.confirmsOnly,
        relationships: before.relationships === true || now.relationships === true,
      };

/** The views whose reads a change made stale: the one that it was made in, if it says so, or all. */
export const staleViews = (
  { kinds, ownViewOnly }: ReadsChanged,
  viewId?: string,
): Pick<Stale, 'views' | 'allViews'> => {
  const ofViews = kinds.has('view') || kinds.has('componentLabelPreview');
  const ownView = ownViewOnly ? viewId : undefined;
  return {
    views: new Set(ofViews && ownView !== undefined ? [ownView] : []),
    allViews: ofViews && ownView === undefined,
  };
};
