// The read smoke (ADR-0011, development agreements §9): every read route on stored models,
// compared with the in-memory model of the same file as the oracle, with the HealthyData calls of
// Server-Timing within the bounds of the route table, and the event stream of each model (ADR-0019).
// A dataset fingerprint before and after the group proves that reading writes nothing.

import { createHash } from 'node:crypto';

import { SaxesParser } from 'saxes';

import {
  ancestorFolderExpression,
  indexModel,
  isSubtypeOf,
  labelContext,
  labelExpressionOf,
  normaliseLineBreaks,
  profilesUsage,
  propertyKeyUsage,
  relationshipTreeText,
  renderLabel,
  renderLabelExpression,
  sortTreeNodes,
  supportsLabelExpression,
  treeLabel,
  validateModel,
} from '../../packages/core/src/index.ts';
import { modelToTriples } from '../../packages/model-rdf/src/index.ts';
import { markdownText } from '../../apps/app-api/src/models/markdown-text.ts';
import { withinBudget } from '../../scripts/lib/smoke-runner.mjs';
import { openEventStream } from './smoke/model-events.mjs';

/** The calls of the check of a read against the model's last change: before and after (ADR-0011). */
const READ_CHECK_CALLS = 2;
/**
 * The calls of the access to the model (ADR-0016): the caller's role on the model on every request,
 * and, once per 30 s per instance, the user behind the token with its credential, which any request
 * may happen to pay.
 */
const ACCESS_CALLS = 3;
/** What every read of a model pays besides its own calls. */
const OVERHEAD_CALLS = READ_CHECK_CALLS + ACCESS_CALLS;

/** HealthyData calls that a read reports through Server-Timing. */
export function reportedCalls(response) {
  const match = /healthydata;dur=[\d.]+;desc="(\d+) calls"/.exec(
    response.headers.get('server-timing') ?? '',
  );
  return match === null ? Number.NaN : Number(match[1]);
}

/**
 * A fingerprint of the whole dataset: the number of triples, the highest triple ID, and a SHA-256
 * of all triple IDs, paged by cursor through `GET /triples` (HealthyData bounds `offset` by its
 * `TRIPLE_QUERY_MAX_OFFSET`, 100,000 by default; the cursor has no bound). Stored triples are
 * never changed in place and new ones get higher IDs, so any write changes it. `dispatcher` gives
 * the `dispatcher` that presents the scripts' client certificate (`healthyDataAccess` of
 * scripts/lib/healthydata-access.mjs), which HealthyData requires since W5d (ADR-0015).
 */
export async function datasetFingerprint(healthyDataUrl, { dispatcher } = {}) {
  // The largest page of GET /triples.
  const PAGE = 1000;
  const ids = [];
  /** @type {string | undefined} */
  let cursor;
  do {
    const query = new URLSearchParams({ limit: String(PAGE), includeMetadata: 'false' });
    if (cursor !== undefined) {
      query.set('cursor', cursor);
    }
    const presented = dispatcher?.();
    const response = await fetch(`${healthyDataUrl}/triples?${query}`, {
      ...(presented === undefined ? {} : { dispatcher: presented }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`GET /triples answered HTTP ${response.status}`);
    }
    const page = await response.json();
    ids.push(...page.items.map((item) => BigInt(item.tripleId)));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const highest = ids.at(-1) ?? 0n;
  const hash = createHash('sha256').update(ids.join(',')).digest('hex');
  return { count: ids.length, highest: String(highest), hash };
}

/** Runs `run` on every item, at most `limit` at a time, in order of the items. */
export async function mapLimit(items, limit, run) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (let index = next++; index < items.length; index = next++) {
        results[index] = await run(items[index], index);
      }
    }),
  );
  return results;
}

const str = (object, name) => (typeof object?.[name] === 'string' ? object[name] : '');
const list = (object, name) => (Array.isArray(object?.[name]) ? object[name] : []);

function kindOf(eClass) {
  if (eClass === 'Folder') {
    return 'folder';
  }
  if (isSubtypeOf(eClass, 'DiagramModel')) {
    return 'view';
  }
  return isSubtypeOf(eClass, 'ArchimateRelationship') ? 'relationship' : 'element';
}

/** What the oracle knows of a model from its file. */
function indexOf(model) {
  const byId = new Map();
  const parent = new Map();
  const position = new Map();
  const viewsOf = new Map();
  const depthOf = new Map();
  const visitDiagram = (object, viewId, level) => {
    depthOf.set(viewId, Math.max(depthOf.get(viewId) ?? 0, level));
    for (const child of list(object, 'children')) {
      if (str(child, 'archimateElement') !== '') {
        const id = str(child, 'archimateElement');
        viewsOf.set(id, (viewsOf.get(id) ?? new Set()).add(viewId));
      }
      visitDiagram(child, viewId, level + 1);
    }
    for (const connection of list(object, 'sourceConnections')) {
      if (str(connection, 'archimateRelationship') !== '') {
        const id = str(connection, 'archimateRelationship');
        viewsOf.set(id, (viewsOf.get(id) ?? new Set()).add(viewId));
      }
    }
  };
  const visitFolder = (folder) => {
    for (const [name, items] of [
      ['folders', list(folder, 'folders')],
      ['elements', list(folder, 'elements')],
    ]) {
      items.forEach((child, index) => {
        byId.set(child.id, child);
        parent.set(child.id, folder.id);
        position.set(child.id, index);
        if (name === 'folders') {
          visitFolder(child);
        } else if (kindOf(child.eClass) === 'view') {
          visitDiagram(child, child.id, 1);
        }
      });
    }
  };
  model.folders.forEach((folder, index) => {
    byId.set(folder.id, folder);
    position.set(folder.id, index);
    visitFolder(folder);
  });
  const profiles = new Map(list(model, 'profiles').map((profile) => [profile.id, profile]));
  // The text of concepts and views below a folder with a label expression, line breaks as
  // spaces (TreeModelViewer.getAncestorFolderRenderText), by ID.
  const context = labelContext(indexModel(model));
  const rendered = new Map();
  for (const object of byId.values()) {
    const expression =
      kindOf(object.eClass) === 'folder' ? undefined : ancestorFolderExpression(object, context);
    if (expression !== undefined) {
      rendered.set(
        object.id,
        normaliseLineBreaks(
          renderLabelExpression(object, expression, context, '', {
            documentationText: markdownText,
          }),
        ),
      );
    }
  }
  return { byId, parent, position, viewsOf, depthOf, profiles, rendered };
}

/** The number of folders above an object. */
function foldersAbove(id, index) {
  let count = 0;
  for (let parent = index.parent.get(id); parent !== undefined; parent = index.parent.get(parent)) {
    count += 1;
  }
  return count;
}

/** The text that the model tree shows rendered for an object: not empty, at most 256 characters. */
function treeText(object, index) {
  const text = index.rendered.get(object.id);
  return text === undefined || text === '' ? undefined : text.slice(0, 256);
}

const labelOf = (object) => treeLabel(object?.eClass ?? '', str(object, 'name'));

function expectedNode(object, index) {
  const kind = kindOf(object.eClass);
  const label = labelOf(object);
  const [primary] = list(object, 'profiles');
  return {
    id: object.id,
    kind,
    type: object.eClass,
    name: str(object, 'name'),
    label,
    text:
      treeText(object, index) ??
      (kind === 'relationship'
        ? relationshipTreeText(
            label,
            labelOf(index.byId.get(str(object, 'source'))),
            labelOf(index.byId.get(str(object, 'target'))),
          )
        : label),
    ...(kind === 'folder' ? { folderType: str(object, 'type') } : {}),
    ...(primary === undefined
      ? {}
      : { specialization: { id: primary, name: str(index.profiles.get(primary), 'name') } }),
    ...(kind === 'element' || kind === 'relationship'
      ? { usedInViews: index.viewsOf.has(object.id) }
      : {}),
    ...(kind === 'folder'
      ? { hasChildren: list(object, 'folders').length + list(object, 'elements').length > 0 }
      : {}),
    ...(object.eClass === 'ArchimateDiagramModel' ? { viewpoint: str(object, 'viewpoint') } : {}),
    ...(kind === 'relationship'
      ? {
          sourceType: index.byId.get(str(object, 'source'))?.eClass ?? '',
          targetType: index.byId.get(str(object, 'target'))?.eClass ?? '',
        }
      : {}),
  };
}

function expectedContents(folder, index) {
  return sortTreeNodes(
    [...list(folder, 'folders'), ...list(folder, 'elements')].map((object) => ({
      node: expectedNode(object, index),
      isFolder: object.eClass === 'Folder',
      isUserFolder: object.eClass === 'Folder' && str(object, 'type') === 'user',
      label: treeText(object, index) ?? labelOf(object),
      position: index.position.get(object.id) ?? 0,
    })),
  ).map((item) => item.node);
}

const ACCESS_TYPE_NAMES = ['write', 'read', 'access', 'readWrite'];

/** What the figure of a concept depends on besides its type, as the view read model gives it. */
function notationOf(concept) {
  switch (concept?.eClass) {
    case 'Junction':
      return { junctionType: str(concept, 'type') === 'or' ? 'or' : 'and' };
    case 'AccessRelationship':
      return { accessType: ACCESS_TYPE_NAMES[concept.accessType ?? 0] };
    case 'AssociationRelationship':
      return { directed: concept.directed === true };
    default:
      return {};
  }
}

/** The geometry and references of a view, which a renderer needs, in a comparable form. */
function viewShape(view) {
  const components = [];
  const visit = (object) => {
    for (const child of list(object, 'children')) {
      components.push({
        id: child.id,
        eClass: child.eClass,
        parent: object.id,
        element: str(child, 'archimateElement'),
        bounds: child.bounds
          ? [child.bounds.x, child.bounds.y, child.bounds.width, child.bounds.height]
          : [],
      });
      visit(child);
    }
    for (const connection of list(object, 'sourceConnections')) {
      components.push({
        id: connection.id,
        eClass: connection.eClass,
        source: object.id,
        target: str(connection, 'target'),
        relationship: str(connection, 'archimateRelationship'),
        bendpoints: list(connection, 'bendpoints').map((point) => [
          point.startX,
          point.startY,
          point.endX,
          point.endY,
        ]),
      });
    }
  };
  visit(view);
  return components.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The labels of the components of every view with a label expression, as the renderers of core
 * render them on the whole model, by view ID.
 */
function expectedLabels(model) {
  const index = indexModel(model);
  const context = labelContext(index);
  const byView = new Map();
  for (const object of index.byId.values()) {
    const expression = labelExpressionOf(object);
    if (!expression || !supportsLabelExpression(object, context)) {
      continue;
    }
    let view = index.parentId.get(object.id);
    while (view !== undefined && kindOf(index.byId.get(view)?.eClass) !== 'view') {
      view = index.parentId.get(view);
    }
    if (view !== undefined) {
      const labels = byView.get(view) ?? {};
      labels[object.id] = renderLabel(object, context, '', { documentationText: markdownText });
      byView.set(view, labels);
    }
  }
  return byView;
}

/** The image of the primary specialization of a concept, as its file has it. */
function specializationImageOf(concept, model) {
  const [primary] = list(concept, 'profiles');
  const profile = list(model, 'profiles').find((candidate) => candidate.id === primary);
  const image = str(profile, 'imagePath');
  return image === '' ? undefined : image;
}

/**
 * Registers the steps of the read smoke. `models` holds, per model, its ID in the app-api, the
 * in-memory model of the file it came from, and the images of that file.
 */
export async function readSmoke({
  step,
  assert,
  appApiUrl,
  healthyDataUrl,
  healthyDataDispatcher,
  readBudgetMs,
  models,
}) {
  const access = { dispatcher: healthyDataDispatcher };
  async function read(path) {
    return withinBudget(`GET ${path}`, readBudgetMs, async (signal) => {
      const started = performance.now();
      const response = await fetch(`${appApiUrl}${path}`, {
        headers: { accept: 'application/json' },
        signal,
      });
      const durationMs = performance.now() - started;
      const json = await response.json();
      assert(response.ok, `GET ${path} answered HTTP ${response.status}: ${json.code ?? ''}`);
      return { json, calls: reportedCalls(response), durationMs };
    });
  }

  let before;
  await step('dataset fingerprint before reading', async () => {
    before = await datasetFingerprint(healthyDataUrl, access);
    return `${before.count} triples, highest ID ${before.highest}`;
  });

  for (const { label, id, model, images } of models) {
    const index = indexOf(model);
    const concepts = [...index.byId.values()].filter((object) =>
      ['element', 'relationship'].includes(kindOf(object.eClass)),
    );
    const views = [...index.byId.values()].filter((object) => kindOf(object.eClass) === 'view');
    /** The version of every folder, concept, and view, as its read model answered it. */
    const versions = new Map();

    await step(`the model tree of ${label} is the tree of its file`, async () => {
      const tree = await read(`/api/models/${id}/tree`);
      assert(
        same(
          tree.json.items,
          model.folders.map((folder) => expectedNode(folder, index)),
        ),
        'the top-level folders differ',
      );
      assert(
        tree.calls <= 1 + model.folders.length + OVERHEAD_CALLS,
        `the tree took ${tree.calls} calls`,
      );
      const folders = [...index.byId.values()].filter((object) => object.eClass === 'Folder');
      let maxCalls = 0;
      await mapLimit(folders, 8, async (folder) => {
        const { json, calls } = await read(
          `/api/models/${id}/tree/${encodeURIComponent(folder.id)}`,
        );
        versions.set(folder.id, json.version);
        const expected = expectedContents(folder, index);
        assert(
          same(json.items, expected),
          `folder ${folder.name} differs: ${JSON.stringify(json.items.map((item) => item.text))}`,
        );
        assert(
          json.documentation === str(folder, 'documentation') &&
            same(
              json.properties,
              list(folder, 'properties').map((property) => ({
                key: str(property, 'key'),
                value: str(property, 'value'),
              })),
            ),
          `folder ${folder.name} differs in its documentation or properties`,
        );
        const pages = Math.floor(expected.length / 100);
        // Plus two per folder above it, for the label expressions of folders.
        const bound =
          5 +
          list(folder, 'folders').length +
          3 * pages +
          2 * foldersAbove(folder.id, index) +
          OVERHEAD_CALLS;
        assert(calls <= bound, `folder ${folder.name} took ${calls} calls, more than ${bound}`);
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${folders.length} folders, at most ${maxCalls} calls`;
    });

    // The event stream of an open model (ADR-0019) opens with the model's last change, and opening
    // it writes nothing: it is inside the fingerprint's window.
    await step(`the event stream of ${label} opens with its last change`, async () => {
      const { json: details } = await read(`/api/models/${id}`);
      const stream = await openEventStream({ fetch }, `${appApiUrl}/api/models/${id}/events`);
      try {
        assert(stream.status === 200, `the stream answered HTTP ${stream.status}`);
        const hello = await stream.next(readBudgetMs);
        assert(hello !== 'end' && hello.event === 'hello', `the stream began with ${hello}`);
        assert(
          JSON.stringify(hello.data.lastChange) === JSON.stringify(details.lastChange ?? null),
          `the stream's last change ${JSON.stringify(hello.data.lastChange)} is not the model's`,
        );
        return hello.data.lastChange === null ? 'no last change' : hello.data.lastChange.at;
      } finally {
        stream.close();
      }
    });

    await step(`every concept of ${label} reads as in its file`, async () => {
      let maxCalls = 0;
      await mapLimit(concepts, 8, async (concept) => {
        const { json, calls } = await read(
          `/api/models/${id}/concepts/${encodeURIComponent(concept.id)}`,
        );
        versions.set(concept.id, json.version);
        const expected = {
          id: concept.id,
          type: concept.eClass,
          name: str(concept, 'name'),
          documentation: str(concept, 'documentation'),
          folderId: index.parent.get(concept.id),
          properties: list(concept, 'properties').map((item) => ({
            key: str(item, 'key'),
            value: str(item, 'value'),
          })),
          specializations: list(concept, 'profiles'),
          source: str(concept, 'source'),
          target: str(concept, 'target'),
        };
        const actual = {
          id: json.id,
          type: json.type,
          name: json.name,
          documentation: json.documentation,
          folderId: json.folderId,
          properties: json.properties,
          specializations: json.specializations.map((item) => item.id),
          source: json.source?.id ?? '',
          target: json.target?.id ?? '',
        };
        assert(same(actual, expected), `concept ${concept.id} differs: ${JSON.stringify(actual)}`);
        assert(calls <= 3 + OVERHEAD_CALLS, `concept ${concept.id} took ${calls} calls`);
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${concepts.length} concepts, at most ${maxCalls} calls`;
    });

    await step(`the relations and views of every concept of ${label} are Archi's`, async () => {
      const deepest = Math.max(0, ...index.depthOf.values());
      let maxRelations = 0;
      let maxViews = 0;
      await mapLimit(concepts, 8, async (concept) => {
        const path = `/api/models/${id}/concepts/${encodeURIComponent(concept.id)}`;
        const [relations, used] = await Promise.all([
          read(`${path}/relations`),
          read(`${path}/views`),
        ]);
        const expectedRelations = concepts
          .filter(
            (other) => str(other, 'source') === concept.id || str(other, 'target') === concept.id,
          )
          .map((other) => other.id)
          .sort();
        const actualRelations = relations.json.items.map((item) => item.relationship.id).sort();
        assert(
          same(actualRelations, expectedRelations),
          `the relations of ${concept.id} differ: ${JSON.stringify(actualRelations)}`,
        );
        const expectedViews = [...(index.viewsOf.get(concept.id) ?? [])].sort();
        const actualViews = used.json.items.map((item) => item.id).sort();
        assert(
          same(actualViews, expectedViews),
          `the views of ${concept.id} differ: ${JSON.stringify(actualViews)}`,
        );
        for (const item of used.json.items) {
          const view = index.byId.get(item.id);
          assert(
            item.label === (index.rendered.get(item.id) ?? labelOf(view)),
            `the view ${item.id} that uses ${concept.id} has the label ${item.label}`,
          );
        }
        for (const item of relations.json.items) {
          assert(
            item.relationship.usedInViews === index.viewsOf.has(item.relationship.id),
            `the use in views of relationship ${item.relationship.id} differs`,
          );
        }
        assert(
          relations.calls <= 4 + OVERHEAD_CALLS,
          `the relations of ${concept.id} took ${relations.calls} calls`,
        );
        // Plus two per level of the folders of the views, for their label expressions.
        const folderLevels = Math.max(
          0,
          ...[...(index.viewsOf.get(concept.id) ?? [])].map((view) => foldersAbove(view, index)),
        );
        assert(
          used.calls <= 3 + deepest + 2 * folderLevels + OVERHEAD_CALLS,
          `the views of ${concept.id} took ${used.calls} calls`,
        );
        maxRelations = Math.max(maxRelations, relations.calls);
        maxViews = Math.max(maxViews, used.calls);
      });
      return `${concepts.length} concepts, at most ${maxRelations} and ${maxViews} calls`;
    });

    await step(`the tree path of every object of ${label} is its folders in the file`, async () => {
      const objects = [...index.byId.values()].filter((object) =>
        ['folder', 'element', 'relationship', 'view'].includes(kindOf(object.eClass)),
      );
      let maxCalls = 0;
      await mapLimit(objects, 8, async (object) => {
        const path = [];
        for (let up = index.parent.get(object.id); up !== undefined; up = index.parent.get(up)) {
          path.unshift(up);
        }
        const { json, calls } = await read(
          `/api/models/${id}/tree-path/${encodeURIComponent(object.id)}`,
        );
        assert(
          same(json, { id: object.id, kind: kindOf(object.eClass), path }),
          `the tree path of ${object.id} differs: ${JSON.stringify(json)}`,
        );
        assert(
          calls <= 1 + path.length + OVERHEAD_CALLS,
          `the tree path of ${object.id} took ${calls} calls`,
        );
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${objects.length} objects, at most ${maxCalls} calls`;
    });

    await step(`every view of ${label} reads as in its file`, async () => {
      let slowest = 0;
      let maxCalls = 0;
      const labels = expectedLabels(model);
      await mapLimit(views, 4, async (view) => {
        const { json, calls, durationMs } = await read(
          `/api/models/${id}/views/${encodeURIComponent(view.id)}`,
        );
        versions.set(view.id, json.version);
        assert(
          same(viewShape(json.view), viewShape(view)),
          `view ${view.name} differs in its components`,
        );
        const referenced = new Set(
          viewShape(view).flatMap((component) =>
            [component.element, component.relationship].filter((item) => item),
          ),
        );
        const concepts = new Set(json.concepts.map((item) => item.id));
        assert(
          [...referenced].every((item) => concepts.has(item)),
          `view ${view.name} lacks concepts it shows`,
        );
        for (const item of json.concepts) {
          assert(
            item.specializationImage === specializationImageOf(index.byId.get(item.id), model),
            `view ${view.name} gives ${item.id} another specialization image than its file`,
          );
          const { accessType, directed, junctionType } = item;
          const actual = Object.fromEntries(
            Object.entries({ accessType, directed, junctionType }).filter(
              ([, value]) => value !== undefined,
            ),
          );
          assert(
            same(actual, notationOf(index.byId.get(item.id))),
            `view ${view.name} gives ${item.id} other figure attributes than its file`,
          );
        }
        const expected = labels.get(view.id) ?? {};
        assert(
          same(json.labels, expected),
          `view ${view.name} renders other labels than its file: ${JSON.stringify(json.labels)}`,
        );
        // Three (the view, its first level, the profiles), one per further level (two per nesting
        // of diagram objects at most), and one per level for what it newly refers to, beside the
        // next level's search (performance plan F5): 4 + 4 × depth. Label expressions may reach
        // nine more (ADR-0011).
        const bound =
          4 +
          4 * (index.depthOf.get(view.id) ?? 0) +
          (Object.keys(expected).length > 0 ? 9 : 0) +
          OVERHEAD_CALLS;
        assert(calls <= bound, `view ${view.name} took ${calls} calls, more than ${bound}`);
        slowest = Math.max(slowest, durationMs);
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${views.length} views, at most ${maxCalls} calls, slowest ${Math.round(slowest)} ms`;
    });

    await step(`the images of ${label} read as in its file`, async () => {
      let maxCalls = 0;
      for (const [path, bytes] of images) {
        const url = `${appApiUrl}/api/models/${id}/image?path=${encodeURIComponent(path)}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(readBudgetMs) });
        assert(response.ok, `image ${path} answered HTTP ${response.status}`);
        const type = response.headers.get('content-type') ?? '';
        assert(type.startsWith('image/'), `image ${path} is served as ${type}`);
        const body = new Uint8Array(await response.arrayBuffer());
        assert(Buffer.compare(body, bytes) === 0, `image ${path} differs from its file`);
        const calls = reportedCalls(response);
        assert(calls <= 1 + ACCESS_CALLS, `image ${path} took ${calls} calls`);
        maxCalls = Math.max(maxCalls, calls);
      }
      const missing = await fetch(`${appApiUrl}/api/models/${id}/image?path=images%2Fnone.png`, {
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(missing.status === 404, `a missing image answered HTTP ${missing.status}`);
      assert(
        (await missing.json()).code === 'ImageNotFound',
        'a missing image is not ImageNotFound',
      );
      return `${images.size} images, at most ${maxCalls} call each`;
    });

    await step(`every view of ${label} draws as an SVG image`, async () => {
      let slowest = 0;
      let maxCalls = 0;
      await mapLimit(views, 4, async (view) => {
        const { response, durationMs, markup } = await withinBudget(
          `the image of view ${view.name}`,
          readBudgetMs,
          async (signal) => {
            const started = performance.now();
            const response = await fetch(
              `${appApiUrl}/api/models/${id}/views/${encodeURIComponent(view.id)}/image`,
              { signal },
            );
            const durationMs = performance.now() - started;
            return { response, durationMs, markup: await response.text() };
          },
        );
        assert(response.ok, `the image of view ${view.name} answered HTTP ${response.status}`);
        const type = response.headers.get('content-type') ?? '';
        assert(
          type.startsWith('image/svg+xml'),
          `the image of view ${view.name} is served as ${type}`,
        );
        assert(
          markup.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg ') &&
            markup.endsWith('</svg>'),
          `the image of view ${view.name} is not an SVG document`,
        );
        const parser = new SaxesParser();
        let malformed;
        parser.on('error', (error) => {
          malformed ??= error;
        });
        parser.write(markup).close();
        assert(
          malformed === undefined,
          `the image of view ${view.name} is not well-formed: ${malformed}`,
        );
        for (const [, href] of markup.matchAll(/<image\b[^>]*\bhref="([^"]*)"/g)) {
          assert(
            href.startsWith('data:'),
            `the image of view ${view.name} refers outside: ${href}`,
          );
        }
        const calls = reportedCalls(response);
        slowest = Math.max(slowest, durationMs);
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${views.length} views, at most ${maxCalls} calls, slowest ${Math.round(slowest)} ms`;
    });

    await step(
      `the specializations of ${label} read as in its file, with their usage`,
      async () => {
        const { json, calls } = await read(`/api/models/${id}/profiles`);
        const usage = profilesUsage(model);
        const expected = model.profiles.map((profile) => [
          profile.id,
          profile.name,
          profile.conceptType ?? '',
          profile.imagePath ?? '',
          (usage.get(profile.id) ?? []).length,
        ]);
        const actual = json.items.map((item) => [
          item.id,
          item.name,
          item.conceptType,
          item.imagePath ?? '',
          item.usage,
        ]);
        assert(
          JSON.stringify(actual) === JSON.stringify(expected),
          `the specializations read ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`,
        );
        // Their versions equal those that the versions route answers.
        if (json.items.length > 0) {
          const ids = json.items.map((item) => `ids=${encodeURIComponent(item.id)}`).join('&');
          const versions = await read(`/api/models/${id}/versions?${ids}`);
          // Every one of them: the route answers an ID that it does not know as missing.
          assert(
            versions.json.missing.length === 0 &&
              versions.json.items.length === json.items.length &&
              versions.json.items.every(
                (item, index) =>
                  item.target.kind === 'profile' && item.version === json.items[index].version,
              ),
            'the versions route answers the specializations differently from their read',
          );
        }
        // The specializations, their features, and their concepts, besides the check of the read.
        const bound = OVERHEAD_CALLS + 3;
        assert(calls <= bound, `the specializations took ${calls} calls, more than ${bound}`);
        return `${json.items.length} specializations in ${calls} calls`;
      },
    );

    await step(`the property keys of ${label} read with their usage as in its file`, async () => {
      const { json, calls } = await read(`/api/models/${id}/property-key-usage`);
      const expected = propertyKeyUsage(model).map(({ key, count }) => [key, count]);
      const actual = json.items.map(({ key, count }) => [key, count]);
      assert(
        JSON.stringify(actual) === JSON.stringify(expected),
        `the property keys read ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`,
      );
      // The properties of the model, and whether the model exists when it has none.
      const bound = OVERHEAD_CALLS + 2;
      assert(calls <= bound, `the property keys took ${calls} calls, more than ${bound}`);
      return `${json.items.length} keys in ${calls} calls`;
    });

    await step(`the validation of ${label} finds the issues of its file`, async () => {
      const { json, calls, durationMs } = await read(`/api/models/${id}/validation`);
      // The checks of core on the file are the oracle; the stack's rules are the generated ones.
      const expected = JSON.parse(JSON.stringify(validateModel(model)));
      assert(
        JSON.stringify(json.issues) === JSON.stringify(expected),
        `the validation found ${json.issues.length} issues, not ${expected.length}`,
      );
      // The model's own triples twice, and its subjects in pages of 1000 (ADR-0011).
      const subjects = new Set(
        modelToTriples(model, {
          baseIri: 'https://example.org/',
          modelId: 'm',
          ...(images === undefined ? {} : { images }),
        }).map((triple) => triple.subject),
      ).size;
      const bound = OVERHEAD_CALLS + Math.ceil(subjects / 1000);
      assert(calls <= bound, `the validation took ${calls} calls, more than ${bound}`);
      return `${json.issues.length} issues in ${calls} calls, ${Math.round(durationMs)} ms`;
    });

    await step(`the search of ${label} finds names as Archi does`, async () => {
      const { json, calls } = await read(`/api/models/${id}/search?text=a`);
      const expected = [...index.byId.values()]
        .filter((object) => str(object, 'name').toLowerCase().includes('a'))
        .map((object) => object.id)
        .sort();
      const actual = json.matches.map((match) => match.id).sort();
      assert(same(actual, expected), `the search found ${actual.length}, not ${expected.length}`);
      for (const match of json.matches) {
        const path = [];
        for (
          let folder = index.parent.get(match.id);
          folder !== undefined;
          folder = index.parent.get(folder)
        ) {
          path.unshift(folder);
        }
        assert(same(match.path, path), `the path of ${match.id} differs`);
      }

      // The order of the filtered tree: the order of the whole tree of the file, depth first.
      const treeOrder = [];
      const walk = (nodes) => {
        for (const node of nodes) {
          treeOrder.push(node);
          if (node.kind === 'folder') {
            walk(expectedContents(index.byId.get(node.id), index));
          }
        }
      };
      walk(model.folders.map((folder) => expectedNode(folder, index)));
      const ids = (nodes) => nodes.map((node) => node.id);
      const matched = new Set(ids(json.matches));
      assert(
        same(ids(json.matches), ids(treeOrder.filter((node) => matched.has(node.id)))),
        'the matches are not in the order of the model tree',
      );
      const shown = new Set([...matched, ...json.matches.flatMap((match) => match.path)]);
      const folderOrder = treeOrder.filter((node) => node.kind === 'folder');
      assert(
        same(ids(json.folders), ids(folderOrder.filter((node) => shown.has(node.id)))),
        'the folders of the filtered tree differ',
      );

      // A regular expression, and every folder.
      const regex = await read(
        `/api/models/${id}/search?text=%5E%5Ba-c%5D&regex=true&allFolders=true`,
      );
      assert(
        same(
          ids(regex.json.matches).sort(),
          [...index.byId.values()]
            .filter((object) => /^[a-c]/i.test(str(object, 'name')))
            .map((object) => object.id)
            .sort(),
        ),
        'the regular expression found other nodes',
      );
      assert(same(ids(regex.json.folders), ids(folderOrder)), 'not every folder was answered');

      // Page by page (#183): the matches after an offset, each page with the folders above its
      // own matches, together the matches of one answer, and none past the last.
      const size = Math.max(1, Math.ceil(json.total / 4));
      const pages = [];
      for (let offset = 0; offset < json.total; offset += size) {
        pages.push(
          (await read(`/api/models/${id}/search?text=a&limit=${size}&offset=${offset}`)).json,
        );
      }
      assert(
        same(ids(pages.flatMap((page) => page.matches)), ids(json.matches)),
        'the pages hold other matches than the whole answer',
      );
      for (const page of pages) {
        assert(page.total === json.total, `a page counted ${page.total}, not ${json.total}`);
        const above = new Set([
          ...ids(page.matches.filter((match) => match.kind === 'folder')),
          ...page.matches.flatMap((match) => match.path),
        ]);
        assert(
          same(ids(page.folders), ids(folderOrder.filter((node) => above.has(node.id)))),
          'the folders of a page differ',
        );
      }
      const past = await read(`/api/models/${id}/search?text=a&offset=${json.total}`);
      assert(
        past.json.matches.length === 0 && past.json.total === json.total,
        'a page past the last match answered matches',
      );
      return `${actual.length} matches in ${calls} calls, in ${pages.length} pages, ${regex.json.matches.length} by regular expression`;
    });

    await step(`the find of ${label} answers its matches in the order of the tree`, async () => {
      // Find/Replace in the model tree (iteration 14): the model, then the nodes of the tree depth
      // first; folders only with Include Folders and when they are user folders, relationships
      // only with Include Relations.
      const order = [];
      const walk = (nodes) => {
        for (const node of nodes) {
          order.push(node);
          if (node.kind === 'folder') {
            walk(expectedContents(index.byId.get(node.id), index));
          }
        }
      };
      walk(model.folders.map((folder) => expectedNode(folder, index)));
      const holds = (name) => name.toLowerCase().includes('a');
      const expected = (options) => [
        ...(holds(str(model, 'name')) ? [id] : []),
        ...order
          .filter((node) =>
            node.kind === 'folder'
              ? options.folders && node.folderType === 'user'
              : node.kind !== 'relationship' || options.relations,
          )
          .filter((node) => holds(node.name))
          .map((node) => node.id),
      ];
      const ids = (matches) => matches.map((match) => match.id);
      const plain = await read(`/api/models/${id}/find?text=a`);
      const plainExpected = expected({ folders: false, relations: false });
      assert(
        plain.json.total === plainExpected.length,
        `the find counted ${plain.json.total}, not ${plainExpected.length}`,
      );
      assert(
        same(ids(plain.json.matches), plainExpected.slice(0, 1000)),
        'the matches are not those of the tree, in its order',
      );
      assert(plain.json.next?.id === plainExpected[0], 'the next match is not the first');

      // With folders and relations, from the first match on, and backward from it: none before.
      const first = encodeURIComponent(plainExpected[0] ?? id);
      const all = await read(
        `/api/models/${id}/find?text=a&folders=true&relations=true&from=${first}`,
      );
      const allExpected = expected({ folders: true, relations: true });
      assert(all.json.total === allExpected.length, `the find of all counted ${all.json.total}`);
      const after = allExpected[allExpected.indexOf(plainExpected[0] ?? id) + 1];
      assert(all.json.next?.id === after, 'the next match after the first differs');
      const back = await read(`/api/models/${id}/find?text=a&backward=true&from=${first}`);
      assert(back.json.next === undefined, 'the find went back before the first match');

      // The bound of ADR-0011: the reads of the search without its criteria, so never more calls
      // than the search of the same text.
      const search = await read(`/api/models/${id}/search?text=a`);
      assert(
        plain.calls <= search.calls,
        `the find took ${plain.calls} calls, more than the search's ${search.calls}`,
      );
      return `${plain.json.total} matches, ${all.json.total} with folders and relations, in ${plain.calls} calls (the search ${search.calls})`;
    });

    await step(`the property keys of ${label} are those of its file`, async () => {
      // Every user property in the model, wherever it is: Archi lists the keys of all of them.
      const keys = new Set();
      const collect = (value) => {
        if (Array.isArray(value)) {
          value.forEach(collect);
        } else if (value !== null && typeof value === 'object') {
          if (value.eClass === 'Property' && str(value, 'key').trim() !== '') {
            keys.add(str(value, 'key'));
          }
          Object.values(value).forEach(collect);
        }
      };
      collect(model);
      const { json, calls } = await read(`/api/models/${id}/property-keys`);
      assert(
        same([...json.keys].sort(), [...keys].sort()),
        `the property keys differ: ${JSON.stringify(json.keys)}`,
      );
      assert(calls <= 2 + OVERHEAD_CALLS, `the property keys took ${calls} calls`);
      return `${json.keys.length} keys in ${calls} calls`;
    });

    await step(`the values of every property key of ${label} are those of its file`, async () => {
      // As Archi's value cell offers them: the values of the key anywhere in the model.
      const byKey = new Map();
      const collect = (value) => {
        if (Array.isArray(value)) {
          value.forEach(collect);
        } else if (value !== null && typeof value === 'object') {
          if (value.eClass === 'Property') {
            const values = byKey.get(str(value, 'key')) ?? new Set();
            if (str(value, 'value').trim() !== '') {
              values.add(str(value, 'value'));
            }
            byKey.set(str(value, 'key'), values);
          }
          Object.values(value).forEach(collect);
        }
      };
      collect(model);
      let maxCalls = 0;
      await mapLimit([...byKey], 8, async ([key, values]) => {
        const { json, calls } = await read(
          `/api/models/${id}/property-values?key=${encodeURIComponent(key)}`,
        );
        assert(
          same([...json.values].sort(), [...values].sort()),
          `the values of ${key} differ: ${JSON.stringify(json.values)}`,
        );
        assert(calls <= 2 + OVERHEAD_CALLS, `the values of ${key} took ${calls} calls`);
        maxCalls = Math.max(maxCalls, calls);
      });
      return `${byKey.size} keys, at most ${maxCalls} calls`;
    });

    await step(
      `the versions of every object of ${label} are those of its read models`,
      async () => {
        const ids = [...versions.keys()];
        let maxCalls = 0;
        // As a client asks for them: at most 100 IDs per read.
        for (let start = 0; start < ids.length; start += 100) {
          const batch = ids.slice(start, start + 100);
          const query = batch.map((each) => `ids=${encodeURIComponent(each)}`).join('&');
          const { json, calls } = await read(`/api/models/${id}/versions?${query}`);
          assert(json.missing.length === 0, `versions misses ${JSON.stringify(json.missing)}`);
          for (const item of json.items) {
            assert(
              item.version === versions.get(item.target.id),
              `the version of ${item.target.id} differs from its read model`,
            );
            // The name from the same read, as a replace renames from it (since iteration 14).
            assert(
              item.name === str(index.byId.get(item.target.id), 'name'),
              `the name of ${item.target.id} differs from its file`,
            );
          }
          assert(json.items.length === batch.length, 'versions answers fewer objects');
          assert(calls <= 2 + OVERHEAD_CALLS, `the versions took ${calls} calls`);
          maxCalls = Math.max(maxCalls, calls);
        }
        return `${ids.length} objects, at most ${maxCalls} calls per 100`;
      },
    );
  }

  await step('reading wrote nothing: the fingerprint is unchanged', async () => {
    const after = await datasetFingerprint(healthyDataUrl, access);
    assert(
      same(after, before),
      `the dataset changed: ${JSON.stringify(before)} became ${JSON.stringify(after)}`,
    );
    return `${after.count} triples`;
  });
}
