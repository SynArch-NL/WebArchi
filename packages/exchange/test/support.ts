import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import type { ArchimateModel } from '@webarchi/core';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);

/** A file of the test data of Archi's exchange tests. */
export function readArchiExchangeTestData(name: string): string {
  return readFileSync(
    new URL(`org.opengroup.archimate.xmlexchange.tests/testdata/${name}`, ARCHI_TESTS),
    'utf8',
  );
}

function load(url: URL): ArchimateModel {
  return loadArchimateFile(new Uint8Array(readFileSync(url))).model;
}

/** Archisurance as Archi's tests ship it, the demo model of the stacks. */
export function archisurance(): ArchimateModel {
  return load(
    new URL('com.archimatetool.testsupport/testdata/models/Archisurance.archimate', ARCHI_TESTS),
  );
}

/** The kitchen sink model that Archi 5.5 saved. */
export function kitchenSink(): ArchimateModel {
  return load(
    new URL(
      '../../archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
      import.meta.url,
    ),
  );
}

/** A counter of IDs, so that new objects get the same IDs in every run. */
export function sequentialIds(prefix = 'new-'): () => string {
  let count = 0;
  return () => `${prefix}${String(++count)}`;
}
