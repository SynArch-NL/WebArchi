// What the user may do has no default (#328): the providers of editing take `canEdit`, the
// workbench takes `access`, and the menus take their options, each as a required value, so that a
// caller that leaves it out does not compile instead of allowing every edit. The typecheck holds
// this file: each use below leaves out one value, and an `@ts-expect-error` that finds no error
// is an error itself. The uses with every value given show that nothing else is wrong in them.

import { DEFAULT_GRID } from '@webarchi/diagram';
import { describe, expect, it } from 'vitest';

import { EditingFor, EditingProvider } from '../src/editing/EditingContext.tsx';
import { startI18n } from '../src/i18n/index.ts';
import { treeMenu } from '../src/workbench/tree/treeMenu.ts';
import { viewMenu, type ViewMenuState } from '../src/workbench/views/viewMenu.ts';
import { WorkbenchProvider } from '../src/workbench/WorkbenchContext.tsx';

const t = startI18n().t;
const state: ViewMenuState = {
  selected: [],
  undo: undefined,
  redo: undefined,
  grid: DEFAULT_GRID,
};

/** Never called: the compiler reads it. */
export function uses() {
  return [
    <EditingProvider modelId="m" canEdit={false}>
      {null}
    </EditingProvider>,
    // @ts-expect-error `canEdit` is required.
    <EditingProvider modelId="m">{null}</EditingProvider>,
    <EditingFor modelId="m" canEdit={false}>
      {null}
    </EditingFor>,
    // @ts-expect-error `canEdit` is required.
    <EditingFor modelId="m">{null}</EditingFor>,
    <WorkbenchProvider modelId="m" access={undefined}>
      {null}
    </WorkbenchProvider>,
    // @ts-expect-error `access` is required, also when it is not read yet.
    <WorkbenchProvider modelId="m">{null}</WorkbenchProvider>,
    viewMenu(state, t, { canEdit: false }),
    // @ts-expect-error The options are required.
    viewMenu(state, t),
    // @ts-expect-error `canEdit` is required.
    viewMenu(state, t, {}),
    treeMenu([], t, undefined, { canEdit: false, isOwner: false }),
    // @ts-expect-error The options are required.
    treeMenu([], t, undefined),
    // @ts-expect-error `canEdit` is required.
    treeMenu([], t, undefined, { isOwner: false }),
    // @ts-expect-error `isOwner` is required.
    treeMenu([], t, undefined, { canEdit: false }),
    // @ts-expect-error The place of New is required, also when there is none.
    treeMenu([], t),
  ];
}

describe('what the user may do', () => {
  it('has no default: a menu without the right to edit offers no edit', () => {
    expect(treeMenu([], t, undefined, { canEdit: false, isOwner: false })).toEqual([]);
    expect(typeof uses).toBe('function');
  });
});
