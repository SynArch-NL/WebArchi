// The cost of reading an uploaded file is bounded on every route that takes one (issue #358): the
// import of a model, the import of a template, and the import into a model. An archive whose
// entries hold more than they declare, and one whose directory declares more entries than the
// readers take, are refused within moments, where they cost seconds to minutes; the file is read
// in a process of its own, within a budget, while the app-api answers other requests; and a model
// that no dataset can hold is refused where it is read, before it reaches the thread of the
// requests.

import { MAX_ARCHIVE_ENTRIES, MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { declaringEntries, sharedStreamArchive } from '@webarchi/archimate-io/testing';
import { createModel, MAX_IMAGE_BYTES } from '@webarchi/core';
import { MEMORY_CAPABILITIES } from '@webarchi/healthydata-client/testing';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { IMPORT_MAX_BYTES, operationsApp, type OperationsApp } from './operations-app.ts';

/**
 * The budget of a reading of the forged archives and of the file that runs out its budget: the
 * app-api's is 5 s (`READ_BUDGET_MS`, ADR-0010), which a test of three routes would wait three
 * times.
 *
 * It is also what bounds the refusal of a forged archive on a route, without a clock of the test's
 * own (issue #460): the reading process measures the budget from the moment it is ready, so
 * neither the start of the process nor the wait for it counts, and a reading past it is answered
 * `FileReadTimeout`, not the archive's problem. The refusals take some tens of milliseconds, far
 * within it also on a loaded machine; a refusal that came only after seconds of work, as when all
 * forty entries were inflated to the end of their stream (0.14 s each) or four billion entries
 * walked, crosses it. A smaller excess, such as the first entry alone inflated to its end before
 * its declared size is checked, stays within the budget: the test of the reader catches it by the
 * bytes that it inflates (`packages/archimate-io/test/archive-work.test.ts`). A clock around the
 * request counted the start of the process too, which a loaded machine took past two seconds.
 */
const BUDGET_MS = 1_000;
/**
 * The processor time that the thread of the requests may spend on a request whose file is read
 * elsewhere: measured at some 10 to 40 ms, also on a loaded machine (issue #460).
 */
const HELD_PROCESSOR_MS = 300;

const HEAD =
  '<?xml version="1.0" encoding="UTF-8"?>\n<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:archimate="http://www.archimatetool.com/archimate" name="Upload" id="m-upload" version="5.0.0">';
const MODEL = strToU8(`${HEAD}<folder name="Views" id="fv" type="diagrams"/></archimate:model>`);
const MANIFEST = strToU8('<manifest type="model"><name>T</name></manifest>');

/** A template with the given model file. */
const templateOf = (modelFile: Uint8Array) =>
  zipSync({ 'manifest.xml': MANIFEST, 'model.archimate': modelFile });

/**
 * A model file of two actors, their relationship, and a view that shows them with `connections`
 * connections, which every figure where they end, `figures` figures with one ID, lists `times`
 * times.
 */
function listing(times: number, { connections = 1, figures = 1 } = {}): Uint8Array {
  const figure = (id: string, element: string, x: number, inner: string, more = '') =>
    `<child xsi:type="archimate:DiagramObject" id="${id}"${more} archimateElement="${element}">` +
    `<bounds x="${String(x)}" y="0" width="120" height="55"/>${inner}</child>`;
  const ids = Array.from({ length: connections }, (_, index) => `c${String(index)}`);
  const sources = ids
    .map(
      (id) =>
        `<sourceConnection xsi:type="archimate:Connection" id="${id}" source="o1" target="o2" ` +
        'archimateRelationship="r1"/>',
    )
    .join('');
  const listed = ` targetConnections="${Array.from({ length: times }, () => ids.join(' ')).join(' ')}"`;
  return zipSync(
    {
      'model.xml': strToU8(
        `${HEAD}<folder name="Business" id="fb" type="business">` +
          '<element xsi:type="archimate:BusinessActor" name="A" id="a1"/>' +
          '<element xsi:type="archimate:BusinessActor" name="B" id="a2"/></folder>' +
          '<folder name="Relations" id="fr" type="relations">' +
          '<element xsi:type="archimate:AssociationRelationship" id="r1" source="a1" target="a2"/>' +
          '</folder><folder name="Views" id="fv" type="diagrams">' +
          '<element xsi:type="archimate:ArchimateDiagramModel" name="V" id="v1">' +
          figure('o1', 'a1', 0, sources) +
          figure('o2', 'a2', 200, '', listed).repeat(figures) +
          '</element></folder></archimate:model>',
      ),
    },
    { level: 9 },
  );
}

/** The app whose readings have the budget of {@link BUDGET_MS}. */
let context: OperationsApp | undefined;
/**
 * The app with the app-api's own limits of a reading, for the files that are read to their end:
 * a loaded machine took them past the budget of 1 s, which answered `FileReadTimeout` where the
 * test expects what the reading finds (issue #460).
 */
let roomy: OperationsApp | undefined;

function app(of: OperationsApp | undefined = context) {
  if (of === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return of.app;
}

beforeAll(async () => {
  context = await operationsApp([['m1', createModel('Target')]], {
    readingLimits: { budgetMs: BUDGET_MS },
  });
  roomy = await operationsApp([['m1', createModel('Target')]]);
  // Building an app loads the app-api's modules and fills its store, which takes seconds on a
  // loaded machine; the timeout guards only against a build that never ends.
}, 30_000);

afterAll(async () => {
  await context?.app.close();
  await roomy?.app.close();
});

/** The three routes that take a file, each with what it is sent for a model file. */
const ROUTES = [
  { name: 'the import of a model', url: '/api/models/import', body: (file: Uint8Array) => file },
  { name: 'the import of a template', url: '/api/templates/import', body: templateOf },
  {
    name: 'the import into a model',
    url: '/api/models/m1/import',
    body: (file: Uint8Array) => file,
  },
] as const;

function post(url: string, file: Uint8Array, to = app()) {
  return to.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/octet-stream' },
    payload: Buffer.from(file),
  });
}

// The first reading of this file starts the reading process, which takes seconds on a loaded
// machine, and each test makes several readings: the default timeout of 5 s was crossed while the
// code was correct (issue #460). The timeout guards only against a reading that never ends; the
// budget of a reading (`BUDGET_MS`) is what bounds its work.
describe('the work of reading an uploaded archive (#358)', { timeout: 60_000 }, () => {
  it('refuses an archive whose entries hold more than they declare, on every route, at once', async () => {
    const stored = context?.healthyData.stored().length;
    // Forty entries that each declare no bytes and name one stream of 64 MiB, some tens of
    // kilobytes: before, each was inflated to the end of the stream, 0.14 s an entry, and stored.
    const forged = sharedStreamArchive({
      files: { 'model.xml': MODEL },
      shared: Array.from({ length: 40 }, (_, index) => `images/${String(index)}.png`),
      content: new Uint8Array(64 * 1024 * 1024),
      declared: 0,
    });
    expect(forged.length).toBeLessThan(100_000);
    const problem = {
      code: 'ArchiveError',
      message:
        'The zip archive cannot be read: the entry images/0.png holds more than the 0 bytes it declares',
    };
    for (const route of ROUTES) {
      // Refused for its problem within the budget of the reading (`BUDGET_MS`).
      const response = await post(route.url, route.body(forged));
      expect(response.statusCode, route.name).toBe(400);
      expect(response.json(), route.name).toMatchObject({
        code: 'InvalidFile',
        message:
          route.url === '/api/templates/import'
            ? 'The model of the template is no model that Archi opens'
            : 'The file is no model that Archi opens',
        issues: [problem],
      });
    }
    // A template whose own entry holds more than it declares, as a model and as a template.
    const template = sharedStreamArchive({
      files: { 'manifest.xml': MANIFEST },
      shared: ['model.archimate'],
      content: new Uint8Array(64 * 1024 * 1024),
      declared: 10,
    });
    const message =
      'The template cannot be read: the entry model.archimate holds more than the 10 bytes it declares';
    for (const url of ['/api/models/import', '/api/templates/import']) {
      const response = await post(url, template);
      expect(response.statusCode, url).toBe(400);
      expect(response.json(), url).toMatchObject({
        code: 'InvalidFile',
        message,
        issues: [{ code: 'NotATemplate', message }],
      });
    }
    expect(context?.healthyData.stored()).toHaveLength(stored ?? -1);
  });

  it('refuses an archive that declares more entries than it may, before walking them', async () => {
    // A hundred bytes that declare four billion entries: before, the detection of a template and
    // the readers walked them one by one, 0.35 s for every million.
    const forged = declaringEntries(2 ** 32 - 1);
    expect(forged.length).toBeLessThan(200);
    const archive = `The archive has more than ${String(MAX_ARCHIVE_ENTRIES)} entries.`;
    const template = `The template has more than ${String(MAX_ARCHIVE_ENTRIES)} entries.`;
    const answers = [
      ['/api/models/import', 'ArchiveTooLarge', archive],
      ['/api/templates/import', 'TemplateTooLarge', template],
      ['/api/models/m1/import', 'ArchiveTooLarge', archive],
    ] as const;
    for (const [url, code, message] of answers) {
      // Refused for its count within the budget of the reading (`BUDGET_MS`).
      const response = await post(url, forged);
      expect(response.statusCode, url).toBe(400);
      // WebArchi's own limit: the answer says it, not that Archi cannot open the file.
      expect(response.json(), url).toMatchObject({
        code: 'InvalidFile',
        message,
        issues: [{ code, message }],
      });
    }
    // The model file inside a template is held to the limit by its own reader.
    const nested = await post('/api/templates/import', templateOf(forged));
    expect(nested.json()).toMatchObject({ code: 'InvalidFile', message: archive });
  });
});

// Each test reads files of up to the file limit, on every route, in a reading process, and the
// last three to their end in the app with the app-api's own budget (5 s): on a loaded machine that
// takes seconds, past the default timeout of 5 s, while the code is correct (issue #460). Their
// timeouts of 60 s guard only against a reading that never ends; the budget of each reading bounds
// its work, and the readings of a test take less than a minute at their budgets.
describe('the reading of an uploaded file off the thread of the requests (#358)', () => {
  it(
    'answers other requests while a file at the file limit and the nesting limit is read, and refuses it after its budget',
    { timeout: 60_000 },
    async () => {
      const stored = context?.healthyData.stored().length;
      // 32 MiB of empty elements at the nesting limit, an archive of some tens of kilobytes:
      // read on the thread of the requests, it held every request for 19 s (ADR-0010).
      const open = '<a>'.repeat(MAX_XML_DEPTH - 2);
      const close = '</a>'.repeat(MAX_XML_DEPTH - 2);
      const room = IMPORT_MAX_BYTES - HEAD.length - open.length - close.length - 100;
      const file = zipSync(
        {
          'model.xml': strToU8(
            `${HEAD}${open}${'<a/>'.repeat(Math.floor(room / 4))}${close}</archimate:model>`,
          ),
        },
        { level: 9 },
      );
      expect(file.length).toBeLessThan(64 * 1024);
      // The reading process started and every route's modules loaded before the measurement
      // below, by a file that each route refuses: the first reading costs this process most of a
      // second of its own processor time.
      for (const route of ROUTES) {
        expect((await post(route.url, route.body(MODEL.subarray(0, 10)))).statusCode).toBe(400);
      }
      for (const route of ROUTES) {
        const started = performance.now();
        const processor = process.cpuUsage();
        let importAnswered: number | undefined;
        const importing = post(route.url, route.body(file)).then((response) => {
          importAnswered = performance.now();
          return response;
        });
        // Another request, sent while the file is read.
        await new Promise((resolve) => setTimeout(resolve, 200));
        const health = await app().inject({ method: 'GET', url: '/api/health' });
        // Answered while the file is still read: by the order of the answers, not by a clock, which
        // a loaded machine stretches (issue #460). On the thread of the requests the reading held
        // the other request until its end.
        expect(health.statusCode, route.name).toBe(200);
        expect(importAnswered, route.name).toBeUndefined();

        const response = await importing;
        // Nor held before the file was handed to the reading process: work on the thread of the
        // requests is processor time of this process, where the reading is another's. The order
        // above would not show a hold that ends within the budget of the reading, as the other
        // request is answered then while the file is read. Processor time, not the clock, which a
        // loaded machine stretches (issue #460): measured at some 10 to 40 ms, also beside a
        // process that spins on every processor. The bound is about ten times that, well below a
        // hold that the order above lets through (up to the budget of the reading).
        const { user, system } = process.cpuUsage(processor);
        expect((user + system) / 1000, route.name).toBeLessThan(HELD_PROCESSOR_MS);
        const took = (importAnswered ?? Number.NaN) - started;
        expect(response.statusCode, route.name).toBe(503);
        expect(response.json(), route.name).toMatchObject({
          code: 'FileReadTimeout',
          message:
            'The file was not read within 1 s, the time that the reading of an uploaded file may take',
        });
        // Refused at the budget, long before the reading would have ended: it held the thread of
        // the requests for 19 s. The time around the request also holds the start of the reading
        // process, which the budget does not count and a loaded machine takes seconds for, so the
        // bound leaves 10 s for it (issue #460).
        expect(took, route.name).toBeGreaterThanOrEqual(BUDGET_MS - 1);
        expect(took, route.name).toBeLessThan(BUDGET_MS + 10_000);
      }
      expect(context?.healthyData.stored()).toHaveLength(stored ?? -1);
    },
  );

  it(
    'refuses a model that no dataset holds where it reads it, on every route',
    { timeout: 60_000 },
    async () => {
      const stored = roomy?.healthyData.stored().length;
      // 45,000 business actors, five triples each: more than the budget of 200,000 of this app's
      // store. Before, the import mapped the whole model on the thread of the requests before the
      // store refused it, and the import into a model merged it into the model first.
      const elements = Array.from(
        { length: 45_000 },
        (_, index) =>
          `<element xsi:type="archimate:BusinessActor" name="a" id="e${String(index)}"/>`,
      ).join('');
      const file = (more: { business?: string; views?: string; images?: Zippable } = {}) =>
        zipSync(
          {
            'model.xml': strToU8(
              `${HEAD}<folder name="Business" id="fb" type="business">${more.business ?? ''}` +
                `${elements}</folder><folder name="Views" id="fv" type="diagrams">` +
                `${more.views ?? ''}</folder></archimate:model>`,
            ),
            ...more.images,
          },
          { level: 9 },
        );
      // Also when the mapping refuses the model for something else, which it finds before the
      // end: a used image above 8 MiB, or an ID with a space, which Archi reads and which only an
      // import into a model takes from a file (Archi's model checker refuses it in a new model or
      // template). Before, such a model was not counted, and reached the thread of the requests.
      const files = {
        'the model': { bytes: file(), routes: ROUTES },
        'a used image above 8 MiB': {
          bytes: file({
            views:
              '<element xsi:type="archimate:ArchimateDiagramModel" name="V" id="v1">' +
              '<child xsi:type="archimate:DiagramModelImage" id="i1" imagePath="images/big.png">' +
              '<bounds x="0" y="0" width="10" height="10"/></child></element>',
            images: { 'images/big.png': new Uint8Array(MAX_IMAGE_BYTES + 1) },
          }),
          routes: ROUTES,
        },
        'an ID that no object can have': {
          bytes: file({ business: '<element xsi:type="archimate:BusinessActor" id="a b"/>' }),
          routes: ROUTES.filter((route) => route.url === '/api/models/m1/import'),
        },
        // A model of some ten objects whose one connection its target lists 250,000 times, in a
        // file of some kilobytes: the mapping stores the list as the place of the connection, so
        // its length was no part of the count, and the import into a model took the whole list
        // in and ran over it (15 million entries held the thread of the requests for 2 s).
        'one connection listed 250,000 times': {
          bytes: listing(250_000),
          routes: ROUTES,
        },
        // 500 figures with one ID, each listing the same 500 connections that end there: the
        // mapping keeps one list per ID, so the lists after the first were not counted, and the
        // import into a model took them in and ran over them (3,300 such figures held the thread
        // of the requests for 1.9 s). A new model or template refuses the ID by the model check.
        'figures that share an ID, each listing the connections that end there': {
          bytes: listing(1, { connections: 500, figures: 500 }),
          routes: ROUTES.filter((route) => route.url === '/api/models/m1/import'),
        },
      };
      for (const [what, { bytes, routes }] of Object.entries(files)) {
        for (const route of routes) {
          const response = await post(route.url, route.body(bytes), app(roomy));
          expect(response.statusCode, `${what}, ${route.name}`).toBe(413);
          expect(response.json(), `${what}, ${route.name}`).toMatchObject({
            code: 'ModelAboveCapacity',
            message: expect.stringMatching(
              /^The model of the file has \d+ triples; a dataset holds at most 200000 in all$/,
            ) as unknown,
          });
        }
      }
      expect(roomy?.healthyData.stored()).toHaveLength(stored ?? -1);
      // Within the budget the same model is imported: the count bounds the list.
      expect((await post('/api/models/import', listing(1_000), app(roomy))).statusCode).toBe(201);
    },
  );

  it(
    "refuses a model above HealthyData's own limit where it reads it, when that is below the budget",
    { timeout: 60_000 },
    async () => {
      // The store writes at most the lower of its budget, 200,000 triples in this app, and
      // HealthyData's own limit. The reading checked the budget alone, so a model between the two
      // was read, taken in, and mapped or merged on the thread of the requests before the store
      // refused it.
      const lower = await operationsApp([['m1', createModel('Target')]], {
        capabilities: {
          ...MEMORY_CAPABILITIES,
          limits: { ...MEMORY_CAPABILITIES.limits, maxDataTriples: 100_000 },
        },
      });
      try {
        const stored = lower.healthyData.stored().length;
        // 30,000 business actors, five triples each.
        const elements = Array.from(
          { length: 30_000 },
          (_, index) =>
            `<element xsi:type="archimate:BusinessActor" name="a" id="e${String(index)}"/>`,
        ).join('');
        const file = zipSync(
          {
            'model.xml': strToU8(
              `${HEAD}<folder name="Business" id="fb" type="business">${elements}</folder>` +
                '<folder name="Views" id="fv" type="diagrams"/></archimate:model>',
            ),
          },
          { level: 9 },
        );
        for (const route of ROUTES) {
          const response = await lower.app.inject({
            method: 'POST',
            url: route.url,
            headers: { 'content-type': 'application/octet-stream' },
            payload: Buffer.from(route.body(file)),
          });
          expect(response.statusCode, route.name).toBe(413);
          expect(response.json(), route.name).toMatchObject({
            code: 'ModelAboveCapacity',
            message: expect.stringMatching(
              /^The model of the file has \d+ triples; a dataset holds at most 100000 in all$/,
            ) as unknown,
          });
        }
        expect(lower.healthyData.stored()).toHaveLength(stored);
      } finally {
        await lower.app.close();
      }
    },
  );

  it(
    'answers the first problems and warnings of a file, and how many more there are',
    { timeout: 60_000 },
    async () => {
      // Some kilobytes whose every element is a feature that a model lacks, one warning each: the
      // warnings crossed from the reading process and into the answer, millions of them from a file
      // of some kilobytes, all on the thread of the requests.
      const unknown = (end: string) =>
        zipSync({ 'model.xml': strToU8(`${HEAD}${'<a/>'.repeat(20_000)}${end}`) }, { level: 9 });
      const notListed = (count: number, kind: string) => ({
        code: 'IssuesNotListed',
        message: `${String(count)} more ${kind} are not listed`,
      });
      const accepted = await post('/api/models/import', unknown('</archimate:model>'), app(roomy));
      expect(accepted.statusCode).toBe(201);
      const { warnings } = accepted.json<{ warnings: unknown[] }>();
      expect(warnings).toHaveLength(101);
      expect(warnings.at(-1)).toEqual(notListed(19_900, 'warnings'));
      // A file that is refused, its error first, on every route.
      for (const route of ROUTES) {
        const refused = await post(route.url, route.body(unknown('')), app(roomy));
        expect(refused.statusCode, route.name).toBe(400);
        const { issues } = refused.json<{ issues: { code: string }[] }>();
        expect(issues, route.name).toHaveLength(101);
        expect(issues[0]?.code, route.name).toBe('XmlError');
        expect(issues.at(-1), route.name).toEqual(notListed(19_901, 'problems'));
      }
    },
  );
});
