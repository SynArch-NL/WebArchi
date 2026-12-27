// @vitest-environment happy-dom

// The model without a view in the touch shell (#173): the search over the model with the classic
// shell's filters, the sheet of a match with its fields and actions, Browse with New, and Move To;
// the folder view's drop beside it (#194), and its handle drag that ends when its handle goes, as
// when the user becomes a reader or the folder's read fails (#413).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { filtersChosen, resetFilter } from '../src/model/searchFilter.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { NO_FILTER } from '@webarchi/editing';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const LAYERED = '4056';
const MODEL = fixtures.MODEL_ID;

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetShell();
});

describe('the filter of the search over the model', () => {
  it("resets as Archi's does, and counts what narrows the search", () => {
    const chosen = {
      ...NO_FILTER,
      text: 'claim',
      documentation: true,
      types: ['BusinessActor'],
      views: true,
      matchCase: true,
    };
    expect(filtersChosen(NO_FILTER)).toBe(0);
    expect(filtersChosen(chosen)).toBe(4);
    expect(resetFilter(chosen)).toEqual({ ...NO_FILTER, text: 'claim', matchCase: true });
  });
});

/** Answers every operation as made, and keeps what was sent. */
function recordOperations(): OperationRequest[] {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json({
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [],
        inverse: { type: 'delete', targets: [] },
      });
    }),
    // The versions that a move reads when it starts.
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      const ids = new URL(request.url).searchParams.getAll('ids');
      return HttpResponse.json({
        items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
        missing: [],
      });
    }),
  );
  return sent;
}

/** The touch shell on a view, with the search over the model open. */
async function openSearch(): Promise<HTMLElement> {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Search the Model' }));
  return screen.findByRole('dialog', { name: 'Search the Model' });
}

/** The touch shell on a view, with the folder view open from its button in the bar (#191). */
async function openFolders(): Promise<HTMLElement> {
  window.location.hash = `#/models/${MODEL}/views/${LAYERED}`;
  switchShell('touch');
  renderWithProviders(<App />);
  await waitFor(() => {
    expect(document.querySelector(`[data-view="${LAYERED}"] > div > svg`)).not.toBeNull();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
  return screen.findByRole('dialog', { name: 'Folders' });
}

/** The sheet of Client, found by the search with a type filter. */
async function clientSheet(): Promise<HTMLElement> {
  const search = await openSearch();
  fireEvent.change(within(search).getByRole('searchbox'), { target: { value: 'Client' } });
  fireEvent.click(within(search).getByRole('button', { name: 'Filters' }));
  fireEvent.click(within(search).getByRole('button', { name: 'Business' }));
  fireEvent.click(within(search).getByRole('checkbox', { name: 'Business Actor' }));
  // The text applies once typing rests; the test of that delay is "applies the text 600 ms after
  // the last key press" below. A findBy… follows, so a slow machine only waits longer.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 650));
  });
  const results = await within(search).findByRole('list', { name: 'Matches' });
  fireEvent.click(within(results).getByRole('button', { name: /^Client/ }));
  return screen.findByRole('dialog', { name: /^Client/ });
}

describe('the search over the model in the touch shell', () => {
  it('applies the text 600 ms after the last key press, as the classic search does', async () => {
    // A bound of the product, not a wait for the screen (#462): the delay is the classic search's,
    // Archi's TIMER_DELAY, so it is written here as a number rather than read from TEXT_DELAY_MS.
    // The clock is faked only for the typing, so the check does not depend on the machine's speed.
    const searched: string[] = [];
    server.use(
      http.get(`*/api/models/${MODEL}/search`, ({ request }) => {
        searched.push(new URL(request.url).search);
      }),
    );
    const search = await openSearch();
    const field = within(search).getByRole('searchbox');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.change(field, { target: { value: 'Cli' } });
      await act(() => vi.advanceTimersByTimeAsync(400));
      // A key press within the delay starts it again.
      fireEvent.change(field, { target: { value: 'Client' } });
      await act(() => vi.advanceTimersByTimeAsync(599));
      expect(searched).toEqual([]);
      await act(() => vi.advanceTimersByTimeAsync(1));
    } finally {
      // A timer that is still pending when the real clock comes back never fires.
      vi.useRealTimers();
    }
    await waitFor(() => {
      expect(searched).toEqual(['?text=Client']);
    });
  });

  it('says why the property keys could not be read, and reads them when the group opens again (#305)', async () => {
    let away = true;
    server.use(
      http.get(`*/api/models/${MODEL}/property-keys`, () =>
        away
          ? HttpResponse.json(
              { statusCode: 500, error: 'Internal Server Error', message: 'The keys are away.' },
              { status: 500 },
            )
          : HttpResponse.json({ keys: ['owner', 'status'] }),
      ),
    );
    const search = await openSearch();
    fireEvent.click(within(search).getByRole('button', { name: 'Filters' }));
    const group = within(search).getByRole('button', { name: 'Properties' });
    fireEvent.click(group);
    expect((await within(search).findByRole('alert')).textContent).toBe('The keys are away.');
    expect(within(search).queryByText('Searching…')).toBeNull();
    away = false;
    fireEvent.click(group);
    fireEvent.click(group);
    const status = await within(search).findByRole<HTMLInputElement>('checkbox', {
      name: 'status',
    });
    expect(within(search).queryByRole('alert')).toBeNull();
    // A later read that fails says so above the keys read before: the chosen one still filters the
    // search, so it can still be taken away.
    fireEvent.click(status);
    away = true;
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: {
        by: 'https://example.org/user/other',
        at: '2026-12-13T10:00:00.000Z',
        operation: 'setProperties',
      },
      operations: ['setProperties'],
    });
    expect((await within(search).findByRole('alert')).textContent).toBe('The keys are away.');
    expect(status.isConnected && status.checked).toBe(true);
    fireEvent.click(status);
    expect(status.checked).toBe(false);
  });

  it('finds an element by a filter, shows it, and adds it to the view', async () => {
    const sent = recordOperations();
    const sheet = await clientSheet();
    expect(await within(sheet).findByRole('heading', { name: 'Model Relations' })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add to Current View' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'addComponents' });
    // The search closes with the sheet, so that the view shows what was added.
    expect(screen.queryByRole('dialog', { name: 'Search the Model' })).toBeNull();
  });

  it("edits a concept's name, documentation, and properties at the version it showed", async () => {
    const client = fixtures.concepts['1337'];
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json({
          ...client,
          properties: [
            { key: 'Owner', value: 'Sales' },
            { key: 'Link', value: 'https://example.org/client' },
          ],
        }),
      ),
    );
    const sent = recordOperations();
    const sheet = await clientSheet();
    const version = client?.version;

    const name = await within(sheet).findByRole('textbox', { name: 'Name' });
    fireEvent.change(name, { target: { value: 'Customer' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'rename',
      target: { kind: 'concept', id: '1337' },
      name: 'Customer',
      expected: version,
    });

    const documentation = within(sheet).getByRole('textbox', { name: 'Documentation' });
    fireEvent.change(documentation, { target: { value: 'Who buys.\nAnd pays.' } });
    fireEvent.blur(documentation);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.operation).toMatchObject({
      type: 'setDocumentation',
      documentation: 'Who buys.\nAnd pays.',
    });

    // A value with a link opens it; a row moves down by its menu.
    expect(within(sheet).getByRole('link', { name: 'Open the link of Link' })).toHaveProperty(
      'href',
      'https://example.org/client',
    );
    // A field with suggestions is a combo box.
    const value = within(sheet).getByRole('combobox', { name: 'Value of Owner' });
    fireEvent.change(value, { target: { value: 'Marketing' } });
    fireEvent.blur(value);
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.operation).toMatchObject({ type: 'setProperty', expected: version });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Actions of Owner' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move Down' }));
    await waitFor(() => {
      expect(sent).toHaveLength(4);
    });
    expect(sent[3]?.operation).toMatchObject({ type: 'moveProperty', from: 0, to: 1 });
    fireEvent.click(within(sheet).getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(sent).toHaveLength(5);
    });
    expect(sent[4]?.operation).toMatchObject({ type: 'addProperty', key: '', value: '' });
  });

  it('names a new property in its row, unless a field took the focus while it was written (#262)', async () => {
    const client = fixtures.concepts['1337'];
    let properties = [{ key: 'Owner', value: 'Sales' }];
    server.use(
      http.get('*/api/models/:modelId/concepts/1337', () =>
        HttpResponse.json({ ...client, properties }),
      ),
    );
    const sent = recordOperations();
    // Each New is answered when the test lets it, with its row in the details read after it.
    const held: (() => void)[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        await new Promise<void>((resolve) => {
          held.push(resolve);
        });
        properties = [...properties, { key: '', value: '' }];
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          inverse: { type: 'delete', targets: [] },
        });
      }),
    );
    const sheet = await clientSheet();
    const documentation = await within(sheet).findByRole('textbox', { name: 'Documentation' });

    // The name of the new row takes the focus once the row is there.
    fireEvent.click(within(sheet).getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(held).toHaveLength(1);
    });
    held[0]?.();
    const second = await within(sheet).findByRole('combobox', { name: 'Name of property 2' });
    await waitFor(() => {
      expect(document.activeElement).toBe(second);
    });

    // A field that takes the focus while the write waits keeps it when the row comes.
    fireEvent.click(within(sheet).getByRole('button', { name: 'New' }));
    await waitFor(() => {
      expect(held).toHaveLength(2);
    });
    act(() => {
      documentation.focus();
    });
    held[1]?.();
    expect(await within(sheet).findByRole('combobox', { name: 'Name of property 3' })).toBeTruthy();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(document.activeElement).toBe(documentation);
    expect(sent.map((each) => each.operation.type)).toEqual(['addProperty', 'addProperty']);
  });

  it("shows a reader the fields to read, without the model's actions", async () => {
    server.use(
      http.get('*/api/models/:modelId', () =>
        HttpResponse.json({
          ...fixtures.model,
          access: { role: 'reader', manage: false },
        }),
      ),
    );
    const sheet = await clientSheet();
    const name = await within(sheet).findByRole('textbox', { name: 'Name' });
    expect(name).toHaveProperty('readOnly', true);
    expect(within(sheet).queryByRole('button', { name: 'Move To…' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'New' })).toBeNull();
  });

  it('moves an element to another folder of its layer', async () => {
    const sent = recordOperations();
    const sheet = await clientSheet();
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Move To…' }));
    const chooser = await screen.findByRole('dialog', { name: 'Move Client' });
    // Its own folder is below Business, so Business takes it.
    const functions = await within(chooser).findByRole('button', { name: 'Functions' });
    expect(within(chooser).getByRole('button', { name: 'Move to Business' })).toHaveProperty(
      'disabled',
      false,
    );
    fireEvent.click(within(chooser).getByRole('button', { name: 'Actors' }));
    // Not into the folder it is in.
    await waitFor(() => {
      expect(within(chooser).getByRole('button', { name: 'Move to Actors' })).toHaveProperty(
        'disabled',
        true,
      );
    });
    fireEvent.click(within(chooser).getByRole('button', { name: 'Business' }));
    fireEvent.click(await within(chooser).findByRole('button', { name: 'Functions' }));
    expect(functions).toBeTruthy();
    fireEvent.click(await within(chooser).findByRole('button', { name: 'Move to Functions' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'move',
      moves: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-1337' }],
    });
  });
});

describe('the sheets of the search, after the review of #189', () => {
  it('leaves the sheet and the search when a view of the concept opens', async () => {
    const sheet = await clientSheet();
    // Client's one view, under "Used in Views".
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Layered View' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Client/ })).toBeNull();
    });
    expect(screen.queryByRole('dialog', { name: 'Search the Model' })).toBeNull();
    expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
  });

  it('reads the model and the view again when the dry run of a delete meets a conflict, as its notice says (#455)', async () => {
    const sent = recordOperations();
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(
          {
            statusCode: 409,
            message: 'concept 1337 has changed since it was read',
            code: 'ConflictingChange',
          },
          { status: 409 },
        );
      }),
    );
    const sheet = await clientSheet();
    // The reads of the model's details and of the open view from now on.
    const reads = { model: 0, view: 0 };
    const started = ({ request }: { request: Request }) => {
      const path = new URL(request.url).pathname;
      if (request.method !== 'GET') {
        return;
      }
      if (path.endsWith(`/api/models/${MODEL}`)) {
        reads.model += 1;
      } else if (path.endsWith(`/views/${LAYERED}`)) {
        reads.view += 1;
      }
    };
    server.events.on('request:start', started);
    onTestFinished(() => {
      server.events.removeListener('request:start', started);
    });
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Delete from Model' }));
    await waitFor(() => {
      expect(screen.queryAllByRole('alert').map((each) => each.textContent)).toContainEqual(
        expect.stringContaining(
          'was not done: what it changes was changed since it was read, perhaps by someone ' +
            'else. The model has been read again.',
        ),
      );
    });
    expect(sent.map((each) => each.dryRun)).toEqual([true]);
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(reads.view).toBeGreaterThan(0);
    });
  });

  it("asks no delete question for an object whose sheet closed before the dry run's answer", async () => {
    recordOperations();
    // The versions that the delete reads first answer once the sheet is closed.
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId/versions', async ({ request }) => {
        await answered;
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
    const sheet = await clientSheet();
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Delete from Model' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Client/ })).toBeNull();
    });
    answer();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    // The sheet shown again starts without the question.
    const search = screen.getByRole('dialog', { name: 'Search the Model' });
    fireEvent.click(
      within(within(search).getByRole('list', { name: 'Matches' })).getByRole('button', {
        name: /^Client/,
      }),
    );
    const again = await screen.findByRole('dialog', { name: /^Client/ });
    expect(await within(again).findByRole('heading', { name: 'Model Relations' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
  });

  it("finds a folder by its name, and shows the folder's sheet", async () => {
    const actors = fixtures.folders['8c90fdfa']?.items.find((item) => item.label === 'Actors');
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId/label-preview', () =>
        HttpResponse.json({ text: null, object: { id: '1337', name: 'Client' } }),
      ),
      http.get('*/api/models/:modelId/search', () =>
        HttpResponse.json({
          matches: actors === undefined ? [] : [{ ...actors, path: ['8c90fdfa'] }],
          total: 1,
          folders: [],
        }),
      ),
    );
    const search = await openSearch();
    fireEvent.change(within(search).getByRole('searchbox'), { target: { value: 'Actors' } });
    fireEvent.keyDown(within(search).getByRole('searchbox'), { key: 'Enter' });
    const results = await within(search).findByRole('list', { name: 'Matches' });
    fireEvent.click(within(results).getByRole('button', { name: /^Actors/ }));
    const folder = await screen.findByRole('dialog', { name: 'Actors' });
    expect(await within(folder).findByRole('textbox', { name: 'Label Expression' })).toBeTruthy();
  });
});

describe('created and copied objects in the touch shell', () => {
  /** A concept that the fixtures do not hold, as the app-api reads a new one or a copy. */
  const conceptOf = (id: string, name: string) => ({
    id,
    kind: 'element',
    type: 'BusinessActor',
    name,
    label: name,
    documentation: '',
    folderId: 'fa63373b',
    properties: [],
    specializations: [],
    version: `v-${id}`,
  });

  /** Reads of concepts and folders that the fixtures do not hold, answered from `known`. */
  function answerNew(known: Map<string, unknown>) {
    server.use(
      http.get('*/api/models/:modelId/concepts/:conceptId', ({ params }) => {
        const id = String(params.conceptId);
        if (id in fixtures.concepts) {
          return undefined;
        }
        const found = known.get(id);
        return found === undefined
          ? HttpResponse.json({ code: 'ObjectNotFound', message: 'gone' }, { status: 404 })
          : HttpResponse.json(found);
      }),
      http.get('*/api/models/:modelId/concepts/:conceptId/relations', ({ params }) =>
        String(params.conceptId) in fixtures.concepts
          ? undefined
          : HttpResponse.json({ items: [] }),
      ),
      http.get('*/api/models/:modelId/concepts/:conceptId/views', ({ params }) =>
        String(params.conceptId) in fixtures.concepts
          ? undefined
          : HttpResponse.json({ items: [] }),
      ),
      http.get('*/api/models/:modelId/tree/:folderId', ({ params }) => {
        const found = known.get(String(params.folderId));
        return found === undefined ? undefined : HttpResponse.json(found);
      }),
      http.get('*/api/models/:modelId/tree/:folderId/label-preview', () =>
        HttpResponse.json({ text: null }),
      ),
    );
  }

  it('opens the sheet of each new object, also when its creates overlap', async () => {
    const known = new Map<string, unknown>();
    answerNew(known);
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        const operation = body.operation as { type: string; id: string };
        if (operation.type === 'createFolder') {
          // The folder's answer comes after the element was asked for.
          await released;
          known.set(operation.id, {
            ...fixtures.folders.fa63373b,
            folder: {
              ...fixtures.folders.fa63373b?.folder,
              id: operation.id,
              name: 'New Folder',
              label: 'New Folder',
            },
            items: [],
          });
        } else {
          known.set(operation.id, conceptOf(operation.id, 'Business Actor'));
        }
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [
            {
              target: {
                kind: operation.type === 'createFolder' ? 'folder' : 'concept',
                id: operation.id,
              },
              version: `v-${operation.id}`,
            },
          ],
          inverse: { type: 'delete', targets: [] },
        });
      }),
    );
    const search = await openFolders();
    fireEvent.click(await within(search).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(search).findByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Folder' }));
    fireEvent.click(within(search).getByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Business Actor' }));
    release();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    // Each answer opens its own object's sheet; the element's came last.
    const sheet = await screen.findByRole('dialog', { name: /^Business Actor/ });
    expect(await within(sheet).findByRole('textbox', { name: 'Name' })).toHaveProperty(
      'value',
      'Business Actor',
    );
  });

  it('shows a copy in place of its original, closes it when undone, and not again on a redo', async () => {
    const known = new Map<string, unknown>();
    answerNew(known);
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        const operation = body.operation as {
          type: string;
          targets?: { id: string; target?: { id: string } }[];
        };
        const copies = (operation.targets ?? []).map((each) => each.id);
        if (operation.type === 'duplicate') {
          for (const id of copies) {
            known.set(id, conceptOf(id, 'Client (copy)'));
          }
        } else if (operation.type === 'delete') {
          for (const each of operation.targets ?? []) {
            known.delete(each.target?.id ?? '');
          }
        }
        return HttpResponse.json({
          dryRun: false,
          changed: true,
          valid: true,
          violations: [],
          versions: [],
          // The copies' delete undoes the duplicate, and a duplicate of the same copies redoes it.
          inverse:
            operation.type === 'duplicate'
              ? {
                  type: 'delete',
                  targets: copies.map((id) => ({ target: { kind: 'concept', id }, expected: '' })),
                }
              : (sent.find((each) => each.operation.type === 'duplicate')?.operation ?? {
                  type: 'delete',
                  targets: [],
                }),
        });
      }),
    );
    const sheet = await clientSheet();
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Duplicate' }));
    const copy = await screen.findByRole('dialog', { name: /^Client \(copy\)/ });
    // Undone, the copy leaves the model, and its sheet closes.
    fireEvent.keyDown(copy, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Client \(copy\)/ })).toBeNull();
    });
    // Redone, the copy is made again, but no sheet shows it: none of its original shows.
    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    await waitFor(() => {
      expect(sent.filter((each) => each.operation.type === 'duplicate')).toHaveLength(2);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.queryByRole('dialog', { name: /^Client \(copy\)/ })).toBeNull();
  });
});

describe('the bar and the folder view of the touch shell (#191)', () => {
  it('opens New Element and the folder view from buttons beside the search, which has neither', async () => {
    const search = await openSearch();
    expect(within(search).queryByRole('button', { name: 'Browse' })).toBeNull();
    expect(within(search).queryByRole('button', { name: 'New Element' })).toBeNull();
    fireEvent.click(within(search).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'New Element' }));
    expect(await screen.findByRole('dialog', { name: 'New Element' })).toBeTruthy();
  });

  it('moves an element by Move To… in its menu at a right click', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
    const client = await within(folders).findByRole('button', { name: /^Client/ });
    fireEvent.contextMenu(client, { clientX: 40, clientY: 40 });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move To…' }));
    const chooser = await screen.findByRole('dialog', { name: 'Move Client' });
    fireEvent.click(await within(chooser).findByRole('button', { name: 'Functions' }));
    fireEvent.click(await within(chooser).findByRole('button', { name: 'Move to Functions' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'move',
      moves: [{ target: { kind: 'concept', id: '1337' } }],
    });
  });

  it('moves an element by a drag of its handle onto a folder of the path above it', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
    const handle = await within(folders).findByRole('button', { name: 'Drag Client' });
    const crumbs = within(folders).getByRole('navigation', { name: 'Folders' });
    const business = within(crumbs).getByRole('button', { name: 'Business' });
    const actors = within(crumbs).getByRole('button', { name: 'Actors' });
    // happy-dom lays nothing out: the element under the pointer is told by its point.
    let under: Element | null = null;
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => under);
    const pointer = (type: string, x: number) => {
      fireEvent(
        handle,
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          clientX: x,
          clientY: 5,
        }),
      );
    };
    pointer('pointerdown', 0);
    // Over its own folder, which does not take it.
    under = actors;
    pointer('pointermove', 10);
    expect(actors.getAttribute('data-over')).toBe('false');
    // Over Business, the folder above, which takes it.
    under = business;
    pointer('pointermove', 20);
    expect(business.getAttribute('data-over')).toBe('true');
    // Off every folder, none shows a drop.
    under = null;
    pointer('pointermove', 30);
    expect(business.getAttribute('data-over')).toBeNull();
    under = business;
    pointer('pointermove', 20);
    pointer('pointerup', 20);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'move',
      moves: [{ target: { kind: 'concept', id: '1337' }, folder: '8c90fdfa' }],
    });
  });
});

describe('Browse in the touch shell', () => {
  it("creates an element in a folder, and shows a folder's sheet", async () => {
    const sent = recordOperations();
    // The preview of the folder's label, for its first item.
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId/label-preview', ({ request }) => {
        const expression = new URL(request.url).searchParams.get('expression') ?? '';
        return HttpResponse.json({
          text: expression === '' ? null : `{${expression}}`,
          object: { id: '1337', name: 'Client' },
        });
      }),
    );
    const search = await openFolders();
    fireEvent.click(await within(search).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(search).findByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Business Actor' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'createElement',
      folder: '8c90fdfa',
      elementType: 'BusinessActor',
    });
    // A user folder renames; a top-level folder keeps its name.
    fireEvent.click(within(search).getByRole('button', { name: 'Details of Actors' }));
    const folder = await screen.findByRole('dialog', { name: 'Actors' });
    expect(await within(folder).findByRole('textbox', { name: 'Name' })).toHaveProperty(
      'readOnly',
      false,
    );
    const expression = within(folder).getByRole('textbox', { name: 'Label Expression' });
    fireEvent.change(expression, { target: { value: '${name}!' } });
    // The preview names the item it shows, once typing rests.
    expect(await within(folder).findByText('{${name}!}')).toBeTruthy();
    expect(within(folder).getByText('Preview of Client')).toBeTruthy();
    expect(within(folder).getByRole('button', { name: 'Move To…' })).toBeTruthy();
    // Typed back, as a field that goes at the end of the test applies what is typed in it (#571).
    fireEvent.change(expression, { target: { value: '' } });
  });

  it("shows the model's properties from ⋯", async () => {
    await openSearch();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Model Properties' }));
    const sheet = await screen.findByRole('dialog', { name: fixtures.model.name });
    expect(await within(sheet).findByRole('textbox', { name: 'Name' })).toHaveProperty(
      'value',
      fixtures.model.name,
    );
    expect(within(sheet).getByRole('textbox', { name: 'Purpose' })).toBeTruthy();
    expect(await within(sheet).findByRole('heading', { name: 'Properties' })).toBeTruthy();
  });
});

describe("the folder view's drop beside it (#194)", () => {
  /**
   * Drags the row of `name` in a folder of the folder view by its handle, to a point beside the
   * folder view: happy-dom lays nothing out, so the element under the pointer (outside the panel)
   * and the boxes of the canvas, the details sheet, and the stage are told.
   */
  async function dragRow(
    folders: HTMLElement,
    path: readonly string[],
    name: string,
    to: { x: number; y: number } = { x: 600, y: 400 },
  ) {
    for (const folder of path) {
      fireEvent.click(await within(folders).findByRole('button', { name: folder }));
    }
    const handle = await within(folders).findByRole('button', { name: `Drag ${name}` });
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => document.body);
    const box = (element: Element | null, rect: DOMRect) => {
      if (element !== null) {
        vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect);
      }
    };
    // The stage and the canvas below the bar; the folded details sheet at the bottom.
    box(document.querySelector('main'), new DOMRect(0, 44, 1200, 800));
    box(document.querySelector('[data-view]'), new DOMRect(0, 44, 1200, 800));
    box(document.querySelector('main aside'), new DOMRect(0, 788, 1200, 56));
    // `⤢` at the bottom right of the canvas.
    box(screen.queryByRole('button', { name: 'Fit' }), new DOMRect(1140, 720, 44, 44));
    const pointer = (type: string, at: { x: number; y: number }) => {
      fireEvent(
        handle,
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          clientX: at.x,
          clientY: at.y,
        }),
      );
    };
    pointer('pointerdown', { x: 0, y: 5 });
    pointer('pointermove', to);
    return {
      label: () => document.querySelector('[class*="dragGhost"]')?.textContent ?? '',
      release: () => {
        pointer('pointerup', to);
      },
    };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Opens the model without a view, and its folder view. */
  async function foldersWithoutView() {
    window.location.hash = `#/models/${MODEL}`;
    switchShell('touch');
    renderWithProviders(<App />);
    // Without a view, the view picker opens; it is closed to browse the folders.
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Views' })).getByRole('button', {
        name: 'Close',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
    return screen.findByRole('dialog', { name: 'Folders' });
  }

  it('adds an element dropped on the view beside it, where it was released', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    const drag = await dragRow(folders, ['Business', 'Actors'], 'Client');
    // The label under the finger says what a release does there.
    expect(drag.label()).toBe('ClientAdd to View');
    drag.release();
    // The folder view gives way, and the view adds Client.
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Folders' })).toBeNull();
    });
    await waitFor(() => {
      expect(sent.length).toBeGreaterThan(0);
    });
    expect(JSON.stringify(sent[0]?.operation)).toContain('"1337"');
    // The message after the edit offers its Undo over the canvas, where a drop adds nothing.
    const offer = (await screen.findByRole('button', { name: 'Undo' })).closest('[role="status"]');
    if (offer !== null) {
      vi.spyOn(offer, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 700, 400, 48));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Folders' }));
    const again = await screen.findByRole('dialog', { name: 'Folders' });
    const onOffer = await dragRow(again, ['Business', 'Actors'], 'Client', { x: 600, y: 720 });
    expect(onOffer.label()).toBe('Client');
  });

  it('adds another view as a reference, and offers nothing for the open view itself', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Views' }));
    const own = await dragRow(folders, [], 'Layered View');
    expect(own.label()).toBe('Layered View');
    own.release();
    const handles = within(folders)
      .getAllByRole('button', { name: /^Drag / })
      .filter((each) => each.getAttribute('aria-label') !== 'Drag Layered View');
    const other = handles[0]?.getAttribute('aria-label')?.slice('Drag '.length) ?? '';
    const drag = await dragRow(folders, [], other);
    expect(drag.label()).toBe(`${other}Add to View`);
    drag.release();
    await waitFor(() => {
      expect(sent.length).toBeGreaterThan(0);
    });
    expect(JSON.stringify(sent[0]?.operation)).toContain('DiagramModelReference');
  });

  it('offers nothing beside it off the canvas, as over the bar, the details sheet, or `⤢`', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    const sheet = await dragRow(folders, ['Business', 'Actors'], 'Client', { x: 600, y: 800 });
    expect(sheet.label()).toBe('Client');
    sheet.release();
    const fit = await dragRow(folders, [], 'Client', { x: 1160, y: 740 });
    expect(fit.label()).toBe('Client');
    fit.release();
    const drag = await dragRow(folders, [], 'Client', { x: 600, y: 10 });
    expect(drag.label()).toBe('Client');
    drag.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(sent).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: 'Folders' })).toBeTruthy();
  });

  it('asks for a view generated for an element dropped beside it without a view', async () => {
    const sent = recordOperations();
    const folders = await foldersWithoutView();
    const drag = await dragRow(folders, ['Business', 'Actors'], 'Client');
    expect(drag.label()).toBe('ClientGenerate View For…');
    drag.release();
    const question = await screen.findByRole('dialog', { name: 'Generate View' });
    expect(question.textContent).toContain('Generate View for Elements: Client.');
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Generate View' })).toBeNull();
    });
    expect(sent).toHaveLength(0);
  });

  it('generates no view for a relationship dropped beside it without a view', async () => {
    const folders = await foldersWithoutView();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Relations' }));
    const first = (await within(folders).findAllByRole('button', { name: /^Drag / }))[0];
    const name = first?.getAttribute('aria-label')?.slice('Drag '.length) ?? '';
    const drag = await dragRow(folders, [], name);
    expect(drag.label()).toBe(name);
  });
});

describe("the folder view's handle drag (#413)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ends when the user becomes a reader during it: no label, no marker, and nothing moved', async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
    const handle = await within(folders).findByRole('button', { name: 'Drag Client' });
    // happy-dom lays nothing out: the finger is over the crumb of Business, which takes Client.
    const crumb = within(folders).getByRole('button', { name: 'Business' });
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => crumb);
    const pointer = (target: Document | Element, type: string) => {
      fireEvent(
        target,
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          clientX: 40,
          clientY: 20,
        }),
      );
    };
    pointer(handle, 'pointerdown');
    pointer(handle, 'pointermove');
    const label = () => document.querySelector('[class*="dragGhost"]');
    expect(label()?.textContent).toBe('Client');
    expect(crumb.getAttribute('data-over')).toBe('true');

    // The grant is taken away during the drag: the model is read again with the reader's access
    // (ADR-0019), and the handle goes with its pointer capture and its release.
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    FakeEventSource.opened.at(-1)?.emit('access', {});
    await waitFor(() => {
      expect(within(folders).queryAllByRole('button', { name: /^Drag / })).toEqual([]);
    });
    await waitFor(() => {
      expect(label()).toBeNull();
    });
    expect(crumb.getAttribute('data-over')).toBeNull();
    // The finger's release, which reaches the document only, moves nothing.
    pointer(document, 'pointerup');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(sent).toEqual([]);
    expect(label()).toBeNull();
  });

  it("ends when the folder's read fails during it: no label, no marker, and nothing moved", async () => {
    const sent = recordOperations();
    const folders = await openFolders();
    fireEvent.click(await within(folders).findByRole('button', { name: 'Business' }));
    fireEvent.click(await within(folders).findByRole('button', { name: 'Actors' }));
    const handle = await within(folders).findByRole('button', { name: 'Drag Client' });
    // happy-dom lays nothing out: the finger is over the crumb of Business, which takes Client.
    const crumb = within(folders).getByRole('button', { name: 'Business' });
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => crumb);
    const pointer = (target: Document | Element, type: string) => {
      fireEvent(
        target,
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          clientX: 40,
          clientY: 20,
        }),
      );
    };
    pointer(handle, 'pointerdown');
    pointer(handle, 'pointermove');
    const label = () => document.querySelector('[class*="dragGhost"]');
    expect(label()?.textContent).toBe('Client');
    expect(crumb.getAttribute('data-over')).toBe('true');

    // Someone else deletes the folder during the drag: the live update reads it again, the read
    // fails, and the error takes the list's place, the handle with it. The query keeps its last
    // items, which still hold Client with its handle.
    server.use(
      http.get('*/api/models/:modelId/tree/:folderId', () =>
        HttpResponse.json({ message: 'Not found' }, { status: 404 }),
      ),
    );
    FakeEventSource.opened.at(-1)?.emit('change', {
      lastChange: {
        by: 'https://synarch.nl/id/user/someone-else',
        at: '2026-12-13T10:00:00.000Z',
        operation: 'delete',
      },
      operations: ['delete'],
    });
    await within(folders).findByRole('alert');
    expect(within(folders).queryAllByRole('button', { name: /^Drag / })).toEqual([]);
    await waitFor(() => {
      expect(label()).toBeNull();
    });
    expect(crumb.getAttribute('data-over')).toBeNull();
    // The finger's release, which reaches the document only, moves nothing.
    pointer(document, 'pointerup');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(sent).toEqual([]);
    expect(label()).toBeNull();
  });
});
