// A diagram component in the stored object of a view, as the view read model gives it: the
// objects under `children` and the connections under `sourceConnections`, at any depth.

/** The diagram component with the ID, anywhere in the view's object; nothing when it is not there. */
export function componentIn(
  view: Record<string, unknown>,
  id: string,
): Record<string, unknown> | undefined {
  for (const name of ['children', 'sourceConnections']) {
    const list = view[name];
    for (const child of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) {
      if (child.id === id) {
        return child;
      }
      const found = componentIn(child, id);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}
