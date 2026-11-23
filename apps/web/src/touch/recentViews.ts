// The views opened last in the touch shell, per model and per browser, newest first, for the view
// picker (touch-shell-plan §2.2). Without storage, there are none.

const MAX_RECENT = 5;

const keyOf = (modelId: string) => `webarchi.touch.recentViews.${modelId}`;

/** The views of a model opened last in this browser, newest first. */
export function recentViews(modelId: string): readonly string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(keyOf(modelId)) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((each): each is string => typeof each === 'string').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** Notes that a view of a model was opened. */
export function rememberView(modelId: string, viewId: string): void {
  const next = [viewId, ...recentViews(modelId).filter((each) => each !== viewId)].slice(
    0,
    MAX_RECENT,
  );
  try {
    window.localStorage.setItem(keyOf(modelId), JSON.stringify(next));
  } catch {
    // Without storage the picker shows no recent views.
  }
}
