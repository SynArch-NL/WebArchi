// Reads of the app-api that fail for as long as a test says (#596), over whatever answers them
// otherwise: the later reads of a panel, a list, or a dialog.

import type { QueryClient } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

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

const NOTE = 'This may be out of date. It could not be read again: ';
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
