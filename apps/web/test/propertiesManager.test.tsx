// @vitest-environment happy-dom

// The Properties Manager (iteration 15, workset 8), as Archi's UserPropertiesManagerDialog lists
// the keys of the model's user properties with their usage and applies renames and deletes on OK as
// one "Change Properties": the table sorted without case, New Name in red when it differs, Delete
// without a question, Rename, OK only after a change, and the operation it sends.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, PropertyKeyUsageResponse } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { ManagerDialogs } from '../src/dialog/ManagerDialogs.tsx';
import { closeManager, openPropertiesManager } from '../src/model/managers.ts';
import { keyChange } from '../src/dialog/PropertiesManager.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  act(() => {
    closeManager();
  });
  cleanup();
});

const ITEMS: PropertyKeyUsageResponse['items'] = [
  { key: '', count: 1 },
  { key: 'Owner', count: 1 },
  { key: 'owner', count: 4 },
  { key: 'status', count: 2 },
];

function routes() {
  const sent: OperationRequest[] = [];
  server.use(
    http.get('*/api/models/:modelId/property-key-usage', () => HttpResponse.json({ items: ITEMS })),
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
  );
  return sent;
}

async function open() {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <ManagerDialogs modelId={fixtures.MODEL_ID} />
    </WorkbenchProvider>,
  );
  act(() => {
    openPropertiesManager();
  });
  const dialog = await screen.findByRole('dialog', { name: 'Properties Manager' });
  await within(dialog).findByRole('table');
  return dialog;
}

const newName = (dialog: HTMLElement, key: string) =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: `New Name of ${key}` });

describe('the Properties Manager', () => {
  it('lists the keys with their usage, sorted without case', async () => {
    routes();
    const dialog = await open();
    const rows = within(dialog).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['(blank)', '', '1'],
      ['Owner', '', '1'],
      ['owner', '', '4'],
      ['status', '', '2'],
    ]);
    expect(newName(dialog, 'owner').value).toBe('owner');
    expect(within(dialog).getByRole('button', { name: 'OK' })).toHaveProperty('disabled', true);
  });

  it('renames a key, shown as changed, and OK changes the keys as one edit', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.change(newName(dialog, 'owner'), { target: { value: 'responsible' } });
    expect(newName(dialog, 'owner').className).toMatch(/changed/);
    expect(newName(dialog, 'status').className).not.toMatch(/changed/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'changePropertyKeys',
      renames: [{ key: 'owner', newKey: 'responsible' }],
      deletes: [],
    });
    expect(screen.queryByRole('dialog', { name: 'Properties Manager' })).toBeNull();
  });

  it('deletes the selected keys without a question, and Rename edits the first one', async () => {
    const sent = routes();
    const dialog = await open();
    const deleteButton = within(dialog).getByRole('button', { name: 'Delete' });
    expect(deleteButton).toHaveProperty('disabled', true);
    fireEvent.click(newName(dialog, 'status').closest('tr') as HTMLElement);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(document.activeElement).toBe(newName(dialog, 'status'));
    fireEvent.click(newName(dialog, 'Owner').closest('tr') as HTMLElement, { ctrlKey: true });
    fireEvent.click(deleteButton);
    expect(within(dialog).queryByRole('textbox', { name: 'New Name of status' })).toBeNull();
    expect(within(dialog).queryByRole('textbox', { name: 'New Name of Owner' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toEqual({
      type: 'changePropertyKeys',
      renames: [],
      deletes: ['status', 'Owner'],
    });
  });

  it('gives a New Name back its value on Escape, and stays open', async () => {
    const sent = routes();
    const dialog = await open();
    const input = newName(dialog, 'owner');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Holder' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('owner');
    expect(screen.getByRole('dialog', { name: 'Properties Manager' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'OK' })).toHaveProperty('disabled', true);
    expect(sent).toHaveLength(0);
  });

  it('changes nothing on Cancel', async () => {
    const sent = routes();
    const dialog = await open();
    fireEvent.change(newName(dialog, 'owner'), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Properties Manager' })).toBeNull();
    });
    expect(sent).toHaveLength(0);
  });
});

describe('the change of keys', () => {
  it('asks for nothing when no row changed and nothing was deleted', () => {
    const rows = [{ key: 'a', newName: 'a', count: 1 }];
    expect(keyChange(rows, [])).toBeUndefined();
    expect(keyChange([{ key: 'a', newName: 'b', count: 1 }], ['c'])).toEqual({
      renames: [{ key: 'a', newKey: 'b' }],
      deletes: ['c'],
    });
  });
});
