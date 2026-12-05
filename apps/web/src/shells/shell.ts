// Which shell the browser shows (ADR-0020): the classic one, or the touch shell, remembered per
// browser; and what a switch hands over to the other shell, so that the user finds the same view
// with the same selection there. The open model, with its command stack and event stream, stays
// above both shells (`OpenModel`), so the switch keeps Undo and the reads already made.
//
// The touch shell is named "Modern UI" in the interface, and a browser that remembers no shell
// starts in it, whatever its pointer (the user, 2026-11-25; touch-shell-plan §2.8, T11). A switch
// to the classic shell is remembered from then on. The stored value stays `touch`, so that a
// browser keeps what it remembered before.

import { useSyncExternalStore } from 'react';

import { forgetAtSessionEnd, readStored, writeStored } from '../browserStorage.ts';
import { navigate } from '../routing.ts';

export type Shell = 'classic' | 'touch';

/** What a switch hands over: the open model, its view, and the components selected in it. */
export interface Handover {
  readonly modelId: string;
  readonly viewId?: string;
  readonly selection: readonly string[];
}

let current: Shell | undefined;
const listeners = new Set<() => void>();
/** What the shell on the screen hands over when the user switches, as it registered it. */
let source: (() => Handover | undefined) | undefined;
/** What the last switch handed over, until the other shell takes it. */
let pending: Handover | undefined;

/** The shell of a browser that remembers none: Modern UI, the touch shell. */
const FIRST_CHOICE: Shell = 'touch';

function stored(): Shell {
  const remembered = readStored('shell');
  return remembered === 'touch' || remembered === 'classic' ? remembered : FIRST_CHOICE;
}

// A handover that no shell took names a model, its view, and components of it: the next user of
// the page gets none of it (#301).
forgetAtSessionEnd(() => {
  pending = undefined;
});

/** The shell that the browser shows. */
export function currentShell(): Shell {
  current ??= stored();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The shell that the browser shows, which changes with a switch. */
export function useShell(): Shell {
  return useSyncExternalStore(subscribe, currentShell);
}

/**
 * Registers what the shell on the screen hands over at a switch, while it is there; the returned
 * function takes it back.
 */
export function provideHandover(get: () => Handover | undefined): () => void {
  source = get;
  return () => {
    if (source === get) {
      source = undefined;
    }
  };
}

/**
 * Switches to the other shell, remembered for the browser: it hands over the open view and its
 * selection, puts the view in the route, or none when no view is open, so that a link and a
 * reload show it too, and shows the other shell.
 */
export function switchShell(next: Shell): void {
  const handover = source?.();
  pending = handover;
  current = next;
  // Without storage the choice holds until the page is loaded again.
  writeStored('shell', next);
  if (handover !== undefined) {
    // The route names the handed-over view, or none, so that a view that the shell no longer
    // shows does not come back from an earlier route.
    navigate(
      handover.viewId === undefined
        ? { screen: 'workbench', modelId: handover.modelId }
        : { screen: 'workbench', modelId: handover.modelId, viewId: handover.viewId },
    );
    // The route follows at once, not at the browser's own `hashchange`, so that the other shell
    // shows the handed-over view from its first render, and never the route's earlier one.
    window.dispatchEvent(new Event('hashchange'));
  }
  for (const listener of listeners) {
    listener();
  }
}

/**
 * What the last switch handed over for a model, and for a view when one is named, once: the shell
 * that comes takes it when it shows that view.
 */
export function takeHandover(modelId: string, viewId?: string): Handover | undefined {
  const handover = pending;
  if (handover?.modelId !== modelId || (viewId !== undefined && handover.viewId !== viewId)) {
    return undefined;
  }
  pending = undefined;
  return handover;
}

/**
 * What the last switch handed over for a model, without taking it: a render, which React may run
 * more than once or throw away, reads it; the effect that shows its view takes it
 * (`clearHandover`).
 */
export function peekHandover(modelId: string): Handover | undefined {
  return pending?.modelId === modelId ? pending : undefined;
}

/** Takes a handover that `peekHandover` gave, once its view shows. */
export function clearHandover(handover: Handover): void {
  if (pending === handover) {
    pending = undefined;
  }
}

/**
 * Forgets a handover that no shell took, once the route leaves its model, so that it cannot
 * select anything at a later opening of that model.
 */
export function forgetHandoverOutside(modelId: string | undefined): void {
  if (pending !== undefined && pending.modelId !== modelId) {
    pending = undefined;
  }
}

/** Forgets the shell and the handover, for a test. */
export function resetShell(): void {
  current = undefined;
  source = undefined;
  pending = undefined;
}
