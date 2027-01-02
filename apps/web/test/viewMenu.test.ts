// The context menu of a view (AbstractDiagramEditorContextMenuProvider and
// ArchimateDiagramEditorContextMenuProvider): the delete group in Archi's order, with the items
// that Archi shows only when they apply.

import { DEFAULT_GRID } from '@webarchi/diagram';
import { describe, expect, it } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { isReadAction, viewMenu, type ViewMenuState } from '../src/workbench/views/viewMenu.ts';

const t = startI18n().t;
/** The menu of a user who may change the model; the menu takes no standing by default (#328). */
const MAY_EDIT = { canEdit: true };

const labels = (state: ViewMenuState) =>
  viewMenu(state, t, MAY_EDIT).map((entry) => (entry.kind === 'separator' ? '-' : entry.label));

const state = (selected: ViewMenuState['selected']): ViewMenuState => ({
  selected,
  undo: undefined,
  redo: undefined,
  grid: DEFAULT_GRID,
});

describe('the delete group of the view menu', () => {
  it('has Delete, Delete from Model, Delete from View (keep children), and Delete Bendpoints, in that order', () => {
    const items = labels(
      state([
        { id: 'o', kind: 'object', concept: true, container: true },
        { id: 'c', kind: 'connection', concept: true, container: false, bendpoints: true },
      ]),
    );
    const start = items.indexOf('Delete from View');
    expect(items.slice(start, start + 4)).toEqual([
      'Delete from View',
      'Delete from Model',
      'Delete from View (keep children)',
      'Delete Bendpoints',
    ]);
  });

  it('offers Delete Bendpoints only for a connection with bendpoints (DeleteBendpointsAction)', () => {
    expect(
      labels(state([{ id: 'c', kind: 'connection', concept: true, container: false }])),
    ).not.toContain('Delete Bendpoints');
    expect(
      labels(
        state([
          { id: 'c', kind: 'connection', concept: false, container: false, bendpoints: true },
        ]),
      ),
    ).toContain('Delete Bendpoints');
  });
});

describe('Invert Connection Direction in the view menu (InvertConnectionAction)', () => {
  const connection: ViewMenuState['selected'] = [
    { id: 'c', kind: 'connection', concept: true, container: false },
  ];

  it('is shown before Rename when a selected relationship may be turned round', () => {
    const items = labels({ ...state(connection), invertible: 'allowed' });
    expect(items.indexOf('Invert Connection Direction')).toBe(items.indexOf('Rename') - 1);
  });

  it('is not shown otherwise', () => {
    expect(labels(state(connection))).not.toContain('Invert Connection Direction');
    expect(labels({ ...state(connection), invertible: 'refused' })).not.toContain(
      'Invert Connection Direction',
    );
  });

  it('waits in the same place while the relationship rules are not read (#575)', () => {
    const shown = viewMenu({ ...state(connection), invertible: 'unread' }, t, MAY_EDIT);
    const at = shown.findIndex(
      (entry) => entry.kind === 'action' && entry.id === 'invertConnection',
    );
    expect(shown.slice(at, at + 2)).toMatchObject([
      { label: 'Invert Connection Direction', waits: true },
      { label: 'Rename' },
    ]);
    // The entry of a menu that opens once they are read waits for nothing.
    const [entry] = viewMenu({ ...state(connection), invertible: 'allowed' }, t, MAY_EDIT).slice(
      at,
    );
    expect(entry).not.toHaveProperty('waits');
  });
});

describe('Connection Router in the view menu (ConnectionRouterAction)', () => {
  const routerMenu = (menuState: ViewMenuState) => {
    const entries = viewMenu(menuState, t, MAY_EDIT);
    const at = entries.findIndex(
      (entry) => entry.kind === 'submenu' && entry.id === 'connectionRouter',
    );
    const entry = entries[at];
    return { at, entries, submenu: entry?.kind === 'submenu' ? entry : undefined };
  };

  it('comes just before Find/Replace and Properties, also without a selection, with Manual and Manhattan', () => {
    const { at, entries, submenu } = routerMenu(state([]));
    expect(submenu?.label).toBe('Connection Router');
    const properties = entries.findIndex(
      (entry) => entry.kind === 'action' && entry.id === 'properties',
    );
    expect(entries.slice(at + 1, properties)).toEqual([
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'findReplace',
        label: 'Find/Replace...',
        keys: 'Ctrl+F',
        disabled: false,
      },
      { kind: 'separator' },
    ]);
    expect(
      submenu?.entries.map((entry) =>
        entry.kind === 'action' ? [entry.label, entry.radio, entry.checked] : entry.kind,
      ),
    ).toEqual([
      ['Manual', true, true],
      ['Manhattan', true, false],
    ]);
  });

  it('checks Manhattan for a view under Manhattan', () => {
    const { submenu } = routerMenu({ ...state([]), router: 'manhattan' });
    expect(
      submenu?.entries.map((entry) => (entry.kind === 'action' ? entry.checked : undefined)),
    ).toEqual([false, true]);
  });
});

describe('Position ▸ Reset Image Aspect Ratio (ResetAspectRatioAction)', () => {
  const position = (aspectRatio?: boolean) => {
    const entry = viewMenu(
      {
        ...state([{ id: 'o', kind: 'object', concept: true, container: false }]),
        ...(aspectRatio === undefined ? {} : { aspectRatio }),
      },
      t,
      MAY_EDIT,
    ).find((each) => each.kind === 'submenu' && each.id === 'position');
    if (entry?.kind !== 'submenu') {
      throw new Error('No Position menu');
    }
    return entry.entries;
  };

  it('follows Default Size, enabled only when it changes an object', () => {
    const entries = position(true);
    const items = entries.map((entry) => (entry.kind === 'separator' ? '-' : entry.label));
    expect(items.slice(-2)).toEqual(['Default Size', 'Reset Image Aspect Ratio']);
    const reset = (aspectRatio?: boolean) =>
      position(aspectRatio).find(
        (entry) => entry.kind === 'action' && entry.id === 'resetAspectRatio',
      );
    expect(reset(true)).toMatchObject({ disabled: false });
    expect(reset(false)).toMatchObject({ disabled: true });
    expect(reset(undefined)).toMatchObject({ disabled: true });
  });
});

describe('the clipboard group of the view menu (Cut, Copy, Paste, Paste Special)', () => {
  const object: ViewMenuState['selected'] = [
    { id: 'o', kind: 'object', concept: true, container: false },
  ];
  const enabled = (menuState: ViewMenuState) =>
    Object.fromEntries(
      viewMenu(menuState, t, MAY_EDIT).flatMap((entry) =>
        entry.kind === 'action' ? [[entry.id, entry.disabled !== true] as const] : [],
      ),
    );

  it('follows Undo and Redo in Archi order, with their keys', () => {
    const entries = viewMenu({ ...state(object), copy: true, paste: true }, t, MAY_EDIT);
    const actions = entries.flatMap((entry) => (entry.kind === 'action' ? [entry] : []));
    const start = actions.findIndex((entry) => entry.id === 'cut');
    expect(actions.slice(start, start + 5).map((entry) => [entry.label, entry.keys])).toEqual([
      ['Cut', 'Ctrl+X'],
      ['Copy', 'Ctrl+C'],
      ['Copy As Image to Clipboard', 'Ctrl+Shift+C'],
      ['Paste', 'Ctrl+V'],
      ['Paste Special', 'Ctrl+Shift+V'],
    ]);
  });

  it('copies the view as an image where the browser has a clipboard for it, also without a selection', () => {
    expect(enabled({ ...state([]), copyImage: true })).toMatchObject({ copyAsImage: true });
    expect(enabled(state([]))).toMatchObject({ copyAsImage: false });
  });

  it('copies and cuts a selection with an object (CopyAction)', () => {
    expect(enabled({ ...state(object), copy: true })).toMatchObject({ cut: true, copy: true });
    expect(enabled({ ...state(object), copy: false })).toMatchObject({ cut: false, copy: false });
  });

  it('pastes when the clipboard holds a copy that the view can take (PasteAction)', () => {
    expect(enabled({ ...state([]), paste: true })).toMatchObject({
      paste: true,
      pasteSpecial: true,
    });
    expect(enabled(state([]))).toMatchObject({ paste: false, pasteSpecial: false });
  });
});

describe('the select actions in the view menu', () => {
  const enabled = (menuState: ViewMenuState) =>
    Object.fromEntries(
      viewMenu(menuState, t, MAY_EDIT).flatMap((entry) =>
        entry.kind === 'action' ? [[entry.id, entry.disabled !== true] as const] : [],
      ),
    );
  const object: ViewMenuState['selected'] = [
    { id: 'o', kind: 'object', concept: false, container: false },
  ];

  it('offers Select in Model Tree when there is something to select there (SelectElementInTreeAction)', () => {
    expect(labels({ ...state([]), inTree: true })).toContain('Select in Model Tree');
    expect(labels({ ...state(object), inTree: false })).not.toContain('Select in Model Tree');
  });

  it('offers Select Objects of Same Type for any selected object or connection (SelectSameObjectTypeAction)', () => {
    expect(labels(state(object))).toContain('Select Objects of Same Type');
    expect(labels(state([]))).not.toContain('Select Objects of Same Type');
    expect(enabled(state(object))).toMatchObject({ selectSameType: true });
  });
});

describe("a reader's view menu (ADR-0016)", () => {
  it('keeps exactly the actions that read, as isReadAction says', () => {
    const selection = state([
      { id: 'o', kind: 'object', concept: true, container: true },
      { id: 'c', kind: 'connection', concept: true, container: false, bendpoints: true },
    ]);
    const ids = (entries: ReturnType<typeof viewMenu>): string[] =>
      entries.flatMap((entry) =>
        entry.kind === 'separator'
          ? []
          : entry.kind === 'submenu'
            ? entry.entries.flatMap((sub) => (sub.kind === 'separator' ? [] : [sub.id]))
            : [entry.id],
      );
    const everyone = ids(viewMenu(selection, t, MAY_EDIT));
    const reader = ids(viewMenu(selection, t, { canEdit: false }));
    expect(reader).toEqual(everyone.filter((id) => isReadAction(id)));
    expect(reader.length).toBeGreaterThan(0);
    expect(reader).not.toContain('delete');
  });
});
