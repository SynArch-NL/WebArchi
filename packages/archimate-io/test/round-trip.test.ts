// Round trips: import, export, and import again give a canonically equal model, for every
// reference model and for generated models (development plan, iteration 3, acceptance).

import { readFileSync } from 'node:fs';

import { compareModels, type ArchimateModel } from '@webarchi/core';
import { archimateModel } from '@webarchi/core/testing';
import fc from 'fast-check';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  imagePathsOf,
  loadArchimateFile,
  readArchimateFile,
  serializeArchimateXml,
  writeArchimateFile,
} from '../src/index.ts';
import { parseArchimateXml } from '../src/parse.ts';
import { readArchiTestData, readArchiTestModel, type ArchiTestModel } from './archi-test-models.ts';

/** Property-based tests run many models; they get more than the default 5 seconds. */
const PROPERTY_TIMEOUT = 30_000;

const FIXTURES = new URL('fixtures/archi-5.5/', import.meta.url);

const REFERENCE_FILES: readonly [string, () => Uint8Array][] = [
  ...(
    [
      'archisurance',
      'copySnapshot',
      'deleteHandler',
      'findReplace',
      'testModel1',
      'importer',
      'compatibility1',
    ] as const satisfies readonly ArchiTestModel[]
  ).map((name): [string, () => Uint8Array] => [name, () => strToU8(readArchiTestModel(name))]),
  ['model_zipped', () => readArchiTestData('models/model_zipped.archimate')],
  ...['edge-cases', 'legacy-names', 'text-escaping', 'archimate2', 'version-4.4'].flatMap(
    (name): [string, () => Uint8Array][] => [
      [
        `${name} (input)`,
        () => new Uint8Array(readFileSync(new URL(`${name}.archimate`, FIXTURES))),
      ],
      [
        `${name} (saved by Archi)`,
        () => new Uint8Array(readFileSync(new URL(`${name}.saved.archimate`, FIXTURES))),
      ],
    ],
  ),
];

/** The model as it is written: with the model version that Archi writes. */
const asWritten = (model: ArchimateModel): ArchimateModel => ({ ...model, version: '5.0.0' });

describe('round trips of the reference models', () => {
  it.each(REFERENCE_FILES)('%s: import, export, and import give an equal model', (name, bytes) => {
    const first = loadArchimateFile(bytes());
    // The edge cases include a connection whose ends do not show its relationship's ends; Archi's
    // command line saved it without the model checker, which writeArchimateFile does not skip.
    expect(first.modelCheck.length > 0).toBe(name.startsWith('edge-cases'));
    const exported =
      first.modelCheck.length > 0
        ? strToU8(serializeArchimateXml(first.model))
        : writeArchimateFile(first.model, first.images);
    const second = loadArchimateFile(exported);
    expect(compareModels(asWritten(first.model), second.model)).toEqual([]);
    expect([...second.images.keys()]).toEqual(
      imagePathsOf(first.model).filter((path) => first.images.has(path)),
    );
    expect(second.compatibilityHandlers).toEqual([]);
  });
});

describe('round trips of generated models', () => {
  it(
    'write and read give an equal model, as XML with either line separator',
    () => {
      fc.assert(
        fc.property(
          archimateModel,
          fc.constantFrom('\n', '\r\n' as const),
          (model, lineSeparator) => {
            const xml = serializeArchimateXml(model, { lineSeparator });
            const read = parseArchimateXml(xml);
            expect(read.warnings).toEqual([]);
            expect(compareModels(model, read.model)).toEqual([]);
            // Writing what was read gives the same text again.
            expect(serializeArchimateXml(read.model, { lineSeparator })).toBe(xml);
          },
        ),
        { numRuns: 150 },
      );
    },
    PROPERTY_TIMEOUT,
  );

  it(
    'write and read give an equal model and the same images, as an archive',
    () => {
      fc.assert(
        fc.property(
          archimateModel,
          fc.uint8Array({ minLength: 1, maxLength: 64 }),
          (model, bytes) => {
            const paths = imagePathsOf(model);
            // An archive holds images in the images folder only, as in Archi.
            const inFolder = paths.filter(
              (path) => path.startsWith('images/') && !path.endsWith('/'),
            );
            const images = new Map(inFolder.map((path) => [path, bytes]));
            const file = readArchimateFile(writeArchimateFile(model, images));
            expect(file.archive).toBe(images.size > 0);
            expect(compareModels(model, file.model)).toEqual([]);
            expect([...file.images.keys()]).toEqual(inFolder);
            expect(file.warnings.map((warning) => warning.message)).toEqual(
              paths
                .filter((path) => !images.has(path))
                .map((path) => `The image '${path}' is not in the file.`),
            );
          },
        ),
        { numRuns: 100 },
      );
    },
    PROPERTY_TIMEOUT,
  );
});
