// @vitest-environment happy-dom

// The touch shell beside the classic one (ADR-0020, issue #170): the shell remembered per browser,
// the handover of the view and its selection at a switch, the library, the view picker, the view
// with its details sheet, and the open model with its event stream kept across a switch.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import {
  clearHandover,
  currentShell,
  peekHandover,
  provideHandover,
  resetShell,
  switchShell,
  takeHandover,
} from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
/** The figure of the business actor Client (1337) in the Layered View. */
const CLIENT_FIGURE = '4071';
const MODEL = fixtures.MODEL_ID;

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
});

/** Shows the touch shell at a route, with what a switch handed over, if anything. */
function showTouch(hash: string, selection?: readonly string[]) {
  window.location.hash = hash;
  const restore =
    selection === undefined
      ? undefined
      : provideHandover(() => ({ modelId: MODEL, viewId: LAYERED, selection }));
  switchShell('touch');
  restore?.();
  return renderWithProviders(<App />);
}

describe('the choice of the shell', () => {
  it('starts in the classic shell, and remembers a switch for the browser', () => {
    expect(currentShell()).toBe('classic');
    switchShell('touch');
    expect(window.localStorage.getItem('webarchi.shell')).toBe('touch');
    resetShell();
    expect(currentShell()).toBe('touch');
  });

  it('hands the view and its selection over once, for the model and the view it names', () => {
    const stop = provideHandover(() => ({ modelId: MODEL, viewId: LAYERED, selection: ['a'] }));
    switchShell('touch');
    stop();
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    expect(takeHandover('another')).toBeUndefined();
    expect(takeHandover(MODEL, 'another view')).toBeUndefined();
    expect(takeHandover(MODEL, LAYERED)).toEqual({
      modelId: MODEL,
      viewId: LAYERED,
      selection: ['a'],
    });
    expect(takeHandover(MODEL)).toBeUndefined();
  });

  it('lets a render read the handover as often as it runs, and its view take it once', () => {
    const stop = provideHandover(() => ({ modelId: MODEL, viewId: LAYERED, selection: ['a'] }));
    switchShell('touch');
    stop();
    const first = peekHandover(MODEL);
    expect(peekHandover(MODEL)).toBe(first);
    expect(peekHandover('another')).toBeUndefined();
    if (first === undefined) {
      throw new Error('No handover');
    }
    clearHandover(first);
    expect(peekHandover(MODEL)).toBeUndefined();
  });
});

describe('the touch shell', () => {
  it('lists the models with the role, and opens one with the view picker', async () => {
    showTouch('#/');
    const link = await screen.findByRole('link', { name: 'Archisurance, Owner' });
    fireEvent.click(link);
    window.location.hash = link.getAttribute('href') ?? '';
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    expect(await within(picker).findByRole('button', { name: 'Layered View' })).toBeTruthy();
    // The field filters the views by name as one types.
    fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search the views' }), {
      target: { value: 'layer' },
    });
    await waitFor(() => {
      expect(within(picker).getAllByRole('button', { name: /View$/ })).toHaveLength(1);
    });
  });

  it('opens the chosen view on the stage, with the view in the details sheet', async () => {
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Layered View' }));
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    });
    await waitFor(() => {
      expect(document.querySelector(`[data-view="${LAYERED}"] > svg`)).not.toBeNull();
    });
    const sheet = await screen.findByRole('complementary', { name: 'Details' });
    expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe('Layered View');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
    expect(within(sheet).getByText('Layered')).toBeTruthy();
    // The view opened last comes first in the picker.
    fireEvent.click(screen.getByRole('button', { name: /Layered View/ }));
    const again = await screen.findByRole('dialog', { name: 'Views' });
    expect(await within(again).findByRole('list', { name: 'Recent' })).toBeTruthy();
  });

  it("takes over a switch's view and selection, and reads the selected concept", async () => {
    showTouch(`#/models/${MODEL}/views/${LAYERED}`, [CLIENT_FIGURE]);
    const sheet = await screen.findByRole('complementary', { name: 'Details' });
    await waitFor(() => {
      expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(
        'Client (Business Actor)',
      );
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show the details' }));
    // Its relations and the views it is in, from the reads of the classic Analysis tab.
    expect(await within(sheet).findByRole('heading', { name: 'Model Relations' })).toBeTruthy();
    const views = fixtures.conceptViews['1337']?.items ?? [];
    expect(views.length).toBeGreaterThan(0);
    for (const each of views) {
      expect(within(sheet).getByRole('button', { name: each.label })).toBeTruthy();
    }
  });

  it('switches back to the classic shell with the view, its selection, and the same stream', async () => {
    showTouch(`#/models/${MODEL}/views/${LAYERED}`, [CLIENT_FIGURE]);
    const sheet = await screen.findByRole('complementary', { name: 'Details' });
    await waitFor(() => {
      expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(
        'Client (Business Actor)',
      );
    });
    const streams = FakeEventSource.opened.length;
    expect(streams).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Classic Interface' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Archisurance' })).toBeTruthy();
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    // The classic Properties panel shows the selection that the touch shell handed over.
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Client (Business Actor)' }),
    ).toBeTruthy();
    // The open model stayed: its event stream was not opened again.
    expect(FakeEventSource.opened).toHaveLength(streams);
    await act(() => Promise.resolve());
  });
});
