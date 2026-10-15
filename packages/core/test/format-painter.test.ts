// The Format Painter, with the cases of Archi's FormatPainterToolTests (archi-master/tests/
// com.archimatetool.editor.tests/src/com/archimatetool/editor/diagram/tools/): each of Archi's
// commands is one format here. FormatPainterInfoTests covers the tool's global state and cursor,
// which the web app keeps (workset 8 of iteration 13).

import { describe, expect, it } from 'vitest';

import {
  createObject,
  isPaintable,
  paintedFormats,
  type ComponentKind,
  type PaintedComponent,
} from '../src/index.ts';

type Fields = Record<string, unknown>;

// Archi's inbuilt fill colours of the classes in these tests (ColorFactory, the UI providers).
const FILLS: Record<string, string> = {
  BusinessActor: '#ffffb5',
  DiagramModelNote: '#ffffff',
  DiagramModelLegend: '#ffffff',
  DiagramModelGroup: '#d2d7d7',
};
const options = {
  defaultFillColour: (kind: ComponentKind) =>
    FILLS[kind.legend === true ? 'DiagramModelLegend' : (kind.conceptType ?? kind.eClass)] ??
    '#ffffff',
  copyImage: true,
};

const painted = (component: Fields, kind: ComponentKind): PaintedComponent => ({ component, kind });
const objectOf = (conceptType: string, fields: Fields = {}) =>
  painted(
    {
      ...(createObject('DiagramModelArchimateObject', { id: 'x' }) as unknown as Fields),
      ...fields,
    },
    { eClass: 'DiagramModelArchimateObject', conceptType },
  );
const feature = (name: string, value: string) => createObject('Feature', { name, value });

describe('FormatPainterTool.createCommand (FormatPainterToolTests)', () => {
  it('testCreateCommandForDiagramModelArchimateObject', () => {
    const target = objectOf('BusinessActor');
    expect(paintedFormats(objectOf('BusinessActor'), target, options)).toEqual({});

    // The source's fill colour at its default's value: the target's default is the same colour.
    expect(
      paintedFormats(objectOf('BusinessActor', { fillColor: '#ffffb5' }), target, options),
    ).toEqual({});

    const source = objectOf('BusinessActor', {
      fillColor: '#eeeeee',
      font: '1|Consolas|9.0|0|',
      fontColor: '#eeeeee',
      lineColor: '#eeeeee',
      lineWidth: 3,
      textAlignment: 1,
      alpha: 100,
      textPosition: 2,
      features: [
        feature('lineAlpha', '100'),
        feature('gradient', '0'),
        feature('iconColor', '#ffeeee'),
        feature('deriveElementLineColor', 'false'),
      ],
    });
    const formats = paintedFormats(source, target, options);
    expect(Object.keys(formats)).toHaveLength(12);
    expect(formats).toEqual({
      fillColor: '#eeeeee',
      font: '1|Consolas|9.0|0|',
      fontColor: '#eeeeee',
      lineColor: '#eeeeee',
      lineWidth: 3,
      textAlignment: 1,
      alpha: 100,
      lineAlpha: 100,
      gradient: 0,
      iconColor: '#ffeeee',
      textPosition: 2,
      deriveElementLineColor: false,
    });
  });

  it('testCreateCommandForDiagramModelArchimateConnection', () => {
    const connection = (fields: Fields = {}) =>
      painted(
        {
          ...(createObject('DiagramModelArchimateConnection', { id: 'c' }) as unknown as Fields),
          ...fields,
        },
        { eClass: 'DiagramModelArchimateConnection', conceptType: 'AccessRelationship' },
      );
    const target = connection();
    expect(paintedFormats(connection(), target, options)).toEqual({});
    // Archi's test sets the label position to 3, which no control offers; 2 is the target.
    const source = connection({
      font: '1|Consolas|9.0|0|',
      fontColor: '#eeeeee',
      lineColor: '#eeeeee',
      lineWidth: 3,
      textPosition: 2,
    });
    expect(paintedFormats(source, target, options)).toEqual({
      font: '1|Consolas|9.0|0|',
      fontColor: '#eeeeee',
      lineColor: '#eeeeee',
      lineWidth: 3,
      textPosition: 2,
    });
  });

  it('targetNotSupportedFeatures: a note painted on a legend changes nothing', () => {
    const source = painted(
      {
        ...(createObject('DiagramModelNote', { id: 'n' }) as unknown as Fields),
        content: 'Some Content',
        features: [feature('labelExpression', 'expression')],
        imagePath: '123',
        imagePosition: 7,
        textAlignment: 1,
        textPosition: 1,
        borderType: 1,
      },
      { eClass: 'DiagramModelNote' },
    );
    const target = painted(
      {
        ...(createObject('DiagramModelNote', { id: 'l' }) as unknown as Fields),
        features: [feature('legend', 'display=15,rows=15,offset=0,color=1,sort=1')],
      },
      { eClass: 'DiagramModelNote', legend: true },
    );
    expect(paintedFormats(source, target, options)).toEqual({});
  });

  it('isPaintableObject', () => {
    expect(isPaintable({ eClass: 'DiagramModelConnection' })).toBe(true);
    expect(isPaintable({ eClass: 'DiagramModelNote' })).toBe(true);
    expect(isPaintable({ eClass: 'DiagramModelGroup' })).toBe(true);
    expect(isPaintable({ eClass: 'DiagramModelImage' })).toBe(false);
    expect(
      isPaintable({ eClass: 'DiagramModelArchimateObject', conceptType: 'BusinessActor' }),
    ).toBe(true);
    expect(isPaintable({ eClass: 'DiagramModelArchimateObject', conceptType: 'Junction' })).toBe(
      false,
    );
    expect(isPaintable({ eClass: 'ArchimateDiagramModel' })).toBe(false);
  });
});

describe('paintedFormats between classes (FormatPainterTool.createCommand)', () => {
  it('a group onto a note: no border type, as the classes differ', () => {
    const group = painted(
      { ...(createObject('DiagramModelGroup', { id: 'g' }) as unknown as Fields), borderType: 1 },
      { eClass: 'DiagramModelGroup' },
    );
    const note = painted(createObject('DiagramModelNote', { id: 'n' }) as unknown as Fields, {
      eClass: 'DiagramModelNote',
    });
    // The group's fill colour is its default, which differs from the note's: it is written.
    expect(paintedFormats(group, note, options)).toEqual({ fillColor: '#d2d7d7' });
  });

  it('an element onto a connection: the font, line, and alignment only', () => {
    const source = objectOf('BusinessActor', {
      fillColor: '#eeeeee',
      fontColor: '#123456',
      lineColor: '#654321',
      textAlignment: 4,
      textPosition: 2,
    });
    const connection = painted(
      createObject('DiagramModelConnection', { id: 'c' }) as unknown as Fields,
      { eClass: 'DiagramModelConnection' },
    );
    expect(paintedFormats(source, connection, options)).toEqual({
      fontColor: '#123456',
      lineColor: '#654321',
      textAlignment: 4,
    });
  });

  it('a plain connection’s line style goes to a plain connection only', () => {
    const plain = (type: number) =>
      painted(
        { ...(createObject('DiagramModelConnection', { id: 'c' }) as unknown as Fields), type },
        { eClass: 'DiagramModelConnection' },
      );
    const relationship = painted(
      createObject('DiagramModelArchimateConnection', { id: 'r' }) as unknown as Fields,
      { eClass: 'DiagramModelArchimateConnection', conceptType: 'ServingRelationship' },
    );
    expect(paintedFormats(plain(3), plain(0), options)).toEqual({ connectionStyle: 3 });
    expect(paintedFormats(plain(3), relationship, options)).toEqual({});
  });

  it('the image and its position, the image only within the model', () => {
    const source = objectOf('BusinessActor', { imagePath: 'images/a.png', imagePosition: 9 });
    const target = objectOf('BusinessActor');
    expect(paintedFormats(source, target, options)).toEqual({
      imagePath: 'images/a.png',
      imagePosition: 9,
    });
    expect(paintedFormats(source, target, { ...options, copyImage: false })).toEqual({
      imagePosition: 9,
    });
    // A source without an image takes the target's away.
    expect(paintedFormats(target, source, options)).toEqual({ imagePath: null, imagePosition: 2 });
  });

  it('a line style as the source shows it: a grouping’s default is dashed', () => {
    const groupingObject = objectOf('Grouping');
    const actor = objectOf('BusinessActor');
    expect(paintedFormats(groupingObject, actor, options)).toMatchObject({ lineStyle: 1 });
    expect(paintedFormats(actor, groupingObject, options)).toMatchObject({ lineStyle: 0 });
  });

  it('the icon only onto a target with an icon', () => {
    const source = objectOf('BusinessActor', {
      features: [feature('iconVisible', '2'), feature('iconColor', '#ff0000')],
    });
    const group = painted(createObject('DiagramModelGroup', { id: 'g' }) as unknown as Fields, {
      eClass: 'DiagramModelGroup',
    });
    const formats = paintedFormats(source, group, options);
    expect(formats).not.toHaveProperty('iconVisible');
    expect(formats).not.toHaveProperty('iconColor');
    expect(paintedFormats(source, objectOf('BusinessActor'), options)).toEqual({
      iconVisible: 2,
      iconColor: '#ff0000',
    });
  });
});
