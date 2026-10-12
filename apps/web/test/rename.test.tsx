// @vitest-environment happy-dom

// Renaming (iteration 10): inline in the model tree, as Archi's tree renames (F2 or Rename...,
// Enter or leaving the field applies, Escape cancels, one line, the stored name to start from,
// the version read when the rename starts), and the Name field of the Main tab, which renames
// every selected object.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

// happy-dom lays nothing out; the tree's virtualiser reads the height of its scroll element.
const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 2000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();
afterEach(() => {
  cleanup();
});

/** The operations sent, answered with the recorded rename; the versions as `v-<id>`. */
function editingRoutes(options: { missing?: readonly string[] } = {}) {
  const sent: OperationRequest[] = [];
  const versionReads: string[][] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      sent.push((await request.json()) as OperationRequest);
      return HttpResponse.json(recorded.renameResult);
    }),
    http.get('*/api/models/:modelId/versions', ({ request }) => {
      const ids = new URL(request.url).searchParams.getAll('ids');
      versionReads.push(ids);
      const missing = new Set(options.missing ?? []);
      return HttpResponse.json({
        items: ids
          .filter((id) => !missing.has(id))
          .map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
        missing: ids.filter((id) => missing.has(id)),
      });
    }),
  );
  return { sent, versionReads };
}

function renderTree() {
  renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      <UndoRedo />
      <Notices />
      <ModelTree />
    </WorkbenchProvider>,
  );
}

const row = (name: string) => screen.getByRole('treeitem', { name });
const field = () => screen.getByRole('textbox', { name: 'New name' });

async function openActors() {
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
  await screen.findByRole('treeitem', { name: 'Client' });
}

function press(target: Element, key: string) {
  fireEvent.keyDown(target, { key, code: key });
  fireEvent.keyUp(target, { key, code: key });
}

describe('renaming in the model tree', { timeout: 20_000 }, () => {
  it('starts with F2 from the stored name, and applies the new name with Enter', async () => {
    const { sent, versionReads } = editingRoutes();
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    press(row('Client'), 'F2');
    expect(field()).toHaveProperty('value', 'Client');
    await waitFor(() => {
      expect(document.activeElement).toBe(field());
    });
    fireEvent.change(field(), { target: { value: 'Client\nof Archisurance' } });
    // A line break is left out, as Archi's single-line field leaves it out.
    expect(field()).toHaveProperty('value', 'Clientof Archisurance');
    fireEvent.change(field(), { target: { value: 'Client of Archisurance' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.queryByRole('textbox', { name: 'New name' })).toBeNull();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(versionReads).toEqual([['1337']]);
    expect(sent[0]).toEqual({
      operation: {
        type: 'rename',
        target: { kind: 'concept', id: '1337' },
        name: 'Client of Archisurance',
        expected: 'v-1337',
      },
    });
    await screen.findByRole('button', { name: 'Undo Rename' });
  });

  it('cancels with Escape, applies on leaving the field, and makes no edit of the same name', async () => {
    const { sent } = editingRoutes();
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    press(row('Client'), 'F2');
    fireEvent.change(field(), { target: { value: 'Dropped' } });
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'New name' })).toBeNull();

    press(row('Client'), 'F2');
    fireEvent.blur(field());
    expect(screen.queryByRole('textbox', { name: 'New name' })).toBeNull();

    press(row('Client'), 'F2');
    fireEvent.change(field(), { target: { value: 'Left' } });
    fireEvent.blur(field());
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({ type: 'rename', name: 'Left' });
  });

  it('renames from the menu, the model too, but not a top-level folder', async () => {
    const { sent } = editingRoutes();
    renderTree();
    const business = await screen.findByRole('treeitem', { name: 'Business' });
    fireEvent.contextMenu(business);
    expect(
      within(screen.getByRole('menu'))
        .getByRole('menuitem', { name: /^Rename/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    fireEvent.contextMenu(row('Archisurance'));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Rename/ }));
    expect(field()).toHaveProperty('value', 'Archisurance');
    fireEvent.change(field(), { target: { value: 'Archisurance 2' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toEqual({
      operation: {
        type: 'rename',
        target: { kind: 'model' },
        name: 'Archisurance 2',
        expected: fixtures.model.version,
      },
    });
  });

  it('says so when the object is gone before the rename is applied', async () => {
    const { sent } = editingRoutes({ missing: ['1337'] });
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    press(row('Client'), 'F2');
    fireEvent.change(field(), { target: { value: 'Gone' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain('Rename was not done: what it changes no longer exists.');
    expect(sent).toHaveLength(0);
  });
});

describe('the Name field of the Main tab', () => {
  const client = fixtures.concepts['1337'];
  const customer = Object.values(fixtures.concepts).find((each) => each.name === 'Customer');
  if (client === undefined || customer === undefined) {
    throw new Error('The fixtures lack Client or Customer');
  }
  const asSelected = (concept: typeof client): Selected => ({
    id: concept.id,
    kind: concept.kind,
    type: concept.type,
    label: concept.label,
  });
  const business = fixtures.tree.items.find((item) => item.folderType === 'business');

  function Choose({ selection }: { selection: readonly Selected[] }) {
    const { select } = useWorkbench();
    return (
      <button
        type="button"
        onClick={() => {
          select(selection);
        }}
      >
        Choose
      </button>
    );
  }

  function renderPanel(chosen: readonly Selected[]) {
    renderWithProviders(
      <WorkbenchProvider modelId={fixtures.MODEL_ID}>
        <Choose selection={chosen} />
        <PropertiesPanel />
      </WorkbenchProvider>,
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    });
  }

  it('renames the object with the version the panel read, on Enter', async () => {
    const { sent, versionReads } = editingRoutes();
    renderPanel([asSelected(client)]);
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    expect(name).toHaveProperty('readOnly', false);
    fireEvent.change(name, { target: { value: 'Customer of Archisurance' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(versionReads).toEqual([]);
    expect(sent[0]).toEqual({
      operation: {
        type: 'rename',
        target: { kind: 'concept', id: client.id },
        name: 'Customer of Archisurance',
        expected: client.version,
      },
    });
  });

  it('renames every selected object in one edit: the shown one at its shown version, the others as they are', async () => {
    const { sent, versionReads } = editingRoutes();
    renderPanel([asSelected(client), asSelected(customer)]);
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    fireEvent.change(name, { target: { value: 'Party' } });
    fireEvent.blur(name);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // Only the object that the panel does not show is read (Codex review of iteration 10).
    expect(versionReads).toEqual([[customer.id]]);
    expect(sent[0]).toEqual({
      operation: {
        type: 'compound',
        operations: [
          { id: client.id, expected: client.version },
          { id: customer.id, expected: `v-${customer.id}` },
        ].map(({ id, expected }) => ({
          type: 'rename',
          target: { kind: 'concept', id },
          name: 'Party',
          expected,
        })),
      },
    });
  });

  it('keeps the name of a top-level folder', async () => {
    if (business === undefined) {
      throw new Error('The fixtures have no Business folder');
    }
    renderPanel([
      {
        id: business.id,
        kind: 'folder',
        type: 'Folder',
        label: business.label,
        folderType: 'business',
      },
    ]);
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    expect(name).toHaveProperty('readOnly', true);
  });
});
