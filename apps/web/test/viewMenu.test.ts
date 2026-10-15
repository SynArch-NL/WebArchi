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
