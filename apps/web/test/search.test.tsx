// @vitest-environment happy-dom

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SearchResponse, TreeNode } from '@webarchi/app-api-client';
import { isFiltering, NO_FILTER, searchParams } from '@webarchi/editing';
import { http, HttpResponse } from 'msw';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { propertyKeysQuery } from '../src/api/queries.ts';
import { useEditingActions } from '../src/editing/EditingContext.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { TreePanel } from '../src/workbench/tree/TreePanel.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type ActiveView,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as operations from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

useLayoutHeight(4000);
useFixtureServer();
afterEach(() => {
  cleanup();
});

function SelectionProbe() {
  const { selected } = useWorkbench();
  return <output aria-label="selection">{selected === undefined ? '' : selected.label}</output>;
}

/** Makes an edit of the model, as a panel does; the app-api answers that it changed the model. */
function EditProbe() {
  const { run } = useEditingActions();
  return (
    <button
      type="button"
      onClick={() => {
        void run('Rename', operations.renameResult.inverse);
      }}
    >
      Edit
    </button>
  );
}

/** Selects something that is not in the tree, and reveals an item, as other panels do. */
function OtherPanel() {
  const { select, reveal } = useWorkbench();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          select({ id: 'elsewhere', kind: 'view', type: 'ArchimateDiagramModel', label: 'Other' });
        }}
      >
        Select elsewhere
      </button>
      {[recorded('text=customer').matches.find((match) => match.kind !== 'folder'), PROCESS].map(
        (node) =>
          node === undefined ? null : (
            <button
              key={node.id}
              type="button"
              onClick={() => {
                reveal(node.id, node.path);
              }}
            >
              {`Reveal ${node.text}`}
            </button>
          ),
      )}
    </>
  );
}

function renderPanel(activeView?: ActiveView) {
  return renderWithProviders(
    <WorkbenchProvider
      access={OWNER}
      modelId={fixtures.MODEL_ID}
      {...(activeView === undefined ? {} : { activeView })}
    >
      <TreePanel />
      <SelectionProbe />
      <OtherPanel />
    </WorkbenchProvider>,
  );
}

const rows = () => screen.queryAllByRole('treeitem').filter((row) => !row.closest('[hidden]'));
const outline = () =>
  rows().map(
    (row) =>
      `${row.getAttribute('aria-level') ?? ''} ${row.title}${
        row.querySelector('[class*="match"]') === null ? '' : ' *'
      }`,
  );
const selection = () => screen.getByRole('status', { name: 'selection' }).textContent;

/** The filtered tree that a search answer gives: folders and matches under their folders. */
function expectedOutline(result: SearchResponse): string[] {
  const matched = new Set(result.matches.map((match) => match.id));
  const nodes = [...result.folders, ...result.matches.filter((match) => match.kind !== 'folder')];
  const lines: string[] = ['1 Archisurance'];
  const walk = (parent: string | undefined, level: number) => {
    for (const node of nodes.filter((each) => each.path.at(-1) === parent)) {
      lines.push(`${String(level)} ${node.text}${matched.has(node.id) ? ' *' : ''}`);
      walk(node.id, level + 1);
    }
  };
  walk(undefined, 2);
  return lines;
}

const recorded = (query: string): SearchResponse => {
  const result = fixtures.searches[query];
  if (result === undefined) {
    throw new Error(`No recorded search ${query}`);
  }
  return result;
};

/** A business process, which a search for "customer" does not find, with its folders. */
const PROCESS = (() => {
  const parents = new Map<string, string>();
  for (const folder of Object.values(fixtures.folders)) {
    for (const item of folder.items) {
      parents.set(item.id, folder.folder.id);
    }
  }
  const process = Object.values(fixtures.folders)
    .flatMap((folder) => folder.items)
    .find(
      (item) => item.type === 'BusinessProcess' && !item.text.toLowerCase().includes('customer'),
    );
  if (process === undefined) {
    return undefined;
  }
  const path: string[] = [];
  for (let up = parents.get(process.id); up !== undefined; up = parents.get(up)) {
    path.unshift(up);
  }
  return { ...process, path };
})();

async function openSearch() {
  fireEvent.click(await screen.findByRole('button', { name: 'Search' }));
  return screen.getByRole('searchbox', { name: 'Filter the model tree' });
}

function type(field: HTMLElement, text: string) {
  fireEvent.change(field, { target: { value: text } });
}

function openOptions() {
  fireEvent.click(screen.getByRole('button', { name: 'Filter options' }));
  return screen.getByRole('group', { name: 'Filter options' });
}

describe('the filter of the model tree', () => {
  it("filters as Archi's SearchFilter does, and builds the query of the search", () => {
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(isFiltering({ ...NO_FILTER, text: 'a' })).toBe(true);
    // A text without a field to find it in does not filter, nor do the options alone.
    expect(isFiltering({ ...NO_FILTER, text: 'a', name: false })).toBe(false);
    expect(isFiltering({ ...NO_FILTER, matchCase: true, regex: true, allFolders: true })).toBe(
      false,
    );
    expect(isFiltering({ ...NO_FILTER, views: true })).toBe(true);
    expect(isFiltering({ ...NO_FILTER, propertyKeys: ['owner'] })).toBe(true);

    expect(searchParams({ ...NO_FILTER, text: 'customer' })).toBe('text=customer');
    expect(searchParams({ ...NO_FILTER, text: 'customer', allFolders: true })).toBe(
      'text=customer&allFolders=true',
    );
    expect(searchParams({ ...NO_FILTER, text: '^cust.*er$', regex: true })).toBe(
      'text=%5Ecust.*er%24&regex=true',
    );
    expect(searchParams({ ...NO_FILTER, text: 'premium', documentation: true })).toBe(
      'text=premium&in=name%2Cdocumentation',
    );
    expect(searchParams({ ...NO_FILTER, types: ['BusinessRole', 'BusinessActor'] })).toBe(
      'types=BusinessActor%2CBusinessRole',
    );
    // Match case and regular expressions need a text; without a field, the text goes.
    expect(searchParams({ ...NO_FILTER, views: true, matchCase: true, regex: true })).toBe(
      'views=true',
    );
    expect(searchParams({ ...NO_FILTER, text: 'x', name: false, views: true })).toBe('views=true');
  });
});

describe('the search of the model tree', () => {
  it('reads the filtered tree again after an edit, without what left it', async () => {
    server.use(
      http.post('*/api/models/:modelId/operations', () =>
        HttpResponse.json(operations.renameResult),
      ),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <TreePanel />
        <EditProbe />
      </WorkbenchProvider>,
    );
    type(await openSearch(), 'customer');
    const before = recorded('text=customer');
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(before));
    });
    // An edit takes a match out of the search, as a delete or a rename does.
    const gone = before.matches.find((match) => match.kind !== 'folder');
    const after: SearchResponse = {
      ...before,
      matches: before.matches.filter((match) => match !== gone),
      total: before.total - 1,
    };
    server.use(http.get('*/api/models/:modelId/search', () => HttpResponse.json(after)));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(after));
    });
  });

  it('shows the matches in bold under their folders, all open, without changing the selection', async () => {
    renderPanel();
    await waitFor(() => {
      expect(selection()).toBe('Archisurance');
    });
    type(await openSearch(), 'customer');
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(recorded('text=customer')));
    });
    expect(selection()).toBe('Archisurance');
  });

  it('searches at once on Enter, and shows every folder when asked', async () => {
    renderPanel();
    const field = await openSearch();
    const options = openOptions();
    fireEvent.click(within(options).getByRole('checkbox', { name: 'Show All Folders' }));
    type(field, 'customer');
    fireEvent.keyDown(field, { key: 'Enter' });
    const result = recorded('text=customer&allFolders=true');
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(result));
    });
    // A folder without matches is there, without contents.
    const strategy = rows().find((row) => row.title === 'Strategy');
    expect(strategy?.getAttribute('aria-expanded')).toBeNull();
  });

  it("applies the text 600 ms after the last key press, Archi's TIMER_DELAY", async () => {
    // A bound of the product, not a wait for the screen (#462): the delay is Archi's, so it is
    // written here as a number rather than read from TEXT_DELAY_MS. The clock is faked only for
    // the typing, so the check does not depend on the speed of the machine.
    const searched: string[] = [];
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/search`, ({ request }) => {
        searched.push(new URL(request.url).search);
      }),
    );
    renderPanel();
    const field = await openSearch();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      type(field, 'cust');
      await act(() => vi.advanceTimersByTimeAsync(400));
      // A key press within the delay starts it again.
      type(field, 'customer');
      await act(() => vi.advanceTimersByTimeAsync(599));
      expect(searched).toEqual([]);
      await act(() => vi.advanceTimersByTimeAsync(1));
    } finally {
      // A timer that is still pending when the real clock comes back never fires.
      vi.useRealTimers();
    }
    await waitFor(() => {
      expect(searched).toEqual(['?text=customer']);
    });
  });

  it('filters on concept types from the menus of the layers', async () => {
    renderPanel();
    await openSearch();
    const options = openOptions();
    const business = within(options).getByText('Business', { selector: 'summary' });
    fireEvent.click(business);
    fireEvent.click(within(options).getByRole('checkbox', { name: 'Business Role' }));
    fireEvent.click(within(options).getByRole('checkbox', { name: 'Business Actor' }));
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(recorded('types=BusinessActor%2CBusinessRole')));
    });
    fireEvent.click(within(options).getByRole('button', { name: 'Reset Filters' }));
    expect(within(options).getByRole('checkbox', { name: 'Business Actor' })).toHaveProperty(
      'checked',
      false,
    );
    expect(within(options).getByRole('checkbox', { name: 'Name' })).toHaveProperty('checked', true);
  });

  it('filters on the property keys of the model, read when the group opens', async () => {
    let asked = 0;
    let searched: string | undefined;
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/property-keys`, () => {
        asked++;
        return HttpResponse.json({ keys: ['owner', 'status'] });
      }),
      http.get(`*/api/models/${fixtures.MODEL_ID}/search`, ({ request }) => {
        searched = new URL(request.url).search;
        return HttpResponse.json({ matches: [], total: 0, folders: [] });
      }),
    );
    renderPanel();
    await openSearch();
    const options = openOptions();
    expect(asked).toBe(0);
    fireEvent.click(within(options).getByText('Properties', { selector: 'summary' }));
    fireEvent.click(await within(options).findByRole('checkbox', { name: 'status' }));
    expect(asked).toBe(1);
    expect(await screen.findByText('Nothing matches the filter.')).toBeTruthy();
    expect(searched).toBe('?propertyKeys=status');
  });

  it('says why the property keys could not be read (#305)', async () => {
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/property-keys`, () =>
        HttpResponse.json(
          { statusCode: 500, error: 'Internal Server Error', message: 'The keys are away.' },
          { status: 500 },
        ),
      ),
    );
    renderPanel();
    await openSearch();
    const options = openOptions();
    fireEvent.click(within(options).getByText('Properties', { selector: 'summary' }));
    expect((await within(options).findByRole('alert')).textContent).toBe('The keys are away.');
  });

  it('keeps the property keys read before when a later read of them fails, below the reason (#305)', async () => {
    let away = false;
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/property-keys`, () =>
        away
          ? HttpResponse.json(
              { statusCode: 500, error: 'Internal Server Error', message: 'The keys are away.' },
              { status: 500 },
            )
          : HttpResponse.json({ keys: ['owner', 'status'] }),
      ),
    );
    const { client } = renderPanel();
    await openSearch();
    const options = openOptions();
    fireEvent.click(within(options).getByText('Properties', { selector: 'summary' }));
    fireEvent.click(await within(options).findByRole('checkbox', { name: 'status' }));
    away = true;
    void client.invalidateQueries(propertyKeysQuery(fixtures.MODEL_ID));
    expect((await within(options).findByRole('alert')).textContent).toBe('The keys are away.');
    // The chosen key still filters the search, so it can still be taken away.
    const status = within(options).getByRole<HTMLInputElement>('checkbox', { name: 'status' });
    expect(status.checked).toBe(true);
    fireEvent.click(status);
    expect(status.checked).toBe(false);
  });

  it('says why a search was refused, and when the matches were cut off', async () => {
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/search`, ({ request }) => {
        const text = new URL(request.url).searchParams.get('text');
        if (text === '(x') {
          return HttpResponse.json(
            {
              statusCode: 400,
              error: 'Bad Request',
              message: 'Invalid regular expression: error parsing regexp: missing closing ): `(x`',
              code: 'InvalidSearch',
            },
            { status: 400 },
          );
        }
        const all = recorded('text=customer');
        return HttpResponse.json({ ...all, matches: all.matches.slice(0, 2) });
      }),
    );
    renderPanel();
    const field = await openSearch();
    type(field, '(x');
    expect(
      (await screen.findByText(/^The search failed: Invalid regular expression/)).textContent,
    ).toBe(
      'The search failed: Invalid regular expression: error parsing regexp: missing closing ): `(x`',
    );
    type(field, 'customer');
    const total = recorded('text=customer').total;
    expect(
      await screen.findByText(`The first 2 of ${String(total)} matches are shown.`),
    ).toBeTruthy();
  });

  it('selects the first item of the filtered tree when it is clicked', async () => {
    renderPanel();
    await waitFor(() => {
      expect(selection()).toBe('Archisurance');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select elsewhere' }));
    type(await openSearch(), 'customer');
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(recorded('text=customer')));
    });
    expect(selection()).toBe('Other');
    const model = rows()[0];
    expect(model?.getAttribute('aria-selected')).toBe('true');
    if (model !== undefined) {
      fireEvent.click(model);
    }
    await waitFor(() => {
      expect(selection()).toBe('Archisurance');
    });
  });

  it('reveals in the filtered tree while searching, and only what it shows', async () => {
    const match = recorded('text=customer').matches.find((each) => each.kind !== 'folder');
    if (match === undefined || PROCESS === undefined) {
      throw new Error('No match or process in the fixtures');
    }
    renderPanel();
    await waitFor(() => {
      expect(selection()).toBe('Archisurance');
    });
    type(await openSearch(), 'customer');
    await waitFor(() => {
      expect(outline()).toEqual(expectedOutline(recorded('text=customer')));
    });

    // What the filter hides stays out of the tree and out of the selection.
    fireEvent.click(screen.getByRole('button', { name: `Reveal ${PROCESS.text}` }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(selection()).toBe('Archisurance');
    expect(outline()).toEqual(expectedOutline(recorded('text=customer')));

    fireEvent.click(screen.getByRole('button', { name: `Reveal ${match.text}` }));
    await waitFor(() => {
      expect(selection()).toBe(match.label);
    });
    const selected = rows().filter((each) => each.getAttribute('aria-selected') === 'true');
    expect(selected.map((each) => each.title)).toEqual([match.text]);

    // Closing the search shows the revealed item in the whole tree.
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => {
      const shown = rows().filter((each) => each.getAttribute('aria-selected') === 'true');
      expect(shown.map((each) => each.title)).toEqual([match.text]);
    });
  });

  it('shows the item chosen while filtering in the whole tree when the search closes', async () => {
    renderPanel();
    type(await openSearch(), 'customer');
    const result = recorded('text=customer');
    const chosen = result.matches.find((match) => match.path.length >= 2);
    if (chosen === undefined) {
      throw new Error('No match two folders deep in the recorded search');
    }
    await waitFor(() => {
      expect(rows().some((row) => row.title === chosen.text)).toBe(true);
    });
    const row = rows().find((each) => each.title === chosen.text);
    if (row === undefined) {
      throw new Error(`No row ${chosen.text}`);
    }
    fireEvent.click(row);
    await waitFor(() => {
      expect(selection()).toBe(chosen.label);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    await waitFor(() => {
      const selected = rows().filter((each) => each.getAttribute('aria-selected') === 'true');
      expect(selected.map((each) => each.title)).toEqual([chosen.text]);
    });
    for (const folderId of chosen.path) {
      const folder = fixtures.folders[folderId]?.folder;
      const open = rows().filter(
        (each) => each.title === folder?.text && each.getAttribute('aria-expanded') === 'true',
      );
      expect(open.length, folder?.text).toBeGreaterThan(0);
    }
  });
});

describe('the viewpoint filter of the model tree', () => {
  /** The folders above each item of the recorded folders. */
  const parents = new Map<string, string>();
  for (const folder of Object.values(fixtures.folders)) {
    for (const item of folder.items) {
      parents.set(item.id, folder.folder.id);
    }
  }
  const pathOf = (id: string) => {
    const path: string[] = [];
    for (let up = parents.get(id); up !== undefined; up = parents.get(up)) {
      path.unshift(up);
    }
    return path;
  };
  const items = Object.values(fixtures.folders).flatMap((folder) => folder.items);
  const find = (test: (item: TreeNode) => boolean, what: string) => {
    const item = items.find(test);
    if (item === undefined) {
      throw new Error(`No ${what} in the recorded folders`);
    }
    return item;
  };

  function Reveal({ id }: { id: string }) {
    const { reveal } = useWorkbench();
    useEffect(() => {
      reveal(id, pathOf(id));
    }, [id, reveal]);
    return null;
  }

  const textOf = (item: TreeNode) => {
    const row = rows().find((each) => each.title === item.text);
    return row?.querySelector('[class*="text"]');
  };

  it('greys what the viewpoint of the active view does not allow, as Archi', async () => {
    // The Organization viewpoint allows actors and roles, not processes.
    const process = find((item) => item.type === 'BusinessProcess', 'business process');
    const actor = find(
      (item) => item.type === 'BusinessActor' && item.text !== 'Archisurance',
      'actor',
    );
    const allowedRelation = find(
      (item) =>
        item.kind === 'relationship' &&
        item.sourceType === 'BusinessActor' &&
        item.targetType === 'BusinessRole',
      'relationship of an actor and a role',
    );
    const greyRelation = find(
      (item) => item.kind === 'relationship' && item.targetType === 'BusinessProcess',
      'relationship to a process',
    );
    renderWithProviders(
      <WorkbenchProvider
        access={OWNER}
        modelId={fixtures.MODEL_ID}
        activeView={{ id: 'view', viewpoint: 'organization' }}
      >
        <ModelTree />
        <Reveal id={process.id} />
      </WorkbenchProvider>,
    );
    await waitFor(() => {
      expect(textOf(process)?.className).toMatch(/ghost/);
    });
    cleanup();

    for (const [item, grey] of [
      [actor, false],
      [allowedRelation, false],
      [greyRelation, true],
    ] as const) {
      renderWithProviders(
        <WorkbenchProvider
          access={OWNER}
          modelId={fixtures.MODEL_ID}
          activeView={{ id: 'view', viewpoint: 'organization' }}
        >
          <ModelTree />
          <Reveal id={item.id} />
        </WorkbenchProvider>,
      );
      await waitFor(() => {
        expect(textOf(item), item.text).toBeTruthy();
      });
      expect(textOf(item)?.className, item.text).toSatisfy((name: string) =>
        grey ? name.includes('ghost') : !name.includes('ghost'),
      );
      cleanup();
    }
  });

  it('greys nothing without an active view, or for a view without a viewpoint', async () => {
    const process = find((item) => item.type === 'BusinessProcess', 'business process');
    for (const activeView of [undefined, { id: 'sketch', viewpoint: undefined }]) {
      renderWithProviders(
        <WorkbenchProvider
          access={OWNER}
          modelId={fixtures.MODEL_ID}
          {...(activeView === undefined ? {} : { activeView })}
        >
          <ModelTree />
          <Reveal id={process.id} />
        </WorkbenchProvider>,
      );
      await waitFor(() => {
        expect(textOf(process)).toBeTruthy();
      });
      expect(textOf(process)?.className).not.toMatch(/ghost/);
      cleanup();
    }
  });
});
