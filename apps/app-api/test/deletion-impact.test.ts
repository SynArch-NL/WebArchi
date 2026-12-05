// The impact of a delete, with the whole answer written out (issue #325). The impact tells the
// user which views lose components; a view that is deleted itself is named as a view, and its
// components are not listed beside it. The tests of the delete asked only for a part of the
// impact, so that components of deleted views could be listed unnoticed.

import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { OperationResult, ObjectTarget } from '../src/models/operations-contract.ts';
import { exists, operate, operationsApp, versionOf } from './operations-app.ts';
import { rulesModel } from './rules-model.ts';

const concept = (id: string): ObjectTarget => ({ kind: 'concept', id });
const view = (id: string): ObjectTarget => ({ kind: 'view', id });

/** The impact that a dry run of the delete reports; nothing is deleted. */
async function impactOf(app: AppInstance, targets: readonly ObjectTarget[]) {
  const response = await operate(
    app,
    {
      type: 'delete',
      targets: await Promise.all(
        targets.map(async (target) => ({ target, expected: await versionOf(app, target) })),
      ),
    },
    { dryRun: true },
  );
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  for (const target of targets) {
    expect(await exists(app, target)).toBe(true);
  }
  return response.json<OperationResult>().impact;
}

/** One app for every test: a dry run deletes nothing, which `impactOf` checks. */
let shared: Promise<AppInstance> | undefined;
const sharedApp = () => (shared ??= operationsApp([['m1', rulesModel()]]).then(({ app }) => app));

describe('the impact of a delete', { timeout: 30_000 }, () => {
  it('names a deleted view without the components in it', async () => {
    const app = await sharedApp();
    // view-1 holds an object with an object nested in it, and a view reference.
    expect(await impactOf(app, [view('view-1')])).toEqual({
      concepts: [],
      views: [{ id: 'view-1', type: 'ArchimateDiagramModel', name: 'Second' }],
      folders: [],
      components: [],
    });
  });

  it('lists the reference to a deleted view in a view that stays, not the components of the deleted view', async () => {
    const app = await sharedApp();
    // view-0 holds a group with three objects, three notes, and four connections.
    expect(await impactOf(app, [view('view-0')])).toEqual({
      concepts: [],
      views: [{ id: 'view-0', type: 'ArchimateDiagramModel', name: 'Main' }],
      folders: [],
      components: [{ id: 'reference', type: 'DiagramModelReference' }],
    });
  });

  it('lists the components that show a deleted element in every view, with what is nested in them', async () => {
    const app = await sharedApp();
    expect(await impactOf(app, [concept('actor-0')])).toEqual({
      concepts: [{ id: 'actor-0', type: 'BusinessActor', name: 'Actor 0' }],
      views: [],
      folders: [],
      components: [
        { id: 'in-group-0', type: 'DiagramModelArchimateObject' },
        { id: 'second-actor-0', type: 'DiagramModelArchimateObject' },
        { id: 'second-actor-1', type: 'DiagramModelArchimateObject' },
      ],
    });
  });

  it('lists of an element deleted with one of its views only the components in the view that stays', async () => {
    const app = await sharedApp();
    expect(await impactOf(app, [concept('actor-0'), view('view-1')])).toEqual({
      concepts: [{ id: 'actor-0', type: 'BusinessActor', name: 'Actor 0' }],
      views: [{ id: 'view-1', type: 'ArchimateDiagramModel', name: 'Second' }],
      folders: [],
      components: [{ id: 'in-group-0', type: 'DiagramModelArchimateObject' }],
    });
  });

  it('lists no component when every view that shows the deleted element is deleted with it', async () => {
    const app = await sharedApp();
    expect(await impactOf(app, [concept('actor-0'), view('view-0'), view('view-1')])).toEqual({
      concepts: [{ id: 'actor-0', type: 'BusinessActor', name: 'Actor 0' }],
      views: [
        { id: 'view-0', type: 'ArchimateDiagramModel', name: 'Main' },
        { id: 'view-1', type: 'ArchimateDiagramModel', name: 'Second' },
      ],
      folders: [],
      components: [],
    });
  });
});
