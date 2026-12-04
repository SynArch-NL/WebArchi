// A rule of the exchange export that a one-line change broke unnoticed (issue #325), with the text
// expected written out: a property key that the model uses more than once has one definition, and
// every use refers to it (XMLModelExporter.getAllUniquePropertyKeysForModel: the keys in the order
// found get `propid-1`, `propid-2`, …, and the definitions are written sorted by key).

import { describe, expect, it } from 'vitest';

import { createModel, createObject, type ArchimateModel, type Folder } from '@webarchi/core';

import { parseExchangeXml, writeExchangeXml } from '../src/index.ts';
import { sequentialIds } from './support.ts';

/** Two actors that both have the keys `zone` and `area`, the first `zone` twice. */
function model(): ArchimateModel {
  const created = createModel('Keys', { newId: sequentialIds('folder-') });
  const actor = (id: string, properties: readonly (readonly [string, string])[]) =>
    createObject('BusinessActor', {
      id,
      name: id,
      properties: properties.map(([key, value]) => createObject('Property', { key, value })),
    });
  return {
    ...created,
    id: 'model',
    folders: created.folders.map((folder: Folder) =>
      folder.type === 'business'
        ? {
            ...folder,
            elements: [
              actor('first', [
                ['zone', 'north'],
                ['area', 'one'],
                ['zone', 'south'],
              ]),
              actor('second', [
                ['area', 'two'],
                ['zone', 'east'],
              ]),
            ],
          }
        : folder,
    ),
  };
}

const between = (text: string, open: string, close: string) =>
  text.slice(text.indexOf(open), text.indexOf(close) + close.length);

describe('a property key that a model uses more than once, in an exchange file', () => {
  const xml = writeExchangeXml(model(), { lineSeparator: '\n' });

  it('has one definition per key, numbered in the order found and written sorted by key', () => {
    expect(between(xml, '<propertyDefinitions>', '</propertyDefinitions>')).toBe(
      [
        '<propertyDefinitions>',
        '    <propertyDefinition identifier="propid-2" type="string">',
        '      <name>area</name>',
        '    </propertyDefinition>',
        '    <propertyDefinition identifier="propid-1" type="string">',
        '      <name>zone</name>',
        '    </propertyDefinition>',
        '  </propertyDefinitions>',
      ].join('\n'),
    );
  });

  it('refers to that one definition at every use', () => {
    expect(xml.match(/propertyDefinitionRef="[^"]*"/g)).toEqual([
      'propertyDefinitionRef="propid-1"',
      'propertyDefinitionRef="propid-2"',
      'propertyDefinitionRef="propid-1"',
      'propertyDefinitionRef="propid-2"',
      'propertyDefinitionRef="propid-1"',
    ]);
  });

  it('reads back with every property, the key used twice by one element included', () => {
    const read = parseExchangeXml(xml);
    const elements = read.folders.find((folder) => folder.type === 'business')?.elements ?? [];
    expect(
      elements.map((element) =>
        (element as unknown as { properties: { key: string; value: string }[] }).properties.map(
          ({ key, value }) => `${key}=${value}`,
        ),
      ),
    ).toEqual([
      ['zone=north', 'area=one', 'zone=south'],
      ['area=two', 'zone=east'],
    ]);
  });
});
