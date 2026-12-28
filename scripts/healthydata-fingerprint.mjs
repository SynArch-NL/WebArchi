// Prints the fingerprint of a stack's whole dataset (`datasetFingerprint` of
// tests/integration/smoke/read-smoke.mjs: the number of triples, the highest triple ID, and a
// SHA-256 of all triple IDs), read with the test scripts' client certificate, which HealthyData
// requires since W5d (taken again from the stack's sidecar when due). Reads only; for the steps of a
// rollout that compare the dataset before and after.
//
//   pnpm healthydata:fingerprint -- preview      (or test; default preview)

import { datasetFingerprint } from '../tests/integration/smoke/read-smoke.mjs';
import { healthyDataAccess, trustStackRoot } from './lib/healthydata-access.mjs';
import { STACKS } from './lib/healthydata.mjs';

const [stackName = 'preview', ...rest] = process.argv.slice(2).filter((arg) => arg !== '--');
// The production stack and the demo have no client for the scripts on their host (#137, #286).
if (!['preview', 'test'].includes(stackName) || rest.length > 0) {
  console.error('Usage: node scripts/healthydata-fingerprint.mjs [preview|test]');
  process.exit(2);
}

const access = healthyDataAccess(stackName);
trustStackRoot(access);
const certificate = access.openCertificate();
try {
  if (certificate === undefined) {
    throw new Error(
      `the test scripts have no client certificate for ${STACKS[/** @type {'preview' | 'test'} */ (stackName)].project}` +
        (access.problem === undefined ? '' : `: ${access.problem}`),
    );
  }
  const fingerprint = await datasetFingerprint(access.url, {
    fetch: (url, init) => fetch(url, { ...init, dispatcher: certificate.dispatcher() }),
  });
  console.log(JSON.stringify(fingerprint));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await certificate?.close();
}
