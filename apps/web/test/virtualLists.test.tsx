// @vitest-environment happy-dom

// The virtual lists of both shells lay their rows out once (#305): the virtualiser lays every row
// out again whenever it gets another function for the rows' keys, so a function made in each render
// lays out thousands of rows at every scroll. The layouts are counted as the arrays of measurements
// that the virtualiser of each list makes, over the scrolls and renders that change no row: of the
// classic shell's model tree, and of the touch shell's search, add picker, and view picker.

import type * as ReactVirtual from '@tanstack/react-virtual';
import type { Virtualizer } from '@tanstack/react-virtual';
import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { useRowKeys } from '../src/model/rowKeys.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { TreeClipboardProvider } from '../src/workbench/tree/move.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { OWNER, readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';

type AnyVirtualizer = Virtualizer<Element, Element>;

/** The virtualiser of the list rendered last, and how often the lists rendered. */
const lists = vi.hoisted<{ last: unknown; renders: number }>(() => ({
  last: undefined,
  renders: 0,
}));

vi.mock('@tanstack/react-virtual', async (load) => {
  const actual = await load<typeof ReactVirtual>();
  return {
    ...actual,
    useVirtualizer: (options: Parameters<typeof actual.useVirtualizer>[0]) => {
      const virtualizer = actual.useVirtualizer(options);
      lists.last = virtualizer;
      lists.renders += 1;
      return virtualizer;
    },
  };
});

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';

useLayoutHeight(480);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  lists.last = undefined;
  lists.renders = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
});

const list = () => lists.last as AnyVirtualizer;

/** Runs what renders a list without a change of its rows, and expects it laid out once. */
async function expectOneLayout(render: () => void) {
  await readsSettled();
  const before = { layout: list().measurementsCache, renders: lists.renders };
  expect(before.layout.length).toBeGreaterThan(0);
  render();
  await readsSettled();
  expect(lists.renders).toBeGreaterThan(before.renders);
  expect(list().measurementsCache).toBe(before.layout);
}

/** Scrolls the list by a few rows, as a finger or a wheel does. */
function scroll(by: number) {
  const element = list().scrollElement;
  if (element === null) {
    throw new Error('The list has no scroll element');
  }
  act(() => {
    element.scrollTop += by;
    fireEvent.scroll(element);
  });
}

/** The touch shell on a view. */
async function showTouch() {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
  });
}

describe('the virtual lists of the touch shell', () => {
  it('lay the matches of the search out once', async () => {
    await showTouch();
    fireEvent.click(screen.getByRole('button', { name: 'Search the Model' }));
    const search = await screen.findByRole('dialog', { name: 'Search the Model' });
    fireEvent.change(within(search).getByRole('searchbox'), { target: { value: 'customer' } });
    fireEvent.keyDown(within(search).getByRole('searchbox'), { key: 'Enter' });
    await within(search).findByRole('list', { name: 'Matches' });
    await expectOneLayout(() => {
      fireEvent.click(within(search).getByRole('button', { name: 'Filters' }));
    });
    await expectOneLayout(() => {
      scroll(200);
    });
  });

  it('lay the rows of the add picker out once, also when they are made again', async () => {
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'editor', manage: false } }),
      ),
    );
    await showTouch();
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    const picker = await screen.findByRole('dialog', { name: 'New Element' });
    await within(picker).findByRole('heading', { name: 'New' });
    await expectOneLayout(() => {
      scroll(200);
    });
  });

  it('lay the views of the view picker out once', async () => {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    await within(picker).findByRole('list', { name: 'All views' });
    await expectOneLayout(() => {
      scroll(200);
    });
  });
});

describe('the virtual list of the classic shell', () => {
  it('lays the rows of the model tree out once', async () => {
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={MODEL}>
        <TreeClipboardProvider>
          <ModelTree />
        </TreeClipboardProvider>
      </WorkbenchProvider>,
    );
    await screen.findByRole('treeitem', { name: /Business/ });
    await expectOneLayout(() => {
      scroll(44);
    });
  });
});

describe('the keys of the rows (useRowKeys)', () => {
  it('stay one function until a key or the order of the rows changes', () => {
    const row = (key: string) => ({ key });
    const { result, rerender } = renderHook(
      ({ rows }) => useRowKeys(rows, (each: { readonly key: string }) => each.key),
      { initialProps: { rows: [row('a'), row('b')] } },
    );
    const first = result.current;
    expect([first(0), first(1), first(2)]).toEqual(['a', 'b', 2]);
    rerender({ rows: [row('a'), row('b')] });
    expect(result.current).toBe(first);
    for (const [keys, last] of [
      [['b', 'a'], 'a'],
      [['b', 'a', 'c'], 'c'],
      [['b', 'a'], 'a'],
      [['b', 'd'], 'd'],
    ] as const) {
      const before = result.current;
      rerender({ rows: keys.map(row) });
      expect(result.current).not.toBe(before);
      expect(result.current(keys.length - 1)).toBe(last);
    }
  });
});
