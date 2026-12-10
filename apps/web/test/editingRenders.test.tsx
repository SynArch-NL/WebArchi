// @vitest-environment happy-dom

// The editing context split by how often its parts change (performance plan D3, #212): while an
// edit is under way, the busy flag renders neither the view editor nor the tree's rows nor the
// property sections, which use the context's functions and its revision only. Their renders are
// counted through what each render of them calls.

import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DraftModule from '../src/model/draft.ts';
import type * as ViewSceneModule from '../src/views/viewScene.ts';
import type * as TreeRowsModule from '../src/workbench/tree/TreeRows.tsx';
import type * as WorkbenchContextModule from '../src/workbench/WorkbenchContext.tsx';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

const renders = vi.hoisted(() => ({
  view: 0,
  rows: 0,
  fields: 0,
  activations: 0,
  /** What the active diagram's panels, such as the outline, were told of a change. */
  outline: 0,
}));

// The view editor reads its view once per render (`useViewScene`), the tree draws its rows in one
// component (`TreeRows`), and every text field of the properties keeps its text (`useDraft`).
vi.mock('../src/views/viewScene.ts', async (load) => {
  const actual = await load<typeof ViewSceneModule>();
  return {
    ...actual,
    useViewScene: (...args: Parameters<typeof actual.useViewScene>) => {
      renders.view += 1;
      return actual.useViewScene(...args);
    },
  };
});
vi.mock('../src/workbench/tree/TreeRows.tsx', async (load) => {
  const actual = await load<typeof TreeRowsModule>();
  return {
    ...actual,
    TreeRows: (props: Parameters<typeof actual.TreeRows>[0]) => {
      renders.rows += 1;
      return actual.TreeRows(props);
    },
  };
});
// The workbench's active view, which a view sets as it activates.
vi.mock('../src/workbench/WorkbenchContext.tsx', async (load) => {
  const actual = await load<typeof WorkbenchContextModule>();
  const counted = new WeakMap<object, ReturnType<typeof actual.useWorkbench>>();
  return {
    ...actual,
    useWorkbench: () => {
      const workbench = actual.useWorkbench();
      let wrapped = counted.get(workbench);
      if (wrapped === undefined) {
        workbench.diagrams.subscribe(() => {
          renders.outline += 1;
        });
        wrapped = {
          ...workbench,
          setActiveView: (next) => {
            if (typeof next === 'object') {
              renders.activations += 1;
            }
            workbench.setActiveView(next);
          },
        };
        counted.set(workbench, wrapped);
      }
      return wrapped;
    },
  };
});
vi.mock('../src/model/draft.ts', async (load) => {
  const actual = await load<typeof DraftModule>();
  return {
    ...actual,
    useDraft: (...args: Parameters<typeof actual.useDraft>) => {
      renders.fields += 1;
      return actual.useDraft(...args);
    },
  };
});

const LAYERED = '4056';
const GRID_KEY = 'webarchi.diagram.grid.v1';

useLayoutHeight(4000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(
    GRID_KEY,
    JSON.stringify({ size: 12, snap: false, visible: false, guides: false }),
  );
});

afterEach(() => {
  cleanup();
});

const row = (title: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
const figures = () => [
  ...(document.querySelector(`[data-view="${LAYERED}"] svg`)?.firstElementChild?.children[0]
    ?.children ?? []),
];

/** Drags the figure with this text by (dx, dy); in happy-dom the view is at (0, 0), not zoomed. */
function drag(text: string, dx: number, dy: number) {
  const figure = figures().find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  const from = { clientX: Number(match[1]) + 20, clientY: Number(match[2]) + 20 };
  const to = { clientX: from.clientX + dx, clientY: from.clientY + dy };
  const svg = document.querySelector(`[data-view="${LAYERED}"] svg`);
  for (const [type, at] of [
    ['pointerdown', from],
    ['pointermove', to],
    ['pointerup', to],
  ] as const) {
    svg?.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }));
  }
}

/** A copy of a view's read with the figure of a concept moved by (dx, dy). */
function moved<T>(read: T, conceptId: string, dx: number, dy: number): T {
  const copy = structuredClone(read);
  const visit = (object: Record<string, unknown>) => {
    for (const child of (object.children as Record<string, unknown>[] | undefined) ?? []) {
      const bounds = child.bounds as { x?: number; y?: number } | undefined;
      if (child.archimateElement === conceptId && bounds !== undefined) {
        child.bounds = { ...bounds, x: (bounds.x ?? 0) + dx, y: (bounds.y ?? 0) + dy };
      }
      visit(child);
    }
  };
  visit((copy as { view: Record<string, unknown> }).view);
  return copy;
}

const answer = (body: OperationRequest): OperationResult => ({
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [],
  inverse: body.operation,
  lastChange: { by: 'test', at: '2026-11-26T00:00:00.000Z', operation: 'setBounds' },
});

/** Opens the Layered View, moves Client, and waits for the read of the view after the move. */
async function activatesOnce(reads: () => number) {
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) =>
      HttpResponse.json(answer((await request.json()) as OperationRequest)),
    ),
  );
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  const layered = row('Layered View');
  if (layered === undefined) {
    throw new Error('No tree row Layered View');
  }
  renders.activations = 0;
  fireEvent.click(layered);
  fireEvent.doubleClick(layered);
  await waitFor(() => {
    expect(figures().length).toBeGreaterThan(0);
  });
  await waitFor(() => {
    expect(renders.activations).toBeGreaterThan(0);
  });
  const opened = renders.activations;
  const before = reads();
  // An edit, and the read of the view after it, which holds Client where it went: a new scene.
  server.use(
    http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
      HttpResponse.json(moved(fixtures.views[LAYERED], '1337', 30, 10)),
    ),
  );
  drag('Client', 30, 10);
  await screen.findByRole('button', { name: 'Undo Move/Resize' });
  const told = renders.outline;
  await waitFor(() => {
    expect(reads()).toBeGreaterThan(before);
  });
  await new Promise((resolve) => {
    setTimeout(resolve, 100);
  });
  expect(renders.activations).toBe(opened);
  // The outline is told of the new scene all the same.
  expect(renders.outline).toBeGreaterThan(told);
}

/**
 * Makes an edit, and lets the requests after it run on a faked clock until a second of it has
 * passed with no request under way: the reads that wait for a quiet time are made, however slow
 * the machine is. Then waits on the real clock until nothing is read and the screen drew it.
 */
async function editAndItsReads(edit: () => void) {
  let underWay = 0;
  let quietSince: number;
  const started = () => {
    underWay += 1;
    quietSince = Date.now();
  };
  const ended = () => {
    underWay -= 1;
    quietSince = Date.now();
  };
  server.events.on('request:start', started);
  server.events.on('request:end', ended);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    edit();
    quietSince = Date.now();
    // A bound on the faked clock, not the real one: a request that never ends fails here, within
    // the test's own timeout, and the clock is real again for the next test.
    const giveUp = Date.now() + 30_000;
    while (underWay > 0 || Date.now() - quietSince < 1000) {
      if (Date.now() > giveUp) {
        throw new Error(`${String(underWay)} request(s) still under way 30 s after the edit`);
      }
      await act(() => vi.advanceTimersByTimeAsync(50));
      // The answers of the server come in tasks of their own, which the faked clock does not run.
      await act(
        () =>
          new Promise<void>((resolve) => {
            setImmediate(resolve);
          }),
      );
    }
  } finally {
    vi.useRealTimers();
    server.events.removeListener('request:start', started);
    server.events.removeListener('request:end', ended);
  }
  await readsSettled();
}

describe('the editing context split by how often its parts change', () => {
  it('renders neither the view editor nor the tree nor the properties for the busy flag', async () => {
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) =>
        HttpResponse.json(answer((await request.json()) as OperationRequest)),
      ),
    );
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(row('Layered View')).toBeTruthy();
    });
    const layered = row('Layered View');
    if (layered === undefined) {
      throw new Error('No tree row Layered View');
    }
    fireEvent.click(layered);
    fireEvent.doubleClick(layered);
    await waitFor(() => {
      expect(figures().length).toBeGreaterThan(0);
    });
    await readsSettled();
    // An edit, so that Undo is offered, and the reads after it, the last of which confirms the move
    // after its quiet time. They run on a faked clock until a second of it has passed with no
    // request under way, then on the real one until nothing is read: a wait for the state, which
    // the speed of the machine does not change, before the renders are counted.
    await editAndItsReads(() => {
      drag('Client', 30, 10);
    });
    const undo = screen.getByRole('button', { name: 'Undo Move/Resize' });

    // Undo's answer held: the stack is busy until it comes.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        await held;
        return HttpResponse.json(answer(body));
      }),
    );
    const before = { ...renders };
    expect(before.view).toBeGreaterThan(0);
    expect(before.rows).toBeGreaterThan(0);
    // Client's properties show, with the text fields of its name and documentation.
    expect(before.fields).toBeGreaterThan(0);
    fireEvent.click(undo);
    await waitFor(() => {
      expect(screen.getByText('Saving…')).toBeTruthy();
    });
    // A guard that nothing renders while the stack is busy: a pause and then a look, which a busy
    // machine cannot make fail on correct code.
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(renders).toEqual(before);
    release();
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
  });

  it('activates the view as it opens, and not again for each read, which the outline shows', async () => {
    let reads = 0;
    const counted = ({ request }: { request: Request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname.endsWith(`/views/${LAYERED}`)) {
        reads += 1;
      }
    };
    server.events.on('response:mocked', counted);
    try {
      await activatesOnce(() => reads);
    } finally {
      server.events.removeListener('response:mocked', counted);
    }
  });
});
