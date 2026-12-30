// @vitest-environment happy-dom

// Renaming (iteration 10): inline in the model tree, as Archi's tree renames (F2 or Rename...,
// Enter or leaving the field applies, Escape cancels, one line, the stored name to start from,
// the version read when the rename starts), and the Name field of the Main tab, which renames
// every selected object.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Operation, OperationRequest } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { useEditingActions } from '../src/editing/EditingContext.tsx';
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
import { gate } from './gate.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

useLayoutHeight(2000);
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
          .map((id) => ({
            target: { kind: 'concept', id },
            version: `v-${id}`,
            name: fixtures.concepts[id]?.name ?? '',
          })),
        missing: ids.filter((id) => missing.has(id)),
      });
    }),
  );
  return { sent, versionReads };
}

/** The first edit waits for its answer until the gate opens, and each gives its objects a version of its own. */
function heldEdits() {
  const { versionReads } = editingRoutes();
  const sent: Operation[] = [];
  const held = gate();
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const { operation } = (await request.json()) as OperationRequest;
      sent.push(operation);
      const edit = String(sent.length);
      await held.passed;
      const versions = expectedBy(operation).map(({ target }) => ({
        target,
        version: `v-${target.id}-${edit}`,
      }));
      return HttpResponse.json({ ...recorded.renameResult, versions });
    }),
  );
  return { sent, held, versionReads };
}
type Rename = Extract<Operation, { type: 'rename' }>;
/** The renames of an edit of concepts. */
const expectedBy = (operation: Operation | undefined) =>
  (operation?.type === 'compound' ? operation.operations : [operation]).map(
    (each) => each as Rename & { target: { id: string } },
  );

/** An edit that reads first and tells the name that it gives only as it is sent, as a replace does. */
function Replace({ read }: { read: Promise<void> }) {
  const { run } = useEditingActions();
  const target = { kind: 'concept', id: '1337' } as const;
  return (
    <button
      onClick={() => {
        const made = { type: 'rename', target, name: 'Buyer', expected: 'v-Client' } as const;
        void run('Rename', () => read.then(() => made));
      }}
    >
      Replace
    </button>
  );
}

function renderTree(read = Promise.resolve()) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
      <Replace read={read} />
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

describe('renaming in the model tree', () => {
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

  it('expects the version that an own rename leaves which is under way as the next one starts (#567)', async () => {
    const { sent, held, versionReads } = heldEdits();
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    for (const [at, name] of ['Buyer', 'Patron'].entries()) {
      press(row('Client'), 'F2');
      fireEvent.change(field(), { target: { value: name } });
      await waitFor(() => {
        expect(versionReads).toHaveLength(at + 1);
      });
      fireEvent.keyDown(field(), { key: 'Enter' });
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
    }
    held.open();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent.map((each) => expectedBy(each)[0]?.expected)).toEqual(['v-1337', 'v-1337-1']);
  });

  /** The object is stored under a name, which its row does not show yet, as the tree is still to be read. */
  function storedAs(name: string, answer = Promise.resolve(), tree = gate()) {
    const items = [{ target: { kind: 'concept', id: '1337' }, version: `v-${name}`, name }];
    server.use(
      http.get('*/api/models/:modelId/versions', async () => {
        await answer;
        return HttpResponse.json({ items, missing: [] });
      }),
      http.get('*/api/models/:modelId/tree/:folderId', () => tree.passed),
    );
    return tree;
  }
  const rename = (name: string) => {
    press(row('Client'), 'F2');
    fireEvent.change(field(), { target: { value: name } });
    fireEvent.keyDown(field(), { key: 'Enter' });
  };
  const namesSent = (sent: readonly Operation[]) => sent.map((each) => expectedBy(each)[0]?.name);

  it('is a conflict when the name read is neither the one of the row nor an own one (#567)', async () => {
    // The first rename is held, and someone else renames the object before the second one starts.
    const { sent, held } = heldEdits();
    renderTree();
    await openActors();
    storedAs('Client');
    fireEvent.click(row('Client'));
    rename('Buyer');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    storedAs('Other').open();
    rename('Patron');
    held.open();
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain('was changed since it was read');
    expect(namesSent(sent)).toEqual(['Buyer']);
  });

  it.each(['is under way', 'is stored'])(
    'takes the name of an own rename that %s for its own, while the row does not show it (#567)',
    async (which) => {
      const { sent, held } = heldEdits();
      renderTree();
      await openActors();
      storedAs('Client');
      fireEvent.click(row('Client'));
      rename('Buyer');
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
      if (which === 'is stored') {
        held.open();
        await screen.findByRole('button', { name: 'Undo Rename' });
      }
      const tree = storedAs('Buyer');
      rename('Patron');
      held.open();
      await waitFor(() => {
        expect(namesSent(sent)).toEqual(['Buyer', 'Patron']);
      });
      tree.open();
    },
  );

  it('takes the name that a replace gives for its own, which it tells only as it is sent (#567)', async () => {
    const { sent, held } = heldEdits();
    const [read, answer] = [gate(), gate()];
    renderTree(read.passed);
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    const tree = storedAs('Buyer', answer.passed);
    rename('Patron');
    read.open();
    held.open();
    await screen.findByRole('button', { name: 'Undo Rename' });
    answer.open();
    await waitFor(() => {
      expect(namesSent(sent)).toEqual(['Buyer', 'Patron']);
    });
    tree.open();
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
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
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

  it('expects the versions that an own rename of the same objects leaves which is under way (#567)', async () => {
    const { sent, held } = heldEdits();
    renderPanel([asSelected(client), asSelected(customer)]);
    const name = await screen.findByRole('textbox', { name: 'Name:' });
    for (const value of ['Party', 'Parties']) {
      fireEvent.change(name, { target: { value } });
      fireEvent.blur(name);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
    }
    held.open();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(expectedBy(sent[1]).map(({ expected }) => expected)).toEqual([
      `v-${client.id}-1`,
      `v-${customer.id}-1`,
    ]);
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
