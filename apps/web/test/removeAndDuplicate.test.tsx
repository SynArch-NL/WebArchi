// @vitest-environment happy-dom

// Deleting and duplicating in the model tree (iteration 10), as Archi's DeleteAction,
// DeleteCommandHandler, and DuplicateCommandHandler: Archi's question with what the dry run says
// the delete takes along, the item before the first deleted one selected afterwards, and the
// copies of a duplicate selected, a copied view opened behind the active tab. An object that a
// selection names twice is sent once (#359).

import { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, OperationResult, TreeNode } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { useEditingActions } from '../src/editing/EditingContext.tsx';
import { prepareDelete } from '../src/editing/deletes.ts';
import { applyOperation } from '../src/editing/operations.ts';
import { useDuplicate } from '../src/model/removeAndDuplicate.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

useLayoutHeight(2000);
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
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID} openView={openView}>
      <UndoRedo />
      <ModelTree />
      <SelectionProbe />
    </WorkbenchProvider>,
  );
  return openView;
}

/** An own edit of Client beside the tree: a rename that expects the version that a read gives. */
function RenameClient() {
  const { run } = useEditingActions();
  return (
    <button
      type="button"
      onClick={() => {
        void run('Rename', {
          type: 'rename',
          target: { kind: 'concept', id: '1337' },
          name: 'Client Desk',
          expected: 'v-1337',
        });
      }}
    >
      Rename Client
    </button>
  );
}

const row = (name: string) => screen.getByRole('treeitem', { name });
const selection = () => screen.getByRole('status', { name: 'selection' }).textContent;

async function openActors() {
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
  await screen.findByRole('treeitem', { name: 'Client' });
}

describe('deleting in the model tree', () => {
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

  it('asks its dry run after an own rename of the concept, with the version after it (#449)', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        sent.push(body);
        if (body.operation.type === 'rename') {
          // The rename is answered after the delete was asked for.
          await held;
          return HttpResponse.json({
            ...recorded.renameResult,
            versions: [{ target: { kind: 'concept', id: '1337' }, version: 'v-renamed' }],
          });
        }
        return HttpResponse.json(recorded.deleteDryRun);
      }),
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <RenameClient />
        <ModelTree />
      </WorkbenchProvider>,
    );
    await openActors();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Client' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The tree's Delete before the rename is answered: its dry run waits for the answer.
    fireEvent.click(row('Client'));
    fireEvent.keyDown(row('Client'), { key: 'Delete', code: 'Delete' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent).toHaveLength(1);
    answer();
    await screen.findByRole('dialog', { name: 'Delete' });
    expect(sent[1]).toEqual({
      operation: {
        type: 'delete',
        targets: [{ target: { kind: 'concept', id: '1337' }, expected: 'v-renamed' }],
      },
      dryRun: true,
    });
  });

  it('reads the model and the tree again when its dry run meets a conflict, as its notice says (#455)', async () => {
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(recorded.conflictError, { status: 409 });
      }),
      http.get('*/api/models/:modelId/versions', ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('ids');
        return HttpResponse.json({
          items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
          missing: [],
        });
      }),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <Notices />
        <ModelTree />
      </WorkbenchProvider>,
    );
    await openActors();
    // The reads of the model's details and of the open folder from now on.
    const reads = { model: 0, folder: 0 };
    const started = ({ request }: { request: Request }) => {
      const path = new URL(request.url).pathname;
      if (request.method !== 'GET') {
        return;
      }
      if (path.endsWith(`/api/models/${fixtures.MODEL_ID}`)) {
        reads.model += 1;
      } else if (path.endsWith(`/tree/${actors.folder.id}`)) {
        reads.folder += 1;
      }
    };
    server.events.on('request:start', started);
    onTestFinished(() => {
      server.events.removeListener('request:start', started);
    });
    fireEvent.click(row('Client'));
    fireEvent.keyDown(row('Client'), { key: 'Delete', code: 'Delete' });
    const notice = await screen.findByRole('alert');
    expect(notice.textContent).toContain(
      'Delete was not done: what it changes was changed since it was read, perhaps by someone ' +
        'else. The model has been read again.',
    );
    expect(sent.map((each) => each.dryRun)).toEqual([true]);
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
    await waitFor(() => {
      expect(reads.model).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(reads.folder).toBeGreaterThan(0);
    });
  });

  it('says only that it was not done when the read of its versions fails, before any dry run (#455)', async () => {
    const sent: OperationRequest[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        sent.push((await request.json()) as OperationRequest);
        return HttpResponse.json(recorded.deleteDryRun);
      }),
      http.get('*/api/models/:modelId/versions', () =>
        HttpResponse.json({ message: 'The versions are not available' }, { status: 500 }),
      ),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <Notices />
        <ModelTree />
      </WorkbenchProvider>,
    );
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.keyDown(row('Client'), { key: 'Delete', code: 'Delete' });
    const notice = await screen.findByRole('alert');
    // Nothing was sent and nothing is read again, so the notice says neither.
    expect(notice.textContent).toContain('Delete was not done: The versions are not available');
    expect(notice.textContent).not.toContain('not known');
    expect(notice.textContent).not.toContain('read again');
    expect(sent).toEqual([]);
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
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

describe('duplicating in the model tree', () => {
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

describe('an object that a selection names twice', () => {
  const client = actors.items.find((item) => item.id === '1337');

  it('is deleted once: two figures of one concept in a view name it twice (#359)', async () => {
    const sent = routes(() => recorded.deleteDryRun);
    const read: string[][] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/versions')) {
        read.push(url.searchParams.getAll('ids'));
      }
    });

    // The classic workbench's selection of two figures of Client and one of its relationship.
    // The dry run as it is sent, without own edits to move it on over.
    const dryRun = (operation: Parameters<typeof applyOperation>[1]) =>
      applyOperation(fixtures.MODEL_ID, operation, { dryRun: true });
    const prepared = await prepareDelete(fixtures.MODEL_ID, new QueryClient(), dryRun, [
      { id: '1337', kind: 'element' },
      { id: '1337', kind: 'element' },
      { id: '1338', kind: 'relationship' },
    ]);
    server.events.removeAllListeners();

    const once = {
      type: 'delete',
      targets: [
        { target: { kind: 'concept', id: '1337' }, expected: 'v-1337' },
        { target: { kind: 'concept', id: '1338' }, expected: 'v-1338' },
      ],
    };
    expect(prepared.operation).toEqual(once);
    expect(sent).toEqual([{ operation: once, dryRun: true }]);
    expect(read).toEqual([['1337', '1338']]);
  });

  it('is duplicated once (#359)', async () => {
    if (client === undefined) {
      throw new Error('The fixtures lack Client');
    }
    const sent = routes((body) => ({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [],
      inverse: {
        type: 'delete',
        targets:
          body.operation.type === 'duplicate'
            ? body.operation.targets.map(({ id }) => ({
                target: { kind: 'concept' as const, id: id ?? '' },
                expected: 'v-copy',
              }))
            : [],
      },
    }));
    function Duplicate() {
      const duplicate = useDuplicate({
        select: () => undefined,
        openView: () => undefined,
        closeViews: () => undefined,
      });
      return (
        <button
          type="button"
          onClick={() => {
            duplicate([client as TreeNode, client as TreeNode]);
          }}
        >
          Duplicate twice
        </button>
      );
    }
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID} openView={vi.fn()}>
        <Duplicate />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate twice' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'duplicate',
      targets: [{ target: { kind: 'concept', id: '1337' } }],
    });
    expect(sent[0]?.operation.type === 'duplicate' && sent[0].operation.targets).toHaveLength(1);
  });
});
