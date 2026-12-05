// @vitest-environment happy-dom

// The access to models in the library (ADR-0016, the slice `model-access`): the role per model and
// what the row offers by it; a grant administrator's model without a grant, greyed, with "Give
// Myself Access"; and the "Access..." dialog with the grants, a role changed and taken away, the
// last owner kept, and a user found in the directory and given a role.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ModelList } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModelLibrary } from '../src/library/ModelLibrary.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { NOOR_ID, MILA_ID } from './fixtures/access.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { session } from './fixtures/session.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const [demo] = fixtures.models.items;
if (demo === undefined) {
  throw new Error('the fixture holds no model');
}

/** Three models: the demo model owned, a shared one read, and one the admin holds no grant on. */
const threeModels: ModelList = {
  items: [
    demo,
    { ...demo, id: 'shared', name: 'Shared', access: { role: 'reader', manage: false } },
    { ...demo, id: 'theirs', name: 'Theirs', access: { role: null, manage: true } },
  ],
};

const library = () =>
  renderWithProviders(
    <SessionGate>
      <ModelLibrary />
    </SessionGate>,
  );

describe('the roles in the library', () => {
  it('shows the role of every model and offers what the role allows', async () => {
    server.use(http.get('*/api/models', () => HttpResponse.json(threeModels)));
    library();
    const rows = await screen.findAllByRole('row');
    const cells = (name: string) =>
      within(rows.find((row) => within(row).queryByText(name) !== null) ?? rows[0] ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(cells('Archisurance')[2]).toBe('Owner');
    expect(cells('Shared')[2]).toBe('Reader');
    expect(cells('Theirs')[2]).toBe('No access');

    // The owner: Open, Export, Delete, and Access...
    expect(screen.getByRole('link', { name: 'Open Archisurance' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Delete Archisurance' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Access to Archisurance' })).toBeDefined();
    // The reader: Open and Export, no Delete, no Access...
    expect(screen.getByRole('link', { name: 'Open Shared' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Export Shared' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Delete Shared' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Access to Shared' })).toBeNull();
    // The grant administrator without a grant: no Open or Export, Access... and Give Myself Access.
    expect(screen.queryByRole('link', { name: 'Open Theirs' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export Theirs' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Access to Theirs' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Give myself access to Theirs' })).toBeDefined();
  });

  it('gives the administrator reader access to a model without a grant, visibly', async () => {
    const given: { url: string; body: unknown }[] = [];
    server.use(
      http.get('*/api/models', () => HttpResponse.json(threeModels)),
      http.put('*/api/models/:modelId/access/:userId', async ({ request }) => {
        given.push({ url: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({
          user: { id: session.user.id, iri: session.user.iri, displayName: 'Administrator' },
          role: 'reader',
          grantedBy: session.user.iri,
          grantedAt: '2026-10-31T09:00:00.000Z',
        });
      }),
    );
    library();
    fireEvent.click(await screen.findByRole('button', { name: 'Give myself access to Theirs' }));
    await waitFor(() => {
      expect(given).toEqual([
        { url: `/api/models/theirs/access/${session.user.id}`, body: { role: 'reader' } },
      ]);
    });
  });

  it('shows the grants in the Access dialog, changes a role, takes one away, and keeps the last owner', async () => {
    const calls: string[] = [];
    server.use(
      http.put('*/api/models/:modelId/access/:userId', async ({ params, request }) => {
        const { role } = (await request.json()) as { role: string };
        calls.push(`PUT ${String(params.userId)} ${role}`);
        if (params.userId === session.user.id) {
          return HttpResponse.json(
            {
              statusCode: 400,
              message: 'The model keeps its last owner; give another user owner first',
              code: 'LastOwner',
            },
            { status: 400 },
          );
        }
        return HttpResponse.json({
          user: { id: MILA_ID, iri: 'x', displayName: 'Mila Jansen' },
          role,
          grantedBy: session.user.iri,
          grantedAt: '2026-10-31T09:00:00.000Z',
        });
      }),
      http.delete('*/api/models/:modelId/access/:userId', ({ params }) => {
        calls.push(`DELETE ${String(params.userId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    library();
    fireEvent.click(await screen.findByRole('button', { name: 'Access to Archisurance' }));
    // The dates of the grants are formatted for English (ADR-0013), not for the browser's own
    // language (#328).
    const formats = vi.spyOn(Intl, 'DateTimeFormat');
    const dialog = await screen.findByRole('dialog', { name: 'Access to Archisurance' });
    const table = await within(dialog).findByRole('table');
    expect(formats.mock.calls.length).toBeGreaterThan(0);
    expect(formats.mock.calls.filter(([locale]) => locale !== 'en')).toEqual([]);
    formats.mockRestore();
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getByRole('rowheader').textContent),
    ).toEqual(['Administrator (admin@webarchi-smoke.test)', 'Mila Jansen (mila@example.org)']);
    expect(
      within(dialog).getByRole<HTMLSelectElement>('combobox', { name: 'Role of Mila Jansen' })
        .value,
    ).toBe('reader');

    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Role of Mila Jansen' }), {
      target: { value: 'editor' },
    });
    await waitFor(() => {
      expect(calls).toContain(`PUT ${MILA_ID} editor`);
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove the access of Mila Jansen' }),
    );
    await waitFor(() => {
      expect(calls).toContain(`DELETE ${MILA_ID}`);
    });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Role of Administrator' }), {
      target: { value: 'reader' },
    });
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'The model keeps its last owner; give another user owner first',
    );
  });

  it('finds a user in the directory and gives the role chosen', async () => {
    const calls: string[] = [];
    server.use(
      http.put('*/api/models/:modelId/access/:userId', async ({ params, request }) => {
        const { role } = (await request.json()) as { role: string };
        calls.push(`PUT ${String(params.userId)} ${role}`);
        return HttpResponse.json({
          user: { id: NOOR_ID, iri: 'x', displayName: 'Noor de Vries' },
          role,
          grantedBy: session.user.iri,
          grantedAt: '2026-10-31T09:00:00.000Z',
        });
      }),
    );
    library();
    fireEvent.click(await screen.findByRole('button', { name: 'Access to Archisurance' }));
    const dialog = await screen.findByRole('dialog', { name: 'Access to Archisurance' });
    fireEvent.change(within(dialog).getByLabelText('Find a user'), { target: { value: 'noo' } });
    const matches = await within(dialog).findByRole('listbox', { name: 'Users found' });
    expect(
      within(matches)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Noor de Vries (noor@example.org)']);
    fireEvent.click(within(matches).getByRole('option', { name: 'Choose Noor de Vries' }));
    fireEvent.change(
      within(dialog).getByRole('combobox', { name: 'Give Noor de Vries the role' }),
      {
        target: { value: 'editor' },
      },
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give' }));
    await waitFor(() => {
      expect(calls).toEqual([`PUT ${NOOR_ID} editor`]);
    });
    // A user who already holds a grant is not offered again.
    fireEvent.change(within(dialog).getByLabelText('Find a user'), { target: { value: 'mila' } });
    expect((await within(dialog).findByText('No user matches.')).textContent).toBe(
      'No user matches.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Access to Archisurance' })).toBeNull();
    });
  });
});
