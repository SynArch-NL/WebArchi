// @vitest-environment happy-dom

// Selecting several items in the model tree, its context menu, and the properties of several
// objects (iteration 10, workset 4), as Archi's tree (SWT.MULTI), TreeModelView.fillContextMenu,
// and its property sheet behave.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PropertiesPanel } from '../src/workbench/properties/PropertiesPanel.tsx';
import type { TreeItem } from '../src/workbench/tree/items.ts';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { MAX_VIEWS_AT_ONCE, useOpenItems } from '../src/workbench/tree/TreeRows.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
  type Selected,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { renderWithProviders, useFixtureServer } from './render.tsx';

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
  const { selection } = useWorkbench();
  return <output aria-label="selection">{selection.map((each) => each.label).join(' | ')}</output>;
}

function renderTree() {
  const openView = vi.fn<(view: OpenView) => void>();
  const showPanel = vi.fn();
  renderWithProviders(
    <WorkbenchProvider modelId={fixtures.MODEL_ID} openView={openView} showPanel={showPanel}>
      <ModelTree />
      <SelectionProbe />
    </WorkbenchProvider>,
  );
  return { openView, showPanel };
}

const row = (name: string) => screen.getByRole('treeitem', { name });
const selection = () => screen.getByRole('status', { name: 'selection' }).textContent;
const selectedRows = () =>
  screen
    .queryAllByRole('treeitem')
    .filter((each) => each.getAttribute('aria-selected') === 'true')
    .map((each) => each.getAttribute('aria-label'));

/** Presses a key on the element in focus, with the modifiers held down as headless-tree sees them. */
function press(key: string, modifiers: { shift?: boolean; ctrl?: boolean; alt?: boolean } = {}) {
  const target = document.activeElement ?? document.body;
  const held = [
    ...(modifiers.ctrl === true ? ['ControlLeft'] : []),
    ...(modifiers.shift === true ? ['ShiftLeft'] : []),
  ];
  const flags = {
    shiftKey: modifiers.shift === true,
    ctrlKey: modifiers.ctrl === true,
    altKey: modifiers.alt === true,
  };
  for (const code of held) {
    fireEvent.keyDown(target, { key: code.replace('Left', ''), code, ...flags });
  }
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  fireEvent.keyDown(target, { key, code, ...flags });
  fireEvent.keyUp(target, { key, code, ...flags });
  for (const each of held.reverse()) {
    fireEvent.keyUp(target, { key: each.replace('Left', ''), code: each });
  }
}

async function openActors() {
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
  fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Actors' }));
  await screen.findByRole('treeitem', { name: 'Client' });
}

describe('selecting several items in the model tree', { timeout: 20_000 }, () => {
  it('adds with Ctrl, selects a range with Shift, and starts again with a plain click', async () => {
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.click(row('Customer'), { ctrlKey: true });
    expect(selectedRows()).toEqual(['Client', 'Customer']);
    await waitFor(() => {
      expect(selection()).toBe('Client | Customer');
    });
    // Ctrl takes one out again.
    fireEvent.click(row('Client'), { ctrlKey: true });
    expect(selectedRows()).toEqual(['Customer']);

    fireEvent.click(row('Board'));
    fireEvent.click(row('Client'), { shiftKey: true });
    expect(selectedRows()).toEqual(['Board', 'Car', 'Client']);
    await waitFor(() => {
      expect(selection()).toBe('Board | Car | Client');
    });
    fireEvent.click(row('Car'));
    expect(selectedRows()).toEqual(['Car']);
  });

  it('selects the item the arrows move to, extends with Shift, and selects all with Ctrl+A', async () => {
    renderTree();
    await openActors();
    fireEvent.click(row('Board'));
    row('Board').focus();
    press('ArrowDown');
    await waitFor(() => {
      expect(selectedRows()).toEqual(['Car']);
    });
    press('ArrowDown', { shift: true });
    press('ArrowDown', { shift: true });
    expect(selectedRows()).toEqual(['Car', 'Client', 'collaboration']);
    press('ArrowUp');
    await waitFor(() => {
      expect(selectedRows()).toEqual(['Client']);
    });
    press('a', { ctrl: true });
    expect(selectedRows().length).toBe(screen.queryAllByRole('treeitem').length);
  });
});

describe('the context menu of the model tree', { timeout: 20_000 }, () => {
  it('selects an item outside the selection on a right click, and keeps the selection inside it', async () => {
    renderTree();
    await openActors();
    fireEvent.click(row('Client'));
    fireEvent.click(row('Customer'), { ctrlKey: true });
    fireEvent.contextMenu(row('Customer'));
    expect(selectedRows()).toEqual(['Client', 'Customer']);
    const menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((each) => each.textContent),
    ).toEqual([
      'New▸',
      'CutCtrl+X',
      'PasteCtrl+V',
      'DeleteDelete',
      'DuplicateCtrl+D',
      'Rename...F2',
      'Generate View For...Ctrl+G',
      'Properties Manager',
      'Specializations Manager',
      'Validate Model',
      'Import▸',
      'Export▸',
      'Save As Template...',
      'Find/Replace...Ctrl+F',
      'PropertiesAlt+Enter',
    ]);
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.contextMenu(row('Board'));
    expect(selectedRows()).toEqual(['Board']);
    expect(screen.getByRole('menu', { name: 'Model tree menu' })).toBeTruthy();
  });

  it('opens every selected view from the menu and with Enter, and shows the properties', async () => {
    const { openView, showPanel } = renderTree();
    const first = await screen.findByRole('treeitem', { name: 'Actor Cooperation view' });
    fireEvent.click(first);
    fireEvent.click(row('Application Behaviour View'), { shiftKey: true });
    fireEvent.contextMenu(row('Application Behaviour View'));
    const menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((each) => each.textContent),
    ).toEqual([
      'New▸',
      'Open ViewCtrl+Shift+O',
      'CutCtrl+X',
      'PasteCtrl+V',
      'DeleteDelete',
      'DuplicateCtrl+D',
      'Rename...F2',
      'Generate View For...Ctrl+G',
      'Properties Manager',
      'Specializations Manager',
      'Validate Model',
      'Import▸',
      'Export▸',
      'Save As Template...',
      'Find/Replace...Ctrl+F',
      'PropertiesAlt+Enter',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Open View/ }));
    expect(openView.mock.calls.map(([view]) => view.label)).toEqual([
      'Actor Cooperation view',
      'Application Behaviour View',
    ]);
    expect(screen.queryByRole('menu')).toBeNull();

    openView.mockClear();
    row('Application Behaviour View').focus();
    press('Enter');
    expect(openView).toHaveBeenCalledTimes(2);
    press('o', { ctrl: true, shift: true });
    expect(openView).toHaveBeenCalledTimes(4);
    press('Enter', { alt: true });
    expect(showPanel).toHaveBeenCalledWith('properties');
  });

  it('opens with Shift+F10, expands a folder with all below it, and collapses it', async () => {
    const { showPanel } = renderTree();
    const business = await screen.findByRole('treeitem', { name: 'Business' });
    fireEvent.click(business);
    business.focus();
    press('F10', { shift: true });
    let menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((each) => each.textContent),
    ).toEqual([
      'New▸',
      'CutCtrl+X',
      'PasteCtrl+V',
      'DeleteDelete',
      'Expand',
      'Rename...F2',
      'Generate View For...Ctrl+G',
      'Properties Manager',
      'Specializations Manager',
      'Validate Model',
      'Import▸',
      'Export▸',
      'Save As Template...',
      'Find/Replace...Ctrl+F',
      'PropertiesAlt+Enter',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Expand' }));
    await screen.findByRole('treeitem', { name: 'Client' });
    await waitFor(() => {
      expect(row('Processes').getAttribute('aria-expanded')).toBe('true');
    });
    fireEvent.contextMenu(row('Business'));
    menu = screen.getByRole('menu', { name: 'Model tree menu' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Collapse' }));
    expect(row('Business').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('treeitem', { name: 'Client' })).toBeNull();

    fireEvent.contextMenu(row('Business'));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Properties Alt/ }));
    expect(showPanel).toHaveBeenCalledWith('properties');
  });
});

describe('opening many views at once', () => {
  function Opener({ views }: { views: readonly TreeItem[] }) {
    const { open, question } = useOpenItems();
    return (
      <>
        <button
          type="button"
          onClick={() => {
            open(views);
          }}
        >
          Open them
        </button>
        {question}
      </>
    );
  }

  const views = Array.from({ length: MAX_VIEWS_AT_ONCE }, (_, index): TreeItem => ({
    id: `v${String(index)}`,
    kind: 'view',
    type: 'ArchimateDiagramModel',
    name: `View ${String(index)}`,
    label: `View ${String(index)}`,
    text: `View ${String(index)}`,
  }));

  it('asks first, as Archi does from 100 views on, and opens them only on Yes', () => {
    const openView = vi.fn();
    renderWithProviders(
      <WorkbenchProvider modelId={fixtures.MODEL_ID} openView={openView}>
        <Opener views={views} />
      </WorkbenchProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open them' }));
    const dialog = screen.getByRole('dialog', { name: 'Confirm Open' });
    expect(dialog.textContent).toContain('You are about to open 100 Views.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'No' }));
    expect(openView).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open them' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(openView).toHaveBeenCalledTimes(MAX_VIEWS_AT_ONCE);
  });
});

describe('the properties of several objects', () => {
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
  const layered: Selected = {
    id: '4056',
    kind: 'view',
    type: 'ArchimateDiagramModel',
    label: 'Layered View',
  };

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

  const tabs = () => screen.getAllByRole('tab').map((each) => each.textContent);

  it('shows "(Multiple Selection)" with the first one\'s values, and no icon for two classes', async () => {
    renderPanel([asSelected(client), asSelected(customer)]);
    expect(
      await screen.findByRole('heading', { level: 2, name: '(Multiple Selection)' }),
    ).toBeTruthy();
    expect(tabs()).toEqual(['Main', 'Properties', 'Analysis']);
    expect(screen.getByRole('textbox', { name: 'Name:' })).toHaveProperty('value', 'Client');
    // A business actor and a business role have different icons.
    expect(document.querySelector('[data-class-icon]')).toBeNull();
  });

  it('shows only the user properties for a mix of kinds', async () => {
    renderPanel([asSelected(client), layered]);
    expect(
      await screen.findByRole('heading', { level: 2, name: '(Multiple Selection)' }),
    ).toBeTruthy();
    expect(tabs()).toEqual(['Properties']);
  });
});
