// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { keepContentOf } from '../src/browserStorage.ts';
import { hrefOf, routeOf } from '../src/routing.ts';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

const LAYOUT_KEY = 'webarchi.workbench.layout.v1';
const PANEL_TITLES = ['Views', 'Models', 'Outline', 'Properties', 'Hints'];

const tabTitles = () =>
  Array.from(document.querySelectorAll('.dv-default-tab-content'), (tab) => tab.textContent);

/** The titles of the tabs of each group of panels, a group being an area of the workbench. */
const tabsPerGroup = () =>
  Array.from(document.querySelectorAll('.dv-groupview'), (group) =>
    Array.from(group.querySelectorAll('.dv-default-tab-content'), (tab) => tab.textContent),
  );

/** Closes a tab by its title, as the user does with its cross. */
function closeTab(title: string) {
  const tab = Array.from(document.querySelectorAll('.dv-default-tab')).find(
    (each) => each.textContent === title,
  );
  const close = tab?.querySelector('.dv-default-tab-action');
  if (close == null) {
    throw new Error(`The tab ${title} has no close action`);
  }
  fireEvent.click(close);
}

useLayoutHeight(2000);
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

  it('keeps the arrangement when the session ends, with the views that were open closed (#301)', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
    await waitFor(() => {
      expect(tabTitles()).toContain('Layered View');
    });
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
      const saved = window.localStorage.getItem(LAYOUT_KEY) ?? '';
      expect(saved).toContain('Layered View');
      expect(saved).not.toContain('"hints"');
    });
    const arranged = tabTitles().filter((title) => title !== 'Layered View');
    expect(arranged).not.toContain('Hints');
    cleanup();

    // The session ends: the kept layout names no view of the model any more.
    keepContentOf(undefined);
    const kept = window.localStorage.getItem(LAYOUT_KEY) ?? '';
    expect(kept).not.toContain('Layered View');
    expect(kept).not.toContain('4056');
    expect(kept).not.toContain(fixtures.MODEL_ID);
    expect(kept).toContain('"tree"');

    // The next workbench opens with the user's arrangement, and without the view.
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    await treeRead();
    expect(tabTitles().sort()).toEqual([...arranged].sort());
    expect(document.querySelector('[data-view="4056"]')).toBeNull();
  }, 30_000);

  it('leaves no view of the model in the kept layout when the user signs out of the workbench (#301)', async () => {
    window.localStorage.setItem('webarchi.shell', 'classic');
    resetShell();
    window.location.hash = `#/models/${fixtures.MODEL_ID}/views/4056`;
    try {
      renderWithProviders(
        <SessionGate>
          <App />
        </SessionGate>,
      );
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      await waitFor(() => {
        expect(window.localStorage.getItem(LAYOUT_KEY)).toContain('Layered View');
      });
      fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Sign Out' }));
      await screen.findByRole('heading', { name: 'Sign in' });
      // Also once the workbench has gone from the screen, which writes its layout no more.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const kept = window.localStorage.getItem(LAYOUT_KEY) ?? '';
      expect(kept).toContain('"tree"');
      expect(kept).not.toContain('Layered View');
      expect(kept).not.toContain('4056');
    } finally {
      window.location.hash = '';
    }
  }, 30_000);

  describe('with the placeholder tab of the editor area closed (#301)', () => {
    /** The areas of a workbench that shows one view and no placeholder tab. */
    const WITH_VIEW = [['Models'], ['Outline'], ['Layered View'], ['Hints'], ['Properties']];
    /** The same areas once the views are closed: the placeholder is back in the editor area. */
    const WITH_PLACEHOLDER = [['Models'], ['Outline'], ['Views'], ['Hints'], ['Properties']];

    /** A user opens a view, closes the placeholder tab, and leaves; the layout is kept. */
    async function leaveWithOnlyTheView() {
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      closeTab('Views');
      await waitFor(() => {
        const saved = window.localStorage.getItem(LAYOUT_KEY) ?? '';
        expect(saved).toContain('Layered View');
        expect(saved).not.toContain('"welcome"');
      });
      expect(tabsPerGroup()).toEqual(WITH_VIEW);
      cleanup();
    }

    it('keeps the editor area when the session ends, and opens the next view in it', async () => {
      await leaveWithOnlyTheView();
      keepContentOf(undefined);

      // The tabs of the views close; their area stays where the user had it, with its placeholder.
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
      await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
      await treeRead();
      expect(tabsPerGroup()).toEqual(WITH_PLACEHOLDER);
      cleanup();

      // A view opens there, and not in front of the model tree.
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      expect(tabsPerGroup()).toEqual([
        ['Models'],
        ['Outline'],
        ['Views', 'Layered View'],
        ['Hints'],
        ['Properties'],
      ]);
      expect(document.querySelector('[role="tree"]')).not.toBeNull();
    }, 30_000);

    it('keeps the editor area when the kept tabs are the views of another model', async () => {
      await leaveWithOnlyTheView();
      const kept = window.localStorage.getItem(LAYOUT_KEY) ?? '';
      window.localStorage.setItem(
        LAYOUT_KEY,
        kept.replaceAll(fixtures.MODEL_ID, 'another-model').replaceAll('4056', '9999'),
      );

      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      expect(tabsPerGroup()).toEqual([
        ['Models'],
        ['Outline'],
        ['Views', 'Layered View'],
        ['Hints'],
        ['Properties'],
      ]);
      expect(document.querySelector('[role="tree"]')).not.toBeNull();
    }, 30_000);

    it('keeps the tabs of the same model, and brings no placeholder back beside them', async () => {
      await leaveWithOnlyTheView();
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      expect(tabsPerGroup()).toEqual(WITH_VIEW);
    }, 30_000);

    it('opens a view in an editor area of its own when the layout has none left', async () => {
      // The user closes the placeholder tab without a view open: no editor area is left.
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
      await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
      await treeRead();
      closeTab('Views');
      await waitFor(() => {
        expect(window.localStorage.getItem(LAYOUT_KEY) ?? '"welcome"').not.toContain('"welcome"');
      });
      expect(tabsPerGroup()).toEqual([['Models'], ['Outline'], ['Hints'], ['Properties']]);
      cleanup();

      // The kept layout is the user's, without an editor area, until a view opens.
      renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} viewId="4056" />);
      await waitFor(() => {
        expect(tabTitles()).toContain('Layered View');
      });
      await treeRead();
      // Beside the hints, where the default layout has the editor area; not with the model tree.
      expect(tabsPerGroup()).toEqual(WITH_VIEW);
      expect(document.querySelector('[role="tree"]')).not.toBeNull();
    }, 30_000);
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
