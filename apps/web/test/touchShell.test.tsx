// @vitest-environment happy-dom

// The touch shell beside the classic one (ADR-0020, issue #170): the shell remembered per browser,
// the handover of the view and its selection at a switch, the library, the view picker, the view
// with its details sheet, and the open model with its event stream kept across a switch.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { defaultName } from '@webarchi/core';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import {
  clearHandover,
  currentShell,
  forgetHandoverOutside,
  peekHandover,
  provideHandover,
  resetShell,
  switchShell,
  takeHandover,
} from '../src/shells/shell.ts';
import { takeLostAccess } from '../src/model/lostAccess.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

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

/** The browser remembers the classic shell, from which a switch starts. */
function rememberClassic() {
  window.localStorage.setItem('webarchi.shell', 'classic');
  resetShell();
}

describe('the choice of the shell', () => {
  it('starts in Modern UI when the stored value is unknown, or the storage cannot be read', () => {
    window.localStorage.setItem('webarchi.shell', 'something else');
    resetShell();
    expect(currentShell()).toBe('touch');
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('The storage is blocked.');
    });
    try {
      resetShell();
      expect(currentShell()).toBe('touch');
    } finally {
      getItem.mockRestore();
    }
  });

  it('starts in Modern UI when the browser remembers no shell, and remembers a switch', () => {
    expect(currentShell()).toBe('touch');
    switchShell('classic');
    expect(window.localStorage.getItem('webarchi.shell')).toBe('classic');
    resetShell();
    expect(currentShell()).toBe('classic');
    switchShell('touch');
    expect(window.localStorage.getItem('webarchi.shell')).toBe('touch');
    resetShell();
    expect(currentShell()).toBe('touch');
  });

  it('hands the view and its selection over once, for the model and the view it names', () => {
    // From the classic shell, which the browser remembers.
    rememberClassic();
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

  it('clears a view from the route when the shell hands over none', () => {
    // From the classic shell, which the browser remembers.
    rememberClassic();
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    const stop = provideHandover(() => ({ modelId: MODEL, selection: [] }));
    switchShell('touch');
    stop();
    expect(window.location.hash).toBe(`#/models/${MODEL}`);
  });

  it('hands over the view of the classic shell that is still read when the user switches', async () => {
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
    // The browser remembers the classic shell.
    switchShell('classic');
    renderWithProviders(<App />);
    // The view's tab is there, while its read is under way.
    await waitFor(() => {
      expect(
        [...document.querySelectorAll('.dv-default-tab')].some(
          (tab) => tab.textContent === 'Reading the view…',
        ),
      ).toBe(true);
    });
    act(() => {
      switchShell('touch');
    });
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
  });

  it('forgets a handover that no shell took once the route leaves its model', () => {
    // From the classic shell, which the browser remembers.
    rememberClassic();
    const stop = provideHandover(() => ({ modelId: MODEL, viewId: LAYERED, selection: ['a'] }));
    switchShell('touch');
    stop();
    forgetHandoverOutside(MODEL);
    expect(peekHandover(MODEL)).toBeDefined();
    forgetHandoverOutside(undefined);
    expect(peekHandover(MODEL)).toBeUndefined();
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
      // The views' own rows, not their `⋯` or New View.
      expect(
        within(within(picker).getByRole('list', { name: 'All views' })).getAllByRole('button', {
          name: /^(?!Details of ).*View$/,
        }),
      ).toHaveLength(1);
    });
  });

  it('says when a model has more views than one answer holds, and finds the others by name', async () => {
    const answer = fixtures.searches['views=true'];
    const [first, other] = answer?.matches ?? [];
    if (answer === undefined || first === undefined || other === undefined) {
      throw new Error('No recorded views');
    }
    const asked: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/search', ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query.toString());
        return HttpResponse.json(
          query.has('text')
            ? { ...answer, matches: [{ ...other, label: 'Far Away View' }], total: 1 }
            : { ...answer, matches: [first], total: 6001 },
        );
      }),
    );
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    expect(
      await within(picker).findByText(
        'The first 1 of 6,001 views are shown; type a name, or read more at the end.',
      ),
    ).toBeTruthy();
    expect(asked[0]).toBe('views=true&limit=5000');
    fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search the views' }), {
      target: { value: 'far' },
    });
    expect(await within(picker).findByRole('button', { name: 'Far Away View' })).toBeTruthy();
    expect(asked).toContain('text=far&views=true&limit=5000');
    // The name's search answered all its views: nothing more to read.
    expect(within(picker).queryByRole('button', { name: /^More views/ })).toBeNull();
  });

  it('reads the next views at the end of the list until it holds them all (#183)', async () => {
    const answer = fixtures.searches['views=true'];
    const [first, other] = answer?.matches ?? [];
    if (answer === undefined || first === undefined || other === undefined) {
      throw new Error('No recorded views');
    }
    // Three views, one answer each: the one of the first answer, and two after it.
    const pages = [
      [first],
      [{ ...other, id: 'id-second', label: 'Second View' }],
      [{ ...other, id: 'id-last', label: 'Last View' }],
    ];
    const asked: string[] = [];
    server.use(
      http.get('*/api/models/:modelId/search', async ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query.toString());
        const offset = Number(query.get('offset') ?? 0);
        // The next views take a while, so that the button is seen waiting.
        if (offset > 0) {
          await delay(50);
        }
        return HttpResponse.json({ ...answer, matches: pages[offset] ?? [], total: 3 });
      }),
    );
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    expect(
      await within(picker).findByText(
        'The first 1 of 3 views are shown; type a name, or read more at the end.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(picker).getByRole('button', { name: 'More views (2)' }));
    const waiting = await within(picker).findByRole('button', { name: 'Reading more views…' });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    expect(await within(picker).findByRole('button', { name: 'Second View' })).toBeTruthy();
    expect(asked).toContain('views=true&limit=5000&offset=1');
    expect(
      within(picker).getByText(
        'The first 2 of 3 views are shown; type a name, or read more at the end.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(picker).getByRole('button', { name: 'More views (1)' }));
    fireEvent.click(await within(picker).findByRole('button', { name: 'Last View' }));
    expect(asked).toContain('views=true&limit=5000&offset=2');
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/id-last`);
    });
  });

  /** Answers the views' search with these many views, `View 0` first. */
  const answerViews = (count: number) => {
    const answer = fixtures.searches['views=true'];
    const [first] = answer?.matches ?? [];
    if (answer === undefined || first === undefined) {
      throw new Error('No recorded views');
    }
    const matches = Array.from({ length: count }, (_, index) => ({
      ...first,
      id: `id-view-${String(index)}`,
      label: `View ${String(index)}`,
    }));
    server.use(
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json({ ...answer, matches, total: count }),
      ),
    );
  };

  /** The list of all views and its scroll element, once the picker shows it. */
  async function allViews() {
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    const list = await within(picker).findByRole('list', { name: 'All views' });
    const scroller = list.closest('[class*="pickerBody"]');
    if (!(scroller instanceof HTMLElement)) {
      throw new Error('No scroll element of the picker');
    }
    return { list, scroller, rows: () => list.querySelectorAll(':scope > li') };
  }

  it('places the list of all views below what lies above it in its scroll element (#280)', async () => {
    // What lies above the list takes 1,000 px of the scroll element's 2,000: the rows in sight
    // are those in the 1,000 px below it, and not those of the whole scroll element.
    vi.stubGlobal(
      'ResizeObserver',
      // An observer of the test, which reports once at each observation, as a browser's does.
      class implements ResizeObserver {
        readonly report: ResizeObserverCallback;
        constructor(report: ResizeObserverCallback) {
          this.report = report;
        }
        observe() {
          queueMicrotask(() => {
            this.report([], this);
          });
        }
        unobserve() {
          // Nothing is kept per element.
        }
        disconnect() {
          // Nothing is kept per element.
        }
      },
    );
    const box = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const top = this.getAttribute('aria-label') === 'All views' ? 1000 : 0;
        return DOMRect.fromRect({ x: 0, y: top, width: 400, height: 0 });
      });
    try {
      answerViews(100);
      showTouch(`#/models/${MODEL}`);
      const { rows } = await allViews();
      // 21 rows of 48 px in the 1,000 px in sight, and the 10 beside them.
      await waitFor(() => {
        expect(rows().length).toBe(31);
      });
    } finally {
      box.mockRestore();
    }
  });

  it('keeps a row that holds the focus in the page while it scrolls out of sight (#280)', async () => {
    answerViews(100);
    showTouch(`#/models/${MODEL}`);
    const { list, scroller } = await allViews();
    const button = await within(list).findByRole('button', { name: 'View 0' });
    act(() => {
      button.focus();
    });
    act(() => {
      scroller.scrollTop = 48 * 90;
      fireEvent.scroll(scroller);
    });
    expect(await within(list).findByRole('button', { name: 'View 99' })).toBeTruthy();
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
    // The last one that had it stays once the focus leaves the list, as what the row opened gives it back (#307).
    act(() => {
      within(screen.getByRole('dialog', { name: 'Views' }))
        .getByRole('searchbox', { name: 'Search the views' })
        .focus();
    });
    act(() => {
      fireEvent.scroll(scroller);
    });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
    expect(button.isConnected).toBe(true);
    // Once another row has the focus, it leaves the page with the others out of sight.
    act(() => {
      within(list).getByRole('button', { name: 'View 99' }).focus();
    });
    act(() => {
      fireEvent.scroll(scroller);
    });
    await waitFor(() => {
      expect(button.isConnected).toBe(false);
    });
  });

  it('keeps only the rows in sight of 10,000 views in the page, also as a name is typed (#280)', async () => {
    const answer = fixtures.searches['views=true'];
    const [first] = answer?.matches ?? [];
    if (answer === undefined || first === undefined) {
      throw new Error('No recorded views');
    }
    const viewsOf = (from: number) =>
      Array.from({ length: 5000 }, (_, index) => ({
        ...first,
        id: `id-view-${String(from + index)}`,
        label: `${from + index === 9999 ? 'Last' : 'Capability'} map ${String(from + index)}`,
      }));
    server.use(
      http.get('*/api/models/:modelId/search', ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0);
        return HttpResponse.json({ ...answer, matches: viewsOf(offset), total: 10000 });
      }),
    );
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'More views (5,000)' }));
    const list = await within(picker).findByRole('list', { name: 'All views' });
    await waitFor(() => {
      expect(list.querySelector('li')?.getAttribute('aria-setsize')).toBe('10000');
    });
    const inPage = () => list.querySelectorAll(':scope > li');
    expect(inPage().length).toBeGreaterThan(0);
    expect(inPage().length).toBeLessThan(200);
    // Scrolled to the end, the last views are in the page, and still only those in sight.
    const scroller = list.closest('[class*="pickerBody"]');
    if (!(scroller instanceof HTMLElement)) {
      throw new Error('No scroll element of the picker');
    }
    act(() => {
      scroller.scrollTop = 48 * 10000;
      fireEvent.scroll(scroller);
    });
    expect(await within(list).findByRole('button', { name: 'Last map 9999' })).toBeTruthy();
    expect(inPage().length).toBeLessThan(200);
    // A name typed filters the views read, in the browser, and keeps the rows in sight alone.
    act(() => {
      scroller.scrollTop = 0;
      fireEvent.scroll(scroller);
    });
    fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search the views' }), {
      target: { value: 'map 1' },
    });
    await waitFor(() => {
      expect(list.querySelector('li')?.getAttribute('aria-setsize')).toBe('1111');
    });
    expect(inPage().length).toBeLessThan(200);
    expect(within(list).getByRole('button', { name: 'Capability map 1' })).toBeTruthy();
  });

  it('reads the next views of a name typed, and keeps the list when a read of them fails (#183)', async () => {
    const answer = fixtures.searches['views=true'];
    const [first, other] = answer?.matches ?? [];
    if (answer === undefined || first === undefined || other === undefined) {
      throw new Error('No recorded views');
    }
    const asked: string[] = [];
    let failing = true;
    server.use(
      http.get('*/api/models/:modelId/search', ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query.toString());
        if (!query.has('text')) {
          return HttpResponse.json({ ...answer, matches: [first], total: 6001 });
        }
        if (query.get('offset') === '1') {
          if (failing) {
            failing = false;
            return HttpResponse.json(
              { statusCode: 503, code: 'Unavailable', error: 'Unavailable', message: 'Not now' },
              { status: 503 },
            );
          }
          return HttpResponse.json({
            ...answer,
            matches: [{ ...other, id: 'id-map', label: 'Map' }],
            total: 2,
          });
        }
        return HttpResponse.json({
          ...answer,
          matches: [{ ...other, label: 'Capability map 1' }],
          total: 2,
        });
      }),
    );
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.change(within(picker).getByRole('searchbox', { name: 'Search the views' }), {
      target: { value: 'map' },
    });
    expect(await within(picker).findByRole('button', { name: 'Capability map 1' })).toBeTruthy();
    fireEvent.click(within(picker).getByRole('button', { name: 'More views (1)' }));
    expect(await within(picker).findByRole('alert')).toBeTruthy();
    expect(within(picker).getByRole('alert').textContent).toMatch(/^More views could not be read/);
    // The views read stay, and the button asks again.
    expect(within(picker).getByRole('button', { name: 'Capability map 1' })).toBeTruthy();
    fireEvent.click(within(picker).getByRole('button', { name: 'More views (1)' }));
    expect(await within(picker).findByRole('button', { name: 'Map' })).toBeTruthy();
    expect(within(picker).queryByRole('alert')).toBeNull();
    expect(
      asked.filter((query) => query === 'text=map&views=true&limit=5000&offset=1'),
    ).toHaveLength(2);
  });

  it('opens the chosen view on the stage, with the view in the details sheet', async () => {
    showTouch(`#/models/${MODEL}`);
    const picker = await screen.findByRole('dialog', { name: 'Views' });
    fireEvent.click(await within(picker).findByRole('button', { name: 'Layered View' }));
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    });
    await waitFor(() => {
      expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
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

  it('names a view without a name by its class in the bar', async () => {
    const layered = fixtures.views[LAYERED];
    if (layered === undefined) {
      throw new Error('No Layered View');
    }
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () =>
        HttpResponse.json({ ...layered, view: { ...layered.view, name: '' } }),
      ),
    );
    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    const name = defaultName('ArchimateDiagramModel');
    expect(
      await screen.findByRole('button', { name: `Archisurance, ${name}: Choose a View` }),
    ).toBeTruthy();
  });

  it('leaves a view that another user deleted, with a message and the picker', async () => {
    const { client } = showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await waitFor(() => {
      expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
    });
    server.use(
      http.get('*/api/models/:modelId/views/:viewId', () =>
        refused(404, 'ViewNotFound', 'No view 4056'),
      ),
    );
    await client.refetchQueries({ queryKey: ['models', MODEL, 'views', LAYERED], exact: true });
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}`);
    });
    expect(await screen.findByText('The view no longer exists.')).toBeTruthy();
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeTruthy();
  });

  it('sends the user back to the library when the access to the open model is lost', async () => {
    const { client } = showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    expect(
      await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' }),
    ).toBeTruthy();
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
    );
    await client.refetchQueries({ queryKey: ['models', MODEL], exact: true });
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    // The touch library names the model once, as the classic library does.
    expect(await screen.findByText('You no longer have access to Archisurance.')).toBeTruthy();
    expect(takeLostAccess()).toBeUndefined();
  });

  it('shows the selection of a tap where it is, and brings a handed-over one in view', async () => {
    showTouch(`#/models/${MODEL}/views/${LAYERED}`, [CLIENT_FIGURE]);
    await waitFor(() => {
      expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
    });
    const root = () =>
      document.querySelector(`[data-view="${LAYERED}"] > div > svg > g`)?.getAttribute('transform');
    const sheet = await screen.findByRole('complementary', { name: 'Details' });
    await waitFor(() => {
      expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(
        'Client (Business Actor)',
      );
    });
    // A tap on another figure selects it, and leaves the view where it is.
    const before = root();
    const svg = document.querySelector(`[data-view="${LAYERED}"] > div > svg`);
    const handle = [...(svg?.querySelectorAll(':scope > g > g:first-child > g') ?? [])].find(
      (node) => node.textContent === 'Handle Claim',
    );
    const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(handle?.getAttribute('transform') ?? '');
    // On its label, at the middle of its top, away from the connections and the nested figures;
    // in the window, through the viewport that bringing Client in view gave.
    const viewport = /translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(before ?? '');
    const [dx, dy, k] = [1, 2, 3].map((index) =>
      Number(viewport?.[index] ?? (index === 3 ? 1 : 0)),
    );
    const model = { x: Number(match?.[1] ?? 0) + 225, y: Number(match?.[2] ?? 0) + 8 };
    const at = { clientX: model.x * (k ?? 1) + (dx ?? 0), clientY: model.y * (k ?? 1) + (dy ?? 0) };
    for (const type of ['pointerdown', 'pointerup']) {
      svg?.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: 1,
          pointerType: 'touch',
          ...at,
        }),
      );
    }
    await waitFor(() => {
      expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe(
        'Handle Claim (Business Process)',
      );
    });
    expect(root()).toBe(before);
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
    // A later opening of the view selects nothing that the switch handed over: the tree's double
    // click selects the view, and the Properties panel shows it.
    const row = await waitFor(() => {
      const found = document.querySelector('[role="treeitem"][aria-label="Layered View"]');
      if (found === null) {
        throw new Error('No row of the Layered View yet');
      }
      return found;
    });
    fireEvent.click(row);
    fireEvent.doubleClick(row);
    expect(await screen.findByRole('heading', { level: 2, name: 'Layered View' })).toBeTruthy();
    // A guard that the selection handed over does not come back after the view opened: a pause
    // and then a look, which a busy machine cannot make fail on correct code.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole('heading', { level: 2, name: 'Client (Business Actor)' })).toBeNull();
    await act(() => Promise.resolve());
  });
});
