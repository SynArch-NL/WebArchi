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

import { REPO_ROOT } from './lib/healthydata.mjs';
import { installSession } from './lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession({ appApiUrl: APP_API_URL });
const MODEL_ID = 'demo-archisurance';
const TARGET = 'apps/web/test/fixtures/archisurance.ts';
const OPERATIONS_TARGET = 'apps/web/test/fixtures/operations.ts';
const METAMODEL_TARGET = 'apps/web/test/fixtures/metamodel.ts';
const VALIDATION_TARGET = 'apps/web/test/fixtures/validation.ts';
const EDITING_TARGET = 'packages/editing/test/fixtures/archisurance-views.ts';
const ARCHISURANCE_FILE = join(
  REPO_ROOT,
  'archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
);

async function get(path) {
  const response = await fetch(`${APP_API_URL}${path}`, {
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`${path}: ${String(response.status)} ${await response.text()}`);
  }
  return response.json();
}

const model = `/api/models/${MODEL_ID}`;
const models = await get('/api/models');
const details = await get(model);
const tree = await get(`${model}/tree`);

// Every folder, down from the top-level folders.
const folders = {};
const pending = tree.items.filter((item) => item.kind === 'folder').map((item) => item.id);
while (pending.length > 0) {
  const id = pending.shift();
  const folder = await get(`${model}/tree/${encodeURIComponent(id)}`);
  folders[id] = folder;
  pending.push(...folder.items.filter((item) => item.kind === 'folder').map((item) => item.id));
}

// A few concepts of every kind the properties panel shows, found by name and type.
const searches = {};
const search = async (query) => {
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
const picks = [
  ['text=Client&types=BusinessActor', 'Client'],
  ['text=Customer&types=BusinessRole', 'Customer'],
  ['text=Handle%20Claim&types=BusinessProcess', 'Handle Claim'],
];
const conceptIds = [];
for (const [query, name] of picks) {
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
const concepts = {};
const relations = {};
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
  relations[id].items.forEach((item) => located.add(item.relationship.id));
  conceptViews[id].items.forEach((view) => located.add(view.id));
}
const treePaths = {};
for (const id of located) {
  treePaths[id] = await get(`${model}/tree-path/${encodeURIComponent(id)}`);
}

const demoOnly = { items: models.items.filter((item) => item.id === MODEL_ID) };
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
async function send(method, path, body) {
  const response = await fetch(`${APP_API_URL}${path}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    json: response.status === 204 ? undefined : await response.json(),
  };
}
const importedCopy = await fetch(
  `${APP_API_URL}/api/models/import?fileName=Archisurance.archimate`,
  {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
    body: readFileSync(ARCHISURANCE_FILE),
  },
);
if (importedCopy.status !== 201) {
  throw new Error(`The copy of Archisurance was not imported: ${String(importedCopy.status)}`);
}
const copy = `/api/models/${(await importedCopy.json()).id}`;
const operations = {};
try {
  const client = conceptIds[0];
  const business = tree.items.find((item) => item.folderType === 'business').id;
  const operate = async (name, operation, options = {}) => {
    const answer = await send('POST', `${copy}/operations`, { operation, ...options });
    if (answer.status !== (options.status ?? 200)) {
      throw new Error(`${name}: ${String(answer.status)} ${JSON.stringify(answer.json)}`);
    }
    operations[name] = answer.json;
    return answer.json;
  };
  const version = (await get(`${copy}/concepts/${client}`)).version;
  const renamed = await operate('rename', {
    type: 'rename',
    target: { kind: 'concept', id: client },
    name: 'Client (renamed)',
    expected: version,
  });
  await operate('renameUndo', renamed.inverse);
  operations.conflict = (
    await send('POST', `${copy}/operations`, {
      operation: {
        type: 'rename',
        target: { kind: 'concept', id: client },
        name: 'Lost',
        expected: 'an outdated version',
      },
    })
  ).json;
  operations.fixedFolder = (
    await send('POST', `${copy}/operations`, {
      operation: {
        type: 'rename',
        target: { kind: 'folder', id: business },
        name: 'Renamed',
        expected: (await get(`${copy}/tree/${business}`)).version,
      },
    })
  ).json;
  await operate(
    'deleteDryRun',
    { type: 'delete', targets: [{ target: { kind: 'concept', id: client }, expected: version }] },
    { dryRun: true },
  );
  const actorsFolder = Object.values(folders).find(
    (folder) => folder.folder.text === 'Actors' && folder.items.some((item) => item.id === client),
  );
  const created = await operate('create', {
    type: 'createElement',
    folder: actorsFolder.folder.id,
    elementType: 'BusinessActor',
    id: 'id-recorded-actor',
  });
  await operate('createUndo', created.inverse);
  operations.versions = await get(
    `${copy}/versions?ids=${client}&ids=${encodeURIComponent(business)}&ids=missing`,
  );
} finally {
  await send('DELETE', copy);
}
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
  "import type { GetResponse } from '@webarchi/app-api-client';",
  '',
  constant('metamodel', "GetResponse<'/api/metamodel'>", await get('/api/metamodel')),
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
