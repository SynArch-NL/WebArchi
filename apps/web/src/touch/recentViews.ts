// The views opened last in the touch shell, per model and per browser, newest first, for the view
// picker (touch-shell-plan §2.2). Without storage, there are none. They are content of a model,
// kept for the session of the user who opened them (#301, browserStorage.ts).

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';

const MAX_RECENT = 5;

/** The views of a model opened last in this browser, newest first. */
export function recentViews(modelId: string): readonly string[] {
  const stored = readStoredJson('recentViews', modelId);
  return Array.isArray(stored)
    ? stored.filter((each): each is string => typeof each === 'string').slice(0, MAX_RECENT)
    : [];
}

/** Notes that a view of a model was opened. */
export function rememberView(modelId: string, viewId: string): void {
  const next = [viewId, ...recentViews(modelId).filter((each) => each !== viewId)].slice(
    0,
    MAX_RECENT,
  );
  // Without storage the picker shows no recent views.
  writeStoredJson('recentViews', next, modelId);
}
