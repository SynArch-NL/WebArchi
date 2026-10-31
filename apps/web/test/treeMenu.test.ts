// The rule that keeps a reader from the edits of the model tree (ADR-0016): the menu hides what
// it refuses, and the keys that reach the actions directly ask it too, so one rule serves both.

import { describe, expect, it } from 'vitest';

import { refusedTreeAction, type TreeActionId } from '../src/workbench/tree/treeMenu.ts';

const EDITS: readonly TreeActionId[] = [
  'cut',
  'paste',
  'delete',
  'duplicate',
  'rename',
  'generateView',
  'propertiesManager',
  'specializationsManager',
  'import:model',
  'import:csv',
  'new:folder',
];
const READS: readonly TreeActionId[] = [
  'openViews',
  'expand',
  'collapse',
  'validateModel',
  'export:exchange',
  'export:csv',
  'findReplace',
  'properties',
];

describe('the refused actions of the tree', () => {
  it('refuses a reader every edit and New, and keeps the reads', () => {
    const reader = { canEdit: false, isOwner: false };
    for (const action of EDITS) {
      expect(refusedTreeAction(action, reader), action).toBe(true);
    }
    expect(refusedTreeAction('saveAsTemplate', reader)).toBe(true);
    for (const action of READS) {
      expect(refusedTreeAction(action, reader), action).toBe(false);
    }
  });

  it('keeps Save As Template... for an owner only', () => {
    const editor = { canEdit: true, isOwner: false };
    expect(refusedTreeAction('saveAsTemplate', editor)).toBe(true);
    expect(refusedTreeAction('delete', editor)).toBe(false);
    const owner = { canEdit: true, isOwner: true };
    expect(refusedTreeAction('saveAsTemplate', owner)).toBe(false);
  });
});
