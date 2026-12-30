// Archi's Find/Replace (ui/findreplace: FindReplaceDialog with an IFindReplaceProvider per part):
// one modeless dialog for the workbench, and the parts that it searches. The model tree and each
// view register what Find, Find All, Replace, and Replace All do in them (their provider); the
// dialog acts on the part from which it was opened last, as Archi's acts on the active part.

import { useSyncExternalStore } from 'react';

/** The fields and options of the dialog, as Archi's parameter bits hold them. */
export interface FindParameters {
  readonly text: string;
  readonly replace: string;
  readonly forward: boolean;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly includeFolders: boolean;
  readonly includeRelations: boolean;
}

/**
 * What an action answers: whether it found anything, or a note for the dialog about what it found,
 * such as a Find All that selected only part of the matches.
 */
export type FindOutcome = boolean | { readonly note: string };

/** What Find/Replace does in a part (IFindReplaceProvider). */
export interface FindProvider {
  /** The part, for the dialog: the model tree, or a view, which has no folders. */
  readonly scope: 'tree' | 'view';
  readonly find: (parameters: FindParameters) => Promise<FindOutcome>;
  readonly findAll: (parameters: FindParameters) => Promise<FindOutcome>;
  readonly replace: (parameters: FindParameters) => Promise<FindOutcome>;
  readonly replaceAll: (parameters: FindParameters) => Promise<FindOutcome>;
}

/**
 * Makes the edit of a replace in its turn (`run`), as what it replaces is read then. Why it could not be
 * made, such as more matches than one edit takes, is for the dialog; a refusal of the edit has its notice.
 */
export async function replaceInTurn(
  run: (refused: (error: unknown, sent: boolean) => boolean) => Promise<unknown>,
): Promise<void> {
  const unmade: unknown[] = [];
  await run((error, sent) => {
    if (!sent) {
      unmade.push(error);
    }
    return !sent;
  });
  if (unmade.length > 0) {
    throw unmade[0];
  }
}

/**
 * The most changes that Replace All makes, as one compound edit holds at most this many operations
 * (the app-api's contract); with more matches it changes nothing and says so.
 */
export const MAX_REPLACE_ALL = 1000;

const providers = new Map<string, FindProvider>();
const listeners = new Set<() => void>();
let state: { readonly open: boolean; readonly owner: string | undefined } = {
  open: false,
  owner: undefined,
};

function changed() {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Keeps the latest provider of a part; a part that leaves takes its provider along, and the dialog
 * then has nothing to act on until it is opened again.
 */
export function setFindProvider(owner: string, provider: FindProvider | undefined): void {
  if (provider === undefined) {
    providers.delete(owner);
  } else {
    providers.set(owner, provider);
  }
  if (owner === state.owner) {
    state = { ...state };
    changed();
  }
}

/** The provider of a part, as it is now. */
export function findProviderOf(owner: string | undefined): FindProvider | undefined {
  return owner === undefined ? undefined : providers.get(owner);
}

/** Opens the dialog for a part (Ctrl+F, or Find/Replace... in a menu). */
export function openFindReplace(owner: string): void {
  state = { open: true, owner };
  changed();
}

export function closeFindReplace(): void {
  state = { ...state, open: false };
  changed();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the dialog is open, and the part it acts on. */
export function useFindReplaceState() {
  return useSyncExternalStore(subscribe, () => state);
}
