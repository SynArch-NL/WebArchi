// @vitest-environment happy-dom

// Find/Replace (iteration 14, workset 6), as Archi's FindReplaceDialog with the providers of its
// diagram editor (DiagramEditorFindReplaceProvider) and its model tree
// (TreeModelViewerFindReplaceProvider): the dialog opens with Ctrl+F, a view is searched here and
// wraps around, the model tree is searched by the app-api's find read, and Replace All is one edit.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { FindResponse, OperationRequest, OperationResult } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { closeFindReplace } from '../src/workbench/findReplace.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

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
  closeFindReplace();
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
  renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(
    () => {
      expect(row('Layered View')).toBeTruthy();
    },
    { timeout: 5000 },
  );
}

async function openLayeredView() {
  await openWorkbench();
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(layer(0).length).toBeGreaterThan(0);
  });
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
        items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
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

describe('Find/Replace in a view', { timeout: 30_000 }, () => {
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
    // The versions of the concepts first, then the view: a rename by someone else in between
    // conflicts instead of being overwritten.
    expect(order.slice(0, 3)).toEqual(['versions', 'view', 'operation']);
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

describe('Find/Replace in the model tree', { timeout: 30_000 }, () => {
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
  });

  it('renames every match as one edit with Replace All', async () => {
    await openWorkbench();
    findRoute();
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
    // The matches, their versions, then their names again, which the renames start from.
    expect(order.slice(0, 4)).toEqual(['find', 'versions', 'find', 'operation']);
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
