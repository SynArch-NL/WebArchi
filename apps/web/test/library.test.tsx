// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { ModelLibrary } from '../src/library/ModelLibrary.tsx';
import { forgetCreated, wasCreated } from '../src/library/newModel.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('the model library', () => {
  it('lists the stored models with a link to open and to export each', async () => {
    renderWithProviders(<ModelLibrary />);
    const open = await screen.findByRole('link', { name: 'Open Archisurance' });
    expect(open.getAttribute('href')).toBe(`#/models/${fixtures.MODEL_ID}`);
    const exportLink = screen.getByRole('link', {
      name: 'Export Archisurance as an .archimate file',
    });
    expect(exportLink.getAttribute('href')).toBe(`/api/models/${fixtures.MODEL_ID}/export`);
    expect(exportLink.hasAttribute('download')).toBe(true);
  });

  it('says so when no models are stored, and when the app-api cannot be reached', async () => {
    server.use(http.get('*/api/models', () => HttpResponse.json({ items: [] })));
    renderWithProviders(<ModelLibrary />);
    expect(await screen.findByText(/No models are stored yet/)).toBeTruthy();
    cleanup();

    server.use(
      http.get('*/api/models', () =>
        HttpResponse.json(
          { statusCode: 503, message: 'HealthyData is unavailable', code: 'StorageUnavailable' },
          { status: 503 },
        ),
      ),
    );
    renderWithProviders(<ModelLibrary />);
    expect((await screen.findByRole('alert')).textContent).toContain('HealthyData is unavailable');
  });

  it('imports a file and opens the new model', async () => {
    let received: { type: string | null; fileName: string | null; size: number } | undefined;
    server.use(
      http.post('*/api/models/import', async ({ request }) => {
        received = {
          type: request.headers.get('content-type'),
          fileName: new URL(request.url).searchParams.get('fileName'),
          size: (await request.arrayBuffer()).byteLength,
        };
        return HttpResponse.json(
          {
            id: 'new-model',
            iri: 'https://synarch.nl/id/model/new-model',
            name: 'New model',
            source: 'new.archimate',
            importedAt: '2026-10-10T12:00:00.000Z',
            counts: { elements: 1, relationships: 0, views: 0, images: 0, triples: 20 },
            warnings: [],
            compatibilityHandlers: [],
          },
          { status: 201 },
        );
      }),
    );
    renderWithProviders(<ModelLibrary />);
    const input = await screen.findByLabelText('Import .archimate file…');
    fireEvent.change(input, {
      target: { files: [new File(['<archimate:model/>'], 'new.archimate')] },
    });
    await waitFor(() => {
      expect(window.location.hash).toBe('#/models/new-model');
    });
    expect(received).toEqual({
      type: 'application/octet-stream',
      fileName: 'new.archimate',
      size: 18,
    });
  });

  it('reports an answer to the import without a model instead of opening it', async () => {
    server.use(
      http.post(
        '*/api/models/import',
        () =>
          new HttpResponse('<html>Signed out</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
      ),
    );
    renderWithProviders(<ModelLibrary />);
    const input = await screen.findByLabelText('Import .archimate file…');
    fireEvent.change(input, { target: { files: [new File(['x'], 'new.archimate')] } });
    expect(
      await screen.findByText(
        'The import of new.archimate failed: The answer to the import has no model (status 200)',
      ),
    ).toBeTruthy();
    expect(window.location.hash).toBe('');
  });

  it('shows why an import was refused, with the problems of the file', async () => {
    server.use(
      http.post('*/api/models/import', () =>
        HttpResponse.json(
          {
            statusCode: 400,
            message: 'The model has problems that Archi would not save',
            code: 'ModelCheckFailed',
            issues: [{ code: 'MissingEnd', message: 'Relationship r1 has no target' }],
          },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<ModelLibrary />);
    const input = await screen.findByLabelText('Import .archimate file…');
    fireEvent.change(input, { target: { files: [new File(['x'], 'broken.archimate')] } });
    expect(
      await screen.findByText(
        'The import of broken.archimate failed: The model has problems that Archi would not save',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Relationship r1 has no target')).toBeTruthy();
    expect(window.location.hash).toBe('');
  });
});

describe('creating and deleting models in the library', () => {
  it('creates an empty model and opens its workbench, marked for its rename', async () => {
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
    renderWithProviders(<ModelLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'New Empty Model' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/models/new-model');
    });
    expect(bodies).toEqual([{}]);
    expect(wasCreated('new-model')).toBe(true);
    forgetCreated('new-model');
  });

  it('deletes a model after the question, and keeps it on No', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('*/api/models/:modelId', ({ params }) => {
        deleted.push(String(params.modelId));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithProviders(<ModelLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Archisurance' }));
    let dialog = screen.getByRole('dialog', { name: 'Delete Model' });
    expect(dialog.textContent).toContain(
      'Delete the model "Archisurance" with everything it holds? This cannot be undone.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(deleted).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Archisurance' }));
    dialog = screen.getByRole('dialog', { name: 'Delete Model' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(deleted).toEqual([fixtures.MODEL_ID]);
    });
  });

  it('says why a model could not be deleted', async () => {
    server.use(
      http.delete('*/api/models/:modelId', () =>
        HttpResponse.json(
          { statusCode: 503, message: 'HealthyData is unavailable', code: 'StorageUnavailable' },
          { status: 503 },
        ),
      ),
    );
    renderWithProviders(<ModelLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Archisurance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(
      await screen.findByText(
        'The model Archisurance could not be deleted: HealthyData is unavailable',
      ),
    ).toBeTruthy();
  });
});
