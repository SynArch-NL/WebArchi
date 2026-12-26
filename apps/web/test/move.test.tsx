// @vitest-environment happy-dom

// Moving in the model tree (iteration 10): Archi's drop rules, translated from
// TreeModelViewerDragDropHandlerTests (testIsValidTreeSelection, testHasCommonAncestorFolder,
// testCanDropObject, moveTreeObjects_DropChild*OntoSameParentIsSame), and Cut and Paste as a move
// in the tree, as PasteAction moves (archi-master/tests/com.archimatetool.editor.tests/src/com/
// archimatetool/editor/views/tree/TreeModelViewerDragDropHandlerTests.java).

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { OperationRequest, TreeNode } from '@webarchi/app-api-client';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { UndoRedo } from '../src/editing/EditingControls.tsx';
import type { TreeItem } from '../src/model/treeItems.ts';
import { canDrag, canDropOn, canGoInto, pasteable, type Placed } from '../src/model/treeMove.ts';
import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { gate } from './gate.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

const node = (id: string, kind: TreeNode['kind'], folderType?: string): TreeItem => ({
  id,
  kind,
  type: kind === 'folder' ? 'Folder' : kind === 'view' ? 'ArchimateDiagramModel' : 'BusinessActor',
  name: id,
  label: id,
  text: id,
  ...(folderType === undefined ? {} : { folderType }),
});
const at = (item: TreeItem, ...ancestors: string[]): Placed => ({ item, ancestors });

/*
 * business
 *   |-- f2
 *        |-- e1
 *   |-- f3
 *        |-- e2
 * application
 *   |-- f4
 *        |-- e3
 */
const business = at(node('business', 'folder', 'business'));
const application = at(node('application', 'folder', 'application'));
const f2 = at(node('f2', 'folder', 'user'), 'business');
const f3 = at(node('f3', 'folder', 'user'), 'business');
const f4 = at(node('f4', 'folder', 'user'), 'application');
const e1 = at(node('e1', 'element'), 'business', 'f2');
const e2 = at(node('e2', 'element'), 'business', 'f3');
const e3 = at(node('e3', 'element'), 'application', 'f4');
const model = at({ kind: 'model', id: 'm', type: 'ArchimateModel', text: 'Model' });

describe("Archi's rules of a move in the tree", () => {
  it('drags concepts, views, and user folders, never the model or a top-level folder', () => {
    expect(canDrag([])).toBe(false);
    expect(canDrag([e1, e2])).toBe(true);
    expect(canDrag([model])).toBe(false);
    expect(canDrag([f2])).toBe(true);
    expect(canDrag([business])).toBe(false);
    expect(canDrag([e1, business])).toBe(false);
  });

  it('moves within the top-level folder only (hasCommonAncestorFolder)', () => {
    expect(canGoInto(f2, f3)).toBe(true);
    expect(canGoInto(e1, f3)).toBe(true);
    expect(canGoInto(e1, business)).toBe(true);
    expect(canGoInto(f2, f4)).toBe(false);
    expect(canGoInto(e1, f4)).toBe(false);
    expect(canGoInto(e3, application)).toBe(true);
    expect(canGoInto(e1, application)).toBe(false);
  });

  it('drops on a folder only, never a folder into itself or below it (canDropObject)', () => {
    expect(canDropOn([e1], e2)).toBe(false);
    expect(canDropOn([f2], f2)).toBe(false);
    const below = at(node('f2a', 'folder', 'user'), 'business', 'f2');
    expect(canDropOn([f2], below)).toBe(false);
    expect(canDropOn([f3], below)).toBe(true);
    expect(canDropOn([e1, e2], f3)).toBe(true);
    expect(canDropOn([e1, e3], f3)).toBe(false);
  });

  it('pastes what can go into the folder and is not there already', () => {
    // The child folder dropped onto its own parent stays the same (the fixed bug of Archi 2.4.1).
    expect(pasteable([f2], business)).toEqual([]);
    expect(pasteable([e1, e2], f3)).toEqual([e1]);
    expect(pasteable([e1, e3, f2], f3)).toEqual([e1, f2]);
  });
});

useLayoutHeight(2000);
useFixtureServer();
afterEach(() => {
  cleanup();
});

const folderNamed = (text: string) => {
  const folder = Object.values(fixtures.folders).find((each) => each.folder.text === text);
  if (folder === undefined) {
    throw new Error(`No folder ${text} in the fixtures`);
  }
  return folder;
};

function movingRoutes() {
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
      return HttpResponse.json({
        items: ids.map((id) => ({ target: { kind: 'concept', id }, version: `v-${id}` })),
        missing: [],
      });
    }),
  );
  return { sent, versionReads };
}

const row = (name: string) => screen.getByRole('treeitem', { name });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function press(target: Element, key: string) {
  const code = `Key${key.toUpperCase()}`;
  fireEvent.keyDown(target, { key: 'Control', code: 'ControlLeft', ctrlKey: true });
  fireEvent.keyDown(target, { key, code, ctrlKey: true });
  fireEvent.keyUp(target, { key, code, ctrlKey: true });
  fireEvent.keyUp(target, { key: 'Control', code: 'ControlLeft' });
}

describe('Cut and Paste in the model tree', () => {
  it('moves the cut objects into the selected folder, as one edit', async () => {
    const { sent, versionReads } = movingRoutes();
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <UndoRedo />
        <ModelTree />
      </WorkbenchProvider>,
    );
    const actors = folderNamed('Actors');
    const functions = folderNamed('Functions');
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Client' }));
    fireEvent.click(row('Customer'), { ctrlKey: true });
    // Cut keeps them; nothing moves yet.
    press(row('Customer'), 'x');
    expect(sent).toHaveLength(0);

    // Paste is offered on a folder of the same top-level folder.
    fireEvent.contextMenu(row('Functions'));
    const menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getByRole('menuitem', { name: /^Paste/ })
        .getAttribute('aria-disabled'),
    ).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Paste/ }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const client = actors.items.find((item) => item.text === 'Client');
    const customer = actors.items.find((item) => item.text === 'Customer');
    expect(versionReads).toEqual([[client?.id, customer?.id]]);
    expect(sent[0]).toEqual({
      operation: {
        type: 'move',
        moves: [client, customer].map((each) => ({
          target: { kind: 'concept', id: each?.id },
          expected: `v-${each?.id ?? ''}`,
          folder: functions.folder.id,
        })),
      },
    });
    await screen.findByRole('button', { name: 'Undo Move Elements' });
    // The clipboard is empty again, and the folder is open.
    expect(row('Functions').getAttribute('aria-expanded')).toBe('true');
    fireEvent.contextMenu(row('Functions'));
    expect(
      within(screen.getByRole('menu', { name: 'Model tree menu' }))
        .getByRole('menuitem', { name: /^Paste/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('shows a moved concept in one folder only while the open folders are read again', async () => {
    const actors = folderNamed('Actors');
    const functions = folderNamed('Functions');
    const client = actors.items.find((item) => item.text === 'Client');
    let moved = false;
    movingRoutes();
    server.use(
      http.post('*/api/models/:modelId/operations', () => {
        moved = true;
        return HttpResponse.json(recorded.renameResult);
      }),
      // After the move the folder it left answers late, and the folder it went to at once.
      http.get('*/api/models/:modelId/tree/:folderId', async ({ params }) => {
        if (moved && params.folderId === actors.folder.id) {
          await delay(300);
          return HttpResponse.json({
            ...actors,
            items: actors.items.filter((item) => item !== client),
          });
        }
        if (moved && params.folderId === functions.folder.id && client !== undefined) {
          return HttpResponse.json({ ...functions, items: [...functions.items, client] });
        }
        return HttpResponse.json(fixtures.folders[String(params.folderId)]);
      }),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <UndoRedo />
        <ModelTree />
      </WorkbenchProvider>,
    );
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Functions' }));
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Client' }));
    press(row('Client'), 'x');
    fireEvent.click(row('Functions'));
    press(row('Functions'), 'v');

    // Until both answers are in, Client shows in the folder it left; then in the other one only.
    let most = 0;
    const clientRows = () => screen.queryAllByRole('treeitem', { name: 'Client' });
    const inFunctions = () => {
      const labels = screen.getAllByRole('treeitem').map((each) => each.getAttribute('aria-label'));
      return labels.indexOf('Client') > labels.indexOf('Functions');
    };
    // Looked at every 10 ms and at every change of the screen, until Client is in Functions.
    await waitFor(
      () => {
        most = Math.max(most, clientRows().length);
        expect(inFunctions()).toBe(true);
      },
      { interval: 10 },
    );
    most = Math.max(most, clientRows().length);
    expect(clientRows()).toHaveLength(1);
    expect(most).toBe(1);
  });

  it('keeps a moved row and its focus when the click on it takes the Properties panel from the folder that is being read (#582)', async () => {
    const actors = folderNamed('Actors');
    const functions = folderNamed('Functions');
    const client = actors.items.find((item) => item.text === 'Client');
    let moved = false;
    movingRoutes();
    /** The reads of Functions after the move, each held until the test opens the gate. */
    const read = gate();
    let reads = 0;
    server.use(
      http.post('*/api/models/:modelId/operations', async ({ request }) => {
        const body = (await request.json()) as OperationRequest;
        if (body.dryRun === true) {
          return HttpResponse.json(recorded.deleteDryRun);
        }
        moved = true;
        return HttpResponse.json(recorded.renameResult);
      }),
      http.get('*/api/models/:modelId/tree/:folderId', async ({ params }) => {
        if (moved && params.folderId === actors.folder.id) {
          return HttpResponse.json({
            ...actors,
            items: actors.items.filter((item) => item !== client),
          });
        }
        if (moved && params.folderId === functions.folder.id && client !== undefined) {
          reads += 1;
          await read.passed;
          return HttpResponse.json({ ...functions, items: [...functions.items, client] });
        }
        return HttpResponse.json(fixtures.folders[String(params.folderId)]);
      }),
    );
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <UndoRedo />
        <ModelTree />
        <PropertiesPanel />
      </WorkbenchProvider>,
    );
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Functions' }));
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Client' }));
    press(row('Client'), 'x');
    // The panel shows Functions, and with it the query that the tree reads after the move.
    fireEvent.click(row('Functions'));
    await screen.findByRole('heading', { name: 'Functions' });
    press(row('Functions'), 'v');
    await waitFor(() => {
      expect(reads).toBe(1);
    });

    /** The folder that the tree shows Client in: the last row above it one level higher. */
    const folderOfClient = () => {
      const rows = screen.getAllByRole('treeitem').map((each) => ({
        name: each.getAttribute('aria-label'),
        level: Number(each.getAttribute('aria-level')),
      }));
      return rows.flatMap((each, index) =>
        each.name === 'Client'
          ? [rows.slice(0, index).findLast((above) => above.level === each.level - 1)?.name]
          : [],
      );
    };
    // The click takes the panel to Client, which cancels the read of Functions. The tree reads the
    // folder again, and keeps Client where it was until that read answers.
    expect(folderOfClient()).toEqual(['Actors']);
    row('Client').focus();
    fireEvent.click(row('Client'));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    await act(() => pause(50));
    expect(folderOfClient()).toEqual(['Actors']);
    expect(document.activeElement).toBe(row('Client'));

    read.open();
    await waitFor(() => {
      expect(folderOfClient()).toEqual(['Functions']);
    });
    expect(document.activeElement).toBe(row('Client'));
    // The next key reaches it: Delete asks its question.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Delete', code: 'Delete' });
    expect(await screen.findByRole('dialog', { name: 'Delete' })).toBeTruthy();
    expect(reads).toBe(2);
  });

  it('offers no Paste outside the top-level folder, nor Cut for a top-level folder', async () => {
    movingRoutes();
    renderWithProviders(
      <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID}>
        <ModelTree />
      </WorkbenchProvider>,
    );
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    fireEvent.click(await screen.findByRole('treeitem', { name: 'Client' }));
    press(row('Client'), 'x');
    fireEvent.contextMenu(row('Application'));
    const menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getByRole('menuitem', { name: /^Paste/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(within(menu).getByRole('menuitem', { name: /^Cut/ }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });
});
