// Reads Archi's XML sources for the tests, independently of the generator's XML parser, so the
// generated tables are compared with the source files themselves.

import { readFileSync } from 'node:fs';

const MODEL_DIR = new URL('../../../archi-master/com.archimatetool.model/', import.meta.url);

export function readArchiModelFile(path: string): string {
  return readFileSync(new URL(path, MODEL_DIR), 'utf8');
}

const EDITOR_TEST_DATA = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/',
  import.meta.url,
);

/** Test data of Archi's editor tests (`testdata/` of com.archimatetool.editor.tests) as bytes. */
export function readArchiTestData(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(path, EDITOR_TEST_DATA)));
}

export interface MatrixEntry {
  readonly source: string;
  readonly target: string;
  readonly relations: string;
}

/** All `<target>` entries of relationships.xml with their `<source>`. */
export function readRelationshipsXml(): MatrixEntry[] {
  const entries: MatrixEntry[] = [];
  let source: string | undefined;
  for (const line of readArchiModelFile('model/relationships.xml').split('\n')) {
    const sourceMatch = /<source concept="(\w+)"/.exec(line);
    if (sourceMatch) {
      source = sourceMatch[1];
      continue;
    }
    const targetMatch = /<target concept="(\w+)" relations="(\w*)"/.exec(line);
    if (targetMatch) {
      if (source === undefined) {
        throw new Error('relationships.xml: target outside a source');
      }
      entries.push({ source, target: targetMatch[1] ?? '', relations: targetMatch[2] ?? '' });
    }
  }
  return entries;
}

/** Key letter -> relationship name from relationships-keys.xml. */
export function readRelationshipKeysXml(): Map<string, string> {
  const source = readArchiModelFile('model/relationships-keys.xml');
  return new Map(
    [...source.matchAll(/<key char="(\w)" relationship="(\w+)"/g)].map((match) => [
      match[1] ?? '',
      match[2] ?? '',
    ]),
  );
}

export interface ViewpointEntry {
  readonly id: string;
  readonly name: string;
  readonly concepts: readonly string[];
}

/** The viewpoints of viewpoints.xml with their raw concept entries. */
export function readViewpointsXml(): ViewpointEntry[] {
  const source = readArchiModelFile('model/viewpoints.xml');
  return [...source.matchAll(/<viewpoint id="(\w+)">([\s\S]*?)<\/viewpoint>/g)].map((match) => {
    const body = match[2] ?? '';
    return {
      id: match[1] ?? '',
      name: /<name xml:lang="en">([^<]+)<\/name>/.exec(body)?.[1] ?? '',
      concepts: [...body.matchAll(/<concept>([^<]+)<\/concept>/g)].map((concept) =>
        (concept[1] ?? '').trim(),
      ),
    };
  });
}
