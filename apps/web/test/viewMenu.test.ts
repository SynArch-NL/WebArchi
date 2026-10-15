// The context menu of a view (AbstractDiagramEditorContextMenuProvider and
// ArchimateDiagramEditorContextMenuProvider): the delete group in Archi's order, with the items
// that Archi shows only when they apply.

import { DEFAULT_GRID } from '@webarchi/diagram';
import { describe, expect, it } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { viewMenu, type ViewMenuState } from '../src/workbench/views/viewMenu.ts';

const t = startI18n().t;

const labels = (state: ViewMenuState) =>
  viewMenu(state, t).map((entry) => (entry.kind === 'separator' ? '-' : entry.label));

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
    const items = labels({ ...state(connection), invertible: true });
    expect(items.indexOf('Invert Connection Direction')).toBe(items.indexOf('Rename') - 1);
  });

  it('is not shown otherwise', () => {
    expect(labels(state(connection))).not.toContain('Invert Connection Direction');
    expect(labels({ ...state(connection), invertible: false })).not.toContain(
      'Invert Connection Direction',
    );
  });
});

describe('Connection Router in the view menu (ConnectionRouterAction)', () => {
  const routerMenu = (menuState: ViewMenuState) => {
    const entries = viewMenu(menuState, t);
    const at = entries.findIndex(
      (entry) => entry.kind === 'submenu' && entry.id === 'connectionRouter',
    );
    const entry = entries[at];
    return { at, entries, submenu: entry?.kind === 'submenu' ? entry : undefined };
  };

  it('comes just before Properties, also without a selection, with Manual and Manhattan', () => {
    const { at, entries, submenu } = routerMenu(state([]));
    expect(submenu?.label).toBe('Connection Router');
    const properties = entries.findIndex(
      (entry) => entry.kind === 'action' && entry.id === 'properties',
    );
    expect(entries.slice(at + 1, properties)).toEqual([{ kind: 'separator' }]);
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
