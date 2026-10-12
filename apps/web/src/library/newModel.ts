// A model just created in the model library, whose workbench opens its Default View and renames
// the model in the tree, as Archi's NewArchimateModelAction does after it creates a model.

let created: string | undefined;

/** Marks a model as just created, for the workbench that opens it next. */
export function markCreated(modelId: string): void {
  created = modelId;
}

/** Whether the model was just created. */
export function wasCreated(modelId: string): boolean {
  return created === modelId;
}

/** Forgets the mark once the workbench has used it, so that it holds once. */
export function forgetCreated(modelId: string): void {
  if (created === modelId) {
    created = undefined;
  }
}
