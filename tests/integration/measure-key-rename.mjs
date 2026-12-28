// The change of the busiest property key of the largest generated model within the capacity
// budget (iteration 15, workset 9): the model that `measure-mutations.mjs` measures, and only
// `changePropertyKeys` of its key with the most properties (`Key 0`, about half its elements),
// with its inverse. A shorter run than the full mutation measurements, for a change of that
// operation. Starts from a clean smoke stack, as the other measurements do:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && node tests/integration/measure-key-rename.mjs'

import '../../scripts/lib/require-stack-lock.mjs';

import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import { admin, largeModel, log, runningTrilibre, trilibrePart } from './measuring.mjs';

const TIMES = Number(process.env.WEBARCHI_KEY_RENAME_TIMES ?? 3);

log(runningTrilibre());

/** @param {string} id */
async function measureRename(id) {
  /** @type {{ json: { items: { key: string, count: number }[] } }} */
  const { json: usage } = await admin.read(`/api/models/${id}/property-key-usage`);
  const [busiest] = usage.items.sort((a, b) => b.count - a.count);
  if (busiest === undefined) {
    throw new Error('the model has no property');
  }
  for (let run = 0; run < TIMES; run++) {
    const changed = await admin.operate(id, {
      type: 'changePropertyKeys',
      renames: [{ key: busiest.key, newKey: `${busiest.key} renamed` }],
      deletes: [],
    });
    // Without a change, the inverse would leave the next run a key without properties.
    if (changed.json.changed !== true) {
      throw new Error(`the change answered changed ${String(changed.json.changed)}`);
    }
    const undone = await admin.operate(id, changed.json.inverse);
    log(
      `changePropertyKeys of the key of ${busiest.count} properties: ${Math.round(changed.ms)} ms (${trilibrePart(changed)}); inverse ${Math.round(undone.ms)} ms (${trilibrePart(undone)})`,
    );
  }
}

const { id } = (await admin.importModel(largeModel(), 'large-key-rename.archimate')).json;
await withCleanUp(
  () => measureRename(id),
  () => admin.deleteModel(id),
);
