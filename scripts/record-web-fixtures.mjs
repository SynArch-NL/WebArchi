// Records the fixtures of the web app's component tests (the mock/fixture step of the GUI slices,
// development agreements §11): real answers of the app-api of the webarchi-smoke stack for the
// demo model (Archisurance), written as a TypeScript module typed by @webarchi/app-api-client, so
// that a contract change that the fixtures no longer fit fails the typecheck.
//
//   pnpm stack:test:up && node scripts/record-web-fixtures.mjs
//
// The fixtures are frozen: record them again only deliberately, and review the diff.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { REPO_ROOT } from './lib/healthydata.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
const MODEL_ID = 'demo-archisurance';
const TARGET = 'apps/web/test/fixtures/archisurance.ts';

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
console.log(
  `Wrote ${TARGET}: ${String(Object.keys(folders).length)} folders, ${String(conceptIds.length)} concepts, 1 view, ${String(Object.keys(searches).length)} searches.`,
);
