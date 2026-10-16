// @vitest-environment happy-dom

// The Specializations Manager (iteration 15, workset 7), as Archi's ProfilesManagerDialog edits a
// working copy of the specializations and applies it on OK as one "Change Specializations": the
// table by name with Restricted To and Instances, New with "Specialization N" of the default type, a
// name refused without a message, a type that stays while in use and takes the image away, Delete
// after its question, an image chosen from the gallery, and the operations of OK.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, ProfilesResponse } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { ManagerDialogs } from '../src/workbench/ManagerDialogs.tsx';
import { closeManager, openSpecializationsManager } from '../src/workbench/managers.ts';
import { managerOperations } from '../src/workbench/SpecializationsManager.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  act(() => {
    closeManager();
  });
  cleanup();
});

const ITEMS: ProfilesResponse['items'] = [
  {
    id: 'p-partner',
    name: 'Partner',
    conceptType: 'BusinessActor',
    specialization: true,
    usage: 0,
    version: 'v-partner',
  },
  {
    id: 'p-customer',
    name: 'Customer',
    conceptType: 'BusinessActor',
    imagePath: 'images/customer.png',
    specialization: true,
    usage: 2,
    version: 'v-customer',
  },
  {
    id: 'p-server',
    name: 'Server',
    conceptType: 'Node',
    imagePath: 'images/customer.png',
    specialization: true,
    usage: 0,
    version: 'v-server',
  },
];

function routes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.get('*/api/models/:modelId/profiles', () => HttpResponse.json({ items: ITEMS })),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/images', () =>
      HttpResponse.json({ items: [{ path: 'images/customer.png', bytes: 10, used: true }] }),
    ),
    http.get('*/api/models/:modelId/image', () => new HttpResponse(null, { status: 404 })),
  );
  return sent;
}

async function open(conceptType?: string) {
  renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      <ManagerDialogs />
    </WorkbenchProvider>,
  );
  act(() => {
    openSpecializationsManager(conceptType);
  });
  const dialog = await screen.findByRole('dialog', { name: 'Specializations Manager' });
  await within(dialog).findByRole('table');
  return dialog;
}

const names = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('textbox')
    .map((input) => (input as HTMLInputElement).value);

const row = (dialog: HTMLElement, name: string) =>
  within(dialog)
    .getByRole('textbox', { name: `Name of ${name}` })
    .closest('tr') as HTMLElement;

function rename(dialog: HTMLElement, from: string, to: string) {
  const input = within(dialog).getByRole('textbox', { name: `Name of ${from}` });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: to } });
  fireEvent.blur(input);
}

describe('the Specializations Manager', () => {
  it('lists the specializations by name, with their types and instances', async () => {
    routes();
    const dialog = await open();
    expect(
      within(dialog).getByText("Create and Edit Specializations in 'Archisurance'."),
    ).toBeTruthy();
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server']);
    const customer = row(dialog, 'Customer');
    expect(within(customer).getByRole('combobox')).toHaveProperty('disabled', true);
    expect(within(customer).getAllByRole('cell').at(-1)?.textContent).toBe('2');
    expect(within(row(dialog, 'Partner')).getByRole('combobox')).toHaveProperty('disabled', false);
    expect(within(row(dialog, 'Partner')).getAllByRole('cell').at(-1)?.textContent).toBe('');
  });

  it('makes "Specialization N" of the default type, and OK creates it', async () => {
    const sent = routes();
    const dialog = await open('BusinessRole');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New' }));
    rename(dialog, 'Specialization 1', 'Clerk');
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server', 'Clerk']);
    expect(within(row(dialog, 'Clerk')).getByRole<HTMLSelectElement>('combobox').value).toBe(
      'BusinessRole',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'createProfile',
      name: 'Clerk',
      conceptType: 'BusinessRole',
    });
    expect(screen.queryByRole('dialog', { name: 'Specializations Manager' })).toBeNull();
  });

  it('refuses a taken name without a message, and takes a change of case', async () => {
    const sent = routes();
    const dialog = await open();
    rename(dialog, 'Partner', 'customer');
    expect(names(dialog)).toEqual(['Customer', 'Partner', 'Server']);
    rename(dialog, 'Customer', 'CUSTOMER');
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProfile',
      target: { kind: 'profile', id: 'p-customer' },
      name: 'CUSTOMER',
      expected: 'v-customer',
    });
  });

  it('deletes after its question, and a type without images takes the image away, as one edit', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.click(row(dialog, 'Partner'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const question = await screen.findByRole('dialog', { name: 'Delete' });
    expect(
      within(question).getByText('Are you sure you want to delete these entries?'),
    ).toBeTruthy();
    fireEvent.click(within(question).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(names(dialog)).toEqual(['Customer', 'Server']);
    });
    fireEvent.change(within(row(dialog, 'Server')).getByRole('combobox'), {
      target: { value: 'Junction' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'deleteProfile',
          target: { kind: 'profile', id: 'p-partner' },
          expected: 'v-partner',
        },
        {
          type: 'setProfile',
          target: { kind: 'profile', id: 'p-server' },
          conceptType: 'Junction',
          imagePath: null,
          expected: 'v-server',
        },
      ],
    });
  });

  it('chooses an image of the model for the selected specializations', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.click(row(dialog, 'Partner'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Image menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choose Image...' }));
    const gallery = await screen.findByRole('dialog', { name: 'My Images' });
    fireEvent.doubleClick(
      await within(gallery).findByRole('option', { name: 'images/customer.png' }),
    );
    await waitFor(() => {
      expect(within(dialog).getByRole('img', { name: 'Preview' }).querySelector('img')).not.toBe(
        null,
      );
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'setProfile',
      target: { kind: 'profile', id: 'p-partner' },
      imagePath: 'images/customer.png',
      expected: 'v-partner',
    });
  });

  it('changes nothing on Cancel', async () => {
    const sent = routes();
    const dialog = await open();
    rename(dialog, 'Partner', 'Supplier');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Specializations Manager' })).toBeNull();
    });
    expect(sent).toHaveLength(0);
  });
});

describe('the operations of OK', () => {
  it('adds new images that the result shows first, then deletes, changes, and creates', () => {
    const add = { type: 'addImage' as const, path: 'images/_new.png', data: 'AA==' };
    const unusedAdd = { type: 'addImage' as const, path: 'images/_gone.png', data: 'AQ==' };
    const operations = managerOperations(
      [
        {
          id: 'a',
          name: 'A2',
          conceptType: 'Node',
          imagePath: 'images/_new.png',
          usage: 0,
          stored: { name: 'A', conceptType: 'Node', version: 'va' },
        },
        { id: 'c', name: 'C', conceptType: 'Node', usage: 0 },
      ],
      [
        { id: 'a', version: 'va' },
        { id: 'b', version: 'vb' },
      ],
      new Map([
        [add.path, add],
        [unusedAdd.path, unusedAdd],
      ]),
    );
    expect(operations.map((operation) => operation.type)).toEqual([
      'addImage',
      'deleteProfile',
      'setProfile',
      'createProfile',
    ]);
    expect(operations[0]).toBe(add);
  });
});
