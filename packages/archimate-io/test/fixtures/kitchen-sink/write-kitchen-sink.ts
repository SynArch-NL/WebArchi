// Writes the kitchen sink model as kitchen-sink.archimate next to this script:
//   node packages/archimate-io/test/fixtures/kitchen-sink/write-kitchen-sink.ts

import { writeFileSync } from 'node:fs';

import { writeArchimateFile } from '../../../src/index.ts';
import { buildKitchenSink } from './kitchen-sink.ts';

const { model, images } = buildKitchenSink();
const target = new URL('kitchen-sink.archimate', import.meta.url);
writeFileSync(target, writeArchimateFile(model, images));
console.log(`Wrote ${target.pathname}`);
