// An editor for app tests that make no edits: every operation fails, so that a test that edits by
// accident shows it.

import type { ModelEditor } from '../src/models/operations.ts';

export const UNUSED_EDITOR: ModelEditor = {
  apply: () => Promise.reject(new Error('This test makes no edits')),
};
