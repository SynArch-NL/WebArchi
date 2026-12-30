// @vitest-environment happy-dom

// What someone else changes while a model opens (ADR-0019, #656), in both shells: the first reads are made
// beside one another, so one can be answered from the state before the change and another from after it.
// Each answer names the last change that it holds (`x-webarchi-last-change`), so the change shows in
// whatever order they are answered, before the event stream opens or after it. The same holds for what is
// read for the first time while the stream is not open yet. A model that nobody changes is read once.
// The rule itself is in `knownChange.test.ts`.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { LastChange } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FRESH_FOR_MS } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { resetShell, type Shell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { gate, openGates, type Gate } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

useLayoutHeight(4000);
useFixtureServer();

const MODEL = `/api/models/${fixtures.MODEL_ID}`;
const LAYERED = '4056';
const VIEW = `${MODEL}/views/${LAYERED}`;
const TREE = `${MODEL}/tree`;
const BUSINESS = `${TREE}/8c90fdfa`;
const THEIRS = 'Theirs';
const change = (second: number): LastChange => ({
  by: 'https://synarch.nl/id/user/someone-else',
  at: new Date(Date.UTC(2026, 11, 30, 10, 0, second)).toISOString(),
  operation: 'compound',
});

/** The last change of the model as it is stored. */
let stored: LastChange | null;
/** Whether someone else gave a folder and a concept of the view another name. */
let renamed: boolean;
/** Whether the view that the model opens with is not there, as before someone else brought it back. */
let gone: boolean;
/** The reads of the model that were asked for, and the answers that arrived, each by its path. */
let asked: string[];
let answered: string[];
/** What holds the reads of a path: on their way to the storage, or on their way back. */
let onTheWay: Map<string, Gate>;
let onTheWayBack: Map<string, Gate>;

beforeEach(() => {
  window.localStorage.clear();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  [stored, renamed, gone, asked, answered] = [change(1), false, false, [], []];
  onTheWay = new Map();
  onTheWayBack = new Map();
  // The app-api, which names in every answer about the model the last change that the answer holds.
  const send = globalThis.fetch;
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET' || !pathname.startsWith(MODEL)) {
      return send(request);
    }
    asked.push(pathname);
    await onTheWay.get(pathname)?.passed;
    const holds = JSON.stringify(stored);
    const answer = await send(request);
    await onTheWayBack.get(pathname)?.passed;
    request.signal.throwIfAborted();
    answered.push(pathname);
    return new Response(await answer.text(), {
      status: answer.status,
      headers: { 'content-type': 'application/json', 'x-webarchi-last-change': holds },
    });
  });
  const theirs = <Named extends { readonly name: string }>(object: Named): Named =>
    renamed ? { ...object, name: THEIRS, label: THEIRS, text: THEIRS } : object;
  server.use(
    http.get('*/api/models/:modelId', () =>
      HttpResponse.json({ ...fixtures.model, ...(stored === null ? {} : { lastChange: stored }) }),
    ),
    http.get('*/api/models/:modelId/tree', () => {
      const [first, ...others] = fixtures.tree.items;
      return HttpResponse.json({ items: first === undefined ? [] : [theirs(first), ...others] });
    }),
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () => {
      if (gone) {
        return HttpResponse.json(
          { statusCode: 404, code: 'ViewNotFound', error: 'Not Found', message: 'No such view' },
          { status: 404 },
        );
      }
      const view = fixtures.views[LAYERED];
      const [first, ...others] = view?.concepts ?? [];
      return HttpResponse.json({
        ...view,
        concepts: first === undefined ? [] : [theirs(first), ...others],
      });
    }),
  );
});
afterEach(() => {
  openGates();
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  resetShell();
});

const someoneElseChanges = () => {
  renamed = true;
  stored = change(2);
};
/** Holds the reads of a path until the answer is called. */
const hold = (where: Map<string, Gate>, path: string) => {
  const one = gate();
  where.set(path, one);
  return () => {
    where.delete(path);
    one.open();
  };
};
const stream = () => FakeEventSource.opened.at(-1);
const hello = (id = 'S1') => {
  act(() => {
    stream()?.emit('hello', { stream: id, lastChange: stored });
  });
};
const arrived = (...paths: string[]) =>
  waitFor(() => {
    expect(answered).toEqual(expect.arrayContaining(paths));
  });
const times = (path: string) => asked.filter((each) => each === path).length;

/** Opens the model with a view in a shell; the reads that are held stay so. */
async function openModel(shell: Shell) {
  window.localStorage.setItem('webarchi.shell', shell);
  resetShell();
  window.location.hash = `#/models/${fixtures.MODEL_ID}/views/${LAYERED}`;
  const { client } = renderWithProviders(<App />);
  // As in the app, so that what was read just before is not read again by itself.
  client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
  await waitFor(() => {
    expect(asked).toEqual(expect.arrayContaining(firstReads[shell]));
    expect(FakeEventSource.opened).toHaveLength(1);
  });
}
/** The first reads of a model that opens with a view, as each shell makes them. */
const firstReads: Readonly<Record<Shell, string[]>> = {
  classic: [MODEL, TREE, VIEW],
  touch: [MODEL, VIEW],
};
const theirsShow = async (shell: Shell) => {
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] svg`)?.textContent).toContain(THEIRS);
    if (shell === 'classic') {
      expect(document.querySelector(`[role="treeitem"][title="${THEIRS}"]`)).not.toBeNull();
    }
  });
};

describe.each(['classic', 'touch'] as const)('a model that opens in the %s shell', (shell) => {
  const others = firstReads[shell].filter((path) => path !== MODEL);

  it('shows a change that the read of the model holds, and the reads before it do not', async () => {
    const readModel = hold(onTheWay, MODEL);
    await openModel(shell);
    await arrived(...others);
    someoneElseChanges();
    readModel();
    await arrived(MODEL);
    hello();
    await theirsShow(shell);
    // Everything once more, and nothing after that but the access, as after any stream that opens again.
    await readsSettled();
    expect(firstReads[shell].map(times)).toEqual(firstReads[shell].map(() => 2));
    asked.length = 0;
    hello('S2');
    await readsSettled();
    expect(asked).toEqual([MODEL]);
  });

  it.each([
    { when: 'before the stream opens', opensFirst: false },
    { when: 'after the stream opened', opensFirst: true },
  ])(
    'shows a change that the last first read to be answered does not hold, $when',
    async ({ opensFirst }) => {
      const readModel = hold(onTheWay, MODEL);
      const answerView = hold(onTheWayBack, VIEW);
      await openModel(shell);
      someoneElseChanges();
      readModel();
      await arrived(MODEL);
      if (opensFirst) {
        hello();
      }
      answerView();
      await arrived(VIEW);
      if (!opensFirst) {
        hello();
      }
      await theirsShow(shell);
      await readsSettled();
      expect(times(VIEW)).toBe(2);
    },
  );

  it('shows a change that a first read under way does not hold, which the `hello` finds', async () => {
    const answerView = hold(onTheWayBack, VIEW);
    await openModel(shell);
    await arrived(MODEL);
    someoneElseChanges();
    hello();
    // The read from before the change is taken back, and made again.
    answerView();
    await theirsShow(shell);
  });

  it('reads nothing again for a first read that holds what was known first, once the stream told of a change that it does not concern', async () => {
    const answerView = hold(onTheWayBack, VIEW);
    await openModel(shell);
    await arrived(MODEL);
    hello();
    await waitFor(() => {
      expect(times(VIEW)).toBe(1);
    });
    stored = change(2);
    act(() => {
      stream()?.emit('change', { lastChange: stored, operations: ['setAppearanceDefaults'] });
    });
    await waitFor(() => {
      expect(times(MODEL)).toBe(2);
    });
    answerView();
    await arrived(VIEW);
    await readsSettled();
    expect(firstReads[shell].map(times)).toEqual(
      firstReads[shell].map((path) => (path === MODEL ? 2 : 1)),
    );
  });

  it('shows a change that only a folder read later holds, once the stream opens after a refusal', async () => {
    await openModel(shell);
    await arrived(...firstReads[shell]);
    act(() => {
      stream()?.fail(2);
    });
    await readsSettled();
    someoneElseChanges();
    if (shell === 'classic') {
      fireEvent.doubleClick(
        document.querySelector('[role="treeitem"][title="Business"]') ?? window,
      );
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
      const folders = await screen.findByRole('dialog', { name: 'Folders' });
      fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    }
    await arrived(BUSINESS);
    hello();
    await theirsShow(shell);
    await readsSettled();
    expect(times(BUSINESS)).toBe(2);
  });

  it.each([
    { model: 'was changed before', last: change(1) },
    { model: 'was never changed', last: null },
  ])('is read once when nobody changes it, and it $model', async ({ last }) => {
    stored = last;
    const answers = firstReads[shell].map((path) => hold(onTheWayBack, path));
    await openModel(shell);
    // The answers in the other order, the last after the stream opened.
    answers.reverse().forEach((answer, index) => {
      if (index === answers.length - 1) {
        hello();
      }
      answer();
    });
    await arrived(...firstReads[shell]);
    await readsSettled();
    expect([...asked].sort()).toEqual([...new Set(asked)].sort());
    asked.length = 0;
    hello('S2');
    await readsSettled();
    // The access alone, as after any stream that opens again.
    expect(asked).toEqual([MODEL]);
  });
});

// The touch shell closes a view that is not there, says so, and offers the list, which has the view again.
it('shows a view in the classic shell that someone else brings back, whose read was refused before that', async () => {
  gone = true;
  const others = [MODEL, TREE].map((path) => hold(onTheWay, path));
  await openModel('classic');
  await arrived(VIEW);
  gone = false;
  someoneElseChanges();
  others.forEach((read) => {
    read();
  });
  await arrived(MODEL, TREE);
  hello();
  await theirsShow('classic');
});
