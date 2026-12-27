// Mutation measurements on the webarchi-smoke stack (iteration 9, workset 16; docs/testing.md):
// the duration of every kind of operation of ADR-0014 and of its inverse, against the editor's
// mutation budget (below 1 s), on an imported copy of Archisurance and on the largest generated
// model within the capacity budget (about 197,000 triples). Includes a delete of the element with
// the most relationships, the duplicate of the largest view and its delete, a compound of ten
// renames, the paste of the largest view into itself and into an empty view, a generated view for
// the element with the most relationships (iteration 14), specializations and images added,
// changed, and deleted (iteration 15), and the delete of each model. Not part of the smoke suite:
// the import of the large model takes about a minute. Starts from a clean smoke stack, which is
// rebuilt afterwards:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:mutations'
//
// Every operation is measured one at a time, followed by its inverse, so the durations do not
// compete and the model ends as it began. The results are written to
// test-results/measurements/mutations.json.

import '../../scripts/lib/require-stack-lock.mjs';

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import {
  admin,
  answered,
  inventory,
  largeModel,
  list,
  log,
  runningTrilibre,
  summaryOf,
  writeResults,
} from './measuring.mjs';
import { ARCHI_TESTS, MODEL_FILES } from './smoke/models.mjs';

/** @typedef {import('./measuring.mjs').Operation} Operation */

/** The editor's mutation budget (ADR-0010, development plan). */
const BUDGET_MS = 1000;

/**
 * An image of Archi's tests (26 KB), an SVG image, and an image of 2 MiB, the largest that a model
 * stored until 2026-11-14 (decision K), kept so that the results compare with those of iteration 15.
 */
const PNG = readFileSync(`${ARCHI_TESTS}/com.archimatetool.editor.tests/testdata/img/img2.png`);
const SVG = new TextEncoder().encode(
  `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${Array.from(
    { length: 40 },
    (_, index) => `<circle cx="${5 * index}" cy="${5 * index}" r="${index}" fill="#ffb000"/>`,
  ).join('')}</svg>`,
);
const LARGEST_IMAGE = (() => {
  // A PNG signature and pseudo-random bytes: storage takes the bytes as they are.
  const bytes = new Uint8Array(2 * 1024 * 1024);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let seed = 1;
  for (let index = 8; index < bytes.length; index++) {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    bytes[index] = seed >> 16;
  }
  return bytes;
})();

/** @param {string} path */
const readJson = async (path) => (await admin.read(path)).json;

/**
 * The summary of a list of durations, with how many of them are within the budget.
 * @param {readonly number[]} durations
 */
const summary = (durations) => ({
  ...summaryOf(durations),
  withinBudget: durations.filter((ms) => ms < BUDGET_MS).length,
});

/**
 * Measures an operation and its inverse `times` times. `build` makes the operation from fresh
 * reads; the inverse comes from the answer. `check`, when given, looks at the result of each
 * operation before its inverse.
 * @param {string} modelId
 * @param {string} label
 * @param {number} times
 * @param {(run: number) => Operation | Promise<Operation>} build
 * @param {(operation: Operation) => Promise<void>} [check]
 */
async function measure(modelId, label, times, build, check) {
  const done = [];
  const undone = [];
  for (let run = 0; run < times; run++) {
    const operation = await build(run);
    const applied = await admin.operate(modelId, operation, { what: label });
    done.push(applied);
    await check?.(operation);
    undone.push(
      await admin.operate(modelId, applied.json.inverse, { what: `the inverse of ${label}` }),
    );
  }
  const reported = done.flatMap(({ trilibre }) => (trilibre === undefined ? [] : [trilibre]));
  const result = {
    operation: summary(done.map(({ ms }) => ms)),
    inverse: summary(undone.map(({ ms }) => ms)),
    ...(reported.length === 0
      ? {}
      : {
          healthyData: summary(reported.map(({ ms }) => ms)),
          calls: summary(reported.map(({ calls }) => calls)),
        }),
  };
  log(
    `${label}: ${JSON.stringify(result.operation)}; inverse median ${result.inverse.median} ms; ` +
      `Trilibre median ${result.healthyData?.median ?? '?'} ms in ${result.calls?.median ?? '?'} calls`,
  );
  return result;
}

/**
 * @param {string} label
 * @param {string} modelId
 * @param {import('./measuring.mjs').ArchimateModel} model
 * @param {number} times
 */
async function measureModel(label, modelId, model, times) {
  const { elements, views, degree, hub } = inventory(model);
  log(`${label}: ${elements.length} elements, ${views.length} views`);
  const base = `/api/models/${modelId}`;
  const operate = (/** @type {Operation} */ operation) => admin.operate(modelId, operation);
  const version = async (/** @type {'concept' | 'view'} */ kind, /** @type {string} */ id) =>
    (await readJson(`${base}/${kind === 'view' ? 'views' : 'concepts'}/${id}`)).version;
  // A junction allows one type of relationship only, so the measured elements are none.
  const [first, second] = elements.filter((element) => element.type !== 'Junction');
  const [largestView] = [...views].sort((a, b) => b.objects - a.objects);
  if (first === undefined || second === undefined || largestView === undefined) {
    throw new Error(`${label} has too little to measure: two elements and a view`);
  }
  const concept = (/** @type {string} */ id) => ({ kind: 'concept', id });
  /** @type {Record<string, object>} */
  const results = {};

  results.rename = await measure(modelId, 'rename', times, async (run) => ({
    type: 'rename',
    target: concept(first.id),
    name: `Measured ${run}`,
    expected: await version('concept', first.id),
  }));
  results.setDocumentation = await measure(modelId, 'setDocumentation', times, async () => ({
    type: 'setDocumentation',
    target: concept(first.id),
    documentation: 'Measured documentation',
    expected: await version('concept', first.id),
  }));
  results.addProperty = await measure(modelId, 'addProperty', times, async () => ({
    type: 'addProperty',
    target: concept(first.id),
    key: 'measured',
    value: 'yes',
    expected: await version('concept', first.id),
  }));
  results.createElement = await measure(modelId, 'createElement', times, () =>
    Promise.resolve({ type: 'createElement', folder: first.top, elementType: first.type }),
  );
  results.createRelationship = await measure(modelId, 'createRelationship', times, () =>
    Promise.resolve({
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: first.id,
      target: second.id,
    }),
  );
  // A move needs a folder of the same top-level folder: one made for it, kept for every run.
  const folder = await operate({ type: 'createFolder', parent: first.top, name: 'Measured' });
  const folderId = folder.json.versions[0].target.id;
  results.move = await measure(modelId, 'move', times, async () => ({
    type: 'move',
    moves: [
      { target: concept(first.id), expected: await version('concept', first.id), folder: folderId },
    ],
  }));
  await operate(folder.json.inverse);
  results.duplicateElement = await measure(modelId, 'duplicate of an element', times, () =>
    Promise.resolve({ type: 'duplicate', targets: [{ target: concept(first.id) }] }),
  );
  // Generate View (iteration 14) for the element with the most relationships, with every
  // connection between the elements of the view, laid out by ELK; no two of its objects overlap
  // (the acceptance of iteration 14).
  let generatedObjects = 0;
  const generated = await measure(
    modelId,
    `generateView for the element with ${degree(hub.id)} relationships`,
    times,
    (run) =>
      Promise.resolve({
        type: 'generateView',
        id: `measured-view-${run}`,
        elements: [hub.id],
        viewpoint: '',
        name: 'Measured',
        allConnections: true,
      }),
    async (operation) => {
      const { view } = await readJson(`${base}/views/${operation.id}`);
      const boxes = list(view, 'children').map((child) => child.bounds);
      generatedObjects = boxes.length;
      for (const [index, a] of boxes.entries()) {
        for (const b of boxes.slice(index + 1)) {
          if (
            a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height
          ) {
            throw new Error(`two objects of the generated view overlap: ${JSON.stringify([a, b])}`);
          }
        }
      }
    },
  );
  results.generateView = {
    relationships: degree(hub.id),
    ...generated,
    objects: generatedObjects,
  };
  log(`the generated view has ${generatedObjects} objects, none overlapping`);
  results.compound = await measure(modelId, 'compound of ten renames', times, async (run) => ({
    type: 'compound',
    operations: await Promise.all(
      elements.slice(0, 10).map(async (element, index) => ({
        type: 'rename',
        target: concept(element.id),
        name: `Compound ${run} ${index}`,
        expected: await version('concept', element.id),
      })),
    ),
  }));
  results.deleteHub = {
    relationships: degree(hub.id),
    ...(await measure(
      modelId,
      `delete of the element with ${degree(hub.id)} relationships`,
      times,
      async () => ({
        type: 'delete',
        targets: [{ target: concept(hub.id), expected: await version('concept', hub.id) }],
      }),
    )),
  };
  // The view operations (iteration 11) on the largest view: an object added for an element, moved
  // and resized, moved into the first object that can hold it, brought to the front, and a child
  // of the view deleted from it with what is attached to it.
  const content = await readJson(`${base}/views/${largestView.id}`);
  const children = list(content.view, 'children');
  const componentVersion = async (/** @type {string} */ id) =>
    (await readJson(`${base}/views/${largestView.id}`)).versions[id];
  const component = (/** @type {string} */ id) => ({ kind: 'component', id });
  /** Whether an object of the view shows an element that any relationship may join. */
  const showsElement = (/** @type {any} */ child) =>
    child.eClass === 'DiagramModelArchimateObject' &&
    !list(content, 'concepts').some(
      (concept) => concept.id === child.archimateElement && concept.type === 'Junction',
    );
  const added = 'measured-object';
  const addedObject = {
    eClass: 'DiagramModelArchimateObject',
    id: added,
    archimateElement: first.id,
    bounds: { x: 20, y: 20, width: 120, height: 55 },
  };
  results.addComponents = await measure(modelId, 'addComponents of one object', times, () =>
    Promise.resolve({
      type: 'addComponents',
      components: [{ container: { kind: 'view', id: largestView.id }, object: addedObject }],
    }),
  );
  // The measured object stays for the edits below, and goes at the end.
  const kept = await operate({
    type: 'addComponents',
    components: [{ container: { kind: 'view', id: largestView.id }, object: addedObject }],
  });
  results.setBounds = await measure(modelId, 'setBounds of one object', times, async (run) => ({
    type: 'setBounds',
    changes: [
      {
        target: component(added),
        expected: await componentVersion(added),
        bounds: { x: 30 + run, y: 30, width: 130, height: 60 },
      },
    ],
  }));
  const holder = children.find(
    (child) => child.eClass === 'DiagramModelGroup' || showsElement(child),
  );
  if (holder !== undefined) {
    results.reparentComponents = await measure(
      modelId,
      'reparentComponents of one object into another',
      times,
      async () => ({
        type: 'reparentComponents',
        moves: [
          {
            target: component(added),
            expected: await componentVersion(added),
            container: component(holder.id),
            bounds: { x: 10, y: 10, width: 120, height: 55 },
          },
        ],
      }),
    );
  }
  results.reorderComponents = await measure(
    modelId,
    'reorderComponents of one object to the back',
    times,
    async () => ({
      type: 'reorderComponents',
      changes: [
        {
          target: component(added),
          expected: await componentVersion(added),
          position: children.length + 1000,
        },
      ],
    }),
  );
  // The connection operations (iteration 12): a new relationship with its connection from the
  // measured object to an element's object of the view, the bendpoints of that connection, and
  // the router of the view.
  /** @type {(object: any) => any[]} */
  const allObjects = (object) =>
    list(object, 'children').flatMap((child) => [child, ...allObjects(child)]);
  const elementChild = allObjects(content.view).find(showsElement);
  if (elementChild !== undefined) {
    const connectionOperation = (/** @type {number | 'kept'} */ run) => ({
      type: 'compound',
      operations: [
        {
          type: 'createRelationship',
          relationshipType: 'AssociationRelationship',
          source: first.id,
          target: elementChild.archimateElement,
          id: `measured-relationship-${run}`,
        },
        {
          type: 'addComponents',
          components: [
            {
              container: component(added),
              object: {
                eClass: 'DiagramModelArchimateConnection',
                id: `measured-connection-${run}`,
                archimateRelationship: `measured-relationship-${run}`,
                source: added,
                target: elementChild.id,
              },
            },
          ],
        },
      ],
    });
    results.createConnection = await measure(
      modelId,
      'a new relationship with its connection (compound)',
      times,
      (run) => Promise.resolve(connectionOperation(run)),
    );
    const keptConnection = await operate(connectionOperation('kept'));
    results.setBendpoints = await measure(
      modelId,
      'setBendpoints of one connection',
      times,
      async (run) => ({
        type: 'setBendpoints',
        changes: [
          {
            target: component('measured-connection-kept'),
            expected: await componentVersion('measured-connection-kept'),
            bendpoints: [{ startX: 40 + run, startY: -30, endX: -60, endY: 20 }],
          },
        ],
      }),
    );
    // The connection's source moved to the object of another element (the relationship's
    // source in the model with it), and the relationship turned round in every view.
    const otherElement = allObjects(content.view).find(
      (child) =>
        showsElement(child) &&
        child.id !== elementChild.id &&
        child.archimateElement !== elementChild.archimateElement,
    );
    if (otherElement !== undefined) {
      results.reconnect = await measure(
        modelId,
        'reconnect of a connection to an object of another element',
        times,
        async () => ({
          type: 'reconnect',
          target: component('measured-connection-kept'),
          expected: await componentVersion('measured-connection-kept'),
          end: 'source',
          component: otherElement.id,
        }),
      );
    }
    results.invertRelationships = await measure(
      modelId,
      'invertRelationships of one relationship with its connection',
      times,
      async () => ({
        type: 'invertRelationships',
        targets: [
          {
            target: { kind: 'concept', id: 'measured-relationship-kept' },
            expected: await version('concept', 'measured-relationship-kept'),
          },
        ],
      }),
    );
    await operate(keptConnection.json.inverse);
  }
  results.setArmSettings = await measure(
    modelId,
    'setArmSettings of the model',
    times,
    async () => {
      const details = await readJson(base);
      return {
        type: 'setArmSettings',
        settings: { ...details.arm, hiddenRelationsTypes: ['CompositionRelationship'] },
        expected: details.version,
      };
    },
  );
  results.setConnectionRouter = await measure(
    modelId,
    'setConnectionRouter of the view',
    times,
    async () => ({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: largestView.id },
      connectionRouterType: 2,
      expected: await version('view', largestView.id),
    }),
  );
  // The format operations of iteration 13: the formats of one object, of the view's objects at
  // once (a multi-selection), its label expression, and the model's appearance defaults.
  results.setFormat = await measure(modelId, 'setFormat of one object', times, async (run) => ({
    type: 'setFormat',
    target: component(added),
    formats: {
      fillColor: run % 2 === 0 ? '#abcdef' : '#fedcba',
      gradient: 1,
      font: '1|Arial|11.0|1|',
      lineWidth: 2,
    },
    expected: await componentVersion(added),
  }));
  const formatted = children.filter(showsElement).slice(0, 10);
  if (formatted.length > 1) {
    results.setFormatOfSelection = {
      objects: formatted.length,
      ...(await measure(
        modelId,
        `compound of setFormat of ${formatted.length} objects`,
        times,
        async () => {
          const versions = (await readJson(`${base}/views/${largestView.id}`)).versions;
          return {
            type: 'compound',
            operations: formatted.map((child) => ({
              type: 'setFormat',
              target: component(child.id),
              formats: { fontColor: '#ff0000', fillColor: '#eeeeee' },
              expected: versions[child.id],
            })),
          };
        },
      )),
    };
  }
  results.setLabelExpression = await measure(
    modelId,
    'setLabelExpression of one object',
    times,
    async (run) => ({
      type: 'setLabelExpression',
      target: component(added),
      expression: '${name} (${type}) ' + String(run),
      expected: await componentVersion(added),
    }),
  );
  results.setAppearanceDefaults = await measure(
    modelId,
    'setAppearanceDefaults of the model',
    times,
    async () => {
      const details = await readJson(base);
      return {
        type: 'setAppearanceDefaults',
        defaults: {
          ...details.appearance,
          fillColours: { BusinessActor: '#eeeeee', Goal: '#ffffcc' },
          figures: { Goal: 1 },
        },
        expected: details.version,
      };
    },
  );
  await operate(kept.json.inverse);
  const firstChild = children.find((child) => child.eClass !== 'DiagramModelNote');
  if (firstChild !== undefined) {
    results.deleteFromView = {
      ...(await measure(
        modelId,
        `delete from the view of its first object with its connections and nested objects`,
        times,
        async () => ({
          type: 'delete',
          targets: [
            { target: component(firstChild.id), expected: await componentVersion(firstChild.id) },
          ],
        }),
      )),
    };
  }
  results.duplicateView = {
    objects: largestView.objects,
    connections: largestView.connections,
    ...(await measure(
      modelId,
      `duplicate of a view of ${largestView.objects} objects and ${largestView.connections} connections`,
      times,
      () =>
        Promise.resolve({
          type: 'duplicate',
          targets: [{ target: { kind: 'view', id: largestView.id } }],
        }),
    )),
  };

  // Copy and paste (iteration 14): the snapshot of the largest view's objects, pasted into the
  // view itself (copies of its concepts) and into an empty view (references to them).
  const shown = await readJson(`${base}/views/${largestView.id}`);
  const shownObjects = list(shown.view, 'children');
  const snapshotOf = async (/** @type {string[]} */ components) =>
    answered(
      await admin.request('POST', `${base}/views/${largestView.id}/snapshot`, { components }),
      200,
      'the snapshot',
    );
  const snapshots = [];
  /** @type {unknown} */
  let snapshot;
  for (let run = 0; run < times; run++) {
    const { ms, json } = await snapshotOf(shownObjects.map((child) => child.id));
    snapshots.push(ms);
    snapshot = json;
  }
  results.snapshot = { objects: largestView.objects, read: summary(snapshots) };
  log(
    `snapshot of a view of ${largestView.objects} objects: ${JSON.stringify(summary(snapshots))}`,
  );
  const paste = (/** @type {string} */ view) => () =>
    Promise.resolve({ type: 'paste', view, snapshot, offset: { x: 10, y: 10 } });
  // The common case: one object of an element without children, pasted into its own view.
  /** @type {(items: any[]) => any} */
  const leafOf = (items) => {
    for (const item of items) {
      const inner = list(item, 'children');
      if (item.eClass === 'DiagramModelArchimateObject' && inner.length === 0) {
        return item;
      }
      const found = leafOf(inner);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  const single = await snapshotOf([leafOf(shownObjects).id]);
  results.pasteObject = await measure(modelId, 'paste of one object into its view', times, () =>
    Promise.resolve({
      type: 'paste',
      view: largestView.id,
      snapshot: single.json,
      offset: { x: 10, y: 10 },
    }),
  );
  results.pasteCopies = {
    objects: largestView.objects,
    connections: largestView.connections,
    ...(await measure(
      modelId,
      `paste of a view of ${largestView.objects} objects into itself, copies`,
      times,
      paste(largestView.id),
    )),
  };
  const tree = await readJson(`${base}/tree`);
  const viewsFolder = list(tree, 'items').find((item) => item.folderType === 'diagrams');
  const created = await operate({
    type: 'createView',
    folder: viewsFolder.id,
    viewType: 'ArchimateDiagramModel',
  });
  const empty = created.json.versions[0].target.id;
  results.pasteReferences = {
    objects: largestView.objects,
    connections: largestView.connections,
    ...(await measure(
      modelId,
      `paste of a view of ${largestView.objects} objects into an empty view, references`,
      times,
      paste(empty),
    )),
  };
  await operate(created.json.inverse);

  // Specializations (iteration 15): one created and deleted by its inverse, one renamed, and the
  // delete of one that the twenty elements of the most common type have, which its inverse gives
  // back to them.
  /** @type {Map<string, string[]>} */
  const byType = new Map();
  for (const element of elements) {
    byType.set(element.type, [...(byType.get(element.type) ?? []), element.id]);
  }
  const [commonType, ofType] = [...byType].sort((a, b) => b[1].length - a[1].length)[0] ?? [
    hub.type,
    [hub.id],
  ];
  const profileVersion = async (/** @type {string} */ id) =>
    (await readJson(`${base}/versions?ids=${encodeURIComponent(id)}`)).items[0].version;
  results.createProfile = await measure(modelId, 'createProfile', times, () =>
    Promise.resolve({
      type: 'createProfile',
      id: 'id-measured-profile',
      name: 'Measured',
      conceptType: commonType,
    }),
  );
  const shared = await operate({
    type: 'createProfile',
    id: 'id-measured-shared',
    name: 'Shared',
    conceptType: commonType,
  });
  results.setProfile = await measure(modelId, 'setProfile (rename)', times, async (run) => ({
    type: 'setProfile',
    target: { kind: 'profile', id: 'id-measured-shared' },
    name: `Shared ${run}`,
    expected: await profileVersion('id-measured-shared'),
  }));
  const given = ofType.slice(0, 20);
  const gave = await operate({
    type: 'compound',
    operations: await Promise.all(
      given.map(async (id) => ({
        type: 'setSpecialization',
        target: concept(id),
        profile: 'id-measured-shared',
        expected: await version('concept', id),
      })),
    ),
  });
  results.deleteProfile = {
    concepts: given.length,
    ...(await measure(
      modelId,
      `deleteProfile of a specialization of ${given.length} elements`,
      times,
      async () => ({
        type: 'deleteProfile',
        target: { kind: 'profile', id: 'id-measured-shared' },
        expected: await profileVersion('id-measured-shared'),
      }),
    )),
  };
  await operate(gave.json.inverse);
  await operate({
    ...shared.json.inverse,
    expected: await profileVersion('id-measured-shared'),
  });

  // Property keys (iteration 15): the key of a property that forty elements have renamed, and
  // in the large model the key "Key 0" of its elements, set back by the inverse each time.
  const keyed = elements.slice(0, 40);
  const keying = await operate({
    type: 'compound',
    operations: await Promise.all(
      keyed.map(async (element) => ({
        type: 'addProperty',
        target: concept(element.id),
        key: 'Measured key',
        value: element.id,
        expected: await version('concept', element.id),
      })),
    ),
  });
  results.changePropertyKeys = {
    properties: keyed.length,
    ...(await measure(
      modelId,
      `changePropertyKeys of a key of ${keyed.length} properties`,
      times,
      (run) =>
        Promise.resolve({
          type: 'changePropertyKeys',
          renames: [{ key: 'Measured key', newKey: `Renamed key ${run}` }],
          deletes: [],
        }),
    )),
  };
  await operate(keying.json.inverse);
  const usage = await readJson(`${base}/property-key-usage`);
  const busiest = [...usage.items].sort((a, b) => b.count - a.count)[0];
  if (busiest !== undefined && busiest.count > keyed.length) {
    results.changeBusiestKey = {
      properties: busiest.count,
      ...(await measure(
        modelId,
        `changePropertyKeys of the key of ${busiest.count} properties`,
        Math.min(times, 3),
        () =>
          Promise.resolve({
            type: 'changePropertyKeys',
            renames: [{ key: busiest.key, newKey: `${busiest.key} renamed` }],
            deletes: [],
          }),
      )),
    };
  }

  // Images (iteration 15): an image of Archi's tests, an SVG image, and an image of 2 MiB, the
  // largest that a model stored until 2026-11-14 (decision K), each added and deleted by its inverse.
  const addImage = (/** @type {string} */ path, /** @type {Uint8Array} */ bytes) => () =>
    Promise.resolve({ type: 'addImage', path, data: Buffer.from(bytes).toString('base64') });
  results.addImage = await measure(
    modelId,
    `addImage of a PNG of ${PNG.length} bytes`,
    times,
    addImage('images/_measuredMeasuredMeasuredM.png', PNG),
  );
  results.addSvgImage = await measure(
    modelId,
    `addImage of an SVG of ${SVG.length} bytes`,
    times,
    addImage('images/_measuredMeasuredMeasuredM.svg', SVG),
  );
  results.addLargestImage = await measure(
    modelId,
    `addImage of an image of ${LARGEST_IMAGE.length} bytes`,
    Math.min(times, 5),
    addImage('images/_largestLargestLargestLarg.png', LARGEST_IMAGE),
  );
  return results;
}

const healthyData = runningTrilibre();
log(healthyData);

const { model: archisurance } = loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path));
const results = [];
{
  const { json: imported } = await admin.importModel(archisurance, MODEL_FILES.archisurance.name);
  const measured = await measureModel('Archisurance', imported.id, archisurance, 10);
  results.push({
    model: 'Archisurance',
    triples: imported.counts.triples,
    ...measured,
    deleteModel: await admin.deleteModel(imported.id),
  });
}
{
  // The largest model whose import fits in the app-api's write timeout: the import of the
  // largest one within the capacity budget can exceed it (issue #94).
  const importLargest = async () => {
    for (const fraction of [1, 0.5]) {
      const large = largeModel(fraction);
      try {
        const { json } = await admin.importModel(large, `large-${fraction}.archimate`);
        return { large, imported: json };
      } catch (error) {
        log(`${String(error)}; a smaller model next`);
      }
    }
    throw new Error('no large model could be imported');
  };
  const { large, imported } = await importLargest();
  const measured = await measureModel(
    `the large model (${imported.counts.triples} triples)`,
    imported.id,
    large,
    5,
  );
  results.push({
    model: `large (${imported.source})`,
    triples: imported.counts.triples,
    ...measured,
    deleteModel: await admin.deleteModel(imported.id),
  });
}

writeResults('mutations', { healthyData, budgetMs: BUDGET_MS, results });
