// What every operation type makes a shell read again (issue #325), written out here per type and
// not derived from the table it tests: a decision of `READS_OF` that is narrowed or widened by
// mistake fails the row of its type. The tests beside this one name about ten of the decisions; a
// reconnect narrowed to its own view, which leaves the old ends in every other open view, passed
// them. A new operation type gets its row here with its decision; the last test holds the rows to
// the table's types.

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { READS_OF, readsChangedBy, readsChangedByTypes, type ReadKind } from '../src/reads-of.ts';

/** Every read of a model that a shell knows, in the order of `READ_KINDS`. */
const EVERYTHING: readonly ReadKind[] = [
  'models',
  'model',
  'tree',
  'folder',
  'search',
  'propertyKeys',
  'propertyKeyUsage',
  'propertyValues',
  'concept',
  'relations',
  'conceptViews',
  'view',
  'images',
  'imageList',
  'profiles',
  'treePath',
  'componentLabelPreview',
  'folderLabelPreview',
  'access',
  'other',
];
/** Everything but the bytes of the images, which an ordinary edit never changes. */
const NO_IMAGES: readonly ReadKind[] = [
  'models',
  'model',
  'tree',
  'folder',
  'search',
  'propertyKeys',
  'propertyKeyUsage',
  'propertyValues',
  'concept',
  'relations',
  'conceptViews',
  'view',
  'imageList',
  'profiles',
  'treePath',
  'componentLabelPreview',
  'folderLabelPreview',
  'access',
  'other',
];
const VIEW: readonly ReadKind[] = ['view', 'componentLabelPreview'];
const VIEW_AND_IMAGE_LIST: readonly ReadKind[] = ['view', 'componentLabelPreview', 'imageList'];
const MODEL: readonly ReadKind[] = ['model'];

interface Expected {
  /** The kinds read again, in the order of the table. */
  readonly kinds: readonly ReadKind[];
  /** Among the views, only the one the edit was made in. */
  readonly ownViewOnly: boolean;
  /** The read may wait: the screen shows the result of the gesture already. */
  readonly confirmsGesture: boolean;
}

const everywhere = (kinds: readonly ReadKind[]): Expected => ({
  kinds,
  ownViewOnly: false,
  confirmsGesture: false,
});
const ownView = (kinds: readonly ReadKind[]): Expected => ({
  kinds,
  ownViewOnly: true,
  confirmsGesture: false,
});
const gesture: Expected = { kinds: VIEW, ownViewOnly: true, confirmsGesture: true };

const COMPONENT = { kind: 'component', id: 'o1' };
const CONCEPT = { kind: 'concept', id: 'c1' };
const FOLDER = { kind: 'folder', id: 'f1' };

/**
 * A row: the operation type, the fields of the operation that its decision looks at (none for a
 * fixed decision), and what is read again after it.
 */
type Row = readonly [type: string, fields: Readonly<Record<string, unknown>>, expected: Expected];

const ROWS: readonly Row[] = [
  ['rename', {}, everywhere(NO_IMAGES)],
  ['setDocumentation', {}, everywhere(NO_IMAGES)],
  // The text of a note is in its view alone; a concept's content is not.
  ['setContent', { target: COMPONENT }, ownView(VIEW)],
  ['setContent', { target: CONCEPT }, everywhere(NO_IMAGES)],
  ['setPurpose', {}, everywhere(NO_IMAGES)],
  ['addProperty', {}, everywhere(NO_IMAGES)],
  ['setProperty', {}, everywhere(NO_IMAGES)],
  ['removeProperty', {}, everywhere(NO_IMAGES)],
  ['moveProperty', {}, everywhere(NO_IMAGES)],
  ['sortProperties', {}, everywhere(NO_IMAGES)],
  ['setProperties', {}, everywhere(NO_IMAGES)],
  ['move', {}, everywhere(NO_IMAGES)],
  ['delete', {}, everywhere(NO_IMAGES)],
  ['restore', {}, everywhere(NO_IMAGES)],
  ['createElement', {}, everywhere(NO_IMAGES)],
  ['createFolder', {}, everywhere(NO_IMAGES)],
  ['createView', {}, everywhere(NO_IMAGES)],
  ['duplicate', {}, everywhere(NO_IMAGES)],
  ['createRelationship', {}, everywhere(NO_IMAGES)],
  ['setAccessType', {}, everywhere(NO_IMAGES)],
  ['setDirected', {}, everywhere(NO_IMAGES)],
  ['setStrength', {}, everywhere(NO_IMAGES)],
  ['setSpecialization', {}, everywhere(NO_IMAGES)],
  ['setJunctionType', {}, everywhere(NO_IMAGES)],
  ['setViewpoint', {}, everywhere(NO_IMAGES)],
  ['addComponents', {}, everywhere(NO_IMAGES)],
  ['setBounds', {}, gesture],
  ['reparentComponents', {}, gesture],
  ['reorderComponents', {}, ownView(VIEW)],
  ['setBendpoints', {}, gesture],
  ['setConnectionRouter', {}, ownView(VIEW)],
  // The relationship takes new ends, and with it its connections in every view.
  ['reconnect', {}, everywhere(NO_IMAGES)],
  ['invertRelationships', {}, everywhere(NO_IMAGES)],
  ['setConnectionEnds', {}, everywhere(NO_IMAGES)],
  ['setArmSettings', {}, everywhere(MODEL)],
  ['setFormat', { target: COMPONENT, formats: { fillColor: '#ffffff' } }, ownView(VIEW)],
  // An image set or taken away changes whether the image is used, which the gallery shows.
  ['setFormat', { target: COMPONENT, formats: { imagePath: null } }, ownView(VIEW_AND_IMAGE_LIST)],
  [
    'setFormat',
    { target: COMPONENT, formats: { imagePath: 'images/a.png' } },
    ownView(VIEW_AND_IMAGE_LIST),
  ],
  ['setLabelExpression', { target: COMPONENT }, ownView(VIEW)],
  ['setLabelExpression', { target: FOLDER }, everywhere(NO_IMAGES)],
  ['setLabelExpression', { target: CONCEPT }, everywhere(NO_IMAGES)],
  ['setAppearanceDefaults', {}, everywhere(MODEL)],
  ['paste', {}, everywhere(NO_IMAGES)],
  ['generateView', {}, everywhere(NO_IMAGES)],
  // These can put other bytes under the path of an image.
  ['addImage', {}, everywhere(EVERYTHING)],
  ['deleteImage', {}, everywhere(EVERYTHING)],
  ['createProfile', {}, everywhere(EVERYTHING)],
  ['setProfile', {}, everywhere(EVERYTHING)],
  ['deleteProfile', {}, everywhere(EVERYTHING)],
  ['changePropertyKeys', {}, everywhere(NO_IMAGES)],
  ['setPropertyLists', {}, everywhere(NO_IMAGES)],
  ['importModel', {}, everywhere(EVERYTHING)],
  ['importCsv', {}, everywhere(EVERYTHING)],
  ['replaceModel', {}, everywhere(EVERYTHING)],
  ['changeId', {}, everywhere(NO_IMAGES)],
];

const operationOf = (type: string, fields: Readonly<Record<string, unknown>>) =>
  ({ type, ...fields }) as unknown as Operation;
const named = ROWS.map(
  ([type, fields, expected]) =>
    [
      Object.keys(fields).length === 0 ? type : `${type} ${JSON.stringify(fields)}`,
      type,
      fields,
      expected,
    ] as const,
);

describe('what every operation type makes a shell read again', () => {
  it.each(named)('%s', (_name, type, fields, expected) => {
    const reads = readsChangedBy(operationOf(type, fields));
    expect({
      kinds: [...reads.kinds],
      ownViewOnly: reads.ownViewOnly,
      confirmsGesture: reads.confirmsGesture,
    }).toEqual(expected);
  });

  it('has a row for every operation type of the table, and for no other', () => {
    expect([...new Set(ROWS.map(([type]) => type))].sort()).toEqual(Object.keys(READS_OF).sort());
  });

  it('has 50 operation types, and more than one row only where the decision depends on the operation', () => {
    const rowsOf = new Map<string, number>();
    for (const [type] of ROWS) {
      rowsOf.set(type, (rowsOf.get(type) ?? 0) + 1);
    }
    expect(rowsOf.size).toBe(50);
    expect([...rowsOf].filter(([, count]) => count > 1).map(([type]) => type)).toEqual([
      'setContent',
      'setFormat',
      'setLabelExpression',
    ]);
  });

  it('joins a reconnect with a move in one compound into a read of every view', () => {
    const reads = readsChangedBy({
      type: 'compound',
      operations: [operationOf('setBounds', {}), operationOf('reconnect', {})],
    } as unknown as Operation);
    expect([...reads.kinds].sort()).toEqual([...NO_IMAGES].sort());
    expect(reads.ownViewOnly).toBe(false);
    expect(reads.confirmsGesture).toBe(false);
  });
});

describe('what every operation type of another tab makes a shell read again, from the type alone', () => {
  // A decision that depends on the operation takes everything but the images, which covers each
  // of its outcomes; every other type reads the kinds of its row.
  const byType = new Map<string, readonly ReadKind[]>();
  for (const [type, , expected] of ROWS) {
    byType.set(type, byType.has(type) ? NO_IMAGES : expected.kinds);
  }

  it.each([...byType])('%s', (type, kinds) => {
    const reads = readsChangedByTypes([type]);
    // The view of the edit is not known, and the gesture is not this tab's.
    expect({
      kinds: [...reads.kinds],
      ownViewOnly: reads.ownViewOnly,
      confirmsGesture: reads.confirmsGesture,
    }).toEqual({ kinds, ownViewOnly: false, confirmsGesture: false });
  });
});
