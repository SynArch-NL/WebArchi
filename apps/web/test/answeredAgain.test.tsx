// @vitest-environment happy-dom

// A page through a moment in which the app-api does not answer (#580): which reads are made again by
// themselves, when, and how often (api/answeredAgain.ts); and what of the open model stays on the
// screen meanwhile: the rows of the model tree with the selection and a name being typed, and what
// was typed in the model's own fields. The clock of the repeated reads is the test's, and the event
// stream a fake one, which the app-api refuses in such a moment.

import { focusManager, type QueryKey } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AGAIN_MS } from '../src/api/answeredAgain.ts';
import { queryKeys } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';
const SESSION = '/api/session';
const MODEL_PATH = `/api/models/${MODEL}`;
const VIEW_PATH = `${MODEL_PATH}/views/${LAYERED}`;

useLayoutHeight(4000);
useFixtureServer();

/** The paths of the reads since the last `forget`, in the order they were sent. */
let reads: string[] = [];
const forget = () => {
  reads = [];
};
const onRequest = ({ request }: { request: Request }) => {
  reads.push(new URL(request.url).pathname);
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('webarchi.shell', 'classic');
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  forget();
  server.events.on('request:start', onRequest);
});
afterEach(() => {
  server.events.removeListener('request:start', onRequest);
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  focusManager.setFocused(undefined);
  window.localStorage.clear();
  window.location.hash = '';
  resetShell();
});

type Client = ReturnType<typeof renderWithProviders>['client'];

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

const unavailable = () => refused(503, 'Unavailable', 'The app-api is starting');
/** Nothing of the app-api answers, until `answerAgain`. */
const stopAnswering = () => {
  server.use(http.all('*/api/*', unavailable), http.all('*/api/*/*', unavailable));
};
const answerAgain = () => {
  server.resetHandlers();
};
/** The event stream is refused, as when the app-api goes away: the model is read again. */
const refuseStream = async () => {
  act(() => {
    FakeEventSource.opened.at(-1)?.fail(2);
  });
  await settled();
};

/** Waits for the reads and for what they draw, twice as in `sessionUnanswered.test.tsx`. */
async function settled() {
  await readsSettled();
  await readsSettled();
}

/** Leaves the window and returns to it. */
async function returnToWindow() {
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settled();
}

/**
 * Holds the clock of the repeated reads alone, more than a minute after what was read, which the
 * model tree then reads again; answers how to let it run.
 */
function holdClock() {
  vi.useFakeTimers({
    toFake: ['Date', 'setInterval', 'clearInterval'],
    now: Date.now() + 61_000,
  });
  return async (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
    await settled();
  };
}

/** Reads one query again, alone. */
const readAlone = async (client: Client, queryKey: QueryKey) => {
  await act(() => client.refetchQueries({ queryKey, exact: true }));
  await settled();
};

const failures = () => screen.queryAllByText(/could not be read/).map((each) => each.textContent);

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const titles = () => rows().map((each) => each.title);
const row = (title: string) => {
  const found = rows().find((each) => each.title === title);
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};
const selected = () =>
  rows()
    .filter((each) => each.getAttribute('aria-selected') === 'true')
    .map((each) => each.title);

/** The classic workbench with the Layered View open and selected in the tree, all read. */
async function classicView() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  const rendered = gate();
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] svg`)).not.toBeNull();
  });
  fireEvent.click(row('Layered View'));
  FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S1', lastChange: null });
  await settled();
  forget();
  return rendered;
}

/** The touch shell with the Layered View, all read. */
async function touchView() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  const rendered = gate();
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
  });
  FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S1', lastChange: null });
  await settled();
  forget();
  return rendered;
}

describe('the session read again by itself (#580)', () => {
  it('is not on the sign-in screen, nor on a page whose first read failed', async () => {
    const pass = holdClock();
    server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
    const signIn = gate();
    await settled();
    screen.getByRole('heading', { name: 'Sign in' });
    server.use(http.get('*/api/session', unavailable));
    await returnToWindow();
    forget();
    await pass(3 * READ_AGAIN_MS);
    screen.getByRole('heading', { name: 'Sign in' });
    expect(reads).toEqual([]);
    signIn.unmount();

    gate();
    await settled();
    screen.getByText('The session could not be read: The app-api is starting');
    forget();
    await pass(3 * READ_AGAIN_MS);
    expect(reads).toEqual([]);
  });
});

describe('the reads that failed, once the app-api answers again (#580)', () => {
  it('are none after an answer that follows no failure', async () => {
    const { client } = await classicView();
    // A read of the screens that failed by itself waits for the next return to the window.
    server.use(http.get('*/api/models/:modelId/views/:viewId', unavailable));
    await readAlone(client, ['models', MODEL, 'views', LAYERED]);
    expect(failures()).not.toEqual([]);
    answerAgain();
    forget();
    await readAlone(client, ['session']);
    await readAlone(client, queryKeys.model(MODEL));
    expect(reads).toEqual([SESSION, MODEL_PATH]);
    expect(failures()).not.toEqual([]);
  });

  it.each([
    { probe: 'the session', queryKey: ['session'], path: SESSION },
    { probe: 'the open model', queryKey: queryKeys.model(MODEL), path: MODEL_PATH },
  ])(
    'are each made again once when $probe is answered, and no other read is',
    async ({ queryKey, path }) => {
      const { client } = await classicView();
      stopAnswering();
      await readAlone(client, ['models', MODEL, 'views', LAYERED]);
      await readAlone(client, queryKey);
      expect(failures()).not.toEqual([]);
      answerAgain();
      forget();
      await readAlone(client, queryKey);
      expect(reads).toEqual([path, VIEW_PATH]);
      expect(failures()).toEqual([]);
    },
  );

  it('are left to end when the return to the window made them again already', async () => {
    await classicView();
    stopAnswering();
    await returnToWindow();
    expect(failures()).not.toEqual([]);
    answerAgain();
    // The session is answered first, while the others are under way.
    server.use(
      http.get('*/api/models/*', async () => {
        await delay(50);
        return undefined;
      }),
    );
    forget();
    await returnToWindow();
    expect(reads).toContain(VIEW_PATH);
    expect(reads.filter((path, index) => reads.indexOf(path) !== index)).toEqual([]);
    expect(failures()).toEqual([]);
  });

  it.each([
    { shell: 'the workbench', open: classicView },
    { shell: 'the touch shell', open: touchView },
  ])(
    'come back in $shell without a return to the window, also when the session was not read meanwhile',
    async ({ open }) => {
      const { client } = await open();
      const pass = holdClock();
      stopAnswering();
      // As after an edit whose outcome is not known: everything of the model is read again.
      act(() => {
        void client.invalidateQueries({ queryKey: queryKeys.model(MODEL) });
      });
      await settled();
      screen.getByText('The model could not be read again: The app-api is starting');
      expect(failures().length).toBeGreaterThan(1);
      await pass(READ_AGAIN_MS);
      expect(failures().length).toBeGreaterThan(1);
      answerAgain();
      forget();
      await pass(READ_AGAIN_MS - 1);
      expect(reads).toEqual([]);
      await pass(1);
      expect(reads[0]).toBe(MODEL_PATH);
      expect(reads).toContain(VIEW_PATH);
      expect(reads).not.toContain(SESSION);
      expect(failures()).toEqual([]);
      // Answered: no read repeats itself any more.
      forget();
      await pass(3 * READ_AGAIN_MS);
      expect(reads).toEqual([]);
    },
  );
});

describe('the model tree while the app-api does not answer (#580)', () => {
  it('keeps its rows, the selection, and a name being typed, and loses the notes once the model is answered', async () => {
    await classicView();
    const before = titles();
    expect(before).toContain('Layered View');
    expect(selected()).toEqual(['Layered View']);
    fireEvent.keyDown(row('Layered View'), { key: 'F2' });
    const field = within(row('Layered View')).getByRole<HTMLInputElement>('textbox');
    fireEvent.change(field, { target: { value: 'A name being typed' } });

    const pass = holdClock();
    stopAnswering();
    await refuseStream();
    expect(titles()).toEqual(before);
    expect(selected()).toEqual(['Layered View']);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A name being typed');
    for (const folder of ['Archisurance', 'Views']) {
      expect(row(folder).textContent).toContain('could not be read: The app-api is starting');
    }

    answerAgain();
    await pass(READ_AGAIN_MS);
    expect(failures()).toEqual([]);
    expect(titles()).toEqual(before);
    expect(selected()).toEqual(['Layered View']);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A name being typed');
  });

  it('shows what changed meanwhile once the model is answered', async () => {
    await classicView();
    const pass = holdClock();
    stopAnswering();
    await refuseStream();
    answerAgain();
    const views = fixtures.tree.items.find((item) => item.folderType === 'diagrams');
    const contents = fixtures.folders[views?.id ?? ''];
    if (views === undefined || contents === undefined) {
      throw new Error('No Views folder in the fixtures');
    }
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', ({ params }) =>
        params.folderId === views.id
          ? HttpResponse.json({
              ...contents,
              items: contents.items.filter((item) => item.text !== 'Layered View'),
            })
          : undefined,
      ),
    );
    await pass(READ_AGAIN_MS);
    expect(titles()).toContain('Views');
    expect(titles()).not.toContain('Layered View');
  });

  it('takes the rows of a folder away that is gone, and selects the folder in their place', async () => {
    await classicView();
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', () =>
        refused(404, 'NotFound', 'No such folder'),
      ),
    );
    await refuseStream();
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('change', {
        lastChange: {
          by: 'https://synarch.nl/id/user/someone-else',
          at: '2026-12-26T10:00:00.000Z',
          operation: 'delete',
        },
        operations: ['delete'],
      });
    });
    await settled();
    expect(titles()).toContain('Views');
    expect(titles()).not.toContain('Layered View');
    expect(selected()).toEqual(['Views']);
  });
});

describe("the model's own fields while the model cannot be read (#580)", () => {
  it.each([
    {
      shell: 'the workbench',
      open: async () => {
        await classicView();
        fireEvent.click(row('Archisurance'));
        return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Purpose:' });
      },
    },
    {
      shell: 'the touch shell',
      open: async () => {
        await touchView();
        fireEvent.click(screen.getByRole('button', { name: 'More' }));
        fireEvent.click(await screen.findByRole('menuitem', { name: /Model Properties/ }));
        return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Purpose' });
      },
    },
  ])('keep what was typed in $shell, also once the model is answered', async ({ open }) => {
    const field = await open();
    await settled();
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'A purpose being typed' } });
    const pass = holdClock();
    server.use(http.get('*/api/models/:modelId', unavailable));
    await returnToWindow();
    expect(screen.getAllByText(/^The model could not be read again/)).toHaveLength(1);
    expect(screen.queryByText(/^The (properties|details) could not be read/)).toBeNull();
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A purpose being typed');

    answerAgain();
    await pass(READ_AGAIN_MS);
    expect(failures()).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A purpose being typed');
  });

  it("keep the table of the model's user properties, and the dialog that it opened", async () => {
    server.use(
      http.get('*/api/models/:modelId/property-keys', () =>
        HttpResponse.json({ keys: ['owner', 'priority'] }),
      ),
    );
    await classicView();
    fireEvent.click(row('Archisurance'));
    await screen.findByRole('textbox', { name: 'Purpose:' });
    // The panel's own tab of that name comes first, and then the sheet's.
    const [, sheetTab] = screen.getAllByRole('tab', { name: 'Properties' });
    if (sheetTab === undefined) {
      throw new Error('The sheet of the model has no Properties tab');
    }
    fireEvent.click(sheetTab);
    fireEvent.click(await screen.findByRole('button', { name: 'New Multiple...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Multiple Properties' });
    const key = await within(dialog).findByRole<HTMLInputElement>('checkbox', { name: 'owner' });
    fireEvent.click(key);
    server.use(http.get('*/api/models/:modelId', unavailable));
    await returnToWindow();
    expect(screen.getAllByText(/^The model could not be read again/)).toHaveLength(1);
    expect(screen.queryByText(/^The properties could not be read/)).toBeNull();
    expect(key.isConnected).toBe(true);
    expect(key.checked).toBe(true);
  });
});
