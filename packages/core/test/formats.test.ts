// The formats of diagram components. The exposed features translate the shouldExposeFeature cases
// of Archi's NoteUIProviderTests and AllArchiMateElementUIProviderTests, the line styles their
// getDefaultFeatureValue and getFeatureValue cases, and the defaults the cases of
// DiagramModelObjectTests, DiagramModelArchimateObjectTests, and DiagramModelImageTests
// (archi-master/tests/com.archimatetool.editor.tests/…/ui/factory/ and com.archimatetool.model.
// tests/…/model/impl/). Which component has which format follows the filters of Archi's property
// sections and the help pages of its Appearance tabs; Archi has no tests of the sections.

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LEGEND_OPTIONS,
  aspectRatioSize,
  componentKindOf,
  createObject,
  defaultFormat,
  exposesFeature,
  formatValueProblem,
  formatsOf,
  hasLabelExpression,
  hasAlternateFigure,
  hasIcon,
  readFormat,
  writeFormat,
  writeFormats,
  type ComponentKind,
  type FormatName,
} from '../src/index.ts';

const element = (conceptType: string): ComponentKind => ({
  eClass: 'DiagramModelArchimateObject',
  conceptType,
});
const actor = element('BusinessActor');
const junction = element('Junction');
const grouping = element('Grouping');
const group: ComponentKind = { eClass: 'DiagramModelGroup' };
const note: ComponentKind = { eClass: 'DiagramModelNote' };
const legend: ComponentKind = { eClass: 'DiagramModelNote', legend: true };
const reference: ComponentKind = { eClass: 'DiagramModelReference' };
const image: ComponentKind = { eClass: 'DiagramModelImage' };
const plainConnection: ComponentKind = { eClass: 'DiagramModelConnection' };
const relationshipConnection: ComponentKind = {
  eClass: 'DiagramModelArchimateConnection',
  conceptType: 'ServingRelationship',
};

/** Every format of a component, as `readFormat` reads each. */
const everyFormat = (component: Record<string, unknown>, kind: ComponentKind) =>
  Object.fromEntries(formatsOf(kind).map((name) => [name, readFormat(component, kind, name)]));

describe('exposed features (NoteUIProviderTests, AllArchiMateElementUIProviderTests)', () => {
  it('a legend hides its content, label, image, alignment, position, and border', () => {
    for (const name of [
      'content',
      'labelExpression',
      'imagePath',
      'textAlignment',
      'textPosition',
      'borderType',
    ]) {
      expect(exposesFeature(legend, name)).toBe(false);
      expect(exposesFeature(note, name)).toBe(true);
    }
  });

  it('a junction exposes its properties, fill, line, and opacities, and no gradient', () => {
    for (const name of [
      'properties',
      'lineColor',
      'lineWidth',
      'deriveElementLineColor',
      'lineAlpha',
      'fillColor',
      'alpha',
    ]) {
      expect(exposesFeature(junction, name)).toBe(true);
    }
    expect(exposesFeature(junction, 'gradient')).toBe(false);
    expect(exposesFeature(junction, 'font')).toBe(false);
  });

  it('an image object exposes its opacities, line, and border; a reference no icon colour', () => {
    expect(
      ['lineWidth', 'borderColor', 'alpha', 'lineAlpha', 'lineStyle'].every((name) =>
        exposesFeature(image, name),
      ),
    ).toBe(true);
    expect(exposesFeature(image, 'fillColor')).toBe(false);
    expect(exposesFeature(reference, 'iconColor')).toBe(false);
    expect(exposesFeature(reference, 'fillColor')).toBe(true);
    expect(exposesFeature(actor, 'iconColor')).toBe(true);
  });

  it('hasIcon and hasAlternateFigure: elements but junctions; references have an icon', () => {
    expect(hasIcon(actor)).toBe(true);
    expect(hasIcon(reference)).toBe(true);
    expect(hasIcon(junction)).toBe(false);
    expect(hasIcon(group)).toBe(false);
    expect(hasAlternateFigure(actor)).toBe(true);
    expect(hasAlternateFigure(grouping)).toBe(true);
    expect(hasAlternateFigure(junction)).toBe(false);
    expect(hasAlternateFigure(reference)).toBe(false);
  });
});

describe('formatsOf: the formats that Archi’s sections show', () => {
  const expectFormats = (kind: ComponentKind, names: readonly FormatName[]) => {
    expect([...formatsOf(kind)].sort()).toEqual([...names].sort());
  };
  const objectAppearance: FormatName[] = [
    'fillColor',
    'gradient',
    'alpha',
    'lineColor',
    'deriveElementLineColor',
    'lineWidth',
    'lineAlpha',
    'lineStyle',
    'textAlignment',
    'font',
    'fontColor',
  ];

  it('an element: Appearance with its icon colour and text position, Figure, and Image', () => {
    expectFormats(actor, [
      ...objectAppearance,
      'iconColor',
      'textPosition',
      'figure',
      'iconVisible',
      'imageSource',
      'imagePath',
      'imagePosition',
    ]);
  });

  it('a junction: its fill, line, opacities, and the arrowheads of its connections', () => {
    expectFormats(junction, [
      'fillColor',
      'alpha',
      'lineColor',
      'deriveElementLineColor',
      'lineWidth',
      'lineAlpha',
      'hideJunctionArrows',
    ]);
  });

  it('a group and a note: their border and an image; a legend its options', () => {
    const iconic: FormatName[] = [
      ...objectAppearance,
      'textPosition',
      'borderType',
      'imagePath',
      'imagePosition',
    ];
    expectFormats(group, iconic);
    expectFormats(note, iconic);
    expectFormats(legend, [
      ...objectAppearance.filter((name) => name !== 'textAlignment'),
      'legend',
    ]);
  });

  it('a view reference: an icon to show, no icon colour, no figure', () => {
    expectFormats(reference, [
      ...objectAppearance,
      'textPosition',
      'iconVisible',
      'imagePath',
      'imagePosition',
    ]);
  });

  it('an image object: its opacities, border, line width and style, and its image', () => {
    expectFormats(image, [
      'alpha',
      'borderColor',
      'lineWidth',
      'lineAlpha',
      'lineStyle',
      'imagePath',
    ]);
  });

  it('a connection: its label, line, and font; a plain one its line style and arrows', () => {
    const connection: FormatName[] = [
      'lineColor',
      'lineWidth',
      'textAlignment',
      'textPosition',
      'font',
      'fontColor',
      'nameVisible',
      'textRelativePosition',
    ];
    expectFormats(relationshipConnection, connection);
    expectFormats(plainConnection, [...connection, 'connectionStyle']);
  });

  it('a view and the classes of sketches and canvases have none', () => {
    expect(formatsOf({ eClass: 'ArchimateDiagramModel' })).toEqual([]);
    expect(formatsOf({ eClass: 'SketchModelSticky' })).toEqual([]);
  });
});

describe('hasLabelExpression (LabelRendererSection: TextRendererTests.isSupportedObject)', () => {
  it('every component but a junction, a legend, and an image object, and folders', () => {
    for (const kind of [
      actor,
      grouping,
      group,
      note,
      reference,
      plainConnection,
      relationshipConnection,
    ]) {
      expect(hasLabelExpression(kind)).toBe(true);
    }
    expect(hasLabelExpression({ eClass: 'Folder' })).toBe(true);
    for (const kind of [junction, legend, image, { eClass: 'ArchimateDiagramModel' }]) {
      expect(hasLabelExpression(kind)).toBe(false);
    }
  });
});

describe('defaults (DiagramModelObjectTests, DiagramModelArchimateObjectTests)', () => {
  const plain = createObject('DiagramModelArchimateObject', { id: 'dmo' }) as unknown as Record<
    string,
    unknown
  >;

  it('a new object has none of its own', () => {
    const formats = everyFormat(plain, actor);
    expect(formats).toEqual({
      fillColor: null,
      gradient: -1,
      alpha: 255,
      lineColor: null,
      deriveElementLineColor: true,
      lineWidth: 1,
      lineAlpha: 255,
      lineStyle: 0,
      iconColor: null,
      textAlignment: 2,
      textPosition: 0,
      font: null,
      fontColor: null,
      figure: 0,
      iconVisible: 0,
      imageSource: 0,
      imagePath: null,
      imagePosition: 2,
    });
  });

  it('a grouping is dashed and others solid, unless they say otherwise (getFeatureValue)', () => {
    expect(defaultFormat(grouping, 'lineStyle')).toBe(1);
    expect(defaultFormat(actor, 'lineStyle')).toBe(0);
    expect(readFormat(plain, grouping, 'lineStyle')).toBe(1);
    const stored = { ...plain, features: [{ name: 'lineStyle', value: '-1' }] };
    expect(readFormat(stored, grouping, 'lineStyle')).toBe(1);
    const solid = { ...plain, features: [{ name: 'lineStyle', value: '0' }] };
    expect(readFormat(solid, grouping, 'lineStyle')).toBe(0);
  });

  it('a connection’s label is at its middle, shown, and centred', () => {
    expect(defaultFormat(plainConnection, 'textPosition')).toBe(1);
    expect(defaultFormat(plainConnection, 'nameVisible')).toBe(true);
    expect(defaultFormat(plainConnection, 'textRelativePosition')).toBe(2);
    expect(defaultFormat(legend, 'legend')).toEqual(DEFAULT_LEGEND_OPTIONS);
  });

  it('features read as Archi reads them: Integer.valueOf and Boolean.valueOf', () => {
    const stored = {
      ...plain,
      features: [
        { name: 'lineAlpha', value: ' 100' },
        { name: 'gradient', value: '+2' },
        { name: 'deriveElementLineColor', value: 'FALSE' },
        { name: 'iconColor', value: '' },
      ],
    };
    expect(readFormat(stored, actor, 'lineAlpha')).toBe(255);
    expect(readFormat(stored, actor, 'gradient')).toBe(2);
    expect(readFormat(stored, actor, 'deriveElementLineColor')).toBe(false);
    expect(readFormat(stored, actor, 'iconColor')).toBeNull();
    const yes = { ...plain, features: [{ name: 'deriveElementLineColor', value: 'yes' }] };
    expect(readFormat(yes, actor, 'deriveElementLineColor')).toBe(false);
  });
});

describe('writeFormat', () => {
  const object = createObject('DiagramModelArchimateObject', { id: 'dmo' }) as unknown as Record<
    string,
    unknown
  >;

  it('sets and removes an attribute, colours in lower case', () => {
    const red = writeFormat(object, actor, 'fillColor', '#FF0000');
    expect(red.fillColor).toBe('#ff0000');
    expect(readFormat(red, actor, 'fillColor')).toBe('#ff0000');
    expect('fillColor' in writeFormat(red, actor, 'fillColor', null)).toBe(false);
    expect(writeFormat(object, actor, 'alpha', 100).alpha).toBe(100);
    expect(writeFormat(object, actor, 'figure', 1).type).toBe(1);
    const connection = createObject('DiagramModelConnection', { id: 'c' }) as unknown as Record<
      string,
      unknown
    >;
    expect(writeFormat(connection, plainConnection, 'connectionStyle', 2 | 1).type).toBe(3);
  });

  it('puts a feature in its place, and removes it at its default', () => {
    const features = [
      createObject('Feature', { name: 'a', value: '1' }),
      createObject('Feature', { name: 'gradient', value: '0' }),
    ];
    const stored = { ...object, features };
    const changed = writeFormat(stored, actor, 'gradient', 3);
    expect(changed.features).toEqual([
      features[0],
      createObject('Feature', { name: 'gradient', value: '3' }),
    ]);
    expect(writeFormat(stored, actor, 'gradient', -1).features).toEqual([features[0]]);
    expect(writeFormat(object, actor, 'deriveElementLineColor', false).features).toEqual([
      createObject('Feature', { name: 'deriveElementLineColor', value: 'false' }),
    ]);
    expect(writeFormat(object, actor, 'deriveElementLineColor', true).features).toEqual([]);
    expect(writeFormat(object, actor, 'iconColor', '#ABCDEF').features).toEqual([
      createObject('Feature', { name: 'iconColor', value: '#abcdef' }),
    ]);
  });

  it('removes a line style at the class’s default: dashed for a grouping', () => {
    expect(writeFormat(object, grouping, 'lineStyle', 1).features).toEqual([]);
    expect(writeFormat(object, grouping, 'lineStyle', 0).features).toEqual([
      createObject('Feature', { name: 'lineStyle', value: '0' }),
    ]);
    expect(writeFormat(object, actor, 'lineStyle', 0).features).toEqual([]);
  });

  it('keeps a legend’s options stored, even at their defaults', () => {
    const stored = {
      eClass: 'DiagramModelNote',
      features: [createObject('Feature', { name: 'legend', value: 'display=1' })],
    };
    expect(writeFormat(stored, legend, 'legend', DEFAULT_LEGEND_OPTIONS).features).toEqual([
      createObject('Feature', {
        name: 'legend',
        value: 'display=15,rows=15,offset=0,color=1,sort=1',
      }),
    ]);
  });

  it('writeFormats writes every format given and reads back the same', () => {
    const formats = {
      fillColor: '#123456',
      gradient: 2,
      lineColor: '#654321',
      deriveElementLineColor: false,
      lineStyle: 2,
      font: '1|Arial|11.0|1|',
      textAlignment: 4,
      textPosition: 2,
      figure: 1,
      iconVisible: 2,
      imagePosition: 9,
    } as const;
    const written = writeFormats(object, actor, formats);
    expect(everyFormat(written, componentKindOf(written, 'BusinessActor'))).toMatchObject(formats);
  });
});

describe('formatValueProblem: the values that Archi’s controls offer', () => {
  const ok = (kind: ComponentKind, name: FormatName, value: unknown) => {
    expect(formatValueProblem(kind, name, value)).toBeUndefined();
  };
  const refused = (kind: ComponentKind, name: FormatName, value: unknown) => {
    expect(formatValueProblem(kind, name, value)).toBeTypeOf('string');
  };

  it('colours are #rrggbb or null', () => {
    ok(actor, 'fillColor', '#AbCdEf');
    ok(actor, 'fillColor', null);
    refused(actor, 'fillColor', 'red');
    refused(actor, 'fillColor', '#fff');
    refused(actor, 'lineColor', '');
  });

  it('numbers within their ranges and sets', () => {
    ok(actor, 'alpha', 0);
    refused(actor, 'alpha', 256);
    refused(actor, 'alpha', 1.5);
    ok(actor, 'gradient', -1);
    refused(actor, 'gradient', 4);
    ok(actor, 'lineWidth', 3);
    refused(actor, 'lineWidth', 0);
    refused(actor, 'textAlignment', 3);
    ok(actor, 'textAlignment', 4);
    ok(group, 'borderType', 1);
    refused(group, 'borderType', 2);
    ok(note, 'borderType', 2);
    ok(plainConnection, 'textRelativePosition', 17);
    refused(plainConnection, 'textRelativePosition', 3);
    ok(actor, 'imagePosition', 9);
    refused(actor, 'imagePosition', 10);
    refused(actor, 'figure', 2);
    refused(actor, 'deriveElementLineColor', 'false');
  });

  it('a connection style holds at most one line, one target arrow, and one source arrow', () => {
    ok(plainConnection, 'connectionStyle', 0);
    ok(plainConnection, 'connectionStyle', 2 | 1 | 32);
    ok(plainConnection, 'connectionStyle', 4 | 64 | 128);
    refused(plainConnection, 'connectionStyle', 2 | 4);
    refused(plainConnection, 'connectionStyle', 1 | 16);
    refused(plainConnection, 'connectionStyle', 8 | 32);
    refused(plainConnection, 'connectionStyle', 256);
  });

  it('fonts, images, and legend options', () => {
    ok(actor, 'font', '1|Arial|11.0|1|');
    ok(actor, 'font', null);
    refused(actor, 'font', 'Arial');
    ok(actor, 'imagePath', 'images/a.png');
    refused(actor, 'imagePath', '');
    ok(legend, 'legend', DEFAULT_LEGEND_OPTIONS);
    refused(legend, 'legend', { ...DEFAULT_LEGEND_OPTIONS, rowsPerColumn: 0 });
    refused(legend, 'legend', 'display=15');
  });
});

describe('aspectRatioSize (ResetAspectRatioAction)', () => {
  it('keeps the larger side and fits the other to the image', () => {
    expect(aspectRatioSize({ width: 200, height: 100 }, { width: 100, height: 100 })).toEqual({
      width: 200,
      height: 200,
    });
    expect(aspectRatioSize({ width: 100, height: 200 }, { width: 400, height: 100 })).toEqual({
      width: 800,
      height: 200,
    });
    // Java truncates the float.
    expect(aspectRatioSize({ width: 100, height: 50 }, { width: 3, height: 1 })).toEqual({
      width: 100,
      height: 33,
    });
  });

  it('changes nothing within 0.01 of the ratio, or without a size', () => {
    expect(
      aspectRatioSize({ width: 100, height: 100 }, { width: 101, height: 100 }),
    ).toBeUndefined();
    expect(aspectRatioSize({ width: -1, height: -1 }, { width: 10, height: 20 })).toBeUndefined();
    expect(aspectRatioSize({ width: 10, height: 10 }, { width: 0, height: 20 })).toBeUndefined();
  });
});
