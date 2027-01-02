// @vitest-environment happy-dom

// The rows of the folder view of the touch shell (#307): only those in sight, and a few beside them, are
// in the page, as in the view picker (`touch/VirtualRows.tsx`), for a folder of relations with thousands
// of them on a phone. What must stay there does: the row with the focus, and the row whose handle is
// dragged. What Show in Model asks for comes in sight. And Find All of Find/Replace in the model shows its
// matches there, where the classic shell selects them all in its tree.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { FolderResponse, TreeNode } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../src/api/queries.ts';
import { App } from '../src/App.tsx';
import { EditingProvider } from '../src/editing/EditingContext.tsx';
import { openFindReplace } from '../src/model/findReplace.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import type { Reveal } from '../src/touch/Browse.tsx';
import { FolderView } from '../src/touch/FolderView.tsx';
import { settled } from './failingReads.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const [BUSINESS, ACTORS] = ['8c90fdfa', 'fa63373b'];
/** The height of a row, and of the sheet, in pixels. */
const [ROW, SHEET] = [48, 2000];
const COUNT = 5000;
const nothing = () => undefined;

useLayoutHeight(SHEET);
useFixtureServer();

// A browser scrolls no further than what the element holds, which the virtualiser asks, and tells the
// virtualiser with an event that it scrolled. happy-dom lays nothing out and tells nothing, so every
// element holds the height that the list of the rows is given, and a scroll gives its event.
const scrollHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
const scrollTo = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTo');
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'scrollTo', {
    configurable: true,
    value(this: Element, { top }: ScrollToOptions) {
      this.scrollTop = top ?? 0;
      setTimeout(() => {
        act(() => {
          fireEvent.scroll(this);
        });
      });
    },
  });
  Object.defineProperty(Element.prototype, 'scrollHeight', {
    configurable: true,
    get(this: Element): number {
      const list = this.querySelector<HTMLElement>(':scope > ul');
      return list === null ? 0 : Number.parseFloat(list.style.height);
    },
  });
});
afterAll(() => {
  for (const [property, original] of Object.entries({ scrollHeight, scrollTo })) {
    if (original !== undefined) {
      Object.defineProperty(Element.prototype, property, original);
    }
  }
});

const inMany = (index: number): TreeNode => ({
  id: `id-${String(index)}`,
  kind: 'relationship',
  type: 'AssociationRelationship',
  name: '',
  label: 'Association relation',
  text: `Association relation ${String(index)}`,
  usedInViews: true,
});
const folderOf = (id: string): FolderResponse => {
  const folder = fixtures.folders[id];
  if (folder === undefined) {
    throw new Error(`No folder ${id}`);
  }
  return folder;
};
const actors = folderOf(ACTORS);

beforeEach(() => {
  window.localStorage.clear();
  resetShell();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  // The folder Actors holds thousands.
  server.use(
    http.get(`*/api/models/${MODEL}/tree/${ACTORS}`, () =>
      HttpResponse.json({ ...actors, items: Array.from({ length: COUNT }, (_, at) => inMany(at)) }),
    ),
    http.get(`*/api/models/${MODEL}/tree-path/:objectId`, ({ params }) =>
      String(params.objectId).startsWith('id-')
        ? HttpResponse.json({
            id: params.objectId,
            kind: 'relationship',
            path: [BUSINESS, ACTORS],
          })
        : undefined,
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = '';
  resetShell();
});

/** What scrolls the list of a folder. */
function scrollerOf(list: HTMLElement): HTMLElement {
  const scroller = list.closest<HTMLElement>('[class*="pickerBody"]');
  if (scroller === null) {
    throw new Error('No scroll element of the folder view');
  }
  return scroller;
}

/** The folder view at the folder Actors, as its rows were opened or as Show in Model asks for it. */
async function showActors(reveal?: Reveal) {
  const { client } = renderWithProviders(
    <EditingProvider modelId={MODEL} canEdit>
      <FolderView
        modelId={MODEL}
        open
        canEdit
        reveal={reveal}
        onClose={nothing}
        onChoose={nothing}
        onNew={nothing}
      />
    </EditingProvider>,
  );
  const folders = await screen.findByRole('dialog', { name: 'Folders' });
  if (reveal === undefined) {
    fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
  }
  const list = await within(folders).findByRole('list', { name: 'Actors' });
  const scroller = scrollerOf(list);
  return {
    client,
    folders,
    scroller,
    rows: () => [...list.querySelectorAll<HTMLElement>(':scope > li')],
    row: (index: number) => within(list).queryByRole('button', { name: inMany(index).text }),
    scrollTo: (index: number) => {
      act(() => {
        scroller.scrollTop = ROW * index;
        fireEvent.scroll(scroller);
      });
    },
  };
}

describe('a folder with thousands of items in the touch shell (#307)', () => {
  it('has only the rows in sight in the page, which tell their place among all', async () => {
    const { rows, row, scrollTo } = await showActors();
    expect(row(0)).not.toBeNull();
    expect(rows().length).toBeLessThan(100);
    expect(rows()[0]?.getAttribute('aria-setsize')).toBe(String(COUNT));
    expect(rows()[0]?.getAttribute('aria-posinset')).toBe('1');
    scrollTo(COUNT);
    await waitFor(() => {
      expect(row(COUNT - 1)).not.toBeNull();
    });
    expect(rows().at(-1)?.getAttribute('aria-posinset')).toBe(String(COUNT));
    expect(row(0)).toBeNull();
    expect(rows().length).toBeLessThan(100);
  });

  it('opens a folder at its first row, also from far down in another one', async () => {
    const { folders, scroller, scrollTo } = await showActors();
    scrollTo(3000);
    fireEvent.click(within(folders).getByRole('button', { name: 'Business' }));
    expect(await within(folders).findByRole('button', { name: 'Actors' })).toBeTruthy();
    expect(scroller.scrollTop).toBe(0);
  });

  it('keeps the row with the focus in the page while it is out of sight', async () => {
    const { row, scrollTo } = await showActors();
    const first = row(0);
    act(() => {
      first?.focus();
    });
    scrollTo(3000);
    await waitFor(() => {
      expect(row(3001)).not.toBeNull();
    });
    expect(document.activeElement).toBe(first);
  });

  it('keeps the row whose handle is dragged, so that the drop is made after a scroll', async () => {
    const sent: unknown[] = [];
    server.use(
      http.get('*/api/models/:modelId/versions', () =>
        HttpResponse.json({
          items: [{ target: { kind: 'concept', id: 'id-0' }, version: 'v1' }],
          missing: [],
        }),
      ),
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push(((await request.json()) as { operation: unknown }).operation);
        return HttpResponse.json(recorded.renameResult);
      }),
    );
    const { folders, row, scrollTo } = await showActors();
    const handle = within(folders).getByRole('button', { name: `Drag ${inMany(0).text}` });
    const business = within(folders).getByRole('button', { name: 'Business' });
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => business);
    const pointer = (type: string) => {
      fireEvent(handle, new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: 9 }));
    };
    pointer('pointerdown');
    scrollTo(3000);
    await waitFor(() => {
      expect(row(3001)).not.toBeNull();
    });
    expect(handle.isConnected).toBe(true);
    pointer('pointermove');
    pointer('pointerup');
    await waitFor(() => {
      expect(sent).toMatchObject([{ type: 'move', moves: [{ folder: BUSINESS }] }]);
    });
    await waitFor(() => {
      expect(handle.isConnected).toBe(false);
    });
  });

  it('brings the first object that Show in Model asks for to the middle, once', async () => {
    // The second comes before it in the folder.
    const { client, folders, scroller, row, scrollTo } = await showActors({
      ids: ['id-4000', 'id-3990'],
    });
    await waitFor(() => {
      expect(row(4000)?.getAttribute('aria-current')).toBe('true');
    });
    expect(row(3990)?.getAttribute('aria-current')).toBe('true');
    expect(row(3999)?.getAttribute('aria-current')).toBeNull();
    expect(Math.abs(scroller.scrollTop + SHEET / 2 - ROW * 4000)).toBeLessThan(2 * ROW);

    // The user scrolls on, and neither a read of the folder nor the way back to it scrolls again.
    scrollTo(0);
    await waitFor(() => {
      expect(row(0)).not.toBeNull();
    });
    await act(() => client.invalidateQueries({ queryKey: queryKeys.model(MODEL) }));
    await settled();
    expect(scroller.scrollTop).toBe(0);
    fireEvent.click(within(folders).getByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
    await settled();
    expect(scroller.scrollTop).toBe(0);
  });
});

describe('Find All in the model in the touch shell (#307)', () => {
  const match = (
    id: string,
    name: string,
    path: readonly string[],
    kind: 'element' | 'folder' | 'model' | 'relationship' = 'element',
  ) => ({ id, kind, name, text: name, type: 'BusinessActor', path });
  const FOUND = [
    match(MODEL, 'Archisurance', [], 'model'),
    match('id-4000', inMany(4000).text, [BUSINESS, ACTORS], 'relationship'),
    match('id-7', inMany(7).text, [BUSINESS, ACTORS], 'relationship'),
    match('1368', 'Insurant', [BUSINESS]),
  ];
  /** Asks for all matches, which the app-api answers so. */
  const findAll = async (matches: readonly unknown[]) => {
    server.use(
      http.get('*/api/models/:modelId/find', () =>
        HttpResponse.json({ matches, total: matches.length }),
      ),
    );
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    await screen.findByRole('dialog', { name: 'Views' });
    act(() => {
      openFindReplace(`touch-model:${MODEL}`);
    });
    const dialog = await screen.findByRole('dialog', { name: 'Find/Replace' });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Find:' }), {
      target: { value: 'i' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Find All' }));
  };

  it('marks every match in its folder, and tells how many there are, and below each folder', async () => {
    await findAll(FOUND);
    const folders = await screen.findByRole('dialog', { name: 'Folders' });
    // At the folder of the first that has a row.
    const list = await within(folders).findByRole('list', { name: 'Actors' });
    const marked = () =>
      within(folders)
        .queryAllByRole('button', { current: true })
        .map((each) => each.textContent);
    await waitFor(() => {
      expect(marked()).toContain(inMany(4000).text);
    });
    expect(
      within(folders).getByText(
        '4 matches, marked in their folders. One of them is the model itself.',
      ),
    ).toBeTruthy();
    const scroller = scrollerOf(list);
    act(() => {
      scroller.scrollTop = 0;
      fireEvent.scroll(scroller);
    });
    await waitFor(() => {
      expect(marked()).toContain(inMany(7).text);
    });

    const path = within(folders).getByRole('navigation', { name: 'Folders' });
    fireEvent.click(within(path).getByRole('button', { name: 'Business' }));
    expect(await within(folders).findByRole('button', { name: /^Actors\s*Found: 2/ })).toBeTruthy();
    fireEvent.click(within(path).getByRole('button', { name: 'Model' }));
    expect(
      await within(folders).findByRole('button', { name: /^Business\s*Found: 3/ }),
    ).toBeTruthy();
    expect(within(folders).getByRole('button', { name: 'Strategy' })).toBeTruthy();
  });

  it('shows the sheet of the only match', async () => {
    await findAll([match('1337', 'Client', [BUSINESS, ACTORS])]);
    expect(await screen.findByRole('dialog', { name: /^Client/ })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Folders' })).toBeNull();
  });
});
