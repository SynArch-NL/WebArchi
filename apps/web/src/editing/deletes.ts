// A delete of objects of the model, with Archi's question first (DeleteCommandHandler,
// DeleteFromModelAction): the versions that it expects are read when it starts, and the dry run of
// the app-api says what it takes along, for the question; once the user confirms it, it runs, and
// the views that it deleted close. The model tree's Delete and Delete from Model in a view share
// it; each shell asks the question in its own way (touch-shell-plan §2.8).

import type { QueryClient } from '@tanstack/react-query';
import type { DeleteImpact, Operation, OperationResult } from '@webarchi/app-api-client';
import type { Addressable } from '@webarchi/editing';

import type { EditingActions } from './EditingContext.tsx';
import { applyOperation, readExpected } from './operations.ts';

type DeleteOperation = Extract<Operation, { type: 'delete' }>;

/** A delete read for its question: its targets with their versions, and what it takes along. */
export interface PreparedDelete {
  readonly operation: DeleteOperation;
  readonly impact: DeleteImpact;
}

/** A delete's question: what it takes along, and the delete once the user confirms it. */
export interface DeleteQuestion {
  readonly impact: DeleteImpact;
  readonly confirm: () => void;
}

/** Reads the versions that the delete of the objects expects, and the impact of its dry run. */
export async function prepareDelete(
  modelId: string,
  client: QueryClient,
  objects: readonly Addressable[],
): Promise<PreparedDelete> {
  const expected = await readExpected(modelId, client, objects);
  const operation: DeleteOperation = {
    type: 'delete',
    targets: expected.map(({ target, expected: version }) => ({
      target: target as DeleteOperation['targets'][number]['target'],
      expected: version,
    })),
  };
  const dryRun = await applyOperation(modelId, operation, { dryRun: true });
  const impact = dryRun.impact ?? { concepts: [], views: [], folders: [], components: [] };
  return { operation, impact };
}

/**
 * Runs a confirmed delete under its label: the views that it deleted close, also when it is
 * redone, and `after` follows once it was made.
 */
export function runDelete(
  run: EditingActions['run'],
  label: string,
  { operation, impact }: PreparedDelete,
  closeViews: (ids: readonly string[]) => void,
  after?: () => void,
): Promise<OperationResult | undefined> {
  const views = impact.views.map((view) => view.id);
  return run(label, operation, {
    redone: () => {
      closeViews(views);
    },
  }).then((result) => {
    if (result !== undefined) {
      closeViews(views);
      after?.();
    }
    return result;
  });
}
