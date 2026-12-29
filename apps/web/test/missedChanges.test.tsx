// @vitest-environment happy-dom

// What someone else changed while the event stream of the open model was away (ADR-0019, #586): it is read
// and drawn once the stream is open again, whichever way the model's last change reached the tab in the
// meantime, and a gesture that depends on every child of a container counts it (#506). A stream that
// missed nothing has only the user's access read again. The view is the one that the app-api stores
// (`storedView.ts`), and the model's read tells of the last change of anyone. The rule itself is in
// `knownChange.test.ts`, and the moments without any answer of the app-api in `answeredAgain.test.tsx`.

import { focusManager } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import type { LastChange, ModelDetails } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { FRESH_FOR_MS, queryKeys } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import {
  AFTER,
  deleteKeeping,
  drag,
  figure,
  FIRST,
  HOLDING,
  row,
  SECOND,
  tellChange,
  THIRD,
  types,
  useLayeredView,
} from './layeredView.tsx';
import { readsSettled, renderWithProviders, server } from './render.tsx';
import {
  holdStaleReads,
  LAYERED,
  SERVICES,
  storedAndRead,
  storedView,
  type StoredView,
} from './storedView.ts';

useLayeredView();
beforeEach(() => {
  window.localStorage.setItem('webarchi.shell', 'classic');
  resetShell();
});
afterEach(() => {
  focusManager.setFocused(undefined);
  window.location.hash = '';
  resetShell();
});

const MODEL = `/api/models/${fixtures.MODEL_ID}`;
const THEIR_NOTE = 'their-note';
const THEIR_FOLDER = 'Their folder';

interface Opened {
  readonly client: ReturnType<typeof renderWithProviders>['client'];
  readonly stored: StoredView;
  /** The paths of the reads, the last ones at the end. */
  readonly reads: string[];
}

/** The last change of the model as stored: the own one that was answered last, or someone else's. */
let lastChange: LastChange | null = null;
const stream = () => FakeEventSource.opened.at(-1);
const hello = (id: string) => {
  act(() => {
    stream()?.emit('hello', { stream: id, lastChange });
  });
};
/** The stream breaks, and the browser connects again by itself. */
const streamBreaks = () => {
  stream()?.fail(0);
};
const modelRead = ({ client }: Opened) =>
  client.getQueryData<ModelDetails>(queryKeys.model(fixtures.MODEL_ID));

const showView = async () => {
  window.location.hash = `#/models/${fixtures.MODEL_ID}/views/${LAYERED}`;
  await waitFor(() => {
    expect(figure(FIRST)).not.toBeNull();
    expect(row('Layered View')).toBeTruthy();
  });
};
const closeModel = async () => {
  window.location.hash = '#/';
  await waitFor(() => {
    expect(stream()?.closed).toBe(true);
    expect(document.querySelector('[role="treeitem"]')).toBeNull();
  });
};
/** The model with the view open in the workbench, its stream open, and everything read. */
async function openModel(): Promise<Opened> {
  lastChange = null;
  const stored = storedView();
  server.use(
    http.get('*/api/models/:modelId', () =>
      HttpResponse.json({ ...fixtures.model, ...(lastChange === null ? {} : { lastChange }) }),
    ),
  );
  const { client } = renderWithProviders(<App />);
  // As in the app, so that what was read just before is not read again by itself.
  client.setDefaultOptions({ queries: { retry: false, staleTime: FRESH_FOR_MS } });
  await showView();
  hello('S1');
  await readsSettled();
  const reads: string[] = [];
  const onRequest = ({ request }: { request: Request }) => {
    if (request.method === 'GET') {
      reads.push(new URL(request.url).pathname);
    }
  };
  server.events.on('request:start', onRequest);
  onTestFinished(() => {
    server.events.removeListener('request:start', onRequest);
  });
  return { client, stored, reads };
}

/** Someone else puts a note in a group of the view, and renames a folder. */
const someoneElseChanges = ({ stored }: Opened) => {
  stored.byAnother.addNote(THEIR_NOTE, SERVICES);
  const [first, ...others] = fixtures.tree.items;
  const renamed = { ...first, name: THEIR_FOLDER, label: THEIR_FOLDER, text: THEIR_FOLDER };
  server.use(
    http.get('*/api/models/:modelId/tree', () =>
      HttpResponse.json({ items: [renamed, ...others] }),
    ),
  );
  lastChange = { by: 'someone', at: '2026-12-28T10:00:00.000Z', operation: 'compound' };
};
const theirsShow = () => ({
  note: figure(THEIR_NOTE) !== null,
  folder: document.querySelector(`[role="treeitem"][title="${THEIR_FOLDER}"]`) !== null,
});
/** An own edit, after which only the view is read again. */
const ownEdit = async ({ client, stored }: Opened) => {
  await storedAndRead(client, stored, () => {
    drag(AFTER, 0, 12);
  });
};
const takeOwn = (opened: Opened) => {
  lastChange = modelRead(opened)?.lastChange ?? null;
  expect(lastChange).toMatchObject({ operation: 'setBounds' });
};

/** A way in which the last change of the model reaches the tab, without what it and others changed. */
interface Way {
  readonly by: string;
  /** Makes the changes meanwhile too. */
  readonly miss: (opened: Opened) => Promise<void>;
  /** What the own edit has read again shows already. */
  readonly shown?: { readonly note: boolean; readonly folder: boolean };
}
const readModel = ({ client }: Opened) =>
  act(() => client.refetchQueries({ queryKey: queryKeys.model(fixtures.MODEL_ID), exact: true }));
const ways: readonly Way[] = [
  {
    by: 'a refused stream',
    miss: async (opened) => {
      streamBreaks();
      someoneElseChanges(opened);
      stream()?.fail(2);
      await readsSettled();
    },
  },
  {
    by: 'a return to the window',
    miss: async (opened) => {
      streamBreaks();
      someoneElseChanges(opened);
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await readsSettled();
    },
  },
  {
    by: 'a read of the model by a panel',
    miss: async (opened) => {
      streamBreaks();
      someoneElseChanges(opened);
      await readModel(opened);
    },
  },
  {
    by: 'an own edit',
    miss: async (opened) => {
      streamBreaks();
      someoneElseChanges(opened);
      await ownEdit(opened);
      takeOwn(opened);
    },
    shown: { note: true, folder: false },
  },
  {
    by: 'an own edit under way as the stream broke',
    miss: async (opened) => {
      const store = opened.stored.holdStore('setBounds');
      drag(AFTER, 0, 12);
      await waitFor(() => {
        expect(types(opened.stored)).toEqual(['setBounds']);
      });
      streamBreaks();
      someoneElseChanges(opened);
      await storedAndRead(opened.client, opened.stored, store.open);
      takeOwn(opened);
    },
    shown: { note: true, folder: false },
  },
  {
    by: 'an own edit, and a stream that ended with a check of the access that failed',
    miss: async (opened) => {
      // The stream held the change back during the check, and dropped it.
      someoneElseChanges(opened);
      await ownEdit(opened);
      takeOwn(opened);
      stream()?.emit('access', {});
      streamBreaks();
      await readsSettled();
    },
    shown: { note: true, folder: false },
  },
  {
    by: 'a refused stream, and the model opened again',
    miss: async (opened) => {
      streamBreaks();
      someoneElseChanges(opened);
      stream()?.fail(2);
      await readsSettled();
      expect(theirsShow()).toEqual({ note: false, folder: false });
      await closeModel();
      await showView();
      await readsSettled();
    },
    // As the model opens, the last change that it has is compared at once.
    shown: { note: true, folder: true },
  },
  {
    by: 'the model opened again',
    miss: async (opened) => {
      await closeModel();
      someoneElseChanges(opened);
      // The model was read before the view, and is not fresh any more.
      await opened.client.invalidateQueries({
        queryKey: queryKeys.model(fixtures.MODEL_ID),
        exact: true,
      });
      await showView();
      await readsSettled();
    },
  },
];

describe('what someone else changed while the event stream was away (#586)', () => {
  it.each(ways)(
    'is read and drawn at the next hello, after $by',
    async ({ miss, shown = { note: false, folder: false } }) => {
      const opened = await openModel();
      await miss(opened);
      // The tab has the last change, and shows nothing of the rest.
      expect(modelRead(opened)?.lastChange).toEqual(lastChange);
      expect(theirsShow()).toEqual(shown);
      hello('S2');
      await waitFor(() => {
        expect(theirsShow()).toEqual({ note: true, folder: true });
      });
      // Once: the stream misses nothing from then on.
      await readsSettled();
      opened.reads.length = 0;
      streamBreaks();
      hello('S3');
      await readsSettled();
      expect(opened.reads).toEqual([MODEL]);
    },
  );

  it.each(ways.filter(({ shown }) => shown === undefined))(
    'counts for Delete from View (keep children) right after that hello, after $by',
    async ({ miss }) => {
      const opened = await openModel();
      const { client, stored } = opened;
      await miss(opened);
      const reads = holdStaleReads(client, stored);
      hello('S2');
      await waitFor(() => {
        expect(reads.begun()).toBe(true);
      });
      await deleteKeeping(SERVICES);
      expect(figure(THEIR_NOTE)).toBeNull();
      reads.open();
      await waitFor(() => {
        expect(stored.statuses).toEqual([200]);
      });
      expect(stored.childrenOf(LAYERED).slice(-4)).toEqual([FIRST, SECOND, THIRD, THEIR_NOTE]);
      await waitFor(() => {
        expect(figure(THEIR_NOTE)).not.toBeNull();
      });
    },
  );
});

describe('an event stream that missed nothing (#586)', () => {
  it.each([
    { after: 'no change', make: () => Promise.resolve() },
    { after: 'an own edit', make: ownEdit },
    {
      after: 'an own edit and its Undo',
      make: async (opened: Opened) => {
        await ownEdit(opened);
        await storedAndRead(opened.client, opened.stored, () => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
        });
      },
    },
    {
      after: 'a change that it told',
      make: async () => {
        act(() => {
          tellChange('setBounds');
        });
        await readsSettled();
      },
    },
    {
      after: 'a change that it told after an own edit',
      make: async (opened: Opened) => {
        await ownEdit(opened);
        act(() => {
          tellChange('setBounds');
        });
        await readsSettled();
      },
    },
  ])('has only the access read again as it opens again, after $after', async ({ make }) => {
    const opened = await openModel();
    await make(opened);
    lastChange = modelRead(opened)?.lastChange ?? null;
    // Broken, refused, and open again.
    for (const [id, state] of [
      ['S2', 0],
      ['S3', 2],
    ] as const) {
      stream()?.fail(state);
      await readsSettled();
      opened.reads.length = 0;
      hello(id);
      await readsSettled();
      expect(opened.reads).toEqual([MODEL]);
    }
    expect(figure(HOLDING)).not.toBeNull();
  });

  it('has nothing read again as the model opens again', async () => {
    const opened = await openModel();
    await ownEdit(opened);
    lastChange = modelRead(opened)?.lastChange ?? null;
    await closeModel();
    await showView();
    await readsSettled();
    opened.reads.length = 0;
    hello('S2');
    await readsSettled();
    expect(opened.reads).toEqual([]);
  });
});

describe('a change that no stream told', () => {
  it('shows after a read of the model that failed, also when the next was answered before the failure was drawn', async () => {
    const opened = await openModel();
    someoneElseChanges(opened);
    const unavailable = () => HttpResponse.json({ message: 'starting' }, { status: 503 });
    server.use(http.get('*/api/models/:modelId', unavailable, { once: true }));
    const model = { queryKey: queryKeys.model(fixtures.MODEL_ID), exact: true };
    const states: unknown[] = [];
    await act(async () => {
      for (let read = 0; read < 2; read += 1) {
        await opened.client.refetchQueries(model);
        states.push(opened.client.getQueryState(model.queryKey)?.status);
      }
    });
    expect(states).toEqual(['error', 'success']);
    await waitFor(() => {
      expect(theirsShow()).toEqual({ note: true, folder: true });
    });
  });
});
