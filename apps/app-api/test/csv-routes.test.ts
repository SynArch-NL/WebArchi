// Archi's CSV files at the app-api (iteration 17): the export with format=csv as one zip with the
// three files and Archi's options, and the operation importCsv with its status log and its
// inverse.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { ARCHI_MODEL_VERSION, compareModels, type ArchimateModel } from '@webarchi/core';
import { csvTexts } from '@webarchi/exchange';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Operation } from '../src/models/operations-contract.ts';
import { operate, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHI_TESTS = new URL('../../../archi-master/tests/', import.meta.url);
const ARCHISURANCE = new URL(
  'com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ARCHI_TESTS,
);
const CSV_DATA = new URL('com.archimatetool.csv.tests/testdata/', ARCHI_TESTS);

function load(url: URL): ArchimateModel {
  return {
    ...loadArchimateFile(new Uint8Array(readFileSync(url))).model,
    version: ARCHI_MODEL_VERSION,
  };
}

function csv(name: string): string {
  return readFileSync(new URL(name, CSV_DATA), 'utf8');
}

let context: OperationsApp | undefined;

function app() {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context.app;
}

beforeAll(async () => {
  context = await operationsApp([['m1', load(ARCHISURANCE)]]);
}, 30_000);

afterAll(async () => {
  await context?.app.close();
});

async function exported(): Promise<ArchimateModel> {
  const response = await app().inject({ method: 'GET', url: '/api/models/m1/export' });
  return loadArchimateFile(new Uint8Array(response.rawPayload)).model;
}

describe('the CSV export', () => {
  it('answers a zip of the three files as Archi writes them, with the options', async () => {
    const response = await app().inject({
      method: 'GET',
      url: '/api/models/m1/export?format=csv&delimiter=semicolon&prefix=x-&encoding=UTF-8%20BOM',
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['content-disposition']).toContain('filename="Archisurance.zip"');
    const files = unzipSync(new Uint8Array(response.rawPayload));
    expect(Object.keys(files).sort()).toEqual([
      'x-elements.csv',
      'x-properties.csv',
      'x-relations.csv',
    ]);
    const elements = new TextDecoder('utf-8', { ignoreBOM: true }).decode(files['x-elements.csv']);
    expect(elements.startsWith('﻿"ID";"Type";"Name";"Documentation";"Specialization"\r\n')).toBe(
      true,
    );
    const expected = csvTexts(await exported(), { delimiter: ';' });
    expect(elements.slice(1)).toBe(expected.elements);
  });

  it('refuses a prefix with a path separator, which would put the files in other folders', async () => {
    for (const prefix of ['../../evil/', 'a\\b', 'sub/']) {
      const response = await app().inject({
        method: 'GET',
        url: `/api/models/m1/export?format=csv&prefix=${encodeURIComponent(prefix)}`,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json<{ code: string }>().code).toBe('InvalidRequest');
    }
  });

  it('refuses an unknown delimiter', async () => {
    const response = await app().inject({
      method: 'GET',
      url: '/api/models/m1/export?format=csv&delimiter=pipe',
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('importCsv', { timeout: 60_000 }, () => {
  it("imports Archi's test files with the status log, and undoes them exactly", async () => {
    const before = await exported();
    const response = await operate(app(), {
      type: 'importCsv',
      elements: csv('test1-elements.csv'),
      relations: csv('test1-relations.csv'),
      properties: csv('test1-properties.csv'),
    });
    expect(response.statusCode, response.body).toBe(200);
    const answer = response.json<{
      inverse: Operation;
      importLog: { code: string; labels: string[] }[];
    }>();
    expect(answer.importLog).toContainEqual(
      expect.objectContaining({ code: 'ElementAdded', labels: ['Business Actor'] }),
    );
    const after = await exported();
    expect(after.name).toBe('Test Model');
    expect(answer.inverse.type).toBe('replaceModel');
    const undo = await operate(app(), answer.inverse);
    expect(undo.statusCode).toBe(200);
    expect(compareModels(before, await exported())).toEqual([]);
  });

  it("refuses a file with Archi's message, changing nothing", async () => {
    const before = await exported();
    const response = await operate(app(), {
      type: 'importCsv',
      elements: '"ID","Type","Name","Documentation","Specialization"\r\n"x","Thing","","",""',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      code: 'InvalidFile',
      message: 'Type should be of ArchiMate element type',
    });
    expect(compareModels(before, await exported())).toEqual([]);
    const none = await operate(app(), { type: 'importCsv' });
    expect(none.statusCode).toBe(400);
  });

  it('refuses a text that a model file cannot hold, in any of the three files, changing nothing', async () => {
    const before = await exported();
    const header = '"ID","Type","Name","Documentation","Specialization"\r\n';
    const cases: [Operation, string][] = [
      [
        { type: 'importCsv', elements: `${header}"csv-1","BusinessActor","a\u0001b","",""` },
        'The name of object csv-1 holds the character U+0001',
      ],
      [
        { type: 'importCsv', elements: `${header}"csv-1","BusinessActor","a","doc\u0002",""` },
        'The documentation of object csv-1 holds the character U+0002',
      ],
      [
        {
          type: 'importCsv',
          elements: `${header}"csv-1","BusinessActor","a","",""`,
          properties: '"ID","Key","Value"\r\n"csv-1","k","v\u0003"',
        },
        'The properties[0].value of object csv-1 holds the character U+0003',
      ],
    ];
    for (const [operation, message] of cases) {
      const response = await operate(app(), operation);
      expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
      expect(response.json()).toMatchObject({ code: 'InvalidText' });
      expect(response.json<{ message: string }>().message).toContain(message);
    }
    expect(compareModels(before, await exported())).toEqual([]);
  });
});
