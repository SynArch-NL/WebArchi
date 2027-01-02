// @vitest-environment happy-dom

// A page through a moment in which the app-api does not answer (#580): which reads are made again by
// themselves, when, and how often (api/answeredAgain.ts); and what of the open model stays on the
// screen meanwhile: the rows of the model tree with the selection and a name being typed, and what
// was typed in the model's own fields. What somebody else changed meanwhile is read with the answer.
// The clock of the repeated reads is the test's, and the event stream a fake one, which the app-api
// refuses in such a moment.

import { focusManager, type QueryKey } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AGAIN_MS } from '../src/api/answeredAgain.ts';
import { FIRST_RETRY_MS } from '../src/api/modelEvents.ts';
import { queryKeys, readQuery, viewQuery } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { renameResult } from './fixtures/operations.ts';
import { gate as hold } from './gate.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { holdStaleReads, SERVICES, storedView } from './storedView.ts';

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

/** Waits until the model was asked for so often since the last `forget`, while its reads are held. */
const modelAskedFor = (times: number) =>
  act(async () => {
    await vi.waitUntil(() => reads.filter((path) => path === MODEL_PATH).length >= times);
  });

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
// The tree draws what it read some tasks after its last read on a busy machine, and moves its selection
// later still, so a test waits for what it expects of the two (#646).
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

/** Chooses a figure of that view, with its appearance in the Properties. */
async function chooseFigure() {
  const figure = document.querySelector(`[data-view="${LAYERED}"] svg [data-id="4071"]`);
  const [, x, y] =
    /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '') ?? [];
  const at = { bubbles: true, button: 0, clientX: Number(x) + 12, clientY: Number(y) + 12 };
  for (const type of ['pointerdown', 'pointerup']) {
    act(() => {
      figure?.dispatchEvent(new PointerEvent(type, at));
    });
  }
  fireEvent.click(await screen.findByRole('tab', { name: 'Appearance' }));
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

describe('the open model read again by itself (#580)', () => {
  it('is not while its first read has failed, which the page says', async () => {
    server.use(http.get('*/api/models/:modelId', unavailable));
    window.location.hash = `#/models/${MODEL}`;
    const pass = holdClock();
    gate();
    await screen.findByText('The model could not be opened: The app-api is starting');
    await settled();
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
      // One that no screen shows, as of a view whose tab is closed.
      await expect(readQuery(client, viewQuery(MODEL, 'a-closed-view'))).rejects.toThrow();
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

describe('an open model whose later read fails alone (#607)', () => {
  const FAILED = 'The model could not be read again: The app-api is starting';
  const lastChange = { ...renameResult.lastChange, at: '2026-12-26T10:00:00.000Z' };
  /** The workbench with the opacity of a figure in the Properties. */
  const opacityShown = async () => {
    await classicView();
    await chooseFigure();
    await screen.findByLabelText('Fill Opacity');
    await settled();
  };
  // Both change the format of a figure, after which only views are read again.
  const edit = () => {
    server.use(
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json({ ...renameResult, versions: [], lastChange }),
      ),
    );
    const opacity = screen.getByLabelText('Fill Opacity');
    fireEvent.input(opacity, { target: { value: '100' } });
    fireEvent.change(opacity);
  };
  const told = (last = lastChange) => {
    act(() => {
      const change = { lastChange: last, operations: ['setBounds'] };
      FakeEventSource.opened.at(-1)?.emit('change', change);
    });
  };
  it.each([
    { by: 'an own edit', shell: 'the workbench', open: opacityShown, change: edit, missed: true },
    {
      by: 'a change over the event stream',
      shell: 'the workbench',
      open: classicView,
      change: () => {
        told();
      },
      missed: false,
    },
    {
      by: 'a change over the event stream',
      shell: 'the touch shell',
      open: touchView,
      change: () => {
        told();
      },
      missed: false,
    },
  ])('is read again after $by in $shell, and says so until it is answered', async (each) => {
    await each.open();
    const pass = holdClock();
    server.use(http.get('*/api/models/:modelId', unavailable));
    await returnToWindow();
    expect(failures()).toEqual([FAILED]);

    forget();
    each.change();
    await settled();
    expect(failures()).toEqual([FAILED]);
    // The model once, and nothing as if a change had been missed.
    expect(reads.filter((path) => !path.endsWith('/operations')).sort()).toEqual([
      MODEL_PATH,
      VIEW_PATH,
    ]);
    forget();
    await pass(READ_AGAIN_MS);
    expect(reads).toEqual([MODEL_PATH]);
    expect(failures()).toEqual([FAILED]);

    server.use(
      http.get('*/api/models/:modelId', () => HttpResponse.json({ ...fixtures.model, lastChange })),
    );
    forget();
    await pass(READ_AGAIN_MS);
    expect(failures()).toEqual([]);
    // The stream tells of every change. Before an own edit somebody else's may have been missed (#596).
    expect(reads.includes(VIEW_PATH)).toBe(each.missed);
    forget();
    await pass(READ_AGAIN_MS);
    expect(reads).toEqual([]);
  });

  /** The workbench with the model's read failed, and what the reads after it get. */
  const failed = async () => {
    const pass = holdClock();
    server.use(http.get('*/api/models/:modelId', unavailable));
    await returnToWindow();
    expect(failures()).toEqual([FAILED]);
    forget();
    return pass;
  };

  it('does not take the answer of a read that began before the edit for one after it', async () => {
    await opacityShown();
    const pass = await failed();
    // The app-api answers again, the next read slowly, with what it finds as the read begins.
    let stored: typeof lastChange | null = null;
    const slow = hold();
    server.use(
      http.get('*/api/models/:modelId', async () => {
        const found = stored;
        await slow.passed;
        return HttpResponse.json({ ...fixtures.model, lastChange: found });
      }),
      http.post('*/api/models/:modelId/operations', () => {
        stored = lastChange;
        return HttpResponse.json({ ...renameResult, versions: [], lastChange });
      }),
    );
    const next = pass(READ_AGAIN_MS);
    await modelAskedFor(1);
    const opacity = screen.getByLabelText('Fill Opacity');
    fireEvent.input(opacity, { target: { value: '100' } });
    fireEvent.change(opacity);
    await modelAskedFor(2);
    slow.open();
    await next;
    await settled();
    expect(failures()).toEqual([]);
    // The answer after the edit has everything read again: a change before the edit may have been missed.
    expect(reads).toContain(`${MODEL_PATH}/tree`);
  });

  it('still has everything read again when the stream tells of a change after an own edit', async () => {
    await opacityShown();
    const pass = await failed();
    // Somebody else's change may have come before the edit, and the next one does not say.
    edit();
    await settled();
    const later = { ...lastChange, at: '2026-12-26T10:00:05.000Z' };
    told(later);
    await settled();
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({ ...fixtures.model, lastChange: later }),
      ),
    );
    forget();
    await pass(READ_AGAIN_MS);
    expect(failures()).toEqual([]);
    expect(reads).toContain(VIEW_PATH);
  });

  /** The stream breaks, and opens again by itself. */
  const streamOpensAgain = async (stream: string) => {
    act(() => {
      FakeEventSource.opened.at(-1)?.fail(0);
      FakeEventSource.opened.at(-1)?.emit('hello', { stream, lastChange });
    });
    await settled();
  };
  it.each([
    { stream: 'stays open', until: () => Promise.resolve() },
    {
      stream: 'breaks and opens again before the model is answered',
      until: () => streamOpensAgain('S2'),
    },
  ])(
    'shows what somebody else changed before an own edit and no stream told, once, when the stream $stream',
    async ({ until }) => {
      await opacityShown();
      const pass = await failed();
      // Stored without an answer for the app-api, or held back as the stream broke during a check.
      const [first, ...others] = fixtures.tree.items;
      const theirs = 'Their folder';
      const renamed = { ...first, name: theirs, label: theirs, text: theirs };
      server.use(
        http.get('*/api/models/:modelId/tree', () =>
          HttpResponse.json({ items: [renamed, ...others] }),
        ),
      );
      edit();
      await settled();
      expect(titles()).not.toContain(theirs);
      await until();
      server.use(
        http.get('*/api/models/:modelId', () =>
          HttpResponse.json({ ...fixtures.model, lastChange }),
        ),
      );
      await pass(READ_AGAIN_MS);
      expect(failures()).toEqual([]);
      await waitFor(() => {
        expect(titles()).toContain(theirs);
      });
      expect(reads.filter((path) => path === `${MODEL_PATH}/tree`)).toHaveLength(1);
      forget();
      await streamOpensAgain('S3');
      expect(reads.filter((path) => path !== MODEL_PATH)).toEqual([]);
    },
  );

  it('has everything read again once for a change that no stream told, however often the read fails', async () => {
    await classicView();
    const pass = await failed();
    const answered = async () => {
      server.use(
        http.get('*/api/models/:modelId', () =>
          HttpResponse.json({ ...fixtures.model, lastChange }),
        ),
      );
      forget();
      await pass(READ_AGAIN_MS);
      expect(failures()).toEqual([]);
      return reads.filter((path) => path !== MODEL_PATH);
    };
    expect(await answered()).toContain(VIEW_PATH);
    server.use(http.get('*/api/models/:modelId', unavailable));
    await returnToWindow();
    expect(failures()).toEqual([FAILED]);
    expect(await answered()).toEqual([]);
  });

  it('has nothing else read as the stream connects again with the change that it told', async () => {
    await classicView();
    await failed();
    told();
    await settled();
    forget();
    await streamOpensAgain('S2');
    expect(reads).toContain(MODEL_PATH);
    expect(reads).not.toContain(VIEW_PATH);
  });

  it('has the Validator say that the model has changed since', async () => {
    await classicView();
    // The keys that open the Validator, which validates then.
    fireEvent.keyDown(window, { code: 'Digit8', ctrlKey: true, shiftKey: true });
    await screen.findByText(/: validated at/);
    const changed = () => screen.queryByText('The model has changed since.');
    await failed();
    expect(changed()).toBeNull();
    told();
    await settled();
    expect(changed()).not.toBeNull();
  });
});

describe('what somebody else changed while the app-api did not answer (#580)', () => {
  const THEIRS = 'their-note';
  const LATER = {
    by: 'https://synarch.nl/id/user/someone-else',
    at: '2026-12-26T10:00:00.000Z',
    operation: 'addComponents',
  };
  const figure = (id: string) =>
    document.querySelector(`[data-view="${LAYERED}"] svg [data-id="${id}"]`);

  /** The model answers with a last change. */
  const lastChanged = () => {
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({ ...fixtures.model, lastChange: LATER }),
      ),
    );
  };

  /**
   * The view open in the workbench through such a moment, in which somebody else put a note in one of
   * its groups. The model answers again, and the stream is not open yet; `pass` is the wait for that.
   */
  const missed = async () => {
    const { client } = await classicView();
    const pass = holdClock();
    stopAnswering();
    await refuseStream();
    expect(failures()).not.toEqual([]);
    answerAgain();
    const stored = storedView();
    stored.byAnother.addNote(THEIRS, SERVICES);
    lastChanged();
    forget();
    return { client, stored, pass };
  };

  it('is read and drawn once the model is answered, before the event stream is open again', async () => {
    const { pass } = await missed();
    const streams = FakeEventSource.opened.length;
    expect(figure(THEIRS)).toBeNull();
    await pass(READ_AGAIN_MS);
    expect(reads).toContain(VIEW_PATH);
    expect(figure(THEIRS)).not.toBeNull();
    expect(FakeEventSource.opened).toHaveLength(streams);
    await waitFor(() => {
      expect(failures()).toEqual([]);
    });
  });

  it('is read once when the event stream opens before the model is answered', async () => {
    const { pass } = await missed();
    // The next try of the stream, whose wait is not this test's subject.
    act(() => {
      FakeEventSource.opened.at(-1)?.emit('hello', { stream: 'S2', lastChange: LATER });
    });
    await settled();
    await pass(READ_AGAIN_MS);
    expect(figure(THEIRS)).not.toBeNull();
    expect(reads.filter((path) => path === VIEW_PATH)).toEqual([VIEW_PATH]);
    await waitFor(() => {
      expect(failures()).toEqual([]);
    });
  });

  it('is nothing when the last change is the one from before', async () => {
    const { client } = await classicView();
    lastChanged();
    act(() => {
      const change = { lastChange: LATER, operations: ['addComponents'] };
      FakeEventSource.opened.at(-1)?.emit('change', change);
    });
    await settled();
    stopAnswering();
    await readAlone(client, queryKeys.model(MODEL));
    answerAgain();
    lastChanged();
    forget();
    await readAlone(client, queryKeys.model(MODEL));
    expect(reads).toEqual([MODEL_PATH]);
  });

  it('counts for Delete from View (keep children) before the view has read it', async () => {
    const { client, stored } = await missed();
    const read = holdStaleReads(client, stored);
    act(() => {
      vi.advanceTimersByTime(READ_AGAIN_MS);
    });
    vi.useRealTimers();
    await waitFor(() => {
      expect(read.begun()).toBe(true);
    });
    expect(figure(THEIRS)).toBeNull();
    const canvas = document.querySelector(`[data-view="${LAYERED}"] svg`) ?? document.body;
    const place = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      figure(SERVICES)?.getAttribute('transform') ?? '',
    );
    const at = { clientX: Number(place?.[1]) + 12, clientY: Number(place?.[2]) + 12 };
    for (const type of ['pointerdown', 'pointerup']) {
      canvas.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
      );
    }
    fireEvent.contextMenu(canvas, at);
    fireEvent.click(
      within(await screen.findByRole('menu', { name: 'View menu' })).getByRole('menuitem', {
        name: /^Delete from View \(keep/,
      }),
    );
    // It was asked for before the view read the note, and reads the view itself.
    read.open();
    await waitFor(() => {
      expect(stored.statuses).toEqual([200]);
    });
    expect(stored.childrenOf(LAYERED)).toContain(THEIRS);
    await settled();
  });
});

describe('the model tree while the app-api does not answer (#580)', () => {
  const VIEWS = fixtures.tree.items.find((item) => item.folderType === 'diagrams')?.id ?? '';

  it('is read once at each refusal of the event stream', async () => {
    await classicView();
    // As `holdClock`, and with the wait for the next stream, which the app opens by itself: a stream is
    // refused once (`FakeEventSource.fail`).
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      now: Date.now() + 61_000,
      shouldAdvanceTime: true,
    });
    stopAnswering();
    for (let refusal = 0; refusal < 2; refusal += 1) {
      if (refusal > 0) {
        await act(() => vi.advanceTimersByTimeAsync(FIRST_RETRY_MS));
      }
      expect(FakeEventSource.opened).toHaveLength(refusal + 1);
      forget();
      await refuseStream();
      expect([...reads].sort()).toEqual([
        MODEL_PATH,
        `${MODEL_PATH}/tree`,
        `${MODEL_PATH}/tree/${VIEWS}`,
      ]);
    }
    expect(row('Views').textContent).toContain('could not be read: The app-api is starting');
  });

  it('reads a folder that failed alone once more', async () => {
    await classicView();
    holdClock();
    let tries = 0;
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', () => {
        tries += 1;
        return tries === 1 ? unavailable() : undefined;
      }),
    );
    await refuseStream();
    expect(tries).toBe(2);
    expect(failures()).toEqual([]);
    expect(titles()).toContain('Layered View');
  });

  it('shows no rows from before a change in a folder that was closed then', async () => {
    await classicView();
    const toggle = async () => {
      fireEvent.doubleClick(row('Views'));
      await settled();
    };
    await toggle();
    expect(titles()).not.toContain('Layered View');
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
    stopAnswering();
    await toggle();
    await waitFor(() => {
      expect(row('Views').textContent).toContain('could not be read: The app-api is starting');
    });
    expect(titles()).not.toContain('Layered View');
  });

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
    // The folders take a while to answer, during which the rows stay too.
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', async () => {
        await delay(150);
        return undefined;
      }),
    );
    await pass(READ_AGAIN_MS);
    await waitFor(() => {
      expect(failures()).toEqual([]);
    });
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
    await waitFor(() => {
      expect(titles()).not.toContain('Layered View');
    });
    expect(titles()).toContain('Views');
  });

  it('shows what changed meanwhile also when an own edit is answered before the model (#596)', async () => {
    const lastChange = (at: string) => ({
      by: 'https://synarch.nl/id/user/any',
      at,
      operation: 'any',
    });
    let last = lastChange('2026-12-26T10:00:00.000Z');
    await classicView();
    await chooseFigure();
    const opacity = await screen.findByLabelText('Fill Opacity');
    holdClock();
    stopAnswering();
    await refuseStream();
    answerAgain();
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({ ...fixtures.model, lastChange: last }),
      ),
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json({ ...fixtures.concepts['1337'], name: 'Theirs', version: 'v-theirs' }),
      ),
      http.post('*/api/models/:modelId/operations', () => {
        last = lastChange('2026-12-26T10:00:05.000Z');
        return HttpResponse.json({ ...renameResult, versions: [], lastChange: last });
      }),
    );
    // An edit after which only its view is read again.
    fireEvent.input(opacity, { target: { value: '100' } });
    fireEvent.change(opacity);
    await settled();
    fireEvent.click(screen.getByRole('tab', { name: 'Main' }));
    const name = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name:' });
    // At the answer of the edit, which tells that the app-api answers again (#607).
    await settled();
    expect(name.value).toBe('Theirs');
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
    await waitFor(() => {
      expect(titles()).not.toContain('Layered View');
      expect(selected()).toEqual(['Views']);
    });
    expect(titles()).toContain('Views');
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
    expect(failures()).toEqual(['The model could not be read again: The app-api is starting']);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A purpose being typed');
    expect(field.readOnly).toBe(true);

    answerAgain();
    await pass(READ_AGAIN_MS);
    expect(failures()).toEqual([]);
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe('A purpose being typed');
    expect(field.readOnly).toBe(false);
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
    expect(failures()).toEqual(['The model could not be read again: The app-api is starting']);
    expect(key.isConnected).toBe(true);
    expect(key.checked).toBe(true);
  });
});
