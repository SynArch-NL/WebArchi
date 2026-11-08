// The change of the busiest property key of the largest generated model within the capacity
// budget (iteration 15, workset 9): the model that `measure-mutations.mjs` measures, and only
// `changePropertyKeys` of its key with the most properties (`Key 0`, about half its elements),
// with its inverse. A shorter run than the full mutation measurements, for a change of that
// operation. Starts from a clean smoke stack, as the other measurements do:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && node tests/integration/measure-key-rename.mjs'

import '../../scripts/lib/require-stack-lock.mjs';

import { writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { buildLargeModel } from '../../packages/core/testing/index.ts';
import { checkStack } from '../../scripts/lib/healthydata.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession({ appApiUrl: APP_API_URL });
const TIMES = Number(process.env.WEBARCHI_KEY_RENAME_TIMES ?? 3);
const LARGE_SIZE = {
  elements: 3_300,
  relationships: 6_600,
  views: 132,
  objectsPerView: 40,
  foldersPerLayer: 20,
};

const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

async function post(path, body, contentType = 'application/json') {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    method: 'POST',
    headers: { 'content-type': contentType, accept: 'application/json' },
    body: contentType === 'application/json' ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(330_000),
  });
  const json = await response.json();
  const timing = /healthydata;dur=([\d.]+);desc="(\d+) calls"/.exec(
    response.headers.get('server-timing') ?? '',
  );
  return {
    status: response.status,
    json,
    ms: Math.round(performance.now() - started),
    healthyData:
      timing === null ? undefined : `${Math.round(Number(timing[1]))} ms in ${timing[2]} calls`,
  };
}

// Only on HealthyData at the current main (AGENTS.md), as the other measurements.
const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);

const model = buildLargeModel(LARGE_SIZE, 2);
const imported = await post(
  '/api/models/import?fileName=large-key-rename.archimate',
  writeArchimateFile(model),
  'application/octet-stream',
);
if (imported.status !== 201) {
  throw new Error(`the import answered HTTP ${imported.status}`);
}
const { id } = imported.json;
log(`imported ${imported.json.counts.triples} triples in ${imported.ms} ms`);
try {
  const usage = await fetch(`${APP_API_URL}/api/models/${id}/property-key-usage`).then((r) =>
    r.json(),
  );
  const [busiest] = [...usage.items].sort((a, b) => b.count - a.count);
  for (let run = 0; run < TIMES; run++) {
    const changed = await post(`/api/models/${id}/operations`, {
      operation: {
        type: 'changePropertyKeys',
        renames: [{ key: busiest.key, newKey: `${busiest.key} renamed` }],
        deletes: [],
      },
    });
    if (changed.status !== 200) {
      throw new Error(`the change answered HTTP ${changed.status}: ${changed.json.code ?? ''}`);
    }
    const undone = await post(`/api/models/${id}/operations`, {
      operation: changed.json.inverse,
    });
    // A failed inverse would leave the next run a key without properties, which changes nothing.
    if (undone.status !== 200 || changed.json.changed !== true) {
      throw new Error(
        `the change answered changed ${String(changed.json.changed)}, its inverse HTTP ${undone.status}: ${undone.json.code ?? ''}`,
      );
    }
    log(
      `changePropertyKeys of the key of ${busiest.count} properties: ${changed.ms} ms (HealthyData ${changed.healthyData}); inverse ${undone.ms} ms (HealthyData ${undone.healthyData})`,
    );
  }
} finally {
  const deleted = await fetch(`${APP_API_URL}/api/models/${id}`, { method: 'DELETE' });
  log(`deleted the model: HTTP ${deleted.status}`);
}
