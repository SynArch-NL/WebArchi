// @vitest-environment happy-dom

// The context menu (menu/ContextMenu.tsx) and the entries of the model tree's menu (treeMenu.ts),
// as Archi's menus behave: the first enabled item in focus, the arrows past disabled items and
// separators, submenus by the arrows, Enter to choose, Escape or a press elsewhere to close.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { ContextMenu, type MenuEntry } from '../src/menu/ContextMenu.tsx';
import type { TreeItem } from '../src/model/treeItems.ts';
import { treeMenu } from '../src/workbench/tree/treeMenu.ts';

const i18n = startI18n();
const t = i18n.t.bind(i18n);

afterEach(() => {
  cleanup();
});

const ENTRIES: MenuEntry[] = [
  { kind: 'action', id: 'off', label: 'Disabled', disabled: true },
  { kind: 'action', id: 'one', label: 'One', keys: 'Ctrl+1' },
  { kind: 'separator' },
  {
    kind: 'submenu',
    id: 'more',
    label: 'More',
    entries: [
      { kind: 'action', id: 'two', label: 'Two' },
      { kind: 'action', id: 'three', label: 'Three' },
    ],
  },
  { kind: 'action', id: 'four', label: 'Four' },
];

function renderMenu() {
  const onChoose = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <>
      <button type="button">Opener</button>
      <ContextMenu
        label="A menu"
        entries={ENTRIES}
        at={{ x: 10, y: 10 }}
        onChoose={onChoose}
        onClose={onClose}
      />
    </>,
  );
  return { ...view, onChoose, onClose };
}

const item = (name: string) => screen.getByRole('menuitem', { name: new RegExp(`^${name}`) });

describe('the context menu', () => {
  it('keeps its keys to itself, also those it does not handle', () => {
    const behind = vi.fn();
    render(
      <div onKeyDown={behind}>
        <ContextMenu
          label="A menu"
          entries={ENTRIES}
          at={{ x: 10, y: 10 }}
          onChoose={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );
    // The menu is portaled, but React passes its keys on to the component that renders it.
    for (const key of ['Delete', 'F2', 'x', 'ArrowDown', 'Enter']) {
      fireEvent.keyDown(screen.getByRole('menu', { name: 'A menu' }), { key });
    }
    expect(behind).not.toHaveBeenCalled();
  });

  it('puts the first enabled item in focus, and shows the keys of an item', () => {
    renderMenu();
    expect(document.activeElement).toBe(item('One'));
    expect(item('One').textContent).toContain('Ctrl+1');
    expect(item('Disabled').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });

  it('moves past disabled items and separators, opens a submenu, and chooses with Enter', () => {
    const { onChoose, onClose } = renderMenu();
    const menu = screen.getByRole('menu', { name: 'A menu' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('More'));
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Four'));
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('One'));
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('More'));
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    const submenu = screen.getByRole('menu', { name: 'More' });
    expect(item('More').getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(item('Two'));
    fireEvent.keyDown(submenu, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menu', { name: 'More' })).toBeNull();
    expect(document.activeElement).toBe(item('More'));
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('menu', { name: 'More' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu', { name: 'More' }), { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('three');
    expect(onClose).toHaveBeenCalled();
  });

  it('chooses with a click, never a disabled item, and closes on Escape or a press elsewhere', () => {
    const { onChoose, onClose } = renderMenu();
    fireEvent.click(item('Disabled'));
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.click(item('Four'));
    expect(onChoose).toHaveBeenCalledWith('four');
    cleanup();

    const escaped = renderMenu();
    fireEvent.keyDown(screen.getByRole('menu', { name: 'A menu' }), { key: 'Escape' });
    expect(escaped.onClose).toHaveBeenCalledTimes(1);
    cleanup();

    const elsewhere = renderMenu();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Opener' }));
    expect(elsewhere.onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps a submenu open at a press on its item after the pointer opened it (#610)', () => {
    const { onChoose, onClose } = renderMenu();
    fireEvent.pointerEnter(item('More'));
    expect(screen.queryByRole('menu', { name: 'More' })).not.toBeNull();
    fireEvent.click(item('More'));
    expect(screen.queryByRole('menu', { name: 'More' })).not.toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the entries it opened with, with its open submenu and the item in focus', () => {
    // The model tree computes its entries again once it has read the model's folders, and then
    // offers Expand above the rest: an open menu shows none of that, so nothing moves under the
    // pointer, and the open submenu stays the one that was opened.
    const onChoose = vi.fn();
    const menu = (entries: readonly MenuEntry[]) => (
      <ContextMenu
        label="A menu"
        entries={entries}
        at={{ x: 10, y: 10 }}
        onChoose={onChoose}
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(menu(ENTRIES));
    fireEvent.keyDown(screen.getByRole('menu', { name: 'A menu' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menu', { name: 'A menu' }), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(item('Two'));

    rerender(menu([{ kind: 'action', id: 'added', label: 'Added' }, ...ENTRIES]));
    expect(screen.queryByRole('menuitem', { name: 'Added' })).toBeNull();
    expect(item('More').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', { name: 'More' })).toBeTruthy();
    expect(document.activeElement).toBe(item('Two'));
    fireEvent.keyDown(screen.getByRole('menu', { name: 'More' }), { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('two');
  });
});

const element = (id: string): TreeItem => ({
  id,
  kind: 'element',
  type: 'BusinessActor',
  name: id,
  label: id,
  text: id,
});
const view = (id: string): TreeItem => ({
  id,
  kind: 'view',
  type: 'ArchimateDiagramModel',
  name: id,
  label: id,
  text: id,
});
const folder = (id: string, folderType = 'user'): TreeItem => ({
  id,
  kind: 'folder',
  type: 'Folder',
  name: id,
  label: id,
  text: id,
  folderType,
  hasChildren: true,
});

const labels = (entries: readonly MenuEntry[]) =>
  entries.map((entry) => (entry.kind === 'separator' ? '-' : entry.label));
/** The menu of an owner of the model; the menu takes no standing by default (#328). */
const OWNS = { canEdit: true, isOwner: true };

describe("the model tree's menu", () => {
  it("has Archi's items in Archi's order for what is selected", () => {
    const state = (item: TreeItem, expandable = false, expanded = false) => ({
      item,
      expandable,
      expanded,
    });
    expect(labels(treeMenu([state(element('a'))], t, undefined, OWNS))).toEqual([
      'Cut',
      'Paste',
      'Delete',
      '-',
      'Duplicate',
      'Rename...',
      '-',
      'Generate View For...',
      '-',
      'Properties Manager',
      'Specializations Manager',
      '-',
      'Validate Model',
      '-',
      'Import',
      'Export',
      'Save As Template...',
      '-',
      'Find/Replace...',
      '-',
      'Properties',
    ]);
    expect(labels(treeMenu([state(element('a')), state(view('v'))], t, undefined, OWNS))).toEqual([
      'Open View',
      '-',
      'Cut',
      'Paste',
      'Delete',
      '-',
      'Duplicate',
      'Rename...',
      '-',
      'Generate View For...',
      '-',
      'Properties Manager',
      'Specializations Manager',
      '-',
      'Validate Model',
      '-',
      'Import',
      'Export',
      'Save As Template...',
      '-',
      'Find/Replace...',
      '-',
      'Properties',
    ]);
    expect(labels(treeMenu([state(folder('f'), true, true)], t, undefined, OWNS))).toEqual([
      'Cut',
      'Paste',
      'Delete',
      '-',
      'Expand',
      'Collapse',
      '-',
      'Rename...',
      '-',
      'Generate View For...',
      '-',
      'Properties Manager',
      'Specializations Manager',
      '-',
      'Validate Model',
      '-',
      'Import',
      'Export',
      'Save As Template...',
      '-',
      'Find/Replace...',
      '-',
      'Properties',
    ]);
    expect(labels(treeMenu([state(folder('f'), true, false)], t, undefined, OWNS))).toEqual([
      'Cut',
      'Paste',
      'Delete',
      '-',
      'Expand',
      '-',
      'Rename...',
      '-',
      'Generate View For...',
      '-',
      'Properties Manager',
      'Specializations Manager',
      '-',
      'Validate Model',
      '-',
      'Import',
      'Export',
      'Save As Template...',
      '-',
      'Find/Replace...',
      '-',
      'Properties',
    ]);
    expect(treeMenu([], t, undefined, OWNS)).toEqual([]);
    const [open] = treeMenu([state(view('v'))], t, undefined, OWNS);
    expect(open).toMatchObject({ id: 'openViews', keys: 'Ctrl+Shift+O' });
    // Rename... renames one object that can be renamed: not two, not a top-level folder.
    const rename = (selection: Parameters<typeof treeMenu>[0]) =>
      treeMenu(selection, t, undefined, OWNS).find(
        (entry) => entry.kind === 'action' && entry.id === 'rename',
      );
    expect(rename([state(element('a'))])).toMatchObject({ keys: 'F2', disabled: false });
    expect(rename([state(element('a')), state(element('b'))])).toMatchObject({ disabled: true });
    expect(rename([state(folder('top', 'business'))])).toMatchObject({
      disabled: true,
    });
  });
});

describe('a choice of several in a menu', () => {
  it('shows the chosen one with a dot, as a radio item', () => {
    render(
      <ContextMenu
        at={{ x: 10, y: 10 }}
        label="Router"
        entries={[
          { kind: 'action', id: 'manual', label: 'Manual', radio: true, checked: true },
          { kind: 'action', id: 'manhattan', label: 'Manhattan', radio: true, checked: false },
        ]}
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const manual = screen.getByRole('menuitemradio', { name: 'Manual' });
    expect(manual.getAttribute('aria-checked')).toBe('true');
    expect(manual.textContent).toContain('•');
    expect(
      screen.getByRole('menuitemradio', { name: 'Manhattan' }).getAttribute('aria-checked'),
    ).toBe('false');
  });
});
