// A model whose workbench sent the user back to the library because the access to it was lost
// (ADR-0016): a grant taken away, a level lowered, or the model deleted. The library says so once.

let lost: string | undefined;

/** Marks the model, by its name, whose access was lost. */
export function markLostAccess(name: string): void {
  lost = name;
}

/** The name of the model whose access was lost, once; nothing afterwards. */
export function takeLostAccess(): string | undefined {
  const name = lost;
  lost = undefined;
  return name;
}
