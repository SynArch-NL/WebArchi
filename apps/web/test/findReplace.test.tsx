// @vitest-environment happy-dom

// Find/Replace (iteration 14, workset 6), as Archi's FindReplaceDialog with the providers of its
// diagram editor (DiagramEditorFindReplaceProvider) and its model tree
// (TreeModelViewerFindReplaceProvider): the dialog opens with Ctrl+F, a view is searched here and
// wraps around, the model tree is searched by the app-api's find read, and Replace All is one edit.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { FindResponse, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { keepContentOf } from '../src/browserStorage.ts';
import { closeFindReplace } from '../src/model/findReplace.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { conflictError } from './fixtures/operations.ts';
import { notices } from './notices.ts';
import { readsSettled, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

const LAYERED = '4056';

useLayoutHeight(4000);
useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  closeFindReplace();
  resetShell();
  window.location.hash = '';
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
const canvas = () => document.querySelector(`[data-view="${LAYERED}"] svg`);
const layer = (index: number) => [
  ...(canvas()?.firstElementChild?.children[index]?.children ?? []),
];
/** The title of the properties panel; the hints panel has a heading of its own. */
const heading = () =>
  [...document.querySelectorAll('h2')].find(
    (each) => each.closest('article') === null && each.closest('[role="dialog"]') === null,
  )?.textContent;
const viewHost = () => {
  const host = document.querySelector<HTMLElement>(`[data-view="${LAYERED}"]`);
  if (host === null) {
    throw new Error('No view');
  }
  return host;
};

/** The concept that a component of the layered view shows. */
function conceptOf(componentId: string): string {
  let found: string | undefined;
  const visit = (object: Record<string, unknown>) => {
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Record<string, unknown>[] | undefined) ?? []) {
        if (child.id === componentId) {
          found = child.archimateElement as string | undefined;
        }
        visit(child);
      }
    }
  };
  visit(fixtures.views[LAYERED]?.view as Record<string, unknown>);
  if (found === undefined) {
    throw new Error(`No component ${componentId}`);
  }
  return found;
}

async function openWorkbench() {
  const { client } = renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  return client;
}

async function openLayeredView() {
  const client = await openWorkbench();
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(layer(0).length).toBeGreaterThan(0);
  });
  return client;
}

/** Clicks the figure with this text; in happy-dom the view is at (0, 0) and not zoomed. */
function clickOn(text: string) {
  const figure = layer(0).find((node) => node.textContent === text);
  const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(figure?.getAttribute('transform') ?? '');
  if (match === null) {
    throw new Error(`No figure ${text}`);
  }
  const at = { clientX: Number(match[1]) + 20, clientY: Number(match[2]) + 20 };
  for (const type of ['pointerdown', 'pointerup']) {
    canvas()?.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, ...at }),
    );
  }
}

const done = (body: OperationRequest): OperationResult => ({
  dryRun: false,
  changed: true,
  valid: true,
  violations: [],
  versions: [],
  inverse: body.operation,
  lastChange: { by: 'test', at: '2026-10-16T00:00:00.000Z', operation: body.operation.type },
});

/** The reads and writes of the test, in their order: `versions`, `find`, `view`, `operation`. */
const order: string[] = [];
beforeEach(() => {
  order.length = 0;
  server.use(
    // Notes the read of a view and lets the fixtures answer it.
    http.get('*/api/models/:modelId/views/:viewId', () => {
      order.push('view');
    }),
  );
});

/** The stored name of a concept of the fixtures. */
function nameOf(id: string): string {
  return (
    fixtures.views[LAYERED]?.concepts.find((concept) => concept.id === id)?.name ??
    fixtures.concepts[id]?.name ??
    ''
  );
}

/** The routes of an edit: the operations, and the versions of the objects that it names. */
function editRoutes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      order.push('operation');
      return HttpResponse.json(done(body));
    }),
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      order.push('versions');
      const ids = new URL(request.url).searchParams.getAll('ids');
      return HttpResponse.json({
        // The names as they are, read with the versions.
        items: ids.map((id) => ({
          target: { kind: 'concept', id },
          version: `v-${id}`,
          name: nameOf(id),
        })),
        missing: [],
      });
    }),
  );
  return sent;
}

function dialog() {
  return screen.getByRole('dialog', { name: 'Find/Replace' });
}
function fill(field: 'Find:' | 'Replace With:', value: string) {
  fireEvent.change(within(dialog()).getByRole('combobox', { name: field }), {
    target: { value },
  });
}
function press(button: string) {
  fireEvent.click(within(dialog()).getByRole('button', { name: button }));
}

describe('Find/Replace in a view', () => {
  // The details of every concept of the view, for the properties of what Find selects.
  beforeEach(() => {
    const template = fixtures.concepts['1337'];
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
        const concept = fixtures.views[LAYERED]?.concepts.find(
          (each) => each.id === params.conceptId,
        );
        return concept === undefined || template === undefined
          ? HttpResponse.json({ message: 'No concept' }, { status: 404 })
          : HttpResponse.json({
              ...template,
              id: concept.id,
              kind: concept.kind,
              type: concept.type,
              name: concept.name,
              label: concept.name,
            });
      }),
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', () =>
        HttpResponse.json({ items: [] }),
      ),
      http.get('*/api/models/:modelId/concepts/:conceptId/views', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
  });

  it('finds forward and backward, wrapping around, and Find All selects every match', async () => {
    await openLayeredView();
    clickOn('Client');
    await waitFor(() => {
      expect(heading()).toBe('Client (Business Actor)');
    });
    fireEvent.keyDown(viewHost(), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    // A view has no folders (understandsParameter).
    const folders = within(dialog()).getByRole('checkbox', { name: 'Include Folders' });
    expect((folders as HTMLInputElement).disabled).toBe(true);
    fill('Find:', 'customer');
    // Client is the last object of the view: Find starts again at the first.
    press('Find');
    await waitFor(() => {
      expect(heading()).toMatch(/^Customer data mutation Service \(/);
    });
    press('Find');
    await waitFor(() => {
      expect(heading()).toMatch(/^Customer File Service \(/);
    });
    fireEvent.click(within(dialog()).getByRole('radio', { name: 'Backward' }));
    press('Find');
    await waitFor(() => {
      expect(heading()).toMatch(/^Customer data mutation Service \(/);
    });
    press('Find All');
    await waitFor(() => {
      expect(heading()).toBe('(Multiple Selection)');
    });
    // Three objects are selected, each with its handles.
    expect(layer(3).length).toBeGreaterThan(9);
    fill('Find:', 'nothing like it');
    press('Find');
    await waitFor(() => {
      expect(within(dialog()).getByRole('status').textContent).toBe('Not Found');
    });
    fireEvent.keyDown(within(dialog()).getByRole('combobox', { name: 'Find:' }), {
      key: 'Escape',
    });
    expect(screen.queryByRole('dialog', { name: 'Find/Replace' })).toBeNull();
  });

  it('replaces the selected match, else finds the next, and Replace All is one Replace Text', async () => {
    await openLayeredView();
    const sent = editRoutes();
    clickOn('Insurant');
    await waitFor(() => {
      expect(heading()).toMatch(/^Insurant \(/);
    });
    fireEvent.keyDown(viewHost(), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'Customer');
    fill('Replace With:', 'Client');
    // Insurant does not match: Replace finds the next match instead.
    press('Replace');
    await waitFor(() => {
      expect(heading()).toMatch(/^Customer data mutation Service \(/);
    });
    expect(sent).toHaveLength(0);
    press('Replace');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'concept', id: conceptOf('4103') },
      name: 'Client data mutation Service',
      expected: `v-${conceptOf('4103')}`,
    });
    order.length = 0;
    press('Replace All');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // The versions of the concepts first, then a read of the view of its own: a rename by someone
    // else in between conflicts instead of being overwritten. (The re-read after the Replace
    // before may come in between too.)
    const edit = order.indexOf('operation');
    expect(order.slice(0, edit)).toContain('versions');
    expect(order.indexOf('versions')).toBeLessThan(order.lastIndexOf('view', edit));
    expect(sent[1]?.operation).toEqual({
      type: 'compound',
      operations: ['4103', '4123', '4080'].map((id) => ({
        type: 'rename',
        target: { kind: 'concept', id: conceptOf(id) },
        name: fixtures.views[LAYERED]?.concepts
          .find((concept) => concept.id === conceptOf(id))
          ?.name.replace('Customer', 'Client'),
        expected: `v-${conceptOf(id)}`,
      })),
    });
  });
});

describe('a replace in a view while the view is read', () => {
  it('replaces the names as they are now, not as a read of the view under way has them', async () => {
    const client = await openLayeredView();
    const sent = editRoutes();
    fireEvent.keyDown(viewHost(), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'mutation');
    fill('Replace With:', 'change');
    press('Find');
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });

    // A read of the view begins, which answers late with the names as they were; meanwhile
    // someone else renames the match, which every later read shows.
    const fixture = fixtures.views[LAYERED];
    if (fixture === undefined) {
      throw new Error('No view');
    }
    const renamed = {
      ...fixture,
      concepts: fixture.concepts.map((concept) =>
        concept.id === conceptOf('4103')
          ? { ...concept, name: 'Customer data mutation Service 2' }
          : concept,
      ),
    };
    let reads = 0;
    server.use(
      http.get(`*/api/models/:modelId/views/${LAYERED}`, async () => {
        reads += 1;
        if (reads === 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          return HttpResponse.json(fixture);
        }
        return HttpResponse.json(renamed);
      }),
    );
    void client.refetchQueries({
      predicate: (query) => JSON.stringify(query.queryKey).includes(`"${LAYERED}"`),
    });
    await waitFor(() => {
      expect(reads).toBe(1);
    });

    press('Replace');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Before the review fixes of iteration 14, the replace took the names of the read under way.
    expect(sent[0]?.operation).toMatchObject({
      type: 'rename',
      target: { kind: 'concept', id: conceptOf('4103') },
      name: 'Customer data change Service 2',
    });
  });
});

describe('a replace in a view while an Undo is under way (#566)', () => {
  it('reads the names and their versions once the Undo is stored', async () => {
    await openLayeredView();
    const sent = editRoutes();
    fireEvent.keyDown(viewHost(), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'mutation');
    fill('Replace With:', 'change');
    press('Find');
    await waitFor(() => {
      expect(layer(3)).toHaveLength(9);
    });
    press('Replace');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await readsSettled();
    let begun = false;
    let store: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      store = resolve;
    });
    server.use(
      http.post(
        '*/api/models/:modelId/operations',
        async () => {
          begun = true;
          await held;
          // The route has it from here.
          return undefined;
        },
        { once: true },
      ),
    );
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(begun).toBe(true);
    });
    order.length = 0;
    press('Replace');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(order).not.toContain('versions');
    store();
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(order.indexOf('versions')).toBeGreaterThan(order.indexOf('operation'));
  });
});

describe.each(['classic', 'touch'] as const)(
  'a replace in a view of the %s shell that is not made (#567)',
  (shell) => {
    /** Replaces every "Client" of the view, with notes of that text added to it. */
    const replaceAll = async (notes: number) => {
      const layered = fixtures.views[LAYERED];
      const children = Array.from({ length: notes }, (_each, at) => ({
        eClass: 'DiagramModelNote',
        id: `note-${String(at)}`,
        content: 'Client',
        features: [],
        bounds: { eClass: 'Bounds', x: 2000, y: at, width: 10, height: 10 },
      }));
      const versions = Object.fromEntries(children.map(({ id }) => [id, 'v']));
      server.use(
        http.get(`*/api/models/:modelId/views/${LAYERED}`, () =>
          HttpResponse.json({
            ...layered,
            view: {
              ...layered?.view,
              children: [...(layered?.view.children as unknown[]), ...children],
            },
            versions: { ...layered?.versions, ...versions },
          }),
        ),
      );
      window.location.hash = `#/models/${fixtures.MODEL_ID}/views/${LAYERED}`;
      switchShell(shell);
      renderWithProviders(<App />);
      await waitFor(() => {
        expect(layer(0).length).toBeGreaterThan(0);
      });
      await readsSettled();
      fireEvent.keyDown(viewHost(), { key: 'f', ctrlKey: true });
      await screen.findByRole('dialog', { name: 'Find/Replace' });
      fill('Find:', 'Client');
      fill('Replace With:', 'Buyer');
      press('Replace All');
    };
    const said = () => within(dialog()).queryByRole('status')?.textContent ?? '';

    it('says in the dialog that more texts match than one edit holds', async () => {
      const sent = editRoutes();
      await replaceAll(1001);
      await waitFor(() => {
        expect(said()).toMatch(
          /^Failed: Replace All changes at most 1000 names at once; 10\d\d match/,
        );
      });
      expect(notices()).toEqual([]);
      expect(sent).toHaveLength(0);
    });

    it('is told in a notice when the app-api refuses it', async () => {
      const sent = editRoutes();
      server.use(
        http.post('*/api/models/:modelId/operations', async ({ request }) => {
          sent.push((await request.json()) as OperationRequest);
          return HttpResponse.json(conflictError, { status: 409 });
        }),
      );
      await replaceAll(1);
      await waitFor(() => {
        expect(notices()).toEqual([expect.stringContaining('was changed since it was read')]);
      });
      expect(sent).toHaveLength(1);
      expect(said()).not.toContain('Failed');
    });
  },
);

describe('Find/Replace in the model tree', () => {
  const client = {
    id: '1337',
    kind: 'element' as const,
    type: 'BusinessActor',
    name: 'Client',
    text: 'Client',
    path: ['8c90fdfa', 'fa63373b'],
  };
  const customer = {
    id: '521',
    kind: 'element' as const,
    type: 'BusinessRole',
    name: 'Customer',
    text: 'Customer',
    path: ['8c90fdfa', 'fa63373b'],
  };
  /** The find read, answering Client and Customer as the matches. */
  function findRoute(total = 2) {
    const reads: URLSearchParams[] = [];
    server.use(
      http.get('*/api/models/:modelId/find', ({ request }) => {
        const query = new URL(request.url).searchParams;
        reads.push(query);
        order.push('find');
        const answer: FindResponse = {
          matches: [client, customer],
          total,
          ...(query.has('from') && query.get('from') === '' ? {} : { next: client }),
        };
        return HttpResponse.json(answer);
      }),
    );
    return reads;
  }

  it('reads the next match and shows it, and Find All selects the matches', async () => {
    await openWorkbench();
    const reads = findRoute();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    const folders = within(dialog()).getByRole('checkbox', { name: 'Include Folders' });
    expect((folders as HTMLInputElement).disabled).toBe(false);
    fill('Find:', 'c');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Whole Word' }));
    press('Find');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    expect(Object.fromEntries(reads[0] ?? [])).toEqual({
      text: 'c',
      matchCase: 'false',
      wholeWord: 'true',
      folders: 'false',
      relations: 'false',
      backward: 'false',
      from: '4056',
    });
    press('Find All');
    await waitFor(() => {
      expect(row('Customer').getAttribute('aria-selected')).toBe('true');
    });
    expect(row('Client').getAttribute('aria-selected')).toBe('true');
    expect(reads[1]?.get('from')).toBe('');
    // Find All asks for the find read's maximum.
    expect(reads[1]?.get('limit')).toBe('5000');
  });

  it('leaves the focus in the field that the user took while the find was read (#262)', async () => {
    await openWorkbench();
    // The find's answer waits until the test lets it.
    let answer: (() => void) | undefined;
    findRoute();
    server.use(
      http.get('*/api/models/:modelId/find', async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        const found: FindResponse = { matches: [client, customer], total: 2, next: client };
        return HttpResponse.json(found);
      }),
    );
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'c');
    const replaceField = within(dialog()).getByRole('combobox', { name: 'Replace With:' });
    press('Find');
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    act(() => {
      replaceField.focus();
    });
    answer?.();
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    expect(document.activeElement).toBe(replaceField);
  });

  it('offers the texts of the session again, and forgets them when the session ends (#301)', async () => {
    await openWorkbench();
    findRoute();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'Client');
    fill('Replace With:', 'Patron');
    press('Find');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    const texts = () =>
      (['Find:', 'Replace With:'] as const).map(
        (field) => within(dialog()).getByRole<HTMLInputElement>('combobox', { name: field }).value,
      );
    const offered = () =>
      [...dialog().querySelectorAll('datalist option')].map((option) =>
        option.getAttribute('value'),
      );
    expect(offered()).toEqual(expect.arrayContaining(['Client', 'Patron']));

    // The workbench of the same session opens the dialog with the texts used last.
    cleanup();
    closeFindReplace();
    await openWorkbench();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    expect(texts()).toEqual(['Client', 'Patron']);

    // The session ends: the next user of the page finds none of them.
    cleanup();
    closeFindReplace();
    keepContentOf(undefined);
    await openWorkbench();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    expect(texts()).toEqual(['', '']);
    expect(offered()).toEqual([]);
  });

  it('says so when Find All selects only part of the matches', async () => {
    await openWorkbench();
    findRoute(6000);
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'c');
    press('Find All');
    await waitFor(() => {
      expect(within(dialog()).getByRole('status').textContent).toBe(
        'Selected the first 2 of 6000 matches.',
      );
    });
    await waitFor(() => {
      expect(row('Customer').getAttribute('aria-selected')).toBe('true');
    });
  });

  it('replaces the selected match from its name as read with its version, wherever it is in the tree', async () => {
    await openWorkbench();
    const reads = findRoute();
    const sent = editRoutes();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'Client');
    fill('Replace With:', 'Patron');
    press('Find');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    order.length = 0;
    press('Replace');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // No find read: a match past any limit of it is replaced as well (review by Codex).
    expect(reads).toHaveLength(1);
    expect(order.slice(0, 2)).toEqual(['versions', 'operation']);
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'concept', id: '1337' },
      name: 'Patron',
      expected: 'v-1337',
    });
  });

  it('goes on to the next match when someone else gave the selected one a name that does not match', async () => {
    await openWorkbench();
    const reads = findRoute();
    const sent = editRoutes();
    server.use(
      http.get('*/api/models/:modelId/versions', () =>
        HttpResponse.json({
          items: [{ target: { kind: 'concept', id: '1337' }, version: 'v-2', name: 'Buyer' }],
          missing: [],
        }),
      ),
    );
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'Client');
    fill('Replace With:', 'Patron');
    press('Find');
    await waitFor(() => {
      expect(row('Client').getAttribute('aria-selected')).toBe('true');
    });
    press('Replace');
    await waitFor(() => {
      expect(reads).toHaveLength(2);
    });
    expect(sent).toEqual([]);
  });

  it('renames every match as one edit with Replace All', async () => {
    await openWorkbench();
    const reads = findRoute();
    const sent = editRoutes();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'C');
    fill('Replace With:', 'K');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: 'Case Sensitive' }));
    order.length = 0;
    press('Replace All');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The matches, then their versions with the names that the renames start from, in one read.
    expect(order.slice(0, 3)).toEqual(['find', 'versions', 'operation']);
    expect(reads).toHaveLength(1);
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'rename',
          target: { kind: 'concept', id: '1337' },
          name: 'Klient',
          expected: 'v-1337',
        },
        {
          type: 'rename',
          target: { kind: 'concept', id: '521' },
          name: 'Kustomer',
          expected: 'v-521',
        },
      ],
    });
  });

  it('changes nothing when more names match than one edit holds', async () => {
    await openWorkbench();
    findRoute(1001);
    const sent = editRoutes();
    fireEvent.click(row('Layered View'));
    fireEvent.keyDown(row('Layered View'), { key: 'f', ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Find/Replace' });
    fill('Find:', 'C');
    fill('Replace With:', 'K');
    press('Replace All');
    await waitFor(() => {
      expect(within(dialog()).getByRole('status').textContent).toBe(
        'Failed: Replace All changes at most 1000 names at once; 1001 match.',
      );
    });
    expect(sent).toHaveLength(0);
  });
});
