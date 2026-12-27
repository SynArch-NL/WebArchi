// The Open Group Exchange Format (iteration 17): the export of the demo model, validated by the
// app-api against the format's XSDs; its import; and a second round trip that changes nothing. And
// Archi's CSV files.

import { readFileSync } from 'node:fs';

import { DEMO_MODEL_ID } from '../../../packages/semantic-install/src/index.ts';
import { assert } from '../../../scripts/lib/smoke-runner.mjs';
import { ARCHI_TESTS } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/** Archi's sample of an exchange file. */
const SAMPLE = `${ARCHI_TESTS}/org.opengroup.archimate.xmlexchange.tests/testdata/Sample1.xml`;

/**
 * The steps of the exchange format and the CSV files.
 * @param {SmokeContext} context
 */
export async function exchangeSteps({ step, appApiUrl, readBudgetMs, clients: { admin }, models }) {
  await step('app-api exports the demo model as a valid exchange file', async () => {
    const { text, durationMs } = await models.exportExchange(admin, DEMO_MODEL_ID);
    assert(
      text.includes('<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/"'),
      'the export is no exchange file',
    );
    return `${text.length} characters in ${Math.round(durationMs)} ms`;
  });

  await step('an exchange file imports, and a second round trip changes nothing', async () => {
    const first = await models.exportExchange(admin, DEMO_MODEL_ID);
    const imported = await models.importModel(
      admin,
      new TextEncoder().encode(first.text),
      'Archisurance.xml',
    );
    assert(
      imported.response.status === 201,
      `the import answered HTTP ${imported.response.status}`,
    );
    assert(imported.json.counts.views === 17, `${imported.json.counts.views} views imported`);
    const second = await models.exportExchange(admin, imported.json.id);
    const again = await models.importModel(
      admin,
      new TextEncoder().encode(second.text),
      'Archisurance.xml',
    );
    assert(
      again.response.status === 201,
      `the second import answered HTTP ${again.response.status}`,
    );
    const third = await models.exportExchange(admin, again.json.id);
    assert(third.text === second.text, 'the third export differs from the second');
    return `import ${Math.round(imported.durationMs)} ms`;
  });

  await step("app-api exports the demo model as Archi's three CSV files in one zip", async () => {
    const response = await admin.fetch(
      `${appApiUrl}/api/models/${DEMO_MODEL_ID}/export?format=csv&prefix=demo-`,
      { signal: AbortSignal.timeout(readBudgetMs) },
    );
    assert(response.ok, `the CSV export answered HTTP ${response.status}`);
    assert(
      response.headers.get('content-type') === 'application/zip',
      `the export is ${response.headers.get('content-type')}`,
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder('latin1').decode(bytes);
    assert(bytes[0] === 0x50 && bytes[1] === 0x4b, 'the export is no zip');
    for (const name of ['demo-elements.csv', 'demo-relations.csv', 'demo-properties.csv']) {
      assert(text.includes(name), `the zip lacks ${name}`);
    }
    return `${bytes.length} bytes`;
  });

  await step('app-api refuses an exchange file that fails the XSDs', async () => {
    const sample = readFileSync(SAMPLE, 'utf8').replace(
      'xsi:type="BusinessRole"',
      'xsi:type="Nonsense"',
    );
    const { response, json } = await models.importModel(
      admin,
      new TextEncoder().encode(sample),
      'Sample1.xml',
    );
    assert(response.status === 400, `import answered HTTP ${response.status}`);
    assert(json.code === 'InvalidFile', `import answered ${json.code}`);
    assert(json.issues?.[0]?.code === 'SchemaViolation', 'no schema violation reported');
    return json.issues[0].message;
  });

  await step(
    'app-api refuses an exchange file with a DOCTYPE and an entity as a file, not as a failure',
    async () => {
      // The XML library cannot validate such a document and raises its base error class, which was
      // answered as HTTP 500 (issue #326).
      const sample = readFileSync(SAMPLE, 'utf8')
        .replace('<model ', '<!DOCTYPE model [<!ENTITY a "x">]>\n<model ')
        .replace('>Test</name>', '>&a;</name>');
      assert(sample.includes('&a;') && sample.includes('<!DOCTYPE'), 'the sample was not changed');
      // Named as an exchange file: by its content, a file with a DOCTYPE is taken for a model file,
      // whose reader refuses the DOCTYPE itself.
      const { response, json } = await admin.callJson(
        `${appApiUrl}/api/models/import?fileName=Entity.xml&format=exchange`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: new TextEncoder().encode(sample),
        },
      );
      assert(response.status === 400, `import answered HTTP ${response.status}`);
      assert(json.code === 'InvalidFile', `import answered ${json.code}`);
      assert(
        json.issues?.[0]?.code === 'SchemaViolation',
        `import reported ${JSON.stringify(json.issues).slice(0, 300)}`,
      );
      return json.issues[0].message;
    },
  );
}
