// The worker thread that lays out generated views (layout.ts, issue #294): ELK runs here, off the
// thread that serves the requests, one layout at a time. It answers every graph it is given with
// the graph laid out, or with the message of ELK's failure.

import { parentPort } from 'node:worker_threads';

import type { ElkNode } from 'elkjs/lib/elk-api.js';

interface Elk {
  layout(graph: ElkNode): Promise<ElkNode>;
}

// A CommonJS module: Node's default export is its module.exports, which holds ELK as default.
const { default: bundled } = await import('elkjs/lib/elk.bundled.js');
const elk: Elk = new bundled.default();

parentPort?.on('message', (graph: ElkNode) => {
  elk.layout(graph).then(
    (laid) => {
      parentPort?.postMessage({ laid });
    },
    (error: unknown) => {
      parentPort?.postMessage({ error: error instanceof Error ? error.message : String(error) });
    },
  );
});
