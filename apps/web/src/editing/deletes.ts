// A delete of objects of the model, with Archi's question first (DeleteCommandHandler,
// DeleteFromModelAction): the versions that it expects are read when it starts, and the dry run of
// the app-api says what it takes along, for the question; once the user confirms it, it runs, and
// the views that it deleted close. The model tree's Delete and Delete from Model in a view share
// it; each shell asks the question in its own way (touch-shell-plan §2.8).

import type { QueryClient } from '@tanstack/react-query';
import type { DeleteImpact, Operation, OperationResult } from '@webarchi/app-api-client';
import { targetOf, type Addressable, type CommandHooks } from '@webarchi/editing';

import type { EditingActions } from './EditingContext.tsx';
import { readExpected } from './operations.ts';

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

/**
 * The objects, each once by what an operation names (issue #359): a selection in a view holds one
 * entry per figure, so two figures of one concept name the concept twice, and the app-api refuses
 * an operation that names a target twice. Archi's DeleteFromModelAction collects its concepts in
 * a set, and its model tree, where DuplicateCommandHandler takes its objects, selects each once.
 */
export function distinctObjects<T extends Addressable>(objects: readonly T[]): T[] {
  const named = new Set<string>();
  return objects.filter((object) => {
    const target = targetOf(object);
    if (target === undefined) {
      return true;
    }
    const key = target.kind === 'model' ? 'model' : `${target.kind} ${target.id}`;
    if (named.has(key)) {
      return false;
    }
    named.add(key);
    return true;
  });
}

/**
 * Reads the versions that the delete of the objects expects, and the impact of its dry run; an
 * object named twice is deleted once. The dry run goes through the editing (`dryRun`), moved on
 * over the user's own edits as the delete is when it runs (#449).
 */
export async function prepareDelete(
  modelId: string,
  client: QueryClient,
  dryRun: EditingActions['dryRun'],
  objects: readonly Addressable[],
): Promise<PreparedDelete> {
  const expected = await readExpected(modelId, client, distinctObjects(objects));
  const operation: DeleteOperation = {
    type: 'delete',
    targets: expected.map(({ target, expected: version }) => ({
      target: target as DeleteOperation['targets'][number]['target'],
      expected: version,
    })),
  };
  const checked = await dryRun(operation);
  const impact = checked.impact ?? { concepts: [], views: [], folders: [], components: [] };
  return { operation, impact };
}

/**
 * Runs a confirmed delete under its label: the views that it deleted close, also when it is
 * redone, and `after` follows once it was made.
 */
export function runDelete(
  run: (
    label: string,
    operation: Operation,
    hooks: CommandHooks<OperationResult>,
  ) => ReturnType<EditingActions['run']>,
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
