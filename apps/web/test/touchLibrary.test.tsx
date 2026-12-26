// @vitest-environment happy-dom

// The models, exchange, and templates of the touch shell (#177, touch-shell-plan §2.7):
// - the library's `+` with New Empty Model, New Model From Template…, and Import File…, with the
//   import's report;
// - a model's `⋯` with its exports and Delete;
// - the system status below the list;
// - a new model that opens at its first view with its name chosen;
// - the open model's `⋯` with the imports, the exports, and Save As Template….

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { closeExchangeDialog } from '../src/exchange/exchangeDialogs.ts';
import { forgetCreated, markCreated, wasCreated } from '../src/model/newModel.ts';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';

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
  vi.unstubAllGlobals();
  resetShell();
  closeExchangeDialog();
  forgetCreated(MODEL);
});

/** Shows the touch shell at a route. */
function showTouch(hash: string) {
  window.location.hash = hash;
  switchShell('touch');
  return renderWithProviders(<App />);
}

const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

/** Opens the menu of a button, and answers it. */
async function menuOf(button: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('menu');
}

/** Chooses an entry of the menu of a button. */
async function choose(button: string, entry: string) {
  const menu = await menuOf(button);
  fireEvent.click(within(menu).getByRole('menuitem', { name: entry }));
}

const answerImport = (warnings: { code: string; message: string }[] = []) =>
  http.post('*/api/models/import', () =>
    HttpResponse.json(
      {
        id: 'new-model',
        iri: 'https://synarch.nl/id/model/new-model',
        name: 'New model',
        source: 'new.archimate',
        importedAt: '2026-10-10T12:00:00.000Z',
        counts: { elements: 1, relationships: 0, views: 0, images: 0, triples: 20 },
        warnings,
        compatibilityHandlers: [],
      },
      { status: 201 },
    ),
  );

describe("the touch shell's library", () => {
  it('creates an empty model from `+`, which opens marked for its name', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/models', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(
          {
            id: 'new-model',
            iri: 'https://synarch.nl/id/model/new-model',
            name: '(new model)',
            importedAt: '2026-10-12T12:00:00.000Z',
            counts: { elements: 0, relationships: 0, views: 1, triples: 40 },
            warnings: [],
            compatibilityHandlers: [],
          },
          { status: 201 },
        );
      }),
    );
    showTouch('#/');
    const menu = await menuOf('New Model');
    expect(itemsOf(menu)).toEqual(['New Empty Model', 'New Model From Template…', 'Import File…']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'New Empty Model' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/models/new-model');
    });
    expect(bodies).toEqual([{}]);
    expect(wasCreated('new-model')).toBe(true);
    forgetCreated('new-model');
  });

  it('opens a model just created at its first view, with its name chosen in its sheet', async () => {
    // The Views folder with the Layered View first.
    const views = fixtures.folders.e64e9b49;
    if (views === undefined) {
      throw new Error('The Views folder is not in the fixture.');
    }
    server.use(
      http.get(`*/api/models/${MODEL}/tree/e64e9b49`, () =>
        HttpResponse.json({
          ...views,
          items: [...views.items].sort((a, b) =>
            a.id === LAYERED ? -1 : b.id === LAYERED ? 1 : 0,
          ),
        }),
      ),
    );
    markCreated(MODEL);
    showTouch(`#/models/${MODEL}`);
    await waitFor(() => {
      expect(window.location.hash).toBe(`#/models/${MODEL}/views/${LAYERED}`);
    });
    const sheet = await screen.findByRole('dialog', { name: /Archisurance/ });
    const name = await within(sheet).findByRole('textbox', { name: 'Name' });
    await waitFor(() => {
      expect(document.activeElement).toBe(name);
    });
    const field = name as HTMLInputElement;
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'Archisurance'.length]);
    // The mark holds once.
    expect(wasCreated(MODEL)).toBe(false);
    // After the user's first press, the dialog may take the focus without the field taking it back.
    fireEvent.pointerDown(document.body);
    act(() => {
      sheet.focus();
    });
    expect(document.activeElement).toBe(sheet);
  });

  it('opens the view picker for a model just created without a view', async () => {
    const views = fixtures.folders.e64e9b49;
    if (views === undefined) {
      throw new Error('The Views folder is not in the fixture.');
    }
    server.use(
      http.get(`*/api/models/${MODEL}/tree/e64e9b49`, () =>
        HttpResponse.json({ ...views, items: [] }),
      ),
    );
    markCreated(MODEL);
    showTouch(`#/models/${MODEL}`);
    expect(await screen.findByRole('dialog', { name: 'Views' })).toBeTruthy();
    expect(window.location.hash).toBe(`#/models/${MODEL}`);
  });

  it('forgets the mark of a model just created whose sheet cannot open', async () => {
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ title: 'Broken', status: 500 }, { status: 500 }),
      ),
    );
    markCreated(MODEL);
    showTouch(`#/models/${MODEL}`);
    await waitFor(() => {
      expect(wasCreated(MODEL)).toBe(false);
    });
  });

  it('imports a file from `+`, and shows its warnings before the model opens', async () => {
    server.use(answerImport([{ code: 'UnknownProperty', message: 'A property was dropped' }]));
    showTouch('#/');
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    try {
      await choose('New Model', 'Import File…');
      // The device's file picker opens for the hidden field.
      expect(click).toHaveBeenCalledTimes(1);
    } finally {
      click.mockRestore();
    }
    fireEvent.change(screen.getByLabelText('Import file…'), {
      target: { files: [new File(['<archimate:model/>'], 'new.archimate')] },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Imported with warnings' });
    expect(within(dialog).getByRole('listitem').textContent).toBe('A property was dropped');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open Model' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/models/new-model');
    });
  });

  it("shows Archi's Error in model when the model checker refuses an import", async () => {
    server.use(
      http.post('*/api/models/import', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            message: 'The model has problems that Archi would not save',
            code: 'ModelCheckFailed',
            model: 'Broken',
            issues: [{ code: 'MissingEnd', message: 'Relationship r1 has no target' }],
          },
          { status: 400 },
        ),
      ),
    );
    showTouch('#/');
    fireEvent.change(await screen.findByLabelText('Import file…'), {
      target: { files: [new File(['x'], 'broken.archimate')] },
    });
    expect(
      await screen.findByText(
        'The import of broken.archimate failed: The model has problems that Archi would not save',
      ),
    ).toBeTruthy();
    const dialog = await screen.findByRole('dialog', { name: 'Error in model' });
    expect(within(dialog).getByText('There was an error in model: Broken')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Error in model' })).toBeNull();
    });
    expect(window.location.hash).toBe('#/');
  });

  it('exports a model from its `⋯` in each format, and deletes it after the question', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('*/api/models/:modelId', ({ params }) => {
        deleted.push(String(params.modelId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    showTouch('#/');
    const actions = 'Actions of Archisurance';
    expect(itemsOf(await menuOf(actions))).toEqual([
      'Export Model File (.archimate)',
      'Export to Open Exchange File…',
      'Export to CSV…',
      'Access…',
      'Delete Model…',
    ]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    // The .archimate file downloads through a link to the export.
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.getAttribute('href') ?? '');
    });
    try {
      await choose(actions, 'Export Model File (.archimate)');
    } finally {
      click.mockRestore();
    }
    expect(clicked).toEqual([`/api/models/${MODEL}/export`]);

    // The Open Exchange file and the CSV files ask for their options first.
    await choose(actions, 'Export to Open Exchange File…');
    expect(await screen.findByRole('dialog', { name: 'Export Model' })).toBeTruthy();
    act(() => {
      closeExchangeDialog();
    });
    await choose(actions, 'Export to CSV…');
    expect(await screen.findByRole('dialog', { name: 'Export Model to CSV files' })).toBeTruthy();
    act(() => {
      closeExchangeDialog();
    });

    await choose(actions, 'Delete Model…');
    const question = await screen.findByRole('dialog', { name: 'Delete Model' });
    expect(question.textContent).toContain('Delete the model "Archisurance"');
    fireEvent.click(within(question).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(deleted).toEqual([MODEL]);
    });
  });

  it('says so when a model cannot be deleted', async () => {
    server.use(
      http.delete('*/api/models/:modelId', () =>
        HttpResponse.json(
          { message: 'Storage is down', code: 'StorageUnavailable' },
          { status: 503 },
        ),
      ),
    );
    showTouch('#/');
    await choose('Actions of Archisurance', 'Delete Model…');
    const question = await screen.findByRole('dialog', { name: 'Delete Model' });
    fireEvent.click(within(question).getByRole('button', { name: 'Yes' }));
    expect(await screen.findByText(/^The model Archisurance could not be deleted: /)).toBeTruthy();
  });

  it('offers a reader the exports only, and a model without a role that the user does not manage no menu', async () => {
    server.use(
      http.get('*/api/models', () =>
        HttpResponse.json({
          items: [
            { ...fixtures.models.items[0], access: { role: 'reader', manage: false } },
            {
              id: 'other',
              iri: 'https://synarch.nl/id/model/other',
              name: 'Other',
              access: { role: null, manage: false },
            },
          ],
        }),
      ),
    );
    showTouch('#/');
    expect(itemsOf(await menuOf('Actions of Archisurance'))).toEqual([
      'Export Model File (.archimate)',
      'Export to Open Exchange File…',
      'Export to CSV…',
    ]);
    expect(screen.queryByRole('button', { name: 'Actions of Other' })).toBeNull();
  });

  it("opens the template gallery from `+`, with its manager and the download of another user's template", async () => {
    server.use(
      http.get('*/api/templates', () =>
        HttpResponse.json({
          items: [
            {
              id: 't1',
              iri: 'https://synarch.nl/id/model/t1',
              name: 'Alpha',
              description: '',
              modelName: 'Model A',
              thumbnails: [],
              access: { owner: false, manage: false },
            },
          ],
        }),
      ),
    );
    showTouch('#/');
    await choose('New Model', 'New Model From Template…');
    const gallery = await screen.findByRole('dialog', { name: 'New ArchiMate Model' });
    fireEvent.click(within(gallery).getByRole('button', { name: 'Manage...' }));
    const manager = await screen.findByRole('dialog', { name: 'Manage Templates' });
    fireEvent.click(await within(manager).findByRole('option', { name: 'Alpha' }));
    expect(within(manager).getByRole('button', { name: 'Download' })).toBeTruthy();
    expect(
      within(manager).getByRole<HTMLButtonElement>('button', { name: 'Remove' }).disabled,
    ).toBe(true);
  });

  it('shows the system status below the list', async () => {
    showTouch('#/');
    const list = await screen.findByRole('list', { name: 'Models' });
    const status = screen.getByRole('region', { name: 'System status' });
    expect(list.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the open model's exchange and templates in the touch shell", () => {
  it('offers an owner the imports, the exports, and Save As Template… in `⋯`', async () => {
    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' });
    const menu = await menuOf('More');
    expect(itemsOf(menu)).toEqual(
      expect.arrayContaining([
        'Import Another Model…',
        'Import CSV Data…',
        'Export to Open Exchange File…',
        'Export to CSV…',
        'Save As Template…',
      ]),
    );
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Import Another Model…' }));
    expect(await screen.findByRole('dialog', { name: 'Import Model' })).toBeTruthy();
    act(() => {
      closeExchangeDialog();
    });
    await choose('More', 'Import CSV Data…');
    expect(await screen.findByRole('dialog', { name: 'Import CSV' })).toBeTruthy();
    act(() => {
      closeExchangeDialog();
    });
    await choose('More', 'Export to Open Exchange File…');
    expect(await screen.findByRole('dialog', { name: 'Export Model' })).toBeTruthy();
    act(() => {
      closeExchangeDialog();
    });
    await choose('More', 'Save As Template…');
    expect(await screen.findByRole('dialog', { name: 'Save Model As Template' })).toBeTruthy();
  });

  it('closes an exchange dialog of the model when the model closes', async () => {
    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' });
    await choose('More', 'Export to CSV…');
    expect(await screen.findByRole('dialog', { name: 'Export Model to CSV files' })).toBeTruthy();
    act(() => {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByRole('list', { name: 'Models' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Export Model to CSV files' })).toBeNull();
  });

  it('offers a reader the exports only', async () => {
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' });
    const items = itemsOf(await menuOf('More'));
    expect(items).toEqual(
      expect.arrayContaining(['Export to Open Exchange File…', 'Export to CSV…']),
    );
    for (const entry of ['Import Another Model…', 'Import CSV Data…', 'Save As Template…']) {
      expect(items).not.toContain(entry);
    }
  });
});
