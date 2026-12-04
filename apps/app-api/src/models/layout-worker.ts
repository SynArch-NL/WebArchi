// The process that lays out generated views (layout.ts, issue #294): ELK runs here, off the
// process that serves the requests, one layout at a time, within the memory that it is started
// with. It says when it has loaded ELK, and then answers every graph it is given with the graph
// laid out, with the message of ELK's failure, or with the word that the graph was too deep for
// its stack. It ends with the process that started it.

import type { ElkNode } from 'elkjs/lib/elk-api.js';

interface Elk {
  layout(graph: ElkNode): Promise<ElkNode>;
}

// A CommonJS module: Node's default export is its module.exports, which holds ELK as default.
const { default: bundled } = await import('elkjs/lib/elk.bundled.js');
const elk: Elk = new bundled.default();

process.on('message', (graph: ElkNode) => {
  elk.layout(graph).then(
    (laid) => {
      process.send?.({ laid });
    },
    (error: unknown) => {
      // ELK follows the edges of a graph by recursion, and the engine refuses a call beyond its
      // stack with a RangeError of this message; its other RangeErrors are about lengths.
      if (error instanceof RangeError && /call stack/i.test(error.message)) {
        process.send?.({ tooDeep: true });
      } else {
        process.send?.({ error: error instanceof Error ? error.message : String(error) });
      }
    },
  );
});
process.on('disconnect', () => {
  process.exit(0);
});
process.send?.({ ready: true });
