// Reads of the app-api that fail for as long as a test says (#596), over whatever answers them
// otherwise: the later reads of a panel, a list, or a dialog.

import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect } from 'vitest';

import { refused } from './mocks/handlers.ts';
import { readsSettled, server } from './render.tsx';

/** What a read can get that says nothing about its object. */
export const NO_ANSWERS = [
  {
    answer: 'a 503',
    fails: () => refused(503, 'Unavailable', 'The app-api is starting'),
    message: 'The app-api is starting',
  },
  {
    answer: 'a 500',
    fails: () => refused(500, 'InternalError', 'Something broke'),
    message: 'Something broke',
  },
  {
    answer: 'a 429',
    fails: () => refused(429, 'TooManyRequests', 'Try again later'),
    message: 'Try again later',
  },
  { answer: 'nothing', fails: () => HttpResponse.error(), message: /Network error$/ },
  {
    answer: "a proxy's page with a 502",
    fails: () => HttpResponse.html('<h1>Bad gateway</h1>', { status: 502 }),
    message: /^502/,
  },
  {
    answer: "a proxy's page with a 200",
    fails: () => HttpResponse.html('<h1>Under maintenance</h1>'),
    message: /./,
  },
] as const;

const unavailable = NO_ANSWERS[0].fails;

/**
 * Has the reads whose path and query match `which` fail, until `answer` lets the handlers of before
 * answer them again.
 */
export function failReads(which: RegExp, fails: () => Response = unavailable): () => void {
  let failing = true;
  const answer = ({ request }: { request: Request }) => {
    const { pathname, search } = new URL(request.url);
    return failing && which.test(`${pathname}${search}`) ? fails() : undefined;
  };
  server.use(http.get('*/api/*', answer), http.get('*/api/*/*', answer));
  return () => {
    failing = false;
  };
}

/** Waits for the reads and for what they draw, which can come a task later. */
export async function settled(): Promise<void> {
  await readsSettled();
  await readsSettled();
}

/** Reads again whatever the screens show. */
export async function readAgain(client: QueryClient): Promise<void> {
  await act(() => client.refetchQueries({ type: 'active' }));
  await settled();
}

/** Leaves the window and returns to it, which reads again what the screens show. */
export async function returnToWindow(): Promise<void> {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settled();
}

const NOTE = 'This may be out of date, and nothing can be changed here until it is read again: ';
/** The notes of the panels, the lists, and the dialogs, without what they all begin with. */
export const notes = (): string[] =>
  screen
    .queryAllByText((_text, element) => element?.textContent.startsWith(NOTE) === true, {
      selector: 'p',
    })
    .map((each) => each.textContent.slice(NOTE.length));

/** What the screens say in the place of what could not be read. */
export const failures = (): string[] =>
  screen
    .queryAllByText(/could not be (read|opened|validated)|^The search failed/, {
      ignore: 'script, style, [role="treeitem"] *',
    })
    .map((each) => each.textContent)
    .filter((text) => !text.startsWith(NOTE));

/** The controls of the page, but its links: what a user can press, type in, choose, or drag. */
const controls = (within: ParentNode) => [
  ...within.querySelectorAll<HTMLElement>(
    'button, input:not([hidden]), select, textarea, summary, [role="option"], [draggable]:not(img)',
  ),
];
/** Whether a control is in a group that is disabled as one, which happy-dom does not know of. */
const inDisabled = (control: HTMLElement) => control.closest('fieldset[disabled]') !== null;
const isDisabled = (control: HTMLElement) => control.matches(':disabled') || inDisabled(control);
/** Whether a control takes no change now: it is disabled, or its text is read-only. */
export const waits = (control: HTMLElement): boolean =>
  isDisabled(control) || control.matches('[aria-disabled="true"], [readonly], [draggable="false"]');
const nameOf = (control: HTMLElement): string => {
  const text =
    control.getAttribute('aria-label') ??
    (control instanceof HTMLInputElement
      ? control.labels?.[0]?.textContent
      : control.textContent) ??
    '';
  const role = control.getAttribute('role') === 'option' ? 'option' : control.localName;
  return role === 'option' || role === 'tr' ? `${role} ${text}` : text;
};

/** The buttons of the notes, which have what failed read again (#634); the last one lies on top. */
export const againButtons = (): HTMLElement[] =>
  screen.queryAllByRole('button', { name: 'Read Again', hidden: true });

/** Presses the button of the note that lies on top, and waits for the reads that it makes. */
export async function pressReadAgain(): Promise<void> {
  const button = againButtons().at(-1);
  if (button === undefined) {
    throw new Error('No button Read Again');
  }
  fireEvent.click(button);
  await settled();
}

/**
 * Every control by its name, and the names of those that can be used now, each once; one of a list
 * begins with `option`, and a row that can be dragged with `tr`. The button of the note is none of
 * them, as it comes and goes with the note.
 */
export function usable(within: ParentNode = document): {
  readonly all: readonly string[];
  readonly now: readonly string[];
} {
  const all = controls(within).filter((each) => !againButtons().includes(each));
  return {
    all: all.map(nameOf),
    now: [...new Set(all.filter((each) => !waits(each)).map(nameOf))],
  };
}

/** Holds what can be used now to a list of names: each of them, and nothing else. */
export function expectUsable(names: readonly (string | RegExp)[], within?: ParentNode): void {
  const { now } = usable(within);
  const is = (name: string, expected: string | RegExp) =>
    typeof expected === 'string' ? name === expected : expected.test(name);
  expect({
    more: now.filter((name) => !names.some((each) => is(name, each))),
    missing: names.filter((each) => !now.some((name) => is(name, each))),
  }).toEqual({ more: [], missing: [] });
}

/**
 * Tries every control that is there, those that wait first: presses it, twice, types Enter in it, leaves
 * it, and drags it. Answers the calls that this made besides reads.
 */
export async function pressEverything(within: ParentNode = document): Promise<readonly string[]> {
  const written: string[] = [];
  const keep = ({ request }: { request: Request }) => {
    if (request.method !== 'GET') {
      written.push(`${request.method} ${new URL(request.url).pathname}`);
    }
  };
  server.events.on('request:start', keep);
  try {
    const all = controls(within);
    for (const control of [...all.filter(waits), ...all.filter((each) => !waits(each))]) {
      if (!control.isConnected || inDisabled(control)) {
        continue;
      }
      fireEvent.click(control);
      fireEvent.doubleClick(control);
      // A browser sends the rest to no control that is disabled.
      if (!isDisabled(control)) {
        fireEvent.keyDown(control, { key: 'Enter' });
        fireEvent.keyDown(control, { key: 'Enter', ctrlKey: true });
        fireEvent.change(control);
        fireEvent.dragStart(control);
        fireEvent.blur(control);
      }
    }
    await settled();
  } finally {
    server.events.removeListener('request:start', keep);
  }
  return written;
}
