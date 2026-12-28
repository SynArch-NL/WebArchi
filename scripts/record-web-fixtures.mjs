// Records the fixtures of the web app's component tests (the mock/fixture step of the GUI slices,
// development agreements §11): real answers of the app-api of the webarchi-smoke stack for the
// demo model (Archisurance), written as a TypeScript module typed by @webarchi/app-api-client, so
// that a contract change that the fixtures no longer fit fails the typecheck. The answers of
// operations (ADR-0014) are recorded on a copy of Archisurance that is imported for them and
// deleted afterwards: the demo model is never edited. The editing package gets the Layered View
// from the same answers, for its tests of the plans of the editor on a stored view.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && node scripts/record-web-fixtures.mjs'
//
// The fixtures are frozen: record them again only deliberately, and review the diff.

import './lib/require-stack-lock.mjs';

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { admin, answered } from '../tests/integration/measuring.mjs';
import { MODEL_FILES } from '../tests/integration/smoke/models.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';
import { withCleanUp } from './lib/smoke-runner.mjs';

const MODEL_ID = 'demo-archisurance';
const TARGET = 'apps/web/test/fixtures/archisurance.ts';
const OPERATIONS_TARGET = 'apps/web/test/fixtures/operations.ts';
const METAMODEL_TARGET = 'apps/web/test/fixtures/metamodel.ts';
const VALIDATION_TARGET = 'apps/web/test/fixtures/validation.ts';
const EDITING_TARGET = 'packages/editing/test/fixtures/archisurance-views.ts';

/** @typedef {Record<string, any>} Answers what the app-api answered, by a name for what was asked */
/** @typedef {import('../tests/integration/measuring.mjs').Operation} Operation */

/** @param {string} path */
const get = async (path) => (await admin.read(path)).json;

const model = `/api/models/${MODEL_ID}`;
const models = await get('/api/models');
const details = await get(model);
const tree = await get(`${model}/tree`);

// Every folder, down from the top-level folders.
/** @type {Answers} */
const folders = {};
/** @type {(content: { items: { kind: string, id: string }[] }) => string[]} */
const foldersIn = ({ items }) =>
  items.filter((item) => item.kind === 'folder').map((item) => item.id);
const pending = foldersIn(tree);
for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
  const folder = await get(`${model}/tree/${encodeURIComponent(id)}`);
  folders[id] = folder;
  pending.push(...foldersIn(folder));
}

// A few concepts of every kind the properties panel shows, found by name and type.
/** @type {Answers} */
const searches = {};
const search = async (/** @type {string} */ query) => {
  const result = await get(`${model}/search?${query}`);
  searches[query] = result;
  return result;
};
await search('text=customer');
await search('types=BusinessActor');
// The filters of the tree (workset 6), with the query strings that the web app builds.
await search('text=customer&allFolders=true');
await search('text=%5Ecust.*er%24&regex=true');
await search('text=premium&in=name%2Cdocumentation');
await search('types=BusinessActor%2CBusinessRole');
await search('views=true');
const picks = /** @type {const} */ ([
  ['text=Client&types=BusinessActor', 'Client'],
  ['text=Customer&types=BusinessRole', 'Customer'],
  ['text=Handle%20Claim&types=BusinessProcess', 'Handle Claim'],
]);
/** @type {string[]} */
const conceptIds = [];
for (const [query, name] of picks) {
  /** @type {{ matches: { id: string, name: string }[] }} */
  const { matches } = await search(query);
  const match = matches.find((item) => item.name === name);
  if (match === undefined) {
    throw new Error(`No concept ${name} in the demo model`);
  }
  conceptIds.push(match.id);
}
const firstRelations = await get(`${model}/concepts/${conceptIds[0]}/relations`);
const relationship = firstRelations.items[0]?.relationship.id;
if (relationship !== undefined) {
  conceptIds.push(relationship);
}
/** @type {Answers} */
const concepts = {};
/** @type {Answers} */
const relations = {};
/** @type {Answers} */
const conceptViews = {};
for (const id of conceptIds) {
  concepts[id] = await get(`${model}/concepts/${id}`);
  relations[id] = await get(`${model}/concepts/${id}/relations`);
  conceptViews[id] = await get(`${model}/concepts/${id}/views`);
}
const views = { 4056: await get(`${model}/views/4056`) };
const propertyKeys = await get(`${model}/property-keys`);
// Where the objects that the properties panel links to are in the tree.
const located = new Set([...conceptIds, '4056']);
for (const id of conceptIds) {
  for (const item of relations[id].items) {
    located.add(item.relationship.id);
  }
  for (const view of conceptViews[id].items) {
    located.add(view.id);
  }
}
/** @type {Answers} */
const treePaths = {};
for (const id of located) {
  treePaths[id] = await get(`${model}/tree-path/${encodeURIComponent(id)}`);
}

const demoOnly = {
  items: models.items.filter((/** @type {{ id: string }} */ item) => item.id === MODEL_ID),
};
/** @type {(name: string, type: string, value: unknown) => string} */
const constant = (name, type, value) =>
  `export const ${name}: ${type} = ${JSON.stringify(value)};\n`;
const source = [
  '// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the demo model',
  '// (Archisurance) as the app-api answers for it. Frozen: record again only deliberately. Do not edit.',
  '',
  'import type {',
  '  ConceptDetails,',
  '  ConceptViewsResponse,',
  '  PropertyKeysResponse,',
  '  TreePathResponse,',
  '  FolderResponse,',
  '  ModelDetails,',
  '  ModelList,',
  '  RelationsResponse,',
  '  SearchResponse,',
  '  TreeResponse,',
  '  ViewContent,',
  "} from '@webarchi/app-api-client';",
  '',
  `export const MODEL_ID = ${JSON.stringify(MODEL_ID)};`,
  constant('models', 'ModelList', demoOnly),
  constant('model', 'ModelDetails', details),
  constant('tree', 'TreeResponse', tree),
  constant('folders', 'Readonly<Record<string, FolderResponse>>', folders),
  constant('concepts', 'Readonly<Record<string, ConceptDetails>>', concepts),
  constant('relations', 'Readonly<Record<string, RelationsResponse>>', relations),
  constant('conceptViews', 'Readonly<Record<string, ConceptViewsResponse>>', conceptViews),
  constant('views', 'Readonly<Record<string, ViewContent>>', views),
  '/** Searches by their query string. */',
  constant('searches', 'Readonly<Record<string, SearchResponse>>', searches),
  constant('propertyKeys', 'PropertyKeysResponse', propertyKeys),
  constant('treePaths', 'Readonly<Record<string, TreePathResponse>>', treePaths),
].join('\n');

const file = join(REPO_ROOT, TARGET);
const config = (await resolveConfig(file)) ?? {};
writeFileSync(file, await format(source, { ...config, filepath: file }));

// The Layered View for the editing package, from the same answers.
const editingSource = [
  '// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the Layered',
  '// View of the demo model (Archisurance) as the app-api answers it, for the tests of the plans',
  '// of the editor on a stored view. Frozen: record again only deliberately. Do not edit.',
  '',
  "import type { ViewContent } from '@webarchi/app-api-client';",
  '',
  `export const MODEL_ID = ${JSON.stringify(MODEL_ID)};`,
  constant('views', 'Readonly<Record<string, ViewContent>>', views),
].join('\n');
const editingFile = join(REPO_ROOT, EDITING_TARGET);
writeFileSync(editingFile, await format(editingSource, { ...config, filepath: editingFile }));

// The answers of operations, on a copy of Archisurance.
/** @type {Answers} */
const operations = {};
/** @param {string} copy the ID of the copy */
async function recordOperations(copy) {
  const [client] = conceptIds;
  /** @type {{ items: { id: string, folderType?: string }[] }} */
  const { items: topLevel } = tree;
  const business = topLevel.find((item) => item.folderType === 'business')?.id;
  const actors = Object.values(folders).find(
    ({ folder, items }) =>
      folder.text === 'Actors' &&
      items.some((/** @type {{ id: string }} */ item) => item.id === client),
  );
  if (client === undefined || business === undefined || actors === undefined) {
    throw new Error('the demo model has no Client in a folder Actors, or no Business folder');
  }
  /** @type {(name: string, operation: Operation, options?: { dryRun: boolean }) => Promise<any>} */
  const operate = async (name, operation, options) => {
    const { json } = await admin.operate(copy, operation, { ...options, what: name });
    operations[name] = json;
    return json;
  };
  /** @type {(name: string, status: number, operation: Operation) => Promise<void>} */
  const refused = async (name, status, operation) => {
    const answer = await admin.request('POST', `/api/models/${copy}/operations`, { operation });
    operations[name] = answered(answer, status, name).json;
  };
  const { version } = await get(`/api/models/${copy}/concepts/${client}`);
  const renamed = await operate('rename', {
    type: 'rename',
    target: { kind: 'concept', id: client },
    name: 'Client (renamed)',
    expected: version,
  });
  await operate('renameUndo', renamed.inverse);
  await refused('conflict', 409, {
    type: 'rename',
    target: { kind: 'concept', id: client },
    name: 'Lost',
    expected: 'an outdated version',
  });
  await refused('fixedFolder', 400, {
    type: 'rename',
    target: { kind: 'folder', id: business },
    name: 'Renamed',
    expected: (await get(`/api/models/${copy}/tree/${business}`)).version,
  });
  await operate(
    'deleteDryRun',
    { type: 'delete', targets: [{ target: { kind: 'concept', id: client }, expected: version }] },
    { dryRun: true },
  );
  const created = await operate('create', {
    type: 'createElement',
    folder: actors.folder.id,
    elementType: 'BusinessActor',
    id: 'id-recorded-actor',
  });
  await operate('createUndo', created.inverse);
  operations.versions = await get(
    `/api/models/${copy}/versions?ids=${client}&ids=${encodeURIComponent(business)}&ids=missing`,
  );
}
const { archisurance } = MODEL_FILES;
const imported = await admin.importFile(readFileSync(archisurance.path), archisurance.name);
await withCleanUp(
  () => recordOperations(imported.json.id),
  () => admin.deleteModel(imported.json.id),
);
const operationsSource = [
  '// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the answers of',
  "// operations on a copy of Archisurance, whose Archi IDs are the demo model's and whose versions",
  "// are the copy's. Frozen: record again only deliberately. Do not edit.",
  '',
  'import type {',
  '  OperationErrorResponse,',
  '  OperationResult,',
  '  VersionsResponse,',
  "} from '@webarchi/app-api-client';",
  '',
  '/** Client renamed to "Client (renamed)", and the answer to its inverse. */',
  constant('renameResult', 'OperationResult', operations.rename),
  constant('renameUndoResult', 'OperationResult', operations.renameUndo),
  '/** A rename of Client that expects an outdated version (409 ConflictingChange). */',
  constant('conflictError', 'OperationErrorResponse', operations.conflict),
  '/** A rename of the Business folder (400 FixedFolder). */',
  constant('fixedFolderError', 'OperationErrorResponse', operations.fixedFolder),
  '/** The dry run of a delete of Client, with its impact. */',
  constant('deleteDryRun', 'OperationResult', operations.deleteDryRun),
  '/** A Business Actor created in the Actors folder, and the answer to its inverse. */',
  constant('createResult', 'OperationResult', operations.create),
  constant('createUndoResult', 'OperationResult', operations.createUndo),
  '/** The versions of Client, the Business folder, and a missing ID. */',
  constant('versions', 'VersionsResponse', operations.versions),
].join('\n');
const operationsFile = join(REPO_ROOT, OPERATIONS_TARGET);
writeFileSync(
  operationsFile,
  await format(operationsSource, { ...config, filepath: operationsFile }),
);
// The installed metamodel: the relationship rules that a view applies while a connection is drawn.
const metamodelSource = [
  '// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the metamodel',
  '// that the semantic installation put in OneDB. Frozen: record again only deliberately. Do not edit.',
  '',
  "import type { MetamodelResponse } from '@webarchi/app-api-client';",
  '',
  constant('metamodel', 'MetamodelResponse', await get('/api/metamodel')),
].join('\n');
const metamodelFile = join(REPO_ROOT, METAMODEL_TARGET);
writeFileSync(metamodelFile, await format(metamodelSource, { ...config, filepath: metamodelFile }));
// The validation of the demo model with all eight checks (iteration 16), for the Validator panel.
const validationSource = [
  '// Recorded by scripts/record-web-fixtures.mjs from the app-api of the smoke stack: the validation',
  '// of the demo model (Archisurance) with all checks. Frozen: record again only deliberately. Do not',
  '// edit.',
  '',
  "import type { ValidationResponse } from '@webarchi/app-api-client';",
  '',
  constant('validation', 'ValidationResponse', await get(`${model}/validation`)),
].join('\n');
const validationFile = join(REPO_ROOT, VALIDATION_TARGET);
writeFileSync(
  validationFile,
  await format(validationSource, { ...config, filepath: validationFile }),
);
console.log(
  `Wrote ${TARGET}: ${String(Object.keys(folders).length)} folders, ${String(conceptIds.length)} concepts, 1 view, ${String(Object.keys(searches).length)} searches; ${OPERATIONS_TARGET}; ${METAMODEL_TARGET}; ${VALIDATION_TARGET}; and ${EDITING_TARGET}.`,
);
