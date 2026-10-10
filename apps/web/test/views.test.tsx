// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

const LAYOUT_KEY = 'webarchi.workbench.layout.v1';
const LAYERED = '4056';

// happy-dom lays nothing out; the tree's virtualiser reads the height of its scroll element.
const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 4000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
});

const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};
const tabTitles = () =>
  [...document.querySelectorAll('.dv-default-tab-content')].map((tab) => tab.textContent);
const canvas = () => document.querySelector(`[data-view="${LAYERED}"] svg`);
/** The layers of the drawing: objects, connections, feedback, and the selection. */
const layer = (index: number) => [
  ...(canvas()?.firstElementChild?.children[index]?.children ?? []),
];
/** The title of the properties panel; the hints panel has a heading of its own. */
const heading = () =>
  [...document.querySelectorAll('h2')].find((each) => each.closest('article') === null)
    ?.textContent;

async function openLayeredView() {
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  // A double click in a browser clicks first, which selects.
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(layer(0).length).toBeGreaterThan(0);
  });
}

/** Presses on the figure with this text; in happy-dom the view is at (0, 0) and not zoomed. */
function pressOn(text: string) {
  const figure = layer(0).find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  const svg = canvas();
  svg?.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      pointerId: 1,
      clientX: Number(match[1]) + 5,
      clientY: Number(match[2]) + 5,
    }),
  );
}

describe('views in the editor area', () => {
  it('opens a view from the tree in a tab, drawn by the own engine', async () => {
    await openLayeredView();
    expect(tabTitles()).toContain('Layered View');
    const view = fixtures.views[LAYERED];
    const count = (nodes: readonly unknown[] | undefined): number =>
      (nodes ?? []).reduce<number>(
        (sum, node) => sum + 1 + count((node as { children?: readonly unknown[] }).children),
        0,
      );
    expect(layer(0)).toHaveLength(count(view?.view.children as readonly unknown[]));
    // A second double click brings the same tab to the front instead of a second one.
    fireEvent.doubleClick(row('Layered View'));
    expect(tabTitles().filter((title) => title === 'Layered View')).toHaveLength(1);
  });

  it('shows the properties of what is pressed, and of the view on the background', async () => {
    await openLayeredView();
    pressOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    expect(layer(3)).toHaveLength(9);
    // The tree is not linked by default: it keeps its selection.
    expect(row('Layered View').getAttribute('aria-selected')).toBe('true');

    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: -50, clientY: -50 }),
      );
    }
    await waitFor(() => {
      expect(heading()).toBe('Layered View');
    });
    expect(layer(3)).toHaveLength(0);
  });

  it('links the tree and the view with "Link to Editor"', async () => {
    await openLayeredView();
    fireEvent.click(screen.getByRole('button', { name: 'Link to Editor' }));
    pressOn('Client');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    // A selection in the tree selects the concept's figures in the view.
    fireEvent.doubleClick(row('Processes'));
    await waitFor(() => {
      expect(row('Handle Claim')).toBeTruthy();
    });
    fireEvent.click(row('Handle Claim'));
    await waitFor(() => {
      expect(heading()).toBe('Handle Claim (Business Process)');
    });
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    const selected = layer(3)[0]?.getAttribute('x');
    const handleClaim = layer(0).find((node) => node.textContent === 'Handle Claim');
    expect(handleClaim?.getAttribute('transform')).toBe(
      `translate(${selected ?? ''} ${layer(3)[0]?.getAttribute('y') ?? ''})`,
    );
  });

  it('opens a view from "Used in Views" with the concept selected in it', async () => {
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(row('Business')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Business'));
    await waitFor(() => {
      expect(row('Actors')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Actors'));
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    const views = screen.getByRole('list', { name: 'Used in Views:' });
    fireEvent.doubleClick(within(views).getByRole('button', { name: 'Layered View' }));
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    expect(tabTitles()).toContain('Layered View');
    // What the view was opened for is not kept with the layout.
    await waitFor(() => {
      expect(window.localStorage.getItem(LAYOUT_KEY)).toContain(`view:${LAYERED}`);
    });
    expect(window.localStorage.getItem(LAYOUT_KEY)).not.toMatch(/"select"|"request"/);
  });

  it('selects the concept again in a view that is open already', async () => {
    await openLayeredView();
    fireEvent.doubleClick(row('Business'));
    await waitFor(() => {
      expect(row('Actors')).toBeTruthy();
    });
    fireEvent.doubleClick(row('Actors'));
    await waitFor(() => {
      expect(row('Client')).toBeTruthy();
    });
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    // The tree is not linked, so the open view has nothing selected yet.
    expect(layer(3)).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    const openFromAnalysis = () => {
      const views = screen.getByRole('list', { name: 'Used in Views:' });
      fireEvent.doubleClick(within(views).getByRole('button', { name: 'Layered View' }));
    };
    openFromAnalysis();
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    expect(tabTitles().filter((title) => title === 'Layered View')).toHaveLength(1);

    // Each opening selects again, also for the same concept. Showing Client moved the view, so
    // the background is pressed far away from the figures.
    for (const type of ['pointerdown', 'pointerup']) {
      canvas()?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: -1e5, clientY: -1e5 }),
      );
    }
    expect(layer(3)).toHaveLength(0);
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Analysis' }));
    openFromAnalysis();
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
  });

  it('shows the active view in the outline, and nothing when it closes', async () => {
    await openLayeredView();
    const outline = await screen.findByRole('img', { name: 'Outline of the active view' });
    expect(outline.querySelectorAll('rect').length).toBeGreaterThan(1);
    const tab = [...document.querySelectorAll('.dv-default-tab')].find(
      (each) => each.textContent === 'Layered View',
    );
    const close = tab?.querySelector('.dv-default-tab-action');
    if (close == null) {
      throw new Error('The view tab has no close action');
    }
    fireEvent.click(close);
    expect(await screen.findByText('The outline shows the view in the editor area.')).toBeTruthy();
  });

  it('is no longer the active view once another tab hides it', async () => {
    await openLayeredView();
    const outline = await screen.findByRole('img', { name: 'Outline of the active view' });
    expect(outline.querySelectorAll('rect').length).toBeGreaterThan(1);
    const welcome = [...document.querySelectorAll<HTMLElement>('.dv-default-tab')].find(
      (each) => each.textContent === 'Views',
    );
    if (welcome === undefined) {
      throw new Error('No tab of the welcome panel');
    }
    fireEvent.pointerDown(welcome);
    fireEvent.mouseDown(welcome);
    fireEvent.click(welcome);
    expect(await screen.findByText('The outline shows the view in the editor area.')).toBeTruthy();
  });

  it('reopens the views of this model with the layout, not those of another model', async () => {
    await openLayeredView();
    await waitFor(() => {
      expect(window.localStorage.getItem(LAYOUT_KEY)).toContain(`view:${LAYERED}`);
    });
    const saved = window.localStorage.getItem(LAYOUT_KEY) ?? '';
    cleanup();
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(tabTitles()).toContain('Layered View');
    });
    cleanup();

    window.localStorage.setItem(
      LAYOUT_KEY,
      saved.replaceAll(`"modelId":"${fixtures.MODEL_ID}"`, '"modelId":"another-model"'),
    );
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    // The tree has read its folders, so that no read is under way when the test ends.
    await waitFor(() => {
      expect(row('Layered View')).toBeTruthy();
    });
    expect(tabTitles()).not.toContain('Layered View');
  });
});
