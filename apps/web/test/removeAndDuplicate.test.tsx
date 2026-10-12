// @vitest-environment happy-dom

// Deleting and duplicating in the model tree (iteration 10), as Archi's DeleteAction,
// DeleteCommandHandler, and DuplicateCommandHandler: Archi's question with what the dry run says
// the delete takes along, the item before the first deleted one selected afterwards, and the
// copies of a duplicate selected, a copied view opened behind the active tab.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult, TreeNode } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { UndoRedo } from '../src/editing/EditingControls.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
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

const actors = Object.values(fixtures.folders).find((folder) =>
  folder.items.some((item) => item.id === '1337'),
);
const viewsFolder =
  fixtures.folders[fixtures.tree.items.find((item) => item.folderType === 'diagrams')?.id ?? ''];
if (actors === undefined || viewsFolder === undefined) {
  throw new Error('The fixtures lack the Actors or Views folder');
}

/** The operations sent, the dry run answered as recorded, and the folders as they are after. */
function routes(answer: (body: OperationRequest) => OperationResult) {
  const sent: OperationRequest[] = [];
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      return HttpResponse.json(answer(body));
    }),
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

function SelectionProbe() {
  const { selection } = useWorkbench();
  return <output aria-label="selection">{selection.map((each) => each.label).join(' | ')}</output>;
}

function renderTree(openView = vi.fn<(view: OpenView) => void>()) {
  renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID} openView={openView}>
      <UndoRedo />
      <ModelTree />
      <SelectionProbe />
    </WorkbenchProvider>,
  );
  return openView;
}

const row = (name: string) => screen.getByRole('treeitem', { name });
const selection = () => screen.getByRole('status', { name: 'selection' }).textContent;

async function openActors() {
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
  await screen.findByRole('treeitem', { name: 'Client' });
}

describe('deleting in the model tree', { timeout: 20_000 }, () => {
  it("asks Archi's question with the impact of the dry run, deletes, and selects the item before", async () => {
    let deleted = false;
    const sent = routes((body) => {
      if (body.dryRun === true) {
        return recorded.deleteDryRun;
      }
      deleted = true;
      return { ...recorded.deleteDryRun, dryRun: false };
    });
    server.use(
      http.get(`*/api/models/:modelId/tree/${actors.folder.id}`, () =>
        HttpResponse.json(
          deleted
            ? { ...actors, items: actors.items.filter((item) => item.id !== '1337') }
            : actors,
        ),
      ),
    );
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.keyDown(row('Client'), { key: 'Delete', code: 'Delete' });
    const dialog = await screen.findByRole('dialog', { name: 'Delete' });
    // Client is shown in views: Archi's warning comes first.
    expect(dialog.textContent).toContain(
      'One or more of the elements you have selected is referenced in one or more Views.',
    );
    expect(dialog.textContent).toContain(
      'Are you sure you want to delete the selected element(s)?',
    );
    expect(dialog.textContent).toContain(
      'Elements and relationships (2): Client, Assignment relation',
    );
    expect(dialog.textContent).toContain('Diagram components in other views (2)');
    expect(sent).toEqual([
      {
        operation: {
          type: 'delete',
          targets: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-1337' }],
        },
        dryRun: true,
      },
    ]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual({ operation: sent[0]?.operation });
    await waitFor(() => {
      expect(screen.queryByRole('treeitem', { name: 'Client' })).toBeNull();
    });
    // The item before Client in its folder (findObjectToSelectAfterDeletion).
    await waitFor(() => {
      expect(selection()).toBe('Car');
    });
    expect(screen.getByRole('button', { name: 'Undo Delete Elements' })).toBeTruthy();
  });

  it('deletes nothing when the answer is No', async () => {
    const sent = routes(() => recorded.deleteDryRun);
    renderTree();
    await openActors();
    fireEvent.contextMenu(row('Client'));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toHaveLength(1);
    expect(row('Client')).toBeTruthy();
  });

  it('keeps the keys of its question to itself: the tree does not take Enter or Delete', async () => {
    const sent = routes(() => recorded.deleteDryRun);
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.keyDown(row('Client'), { key: 'Delete', code: 'Delete' });
    const dialog = await screen.findByRole('dialog', { name: 'Delete' });
    const yes = within(dialog).getByRole('button', { name: 'Yes' });
    // Enter is the button's own: the tree's Enter would cancel its activation.
    expect(fireEvent.keyDown(yes, { key: 'Enter', code: 'Enter' })).toBe(true);
    // Delete in the question does not start another delete.
    fireEvent.keyDown(yes, { key: 'Delete', code: 'Delete' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sent).toHaveLength(1);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('offers no Delete for a top-level folder, and Duplicate only for elements and views', async () => {
    routes(() => recorded.deleteDryRun);
    renderTree();
    fireEvent.contextMenu(await screen.findByRole('treeitem', { name: 'Business' }));
    let menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getByRole('menuitem', { name: /^Delete/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(within(menu).queryByRole('menuitem', { name: /^Duplicate/ })).toBeNull();
    fireEvent.keyDown(menu, { key: 'Escape' });
    fireEvent.contextMenu(row('Layered View'));
    menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(within(menu).getByRole('menuitem', { name: /^Duplicate/ }).textContent).toBe(
      'DuplicateCtrl+D',
    );
  });
});

describe('duplicating in the model tree', { timeout: 20_000 }, () => {
  it('duplicates a view with a new ID, selects the copy, and opens it behind the active tab', async () => {
    let copy: string | undefined;
    const sent = routes((body) => {
      const operation = body.operation;
      const id = operation.type === 'duplicate' ? (operation.targets[0]?.id ?? '') : '';
      copy = id;
      return {
        dryRun: false,
        changed: true,
        valid: true,
        violations: [],
        versions: [{ target: { kind: 'view', id }, version: 'v-copy' }],
        inverse: {
          type: 'delete',
          targets: [{ target: { kind: 'view', id }, expected: 'v-copy' }],
        },
      };
    });
    const copyNode = (id: string): TreeNode => ({
      id,
      kind: 'view',
      type: 'ArchimateDiagramModel',
      name: 'Layered View (copy)',
      label: 'Layered View (copy)',
      text: 'Layered View (copy)',
      viewpoint: 'layered',
    });
    server.use(
      http.get(`*/api/models/:modelId/tree/${viewsFolder.folder.id}`, () =>
        HttpResponse.json(
          copy === undefined
            ? viewsFolder
            : { ...viewsFolder, items: [...viewsFolder.items, copyNode(copy)] },
        ),
      ),
    );
    const openView = renderTree();
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Layered View' }));
    fireEvent.keyDown(row('Layered View'), { key: 'd', code: 'KeyD', ctrlKey: true });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation;
    expect(operation).toMatchObject({
      type: 'duplicate',
      targets: [{ target: { kind: 'view', id: '4056' } }],
    });
    expect(copy).toMatch(/^id-[0-9a-f]{32}$/);
    await waitFor(() => {
      expect(selection()).toBe('Layered View (copy)');
    });
    expect(openView).toHaveBeenCalledWith({
      id: copy,
      label: 'Layered View (copy)',
      inactive: true,
    });
    expect(screen.getByRole('button', { name: 'Undo Duplicate' })).toBeTruthy();
  });
});
