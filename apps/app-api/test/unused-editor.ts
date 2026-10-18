// An editor for app tests that make no edits: every operation fails, so that a test that edits by
// accident shows it.

import type { ModelImporter } from '../src/models/import.ts';
import type { ModelEditor } from '../src/models/operations.ts';
import type { TemplateService } from '../src/models/templates.ts';

/** An importer for app tests that store no models. */
export const UNUSED_IMPORTER: ModelImporter = {
  importFile: () => Promise.reject(new Error('unused')),
  createModel: () => Promise.reject(new Error('unused')),
};

export const UNUSED_EDITOR: ModelEditor = {
  apply: () => Promise.reject(new Error('This test makes no edits')),
  deleteModel: () => Promise.reject(new Error('This test makes no edits')),
};

const unusedTemplates = () => Promise.reject(new Error('This test uses no templates'));

/** Templates for app tests that store none. */
export const UNUSED_TEMPLATES: TemplateService = {
  list: unusedTemplates,
  get: unusedTemplates,
  thumbnail: unusedTemplates,
  saveModel: unusedTemplates,
  importFile: unusedTemplates,
  exportFile: unusedTemplates,
  update: unusedTemplates,
  delete: unusedTemplates,
  newModel: unusedTemplates,
};
