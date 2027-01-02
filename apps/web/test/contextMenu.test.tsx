// @vitest-environment happy-dom

// The context menu (menu/ContextMenu.tsx) and the entries of the model tree's menu (treeMenu.ts),
// as Archi's menus behave: the first enabled item in focus, the arrows past disabled items and
// separators, submenus by the arrows, Enter to choose, Escape or a press elsewhere to close; and the
// submenus by the pointer, a press, and the keys in turn, and where they lie (#626).

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '../src/dialog/ConfirmDialog.tsx';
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

function renderMenu(entries: readonly MenuEntry[] = ENTRIES) {
  const onChoose = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <>
      <button type="button">Opener</button>
      <ContextMenu
        label="A menu"
        entries={entries}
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

  it('takes each key where it means something, and leaves the menu as it is elsewhere', () => {
    const { onChoose, onClose } = renderMenu();
    const menu = screen.getByRole('menu', { name: 'A menu' });
    const press = (key: string) => {
      fireEvent.keyDown(menu, { key });
      return document.activeElement;
    };
    // On an entry without a submenu, and in the menu itself, there is nothing to open or close.
    expect(press('ArrowRight')).toBe(item('One'));
    expect(press('ArrowLeft')).toBe(item('One'));
    expect(press('End')).toBe(item('Four'));
    expect(press('Home')).toBe(item('One'));
    expect(press('ArrowDown')).toBe(item('More'));
    expect(press('ArrowRight')).toBe(item('Two'));
    expect(press('End')).toBe(item('Three'));
    expect(press('Escape')).toBe(item('More'));
    expect(item('More').getAttribute('aria-expanded')).toBe('false');
    expect([onChoose.mock.calls, onClose.mock.calls]).toEqual([[], []]);
    press('ArrowUp');
    press('ArrowLeft');
    press(' ');
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('one');
    expect(onClose).toHaveBeenCalledOnce();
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
    fireEvent.pointerMove(item('More'));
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

describe('a menu that asks what an edit waits for (#644)', () => {
  const onChoose = vi.fn();
  const onClose = vi.fn();
  const page = (withDialog: boolean, asks: boolean, waits = false) => (
    <>
      <button type="button">Opener</button>
      {withDialog ? (
        <ConfirmDialog
          title="Another"
          question="Another question"
          waits={waits}
          onConfirm={() => undefined}
          onCancel={() => undefined}
        />
      ) : null}
      <ContextMenu
        label="A menu"
        entries={ENTRIES}
        at={{ x: 10, y: 10 }}
        onChoose={onChoose}
        onClose={onClose}
        asks={asks}
      />
    </>
  );
  /** Renders the page with the focus on the opener, as it is when the menu comes. */
  const show = (withDialog: boolean, asks = true) => {
    const view = render(<button type="button">Opener</button>);
    screen.getByRole('button').focus();
    view.rerender(page(withDialog, asks));
    return {
      dialogOpens: () => {
        view.rerender(page(true, asks));
      },
      dialogGoes: () => {
        view.rerender(page(false, asks));
      },
      dialogWaits: (waits: boolean) => {
        view.rerender(page(true, asks, waits));
      },
    };
  };
  const pressDialog = () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Yes' }));
  };
  beforeEach(async () => {
    onChoose.mockClear();
    onClose.mockClear();
    // The menu of the test before leaves the line in the next task.
    await act(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(resolve);
        }),
    );
  });

  it('steps aside for a dialog that opens, and comes back where it was', () => {
    const { dialogOpens, dialogGoes } = show(false);
    fireEvent.keyDown(item('One'), { key: 'ArrowDown' });
    fireEvent.keyDown(item('More'), { key: 'ArrowRight' });
    fireEvent.keyDown(item('Two'), { key: 'ArrowDown' });
    dialogOpens();
    expect(screen.queryByRole('menu')).toBeNull();
    // Nothing of what closes an open menu ends its question.
    pressDialog();
    fireEvent.blur(window);
    fireEvent(window, new Event('resize'));
    dialogGoes();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(item('Three'));
    fireEvent.keyDown(item('Three'), { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('three');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Opener' }));
  });

  it('waits for a dialog that is open, and closes as any menu after it', () => {
    const { dialogGoes } = show(true);
    expect(screen.queryByRole('menu')).toBeNull();
    pressDialog();
    dialogGoes();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(item('One'));
    // In the page, and not in the dialog that had the focus when the menu came.
    expect(screen.getByRole('menu').closest('dialog')).toBeNull();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Opener' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lies over a dialog that waits for its edit, until that asks something again', () => {
    const { dialogWaits, dialogGoes } = show(true);
    expect(screen.queryByRole('menu')).toBeNull();
    dialogWaits(true);
    // Outside the dialog it would be inert.
    expect(screen.getByRole('menu').closest('dialog')).toBe(screen.getByRole('dialog'));
    expect(document.activeElement).toBe(item('One'));
    fireEvent.keyDown(item('One'), { key: 'ArrowDown' });
    dialogWaits(false);
    expect(screen.queryByRole('menu')).toBeNull();
    dialogWaits(true);
    expect(document.activeElement).toBe(item('More'));
    // The edit of the dialog can also be stored before the menu is answered.
    dialogGoes();
    expect(screen.getByRole('menu').closest('dialog')).toBeNull();
    expect(document.activeElement).toBe(item('More'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(item('More'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Opener' }));
  });

  /** The page with a dialog, and one over it. */
  const withTwo = (firstWaits: boolean, second: 'asks' | 'waits' | undefined) => (
    <>
      {page(true, true, firstWaits)}
      {second === undefined ? null : (
        <ConfirmDialog
          title="A question over it"
          question="Another question"
          waits={second === 'waits'}
          onConfirm={() => undefined}
          onCancel={() => undefined}
        />
      )}
    </>
  );

  it('lies over a dialog that waits, also when that lies over one that asks', () => {
    // As the gallery of images that the Specializations Manager opens, while its Delete is under way.
    const view = render(withTwo(false, undefined));
    expect(screen.queryByRole('menu')).toBeNull();
    view.rerender(withTwo(false, 'waits'));
    expect(screen.getByRole('menu').closest('dialog')).toBe(
      screen.getByRole('dialog', { name: 'A question over it' }),
    );
    view.rerender(withTwo(false, 'asks'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('steps aside for a dialog that asks over one that waits', () => {
    const view = render(withTwo(true, undefined));
    expect(screen.getByRole('menu').closest('dialog')).toBe(screen.getByRole('dialog'));
    view.rerender(withTwo(true, 'asks'));
    expect(screen.queryByRole('menu')).toBeNull();
    view.rerender(withTwo(true, undefined));
    expect(screen.getByRole('menu').closest('dialog')).toBe(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('gives the focus back to what the dialog that it lay over gave it to, when nothing had it at first', () => {
    const view = render(<button type="button">Opener</button>);
    screen.getByRole('button').focus();
    view.rerender(
      <>
        <button type="button">Opener</button>
        <ConfirmDialog
          title="Another"
          question="Another question"
          waits
          onConfirm={() => undefined}
          onCancel={() => undefined}
        />
      </>,
    );
    // A browser takes the focus from a button that is disabled as it is pressed, such as Import.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    view.rerender(page(true, true, true));
    expect(document.activeElement).toBe(item('One'));
    view.rerender(page(false, true));
    expect(document.activeElement).toBe(item('One'));
    fireEvent.keyDown(item('One'), { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Opener' }));
  });

  it('waits for the menu that the user has open, and comes after the press that ends that one', async () => {
    const beside = (isOpen: boolean) => (
      <>
        {isOpen ? (
          <ContextMenu
            label="The user's"
            entries={ENTRIES}
            at={{ x: 10, y: 10 }}
            onChoose={() => undefined}
            onClose={() => undefined}
          />
        ) : null}
        {page(false, true)}
      </>
    );
    const view = render(beside(true));
    expect(screen.getAllByRole('menu').map((menu) => menu.getAttribute('aria-label'))).toEqual([
      "The user's",
    ]);
    fireEvent.pointerDown(item('One'));
    expect(onClose).not.toHaveBeenCalled();
    view.rerender(beside(false));
    // The focus that the press gives would be taken from a menu that opens before it.
    expect(screen.queryByRole('menu')).toBeNull();
    screen.getByRole('button', { name: 'Opener' }).focus();
    expect((await screen.findByRole('menu')).getAttribute('aria-label')).toBe('A menu');
    expect(document.activeElement).toBe(item('One'));
  });

  it('is not one that the user opened, which a press in a dialog closes', () => {
    const { dialogOpens } = show(false, false);
    dialogOpens();
    expect(screen.queryByRole('menu')).not.toBeNull();
    pressDialog();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/** Two submenus beside each other, the second with a submenu of its own. */
const TWO_SUBMENUS: MenuEntry[] = [
  {
    kind: 'submenu',
    id: 'left',
    label: 'Left',
    entries: [
      { kind: 'action', id: 'alpha', label: 'Alpha' },
      { kind: 'action', id: 'beta', label: 'Beta' },
    ],
  },
  {
    kind: 'submenu',
    id: 'right',
    label: 'Right',
    entries: [
      { kind: 'action', id: 'gamma', label: 'Gamma' },
      {
        kind: 'submenu',
        id: 'deeper',
        label: 'Deeper',
        entries: [{ kind: 'action', id: 'delta', label: 'Delta' }],
      },
    ],
  },
];

/** A key, where the browser sends it: to what has the focus. */
const press = (key: string) => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key });
};
const menus = () => screen.getAllByRole('menu').map((menu) => menu.getAttribute('aria-label'));

describe('the submenus of the context menu (#626)', () => {
  it('goes on with the keys in the open submenu after a press on its item', () => {
    const { onChoose, onClose } = renderMenu();
    fireEvent.pointerMove(item('More'));
    // A press gives the focus to what it meets, unless the page prevents it, as the menu does.
    expect(fireEvent.mouseDown(item('More'))).toBe(false);
    fireEvent.click(item('More'));
    expect(document.activeElement).toBe(item('Two'));
    // Also when the item has the focus after all.
    item('More').focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(item('Three'));
    press('Escape');
    expect(menus()).toEqual(['A menu']);
    expect(document.activeElement).toBe(item('More'));
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the keys at a press on what cannot be chosen', () => {
    renderMenu();
    expect(fireEvent.mouseDown(screen.getByRole('separator'))).toBe(false);
    expect(fireEvent.mouseDown(item('Disabled'))).toBe(false);
  });

  it('goes on with the keys from the first entry when the pointer goes to another submenu', () => {
    const { onChoose } = renderMenu(TWO_SUBMENUS);
    fireEvent.pointerMove(item('Left'));
    fireEvent.pointerMove(item('Right'));
    expect(document.activeElement).toBe(item('Gamma'));
    fireEvent.pointerMove(item('Left'));
    fireEvent.pointerMove(item('Beta'));
    expect(document.activeElement).toBe(item('Beta'));
    fireEvent.pointerMove(item('Right'));
    expect(menus()).toEqual(['A menu', 'Right']);
    expect(document.activeElement).toBe(item('Gamma'));
    press('ArrowDown');
    expect(document.activeElement).toBe(item('Deeper'));
    press('Enter');
    expect(document.activeElement).toBe(item('Delta'));
    press('ArrowLeft');
    expect(menus()).toEqual(['A menu', 'Right']);
    press('ArrowRight');
    press('Enter');
    expect(onChoose).toHaveBeenCalledExactlyOnceWith('delta');
  });

  it('keeps an open submenu while the pointer moves on its item, and closes it for another', () => {
    renderMenu();
    fireEvent.pointerMove(item('More'));
    press('ArrowDown');
    fireEvent.pointerMove(item('More'));
    expect(document.activeElement).toBe(item('Three'));
    fireEvent.pointerMove(item('Disabled'));
    expect(document.activeElement).toBe(item('Three'));
    fireEvent.pointerMove(item('Four'));
    expect(menus()).toEqual(['A menu']);
    expect(document.activeElement).toBe(item('Four'));
  });

  it('follows the moves of the pointer, not what comes under it while it rests', () => {
    // The browser tells of an arrival, without a move, when a submenu closes that lay over the item.
    renderMenu();
    press('ArrowDown');
    press('ArrowRight');
    press('Escape');
    fireEvent.pointerEnter(item('Four'));
    expect(document.activeElement).toBe(item('More'));
  });

  it('takes the keys also when it has nothing to choose', () => {
    const { onClose } = renderMenu([
      {
        kind: 'submenu',
        id: 'empty',
        label: 'Empty',
        entries: [{ kind: 'action', id: 'off', label: 'Off', disabled: true }],
      },
    ]);
    fireEvent.pointerMove(item('Empty'));
    expect(document.activeElement).toBe(screen.getByRole('menu', { name: 'Empty' }));
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'Enter']) {
      press(key);
    }
    expect(menus()).toEqual(['A menu', 'Empty']);
    press('Escape');
    expect(document.activeElement).toBe(item('Empty'));
    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('in a window of 1000 by 600', () => {
    /** The size of each menu, by its name. */
    let sizes: Record<string, { width: number; height: number }> = {};
    const ITEM_HEIGHT = 20;

    beforeEach(() => {
      vi.stubGlobal('innerWidth', 1000);
      vi.stubGlobal('innerHeight', 600);
      sizes = {
        'A menu': { width: 200, height: 300 },
        Right: { width: 200, height: 100 },
        Deeper: { width: 200, height: 100 },
      };
      // The layout that the test's DOM does not have: a menu lies where its style puts it, and its
      // items lie in it from top to bottom.
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const menu = this.closest<HTMLElement>('[role="menu"]');
        const size = sizes[menu?.getAttribute('aria-label') ?? ''];
        if (menu === null || size === undefined) {
          return new DOMRect();
        }
        const { left, right, top } = menu.style;
        const x =
          left === '' ? 1000 - Number.parseFloat(right) - size.width : Number.parseFloat(left);
        const y = Number.parseFloat(top);
        return this === menu
          ? new DOMRect(x, y, size.width, size.height)
          : new DOMRect(
              x,
              y + [...menu.children].indexOf(this) * ITEM_HEIGHT,
              size.width,
              ITEM_HEIGHT,
            );
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    const openAt = (at: { x: number; y: number }) => {
      render(
        <ContextMenu
          label="A menu"
          entries={TWO_SUBMENUS}
          at={at}
          onChoose={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      fireEvent.pointerMove(item('Right'));
      fireEvent.pointerMove(item('Deeper'));
    };
    const placeOf = (name: string) => {
      const { left, top, maxHeight } = screen.getByRole('menu', { name }).style;
      return [left, top, maxHeight];
    };

    it('puts a submenu to the right of its item', () => {
      openAt({ x: 100, y: 100 });
      expect(placeOf('Right')).toEqual(['300px', '120px', '']);
      expect(placeOf('Deeper')).toEqual(['500px', '140px', '']);
    });

    it('puts it to the left where the right has no room, and the next one further to the left', () => {
      openAt({ x: 750, y: 100 });
      expect(placeOf('Right')).toEqual(['550px', '120px', '']);
      expect(placeOf('Deeper')).toEqual(['350px', '140px', '']);
    });

    it('turns to the other side where the side of the submenu before it has no room', () => {
      sizes.Right = { width: 700, height: 100 };
      openAt({ x: 750, y: 100 });
      // From 750 to 50, and back to the right of it.
      expect(placeOf('Right')).toEqual(['50px', '120px', '']);
      expect(placeOf('Deeper')).toEqual(['750px', '140px', '']);
    });

    it('moves it up beside its item where the window ends below it', () => {
      sizes.Right = { width: 200, height: 400 };
      openAt({ x: 100, y: 290 });
      expect(placeOf('Right')).toEqual(['300px', '200px', '']);
    });

    it.each([
      ['below its item where neither side has room', 50, 100, '90px', '510px'],
      ['below it, no higher than the room there', 50, 540, '90px', '510px'],
      ['above it where only that has the room', 280, 290, '10px', '300px'],
      ['above it, no higher than the room there', 280, 500, '0px', '300px'],
    ])('puts it %s', (_, y, height, top, maxHeight) => {
      sizes['A menu'] = { width: 900, height: 320 };
      sizes.Right = { width: 300, height };
      openAt({ x: 100, y });
      expect(placeOf('Right')).toEqual(['', top, maxHeight]);
      // By its right edge, at which a scroll bar makes it no wider than the window.
      expect(screen.getByRole('menu', { name: 'Right' }).style.right).toBe('0px');
    });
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
