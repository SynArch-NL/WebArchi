// A new model, empty or from a template, which opens at once. Its workbench opens its Default
// View and renames the model, as Archi's NewArchimateModelAction does after it creates a model:
// the classic shell in its model tree, the touch shell in the model's sheet. Both shells' libraries
// create models through it.

import { useCreateModel } from '../api/queries.ts';
import { forgetAtSessionEnd } from '../browserStorage.ts';
import { navigate } from '../routing.ts';
import { useCreateFromTemplate } from '../templates/templatesApi.ts';

let created: string | undefined;

// A mark that no workbench used names a model of the user who made it: the workbench of the next
// user of the page does not open that model as one just created (#301).
forgetAtSessionEnd(() => {
  created = undefined;
});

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

/** Creates models, empty or from a template, and opens them, marked as just created. */
export function useNewModel() {
  const createModel = useCreateModel();
  const createFromTemplate = useCreateFromTemplate();
  const open = (result: { readonly id: string }) => {
    markCreated(result.id);
    navigate({ screen: 'workbench', modelId: result.id });
  };
  return {
    /** Creates an empty model (New Empty Model). */
    empty: () => {
      createModel.mutate(undefined, { onSuccess: open });
    },
    /** Creates a model from a stored template; `settled` runs once it is made or has failed. */
    fromTemplate: (templateId: string, settled: () => void) => {
      createFromTemplate.mutate(templateId, {
        onSuccess: (result) => {
          settled();
          open(result);
        },
        onError: settled,
      });
    },
    /** Whether an empty model is being created. */
    emptyPending: createModel.isPending,
    /** Whether a model from a template is being created. */
    templatePending: createFromTemplate.isPending,
    /** Why the last empty model failed, if it did. */
    emptyError: createModel.isError ? createModel.error : undefined,
    /** Why the last model from a template failed, if it did. */
    templateError: createFromTemplate.isError ? createFromTemplate.error : undefined,
  };
}
