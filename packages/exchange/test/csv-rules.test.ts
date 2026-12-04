// Rules of the CSV import that a one-line change broke unnoticed (issue #325), each with the values
// expected written out: a property whose key the object has already sets that property's value
// and adds no second one, and the names of elements and relationships have their line breaks and
// tabs as one space each (CSVImporter.importProperties with getProperty, and normalise in
// createElementFromRecord and createRelationFromRecord).

import { describe, expect, it } from 'vitest';

import {
  createModel,
  createObject,
  visitModel,
  type ArchimateModel,
  type Folder,
  type ModelObject,
} from '@webarchi/core';

import { applyCsv, importCsv } from '../src/index.ts';
import { sequentialIds } from './support.ts';

const ELEMENTS_HEADER = '"ID","Type","Name","Documentation","Specialization"';
const RELATIONS_HEADER = '"ID","Type","Name","Documentation","Source","Target","Specialization"';
const PROPERTIES_HEADER = '"ID","Key","Value"';

/** A model with the actor `a1`, which has the properties `colour` and `size`. */
function target(): ArchimateModel {
  const model = createModel('Target', { newId: sequentialIds('target-') });
  const actor = createObject('BusinessActor', {
    id: 'a1',
    name: 'Actor',
    properties: [
      createObject('Property', { key: 'colour', value: 'red' }),
      createObject('Property', { key: 'size', value: 'small' }),
    ],
  });
  return {
    ...model,
    folders: model.folders.map((folder: Folder) =>
      folder.type === 'business' ? { ...folder, elements: [actor] } : folder,
    ),
  };
}

function byId(model: ArchimateModel, id: string): Record<string, unknown> {
  let found: ModelObject | undefined;
  visitModel(model, (object) => {
    if ((object as { id?: string }).id === id) {
      found ??= object;
    }
  });
  if (found === undefined) {
    throw new Error(`no object ${id}`);
  }
  return found as unknown as Record<string, unknown>;
}

const propertiesOf = (model: ArchimateModel, id: string) =>
  (byId(model, id).properties as { key: string; value: string }[]).map(({ key, value }) => [
    key,
    value,
  ]);

describe('a property of a CSV file whose key the object has', () => {
  const files = {
    properties: [
      PROPERTIES_HEADER,
      '"a1","colour","blue"',
      '"a1","weight","heavy"',
      '"a1","size","large"',
    ].join('\r\n'),
  };

  it('sets the value of that property and adds only the property with a new key', () => {
    const applied = applyCsv(target(), files, { newId: sequentialIds('csv-') });
    expect(propertiesOf(applied, 'a1')).toEqual([
      ['colour', 'blue'],
      ['size', 'large'],
      ['weight', 'heavy'],
    ]);
  });

  it('leaves the object with one property per key after the import into the model', () => {
    const imported = importCsv({ model: target(), images: new Map() }, files, {
      newId: sequentialIds('csv-'),
    }).model;
    expect(propertiesOf(imported, 'a1')).toEqual([
      ['colour', 'blue'],
      ['size', 'large'],
      ['weight', 'heavy'],
    ]);
  });
});

describe('the names of a CSV file', () => {
  const files = {
    elements: [
      ELEMENTS_HEADER,
      '"a1","BusinessActor","Front\r\noffice\tdesk","Kept\r\nas it is\t.",""',
      '"a2","BusinessRole","Back\noffice","",""',
    ].join('\r\n'),
    relations: [
      RELATIONS_HEADER,
      '"r1","AssignmentRelationship","is\r\nassigned\tto","Kept\nas it is","a1","a2",""',
    ].join('\r\n'),
  };

  it('have every line break and tab as one space, in elements and relationships; documentation keeps them', () => {
    const applied = applyCsv(target(), files, { newId: sequentialIds('csv-') });
    expect(byId(applied, 'a1')).toMatchObject({
      name: 'Front office desk',
      documentation: 'Kept\r\nas it is\t.',
    });
    expect(byId(applied, 'a2')).toMatchObject({ name: 'Back office' });
    expect(byId(applied, 'r1')).toMatchObject({
      name: 'is assigned to',
      documentation: 'Kept\nas it is',
      source: 'a1',
      target: 'a2',
    });
  });
});
