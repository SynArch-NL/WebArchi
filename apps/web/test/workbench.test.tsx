// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hrefOf, routeOf } from '../src/routing.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

const LAYOUT_KEY = 'webarchi.workbench.layout.v1';
const PANEL_TITLES = ['Views', 'Models', 'Outline', 'Properties', 'Hints'];

const tabTitles = () =>
  Array.from(document.querySelectorAll('.dv-default-tab-content'), (tab) => tab.textContent);

// happy-dom lays nothing out; the tree's virtualiser reads the height of its scroll element.
const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 2000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();

/** Waits until the model tree has read its folders, so that no read is under way. */
async function treeRead() {
  await waitFor(() => {
    expect(
      document.querySelector('[role="treeitem"][aria-label="Views"][aria-expanded="true"]'),
    ).not.toBeNull();
  });
}
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
});

describe('the routes of the web app', () => {
  it('reads and writes the library, a model, and a view of a model', () => {
    expect(routeOf('')).toEqual({ screen: 'library' });
    expect(routeOf('#/')).toEqual({ screen: 'library' });
    expect(routeOf('#/models/demo-archisurance')).toEqual({
      screen: 'workbench',
      modelId: 'demo-archisurance',
    });
    expect(routeOf('#/models/m%201/views/v%2F2/')).toEqual({
      screen: 'workbench',
      modelId: 'm 1',
      viewId: 'v/2',
    });
    expect(routeOf('#/models/m/views/')).toEqual({ screen: 'library' });
    for (const route of [
      { screen: 'library' } as const,
      { screen: 'workbench', modelId: 'm 1' } as const,
      { screen: 'workbench', modelId: 'm', viewId: 'id-view/1' } as const,
    ]) {
      expect(routeOf(hrefOf(route))).toEqual(route);
    }
  });
});

describe('the workbench', () => {
  it('opens the view of a link in the editor area', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
    await waitFor(() => {
      expect(tabTitles()).toContain('Layered View');
    });
    await waitFor(() => {
      expect(document.querySelector('[data-view="4056"] svg')).not.toBeNull();
    });
    await treeRead();
  });

  it('names the model and lays out the panels as Archi does', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Archisurance' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All models' }).getAttribute('href')).toBe('#/');
    expect(tabTitles().sort()).toEqual([...PANEL_TITLES].sort());
    // Undo and Redo of the model's edits, with nothing to undo yet.
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveProperty('disabled', true);
    await treeRead();
  });

  it('keeps the layout in this browser, and the reset brings back the default', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    // The tree has read its folders before the workbench closes in the middle of this test.
    await treeRead();
    const hints = Array.from(document.querySelectorAll('.dv-default-tab')).find(
      (tab) => tab.textContent === 'Hints',
    );
    const close = hints?.querySelector('.dv-default-tab-action');
    if (close == null) {
      throw new Error('The hints tab has no close action');
    }
    fireEvent.click(close);
    await waitFor(() => {
      expect(window.localStorage.getItem(LAYOUT_KEY)).not.toBeNull();
    });
    cleanup();

    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    await treeRead();
    expect(tabTitles().sort()).toEqual(PANEL_TITLES.filter((title) => title !== 'Hints').sort());

    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }));
    expect(tabTitles().sort()).toEqual([...PANEL_TITLES].sort());
    await treeRead();
  });

  it('falls back to the default layout when the saved one no longer fits', async () => {
    window.localStorage.setItem(LAYOUT_KEY, '{"grid":"not a layout"}');
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    expect(tabTitles().sort()).toEqual([...PANEL_TITLES].sort());
  });

  it('says so when the model does not exist', async () => {
    renderWithProviders(<Workbench modelId="no-such-model" />);
    expect(
      await screen.findByText('The model could not be opened: No model no-such-model'),
    ).toBeTruthy();
    expect(document.querySelector('.dv-dockview')).toBeNull();
  });
});
