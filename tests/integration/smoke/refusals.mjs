// What the app-api refuses of a file or an operation, with the reason and in time: an ID that no
// address can name, a model that Archi's checker refuses, what nests too deep, an archive that
// declares or holds more than it may, a file that takes too long to read, and a view whose layout
// takes too much.

import { readFileSync } from 'node:fs';

import {
  MAX_OBJECT_DEPTH,
  serializeArchimateXml,
  writeArchimateFile,
} from '../../../packages/archimate-io/src/index.ts';
import {
  declaringEntries,
  deflatedArchive,
  sharedStreamArchive,
} from '../../../packages/archimate-io/testing/index.ts';
import {
  ARCHI_MODEL_VERSION,
  addDefaultFolders,
  createObject,
} from '../../../packages/core/src/index.ts';
import { nestedFoldersModel, nestedFoldersXml } from '../../../packages/core/testing/index.ts';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';
import { ARCHI_TESTS, MODEL_FILES } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The steps of the refusals.
 * @param {SmokeContext} context
 */
export async function refusalSteps({
  step,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  clients: { admin },
  models,
}) {
  await step(
    'app-api refuses an ID that no address can name, and carries one that needs escaping',
    async () => {
      /** @param {string} id */
      const modelFile = (id) =>
        new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Smoke IDs" id="id-smoke-ids" version="${ARCHI_MODEL_VERSION}">
  <folder name="Business" id="id-smoke-ids-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="${id}"/>
  </folder>
</archimate:model>`);
      // Issue #326: such an object was stored, and no route could reach it.
      for (const id of ['.', '..', 'a'.repeat(201)]) {
        const { response, json } = await models.importModel(admin, modelFile(id), 'Ids.archimate');
        assert(
          response.status === 400,
          `import of ${id.slice(0, 5)} answered HTTP ${response.status}`,
        );
        assert(json.code === 'ModelCheckFailed', `import answered ${json.code}`);
        assert(
          json.issues?.length === 1 && json.issues[0].code === 'InvalidIdentifier',
          `import reported ${JSON.stringify(json.issues).slice(0, 300)}`,
        );
      }
      // As long as an ID may be, of characters that an address and an IRI escape, some of them two
      // code units long: through Trilibre and back, and reached by its address.
      const start = 'a/b%2E#?é.';
      const id = `${start}${'😀'.repeat(200 - start.length)}`;
      const { response, json } = await models.importModel(admin, modelFile(id), 'Ids.archimate');
      assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
      const concept = await admin.fetch(
        `${appApiUrl}/api/models/${json.id}/concepts/${encodeURIComponent(id)}`,
        { signal: AbortSignal.timeout(readBudgetMs) },
      );
      assert(concept.status === 200, `the concept answered HTTP ${concept.status}`);
      assert(/** @type {any} */ (await concept.json()).id === id, 'the concept has another ID');
      const { bytes } = await models.exportModel(admin, json.id);
      assert(
        new TextDecoder().decode(bytes).includes(`id="${id}"`),
        'the export does not hold the ID',
      );
      // Half of a surrogate pair names no object: the request finds nothing, where building the
      // IRI failed before.
      /** @param {object} operation */
      const operate = async (operation) => {
        const { response: answer, json: body } = await admin.callJson(
          `${appApiUrl}/api/models/${json.id}/operations`,
          {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ dryRun: true, operation }),
          },
        );
        return { status: answer.status, code: body.code };
      };
      const half = await operate({
        type: 'createElement',
        folder: 'a\ud800',
        elementType: 'BusinessActor',
      });
      assert(
        half.status === 404 && half.code === 'ObjectNotFound',
        `an operation in a folder of half a character answered HTTP ${half.status} ${half.code}`,
      );
      const dot = await operate({
        type: 'createElement',
        folder: 'id-smoke-ids-business',
        elementType: 'BusinessActor',
        id: '..',
      });
      assert(
        dot.status === 400 && dot.code === 'InvalidObject',
        `creating an element with the ID .. answered HTTP ${dot.status} ${dot.code}`,
      );
      return `three IDs refused, one of 200 characters carried, ${half.code}, ${dot.code}`;
    },
  );

  await step(
    'app-api names an object stored with an ID that the import refuses, and gives it a new ID',
    async () => {
      // Issue #372: a model stored before the rule of issue #326 can hold such an ID. The restoring
      // form of changeId, which an inverse sends, gives the actor one through Trilibre; the
      // repair gives it a new ID, after which the export imports again, and the undo gives it back.
      const file = new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Smoke repair" id="id-smoke-repair" version="${ARCHI_MODEL_VERSION}">
  <folder name="Business" id="id-smoke-repair-business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="id-smoke-repair-actor"/>
    <element xsi:type="archimate:BusinessRole" name="Role" id="id-smoke-repair-role"/>
  </folder>
  <folder name="Relations" id="id-smoke-repair-relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="id-smoke-repair-assignment" source="id-smoke-repair-actor" target="id-smoke-repair-role"/>
  </folder>
  <folder name="Views" id="id-smoke-repair-views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="id-smoke-repair-view">
      <child xsi:type="archimate:DiagramObject" id="id-smoke-repair-object" archimateElement="id-smoke-repair-actor">
        <bounds x="10" y="10" width="120" height="55"/>
      </child>
    </element>
  </folder>
</archimate:model>`);
      const { response, json } = await models.importModel(admin, file, 'Repair.archimate');
      assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
      const model = json.id;
      /** @param {{ type: string } & Record<string, unknown>} operation */
      const operate = async (operation) => {
        const { response: answer, json: body } = await admin.callJson(
          `${appApiUrl}/api/models/${model}/operations`,
          { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ operation }) },
        );
        assert(
          answer.status === 200,
          `${operation.type} answered HTTP ${answer.status}: ${body.code}`,
        );
        return body;
      };
      const invalidIds = async () => {
        const { json: answer } = await admin.getJson(`${appApiUrl}/api/models/${model}/validation`);
        return answer.invalidIds;
      };
      const { json: actor } = await admin.getJson(
        `${appApiUrl}/api/models/${model}/concepts/id-smoke-repair-actor`,
      );
      await operate({
        type: 'changeId',
        target: { kind: 'concept', id: 'id-smoke-repair-actor' },
        id: 'a b',
        expected: actor.version,
        restore: true,
      });
      const named = await invalidIds();
      assert(
        named.length === 1 && named[0].id === 'a b' && named[0].problem === 'WhiteSpace',
        `the validation named ${JSON.stringify(named).slice(0, 300)}`,
      );
      const refused = await admin.fetch(`${appApiUrl}/api/models/${model}/export`, {
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(refused.status === 500, `the export answered HTTP ${refused.status}`);
      const repaired = await operate({
        type: 'changeId',
        target: { kind: 'concept', id: 'a b' },
        id: 'id-smoke-repaired',
        expected: named[0].version,
      });
      assert((await invalidIds()).length === 0, 'the validation still names an object');
      const { json: view } = await admin.getJson(
        `${appApiUrl}/api/models/${model}/views/id-smoke-repair-view`,
      );
      assert(JSON.stringify(view).includes('"id-smoke-repaired"'), 'the view shows no new ID');
      const { bytes } = await models.exportModel(admin, model);
      const again = await models.importModel(admin, bytes, 'Repaired.archimate');
      assert(
        again.response.status === 201,
        `the export imported with HTTP ${again.response.status}`,
      );
      await operate(repaired.inverse);
      const back = await invalidIds();
      assert(back.length === 1 && back[0].id === 'a b', 'the undo did not give the ID back');
      // Both models are deleted by the last step, with every model that the suite imported.
      return 'named, repaired, exported and imported again, and undone';
    },
  );

  await step("app-api refuses a model that Archi's model checker refuses", async () => {
    const file = MODEL_FILES.edgeCases;
    const { response, json } = await models.importModel(admin, readFileSync(file.path), file.name);
    assert(response.status === 400, `import answered HTTP ${response.status}`);
    assert(json.code === 'ModelCheckFailed', `import answered ${json.code}`);
    assert(json.issues?.length > 0, 'no model checker report');
    return `${json.issues.length} problems reported`;
  });

  await step(
    'app-api refuses a model file that nests deeper than the readers take, at once',
    async () => {
      // The file of issue #290: a hundred thousand nested folders, which kept the app-api busy for
      // most of a minute before the readers' limit (`MAX_XML_DEPTH`).
      const file = new TextEncoder().encode(nestedFoldersXml(100_000));
      const started = Date.now();
      const { response, json } = await models.importModel(admin, file, 'Deep.archimate');
      const took = Date.now() - started;
      assert(response.status === 400, `import answered HTTP ${response.status}`);
      assert(json.code === 'InvalidFile', `import answered ${json.code}`);
      assert(
        json.issues?.[0]?.code === 'NestingTooDeep' && json.message === json.issues[0].message,
        `import reported ${JSON.stringify({ message: json.message, issue: json.issues?.[0] })}`,
      );
      assert(took < 5000, `the refusal took ${took} ms`);
      return `${json.message} (${took} ms)`;
    },
  );

  await step(
    'app-api keeps the objects of a model within the depth at which its export opens again',
    async () => {
      // Issue #360: an edit that would leave an object deeper in the model's file than
      // `MAX_OBJECT_DEPTH` is refused, so that every object takes its parts within the 256 levels of
      // a file, in both export formats. The model holds folders inside one another down to a level
      // above that, and an element, which an exchange file needs.
      const folders = MAX_OBJECT_DEPTH - 3;
      const model = nestedFoldersModel(folders);
      const business = model.folders.find((folder) => folder.type === 'business');
      const elements = /** @type {any[] | undefined} */ (business?.elements);
      elements?.push(createObject('BusinessActor', { id: 'smoke-actor', name: 'Actor' }));
      const file = new TextEncoder().encode(serializeArchimateXml(model));
      const { response, json } = await models.importModel(admin, file, 'Deep.archimate');
      assert(response.status === 201, `import answered HTTP ${response.status}: ${json.code}`);
      /** @param {object} operation */
      const operate = async (operation) => {
        const { response: answer, json: body } = await admin.callJson(
          `${appApiUrl}/api/models/${json.id}/operations`,
          { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ operation }) },
        );
        return { status: answer.status, ...body };
      };
      const fits = await operate({
        type: 'createFolder',
        parent: `nested-${String(folders)}`,
        id: 'smoke-deepest',
      });
      assert(fits.status === 200, `a folder at the deepest place answered HTTP ${fits.status}`);
      const deeper = await operate({
        type: 'createFolder',
        parent: 'smoke-deepest',
        id: 'smoke-x',
      });
      assert(
        deeper.status === 400 && deeper.code === 'NestingTooDeep',
        `a folder a level deeper answered HTTP ${deeper.status} ${deeper.code}`,
      );
      const { bytes } = await models.exportModel(admin, json.id);
      const again = await models.importModel(admin, bytes, 'Deep again.archimate');
      assert(
        again.response.status === 201,
        `the export imported again answered HTTP ${again.response.status}: ${again.json.code}`,
      );
      const exchange = await models.exportExchange(admin, json.id);
      const exchangeAgain = await models.importModel(
        admin,
        new TextEncoder().encode(exchange.text),
        'Deep.xml',
      );
      assert(
        exchangeAgain.response.status === 201,
        `the exchange export imported again answered HTTP ${exchangeAgain.response.status}: ` +
          `${exchangeAgain.json.code}`,
      );
      return deeper.message;
    },
  );

  await step(
    'app-api refuses an archive that declares more than the import takes when unpacked, at once',
    async () => {
      // Archi's zipped test model, some kilobytes, whose model.xml declares 3 GiB in the archive's
      // directory (issue #294): the app-api goes by the declaration, and refuses the archive before
      // it unpacks or reads the entry. Its limit is the one on the file itself, 32 MiB by default.
      const file = new Uint8Array(
        readFileSync(
          `${ARCHI_TESTS}/com.archimatetool.editor.tests/testdata/models/model_zipped.archimate`,
        ),
      );
      const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
      const entry = new TextEncoder().encode('model.xml');
      let declared = false;
      for (let at = 0; at + 46 + entry.length <= file.length; at++) {
        // A header of the central directory (PK 1 2) for the entry of this name.
        if (
          view.getUint32(at, true) === 0x02014b50 &&
          view.getUint16(at + 28, true) === entry.length &&
          entry.every((byte, index) => file[at + 46 + index] === byte)
        ) {
          view.setUint32(at + 24, 3 * 1024 * 1024 * 1024, true);
          declared = true;
        }
      }
      assert(declared, 'the archive has no entry model.xml');
      const started = Date.now();
      const { response, json } = await models.importModel(admin, file, 'Declared.archimate');
      const took = Date.now() - started;
      assert(response.status === 400, `import answered HTTP ${response.status}`);
      assert(json.code === 'InvalidFile', `import answered ${json.code}`);
      assert(
        json.issues?.[0]?.code === 'ArchiveTooLarge' && json.message === json.issues[0].message,
        `import reported ${JSON.stringify({ message: json.message, issue: json.issues?.[0] })}`,
      );
      assert(
        json.message === 'The archive is larger than 33554432 bytes when unpacked.',
        `import reported ${json.message}`,
      );
      assert(took < 5000, `the refusal took ${took} ms`);
      return `${json.message} (${file.length} bytes, ${took} ms)`;
    },
  );

  await step(
    'app-api bounds the work of reading an upload, and reads it while it answers other requests',
    async () => {
      // Issue #358. An archive whose entries name one stream of 64 MiB while each declares no
      // bytes, and one whose directory declares four billion entries, some kilobytes and a hundred
      // bytes: refused at once, where they cost seconds to minutes.
      const inflating = sharedStreamArchive({
        files: {
          'model.xml': new TextEncoder().encode(serializeArchimateXml(nestedFoldersModel(1))),
        },
        shared: Array.from({ length: 40 }, (_, index) => `images/${index}.png`),
        content: new Uint8Array(64 * 1024 * 1024),
        declared: 0,
      });
      let started = Date.now();
      let { response, json } = await models.importModel(admin, inflating, 'Inflating.archimate');
      const inflatingTook = Date.now() - started;
      assert(response.status === 400, `the inflating archive answered HTTP ${response.status}`);
      assert(
        json.code === 'InvalidFile' &&
          json.issues?.[0]?.code === 'ArchiveError' &&
          /holds more than the 0 bytes it declares$/.test(json.issues[0].message),
        `the inflating archive answered ${JSON.stringify({ code: json.code, issue: json.issues?.[0] })}`,
      );
      assert(inflatingTook < 5000, `the refusal took ${inflatingTook} ms`);
      started = Date.now();
      ({ response, json } = await models.importModel(
        admin,
        declaringEntries(2 ** 32 - 1),
        'Declaring.archimate',
      ));
      const declaringTook = Date.now() - started;
      assert(response.status === 400, `the declaring archive answered HTTP ${response.status}`);
      assert(
        json.code === 'InvalidFile' &&
          json.issues?.[0]?.code === 'ArchiveTooLarge' &&
          json.message === 'The archive has more than 10000 entries.',
        `the declaring archive answered ${JSON.stringify({ code: json.code, message: json.message })}`,
      );
      assert(declaringTook < 5000, `the refusal took ${declaringTook} ms`);
      // A model file at the limit on a file, 32 MiB, and at the nesting limit, an archive of some
      // tens of kilobytes whose reading takes most of a minute: read in the app-api's reading
      // process, refused after its budget of 5 s, while the health route is answered.
      const head =
        '<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
        'xmlns:archimate="http://www.archimatetool.com/archimate" name="Deep" id="m-deep" version="5.0.0">';
      const open = '<a>'.repeat(254);
      const close = '</a>'.repeat(254);
      const room = 32 * 1024 * 1024 - head.length - open.length - close.length - 100;
      const file = deflatedArchive({
        'model.xml': new TextEncoder().encode(
          `${head}${open}${'<a/>'.repeat(Math.floor(room / 4))}${close}</archimate:model>`,
        ),
      });
      started = Date.now();
      /** @type {number | undefined} */
      let readingAnswered;
      const reading = models.importModel(admin, file, 'Deep.archimate').then((answer) => {
        readingAnswered = Date.now();
        return answer;
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      const health = await admin.getJson(`${appApiUrl}/api/health`);
      const healthTook = Date.now() - started;
      assert(health.response.status === 200, `the health route answered ${health.response.status}`);
      // Answered while the file was read: before the import, and well within the reading's budget.
      assert(readingAnswered === undefined, 'the health route was answered after the import');
      assert(healthTook < 2500, `the health route waited ${healthTook} ms for the reading`);
      ({ response, json } = await reading);
      const readingTook = (readingAnswered ?? Date.now()) - started;
      assert(response.status === 503, `the file at the limits answered HTTP ${response.status}`);
      assert(json.code === 'FileReadTimeout', `the file at the limits answered ${json.code}`);
      assert(readingTook >= 4900 && readingTook < 15_000, `the refusal took ${readingTook} ms`);
      return `inflating archive refused in ${inflatingTook} ms, declaring archive in ${declaringTook} ms; the file at the limits (${file.length} bytes) refused after ${readingTook} ms, the health route answered after ${healthTook} ms`;
    },
  );

  await step(
    'app-api refuses a generated view whose layout takes more than it may, and lays out the next',
    async () => {
      // A chain of 500 business actors with 501 more associations that reach far along it (issue
      // #294): its layout takes most of a minute and gigabytes. The layout runs in a process of
      // its own with a limit on its memory and its time; which of the two ends it depends on the
      // machine. The app-api answers the refusal, and the layout of the next view.
      const count = 500;
      /** @param {number} index */
      const actor = (index) => `id-smoke-slow-${index}`;
      const empty = addDefaultFolders(
        createObject('ArchimateModel', { id: 'id-smoke-slow-layout', name: 'Smoke slow layout' }),
      );
      const model = {
        ...empty,
        version: ARCHI_MODEL_VERSION,
        folders: empty.folders.map((folder) => ({
          ...folder,
          elements:
            folder.type === 'business'
              ? Array.from({ length: count }, (_, index) =>
                  createObject('BusinessActor', { id: actor(index), name: `Actor ${index}` }),
                )
              : folder.type === 'relations'
                ? Array.from({ length: 2 * count }, (_, index) =>
                    createObject('AssociationRelationship', {
                      id: `id-smoke-slow-r${index}`,
                      source: actor(index < count - 1 ? index : (index * 7) % (count / 4)),
                      target: actor(
                        index < count - 1 ? index + 1 : count - 1 - ((index * 11) % (count / 4)),
                      ),
                    }),
                  )
                : folder.elements,
        })),
      };
      const { response: imported, json: created } = await admin.callJson(
        `${appApiUrl}/api/models/import?fileName=SlowLayout.archimate`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: writeArchimateFile(model),
        },
      );
      assert(imported.status === 201, `import answered HTTP ${imported.status}: ${created.code}`);
      return withCleanUp(
        async () => {
          /** @param {readonly string[]} elements */
          const generate = (elements) =>
            admin.callJson(`${appApiUrl}/api/models/${created.id}/operations`, {
              method: 'POST',
              headers: JSON_HEADERS,
              body: JSON.stringify({
                dryRun: true,
                operation: {
                  type: 'generateView',
                  elements,
                  viewpoint: '',
                  name: 'Smoke slow layout',
                  allConnections: true,
                },
              }),
            });
          const started = Date.now();
          const refused = await generate(Array.from({ length: count }, (_, index) => actor(index)));
          const took = Date.now() - started;
          assert(
            refused.response.status === 503 &&
              ['LayoutOutOfMemory', 'LayoutTimeout'].includes(refused.json.code),
            `the large view answered HTTP ${refused.response.status}: ${refused.json.code ?? ''}`,
          );
          assert(
            refused.json.message.startsWith('The view would hold 500 objects and 1000 connections'),
            `the refusal says: ${refused.json.message}`,
          );
          const next = await generate([actor(0)]);
          assert(
            next.response.status === 200,
            `the next view answered HTTP ${next.response.status}: ${next.json.code ?? ''}`,
          );
          return `${refused.json.code} after ${took} ms`;
        },
        async () => {
          const deleted = await admin.fetch(`${appApiUrl}/api/models/${created.id}`, {
            method: 'DELETE',
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(deleted.status === 204, `deleting the model answered HTTP ${deleted.status}`);
        },
      );
    },
  );
}
