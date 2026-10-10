// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { FolderResponse, TreeNode } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { useWorkbench, WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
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

function SelectionProbe() {
  const { selected } = useWorkbench();
  return (
    <output aria-label="selection">
      {selected === undefined ? '' : `${selected.kind} ${selected.type} ${selected.label}`}
    </output>
  );
}

/** Selects something that is not in the tree, as a view does. */
function SelectElsewhere() {
  const { select } = useWorkbench();
  return (
    <button
      type="button"
      onClick={() => {
        select({ id: 'elsewhere', kind: 'view', type: 'ArchimateDiagramModel', label: 'Other' });
      }}
    >
      Select elsewhere
    </button>
  );
}

function renderTree() {
  return renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID}>
      <ModelTree />
      <SelectionProbe />
      <SelectElsewhere />
    </WorkbenchProvider>,
  );
}

const rows = () => screen.queryAllByRole('treeitem');
const outline = () => rows().map((row) => `${row.getAttribute('aria-level') ?? ''} ${row.title}`);
const row = (text: string) => screen.getByRole('treeitem', { name: text });
const selection = () => screen.getByRole('status', { name: 'selection' }).textContent;

const topFolder = (folderType: string): TreeNode => {
  const folder = fixtures.tree.items.find((item) => item.folderType === folderType);
  if (folder === undefined) {
    throw new Error(`No ${folderType} folder in the fixtures`);
  }
  return folder;
};
const folderNamed = (text: string): FolderResponse => {
  const folder = Object.values(fixtures.folders).find((each) => each.folder.text === text);
  if (folder === undefined) {
    throw new Error(`No folder ${text} in the fixtures`);
  }
  return folder;
};
/** Two actors whose names no other row has (the first actor is called Archisurance, as the model). */
const actorsFolder = () => {
  const actors = folderNamed('Actors');
  const [one, two] = actors.items.filter((item) => item.text !== 'Archisurance');
  if (one === undefined || two === undefined) {
    throw new Error('The Actors folder of the fixtures has too few actors');
  }
  return { actors, one, two };
};
const press = (key: string) => {
  const target = document.activeElement ?? document.body;
  fireEvent.keyDown(target, { key, code: key });
  fireEvent.keyUp(target, { key, code: key });
};

describe('the model tree', () => {
  it('shows the model with its folders, opens the Views folder, and selects the model', async () => {
    renderTree();
    // The first test reads the model, the tree, and the Views folder; under the load of the whole
    // suite that can take longer than the default second.
    await screen.findByRole('treeitem', { name: 'Actor Cooperation view' }, { timeout: 5000 });
    const views = fixtures.folders[topFolder('diagrams').id];
    expect(outline()).toEqual([
      '1 Archisurance',
      ...fixtures.tree.items.flatMap((folder) => [
        `2 ${folder.text}`,
        ...(folder.folderType === 'diagrams'
          ? (views?.items ?? []).map((item) => `3 ${item.text}`)
          : []),
      ]),
    ]);
    expect(row('Views').getAttribute('aria-expanded')).toBe('true');
    expect(row('Business').getAttribute('aria-expanded')).toBe('false');
    expect(rows()[0]?.getAttribute('aria-selected')).toBe('true');
    await waitFor(() => {
      expect(selection()).toBe('model ArchimateModel Archisurance');
    });
  });

  it('reads a folder when it opens, and shows the icon of each class', async () => {
    renderTree();
    const business = await screen.findByRole('treeitem', { name: 'Business' });
    const twisty = business.firstElementChild;
    if (twisty === null) {
      throw new Error('The folder has no twisty');
    }
    fireEvent.click(twisty);
    const { one } = actorsFolder();
    const opened = await screen.findByRole('treeitem', { name: 'Actors' });
    expect(row('Business').getAttribute('aria-expanded')).toBe('true');

    fireEvent.doubleClick(opened);
    const actor = await screen.findByRole('treeitem', { name: one.text });
    const icon = actor.querySelector('img');
    expect(icon?.getAttribute('src')).toBe('/icons/archimate/business-actor.png');
    expect(icon?.getAttribute('srcset')).toBe(
      '/icons/archimate/business-actor.png 1x, /icons/archimate/business-actor@2x.png 2x',
    );
    expect(row('Business').querySelector('img')?.getAttribute('src')).toBe(
      '/icons/folder-default.png',
    );
    expect(rows()[0]?.querySelector('img')?.getAttribute('src')).toBe('/icons/models.png');
  });

  it('selects with a click without opening, and follows the keyboard', async () => {
    renderTree();
    const business = await screen.findByRole('treeitem', { name: 'Business' });
    fireEvent.click(business);
    expect(business.getAttribute('aria-selected')).toBe('true');
    expect(business.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => {
      expect(selection()).toBe('folder Folder Business');
    });

    business.focus();
    press('ArrowRight');
    await screen.findByRole('treeitem', { name: 'Actors' });
    press('ArrowDown');
    await waitFor(() => {
      expect(selection()).toBe('folder Folder Actors');
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(row('Actors'));
    });
    press('ArrowLeft');
    await waitFor(() => {
      expect(selection()).toBe('folder Folder Business');
    });
    press('Enter');
    await waitFor(() => {
      expect(row('Business').getAttribute('aria-expanded')).toBe('false');
    });
    expect(screen.queryByRole('treeitem', { name: 'Actors' })).toBeNull();
  });

  it('selects the item that has the focus again when it is clicked after a selection elsewhere', async () => {
    renderTree();
    const business = await screen.findByRole('treeitem', { name: 'Business' });
    fireEvent.click(business);
    await waitFor(() => {
      expect(selection()).toBe('folder Folder Business');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select elsewhere' }));
    expect(selection()).toBe('view ArchimateDiagramModel Other');
    expect(business.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(business);
    await waitFor(() => {
      expect(selection()).toBe('folder Folder Business');
    });
  });

  it('shows a concept that no view shows in italics', async () => {
    const { actors, one, two } = actorsFolder();
    server.use(
      http.get(`*/api/models/${fixtures.MODEL_ID}/tree/${actors.folder.id}`, () =>
        HttpResponse.json({
          ...actors,
          items: actors.items.map((item) =>
            item.id === one.id ? { ...item, usedInViews: false } : item,
          ),
        }),
      ),
    );
    renderTree();
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
    const unused = await screen.findByRole('treeitem', { name: one.text });
    expect(within(unused).getByText(one.text).className).toMatch(/unused/);
    expect(within(row(two.text)).getByText(two.text).className).not.toMatch(/unused/);
  });

  it('says so when a folder cannot be read, and reads it again when it opens again', async () => {
    const business = topFolder('business');
    server.use(
      http.get(
        `*/api/models/${fixtures.MODEL_ID}/tree/${business.id}`,
        () =>
          HttpResponse.json(
            { statusCode: 503, message: 'HealthyData is unavailable', code: 'StorageUnavailable' },
            { status: 503 },
          ),
        { once: true },
      ),
    );
    renderTree();
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    expect(
      await within(row('Business')).findByText('could not be read: HealthyData is unavailable'),
    ).toBeTruthy();

    fireEvent.doubleClick(row('Business'));
    fireEvent.doubleClick(row('Business'));
    await screen.findByRole('treeitem', { name: 'Actors' });
    expect(within(row('Business')).queryByText(/could not be read/)).toBeNull();
  });
});
