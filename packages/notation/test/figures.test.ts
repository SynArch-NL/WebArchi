import { describe, expect, it } from 'vitest';

import { ELEMENT_TYPES } from '@webarchi/core';

import {
  APPROXIMATE_MEASURE,
  defaultSize,
  drawFigure,
  iconOf,
  resolveStyle,
  svgMarkup,
  type FigureInput,
} from '../src/index.ts';

const bounds = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function element(
  elementClass: string,
  figureType: number,
  at = bounds(10, 20, 120, 55),
): FigureInput {
  return {
    objectClass: 'DiagramModelArchimateObject',
    elementClass,
    figureType,
    bounds: at,
    style: resolveStyle({ eClass: 'DiagramModelArchimateObject' }, elementClass),
    text: 'A name',
  };
}

const draw = (input: FigureInput) => drawFigure(input, APPROXIMATE_MEASURE);

describe('the style of a diagram object', () => {
  it("applies Archi's defaults", () => {
    const style = resolveStyle({ eClass: 'DiagramModelArchimateObject' }, 'BusinessActor');
    expect(style).toMatchObject({
      fillColour: '#ffffb5',
      lineColour: '#b2b27e',
      alpha: 255,
      lineAlpha: 255,
      lineWidth: 1,
      lineStyle: 0,
      iconColour: '#000000',
      iconVisible: true,
      fontColour: '#000000',
      textAlignment: 2,
      textPosition: 0,
    });
    expect(style.font).toMatchObject({ family: 'Segoe UI', size: 9 });
  });

  it('derives the line colour from the fill colour unless told not to', () => {
    expect(
      resolveStyle({ eClass: 'DiagramModelArchimateObject', fillColor: '#ffff80' }, 'BusinessActor')
        .lineColour,
    ).toBe('#b2b259');
    const own = resolveStyle(
      {
        eClass: 'DiagramModelArchimateObject',
        lineColor: '#ff0000',
        features: [{ name: 'deriveElementLineColor', value: 'false' }],
      },
      'BusinessActor',
    );
    expect(own.lineColour).toBe('#ff0000');
    const fallback = resolveStyle(
      {
        eClass: 'DiagramModelArchimateObject',
        features: [{ name: 'deriveElementLineColor', value: 'false' }],
      },
      'BusinessActor',
    );
    expect(fallback.lineColour).toBe('#5c5c5c');
  });

  it('hides the icon behind an image, unless it should always show', () => {
    expect(
      resolveStyle({ eClass: 'DiagramModelArchimateObject', imagePath: 'images/a.png' }, 'Node')
        .iconVisible,
    ).toBe(false);
    expect(
      resolveStyle(
        {
          eClass: 'DiagramModelArchimateObject',
          imagePath: 'images/a.png',
          features: [{ name: 'iconVisible', value: '1' }],
        },
        'Node',
      ).iconVisible,
    ).toBe(true);
    expect(
      resolveStyle(
        { eClass: 'DiagramModelArchimateObject', features: [{ name: 'iconVisible', value: '2' }] },
        'Node',
      ).iconVisible,
    ).toBe(false);
  });

  it('reads the line alpha, the line style, and the font', () => {
    const style = resolveStyle({
      eClass: 'DiagramModelGroup',
      alpha: 100,
      font: '1|Arial|14.0|1|WINDOWS|1|0',
      features: [
        { name: 'lineAlpha', value: '50' },
        { name: 'lineStyle', value: '1' },
      ],
    });
    expect(style).toMatchObject({ fillColour: '#d2d7d7', alpha: 100, lineAlpha: 50, lineStyle: 1 });
    expect(style.font).toMatchObject({ family: 'Arial', size: 14, bold: true });
  });
});

describe("Archi's default sizes", () => {
  it('sizes elements, junctions, groups, and notes', () => {
    expect(defaultSize('DiagramModelArchimateObject', 'BusinessActor')).toEqual({
      width: 120,
      height: 55,
    });
    expect(defaultSize('DiagramModelArchimateObject', 'BusinessFunction', 1)).toEqual({
      width: 55,
      height: 55,
    });
    expect(defaultSize('DiagramModelArchimateObject', 'Principle', 1)).toEqual({
      width: 55,
      height: 55,
    });
    expect(defaultSize('DiagramModelArchimateObject', 'Junction')).toEqual({
      width: 15,
      height: 15,
    });
    expect(defaultSize('DiagramModelGroup')).toEqual({ width: 400, height: 140 });
    expect(defaultSize('DiagramModelNote')).toEqual({ width: 185, height: 80 });
  });
});

describe('figure type 0: a box with an icon', () => {
  it('draws a process as a rounded rectangle inside its bounds, with the arrow icon', () => {
    const figure = draw(element('BusinessProcess', 0));
    expect(figure.fidelity).toBe('archi');
    expect(figure.anchor).toEqual({ kind: 'orthogonal', corner: { width: 20, height: 20 } });
    const [box, icon] = figure.shapes.map(svgMarkup);
    expect(box).toBe(
      '<rect x="10.5" y="20.5" width="119" height="54" rx="10" ry="10" fill="#ffffb5" stroke="#b2b27e" stroke-width="1"/>',
    );
    expect(figure.shapes[1]?.attributes.transform).toBe('translate(112.5 30.5)');
    expect(icon).toContain('points="0,0 8,0 8,-3 14,2 8,7 8,4 0,4"');
  });

  it('keeps the label clear of the icon when it is centred at the top', () => {
    // Process: an icon offset of 20 minus the margin of 4 on both sides.
    expect(draw(element('BusinessProcess', 0)).label).toEqual({
      bounds: bounds(26, 20, 88, 55),
      marginWidth: 4,
      marginHeight: 4,
      alignment: 2,
      position: 0,
    });
    // Actor: an icon offset of 17.
    expect(draw(element('BusinessActor', 0)).label?.bounds).toEqual(bounds(23, 20, 94, 55));
    // Right aligned: only the right side.
    const right = element('BusinessActor', 0);
    const rightLabel = draw({ ...right, style: { ...right.style, textAlignment: 4 } }).label;
    expect(rightLabel?.bounds).toEqual(bounds(10, 20, 107, 55));
    // In the middle, or without an icon: the whole box.
    expect(draw({ ...right, style: { ...right.style, textPosition: 1 } }).label?.bounds).toEqual(
      bounds(10, 20, 120, 55),
    );
    expect(draw({ ...right, style: { ...right.style, iconVisible: false } }).label?.bounds).toEqual(
      bounds(10, 20, 120, 55),
    );
  });

  it('draws structural elements as rectangles', () => {
    const figure = draw(element('Node', 0));
    expect(figure.anchor).toEqual({ kind: 'orthogonal', corner: { width: 0, height: 0 } });
    expect(figure.shapes[0]?.attributes).not.toHaveProperty('rx');
    expect(figure.fidelity).toBe('archi');
  });

  it('draws every element type but the junction with its box and icon', () => {
    for (const type of ELEMENT_TYPES.filter((each) => each !== 'Junction')) {
      const figure = draw(element(type, 0));
      expect(figure.fidelity, type).toBe('archi');
      expect(iconOf(type), type).toBeDefined();
      // The icon is drawn, after the box.
      expect(figure.shapes.length, type).toBe(2);
      const icon = figure.shapes[1];
      expect(icon === undefined ? '' : svgMarkup(icon), type).toMatch(/^<g .{60,}/);
    }
    expect(iconOf('Junction')).toBeUndefined();
  });

  it('draws motivation elements as an octagon, with corners of 10', () => {
    const figure = draw(element('Goal', 0, bounds(0, 0, 120, 55)));
    // The outline lies half a line inside the bounds.
    expect(figure.shapes[0]?.attributes.d).toBe(
      'M 10.5 0.5 L 109.5 0.5 L 119.5 10.5 L 119.5 44.5 L 109.5 54.5 L 10.5 54.5 L 0.5 44.5 L 0.5 10.5 Z',
    );
    expect(figure.label?.bounds).toEqual(bounds(18, 0, 84, 55));
  });

  it('draws a grouping dashed, with its text a little higher and as wide as the box', () => {
    const figure = draw(element('Grouping', 0));
    expect(figure.shapes[0]?.attributes).toMatchObject({ 'stroke-dasharray': '8 4' });
    expect(figure.label?.bounds).toEqual(bounds(10, 18, 120, 55));
    const solid = resolveStyle(
      { eClass: 'DiagramModelArchimateObject', features: [{ name: 'lineStyle', value: '0' }] },
      'Grouping',
    );
    expect(solid.lineStyle).toBe(0);
  });

  it('draws the cogs of equipment on whole pixels, and fills arrow heads with the icon colour', () => {
    const iconMarkup = (type: string) => {
      const icon = draw(element(type, 0)).shapes[1];
      return icon === undefined ? '' : svgMarkup(icon);
    };
    const equipment = iconMarkup('Equipment');
    const cogs = [...equipment.matchAll(/<polygon points="([^"]*)"/g)].map(
      (match) => match[1]?.split(' ') ?? [],
    );
    expect(cogs.map((points) => points.length)).toEqual([32, 24]);
    expect(cogs.flat().every((point) => /^-?\d+,-?\d+$/.test(point))).toBe(true);
    const workPackage = iconMarkup('WorkPackage');
    expect(workPackage).toContain('fill="currentColor"');
    expect(workPackage).toContain('color="#000000"');
  });

  it('marks the elements whose own figure the notation lacks yet as placeholders', () => {
    expect(draw(element('Goal', 1)).fidelity).toBe('placeholder');
  });

  it('leaves out the outline when the line style is none', () => {
    const input = element('BusinessActor', 0);
    const figure = draw({ ...input, style: { ...input.style, lineStyle: 3 } });
    expect(figure.shapes[0]?.attributes).toMatchObject({
      x: 10,
      y: 20,
      width: 120,
      height: 55,
      stroke: 'none',
    });
  });
});

describe('figure type 1: the own shape of an element', () => {
  it('draws a process as an arrow, with the text below its top', () => {
    const figure = draw(element('BusinessProcess', 1, bounds(0, 0, 120, 55)));
    // Archi's rectangle is 119 by 54 at half a pixel; x1 = 119 * 0.7f in single precision.
    expect(figure.shapes[0]?.attributes.d).toBe(
      'M 0.5 10.5 L 83.8 10.5 L 83.8 1 L 119.5 27.5 L 83.8 54 L 83.8 44.5 L 0.5 44.5 Z',
    );
    expect(figure.label?.bounds).toEqual(bounds(0, 11, 120, 55));
    expect(figure.anchor).toEqual({ kind: 'orthogonal', corner: { width: 0, height: 0 } });
  });

  it('draws a service with ends as round as its height allows', () => {
    const figure = draw(element('ApplicationService', 1, bounds(0, 0, 120, 55)));
    expect(figure.anchor).toEqual({ kind: 'orthogonal', corner: { width: 55, height: 55 } });
    expect(figure.shapes[0]?.attributes).toMatchObject({ rx: 27.5, ry: 27.5 });
    // Narrow: the arc is 8/10 of the width, in integers.
    const narrow = draw(element('ApplicationService', 1, bounds(0, 0, 61, 55)));
    expect(narrow.anchor).toEqual({ kind: 'orthogonal', corner: { width: 48, height: 55 } });
  });

  it('draws a node as a box in perspective', () => {
    const figure = draw(element('Node', 1, bounds(0, 0, 120, 55)));
    expect(figure.shapes).toHaveLength(4);
    expect(figure.shapes[0]?.attributes).toMatchObject({ fill: '#b4cfa4', stroke: 'none' });
    expect(figure.shapes[3]?.attributes.d).toBe(
      'M 0.5 14.5 L 105.5 14.5 L 119.5 0.5 M 105.5 14.5 L 105.5 54.5',
    );
    // The text box starts below the top edge and keeps clear of the side.
    expect(figure.label?.bounds).toEqual(bounds(0, 14, 105, 55));
  });

  it('draws a device and an application component', () => {
    const device = draw(element('Device', 1, bounds(0, 0, 120, 55)));
    expect(device.shapes[0]?.attributes).toMatchObject({ height: 45, rx: 15 });
    const component = draw(element('ApplicationComponent', 1, bounds(0, 0, 120, 55)));
    expect(component.shapes).toHaveLength(4);
    expect(component.label?.bounds).toEqual(bounds(18, 0, 102, 55));
  });
});

describe('groups, notes, and junctions', () => {
  const group: FigureInput = {
    objectClass: 'DiagramModelGroup',
    figureType: 0,
    bounds: bounds(0, 0, 400, 140),
    style: resolveStyle({ eClass: 'DiagramModelGroup' }),
    text: 'Business',
    borderType: 0,
  };

  it('draws a group with a tab of half its width, darker than the group', () => {
    const figure = draw(group);
    expect(figure.shapes[0]?.attributes).toMatchObject({
      x: 0.5,
      y: 0.5,
      width: 199,
      height: 18,
      fill: '#bdc1c1',
    });
    expect(figure.shapes[1]?.attributes).toMatchObject({
      y: 18.5,
      width: 399,
      height: 121,
      fill: '#d2d7d7',
    });
    expect(figure.shapes[2]?.attributes.d).toBe('M 0.5 18.5 L 0.5 0.5 L 198.5 0.5 L 198.5 18.5');
    expect(figure.label?.bounds).toEqual(bounds(0, -2, 400, 140));
  });

  it('widens the tab of a group to its name', () => {
    const narrow = draw({ ...group, bounds: bounds(0, 0, 60, 100) });
    // The name is 53 pixels by the approximate measure; with 8 pixels of room, 61, at most 59.
    expect(narrow.shapes[0]?.attributes.width).toBe(59);
    const wide = draw({ ...group, bounds: bounds(0, 0, 100, 100) });
    expect(wide.shapes[0]?.attributes.width).toBe(61);
  });

  it('draws a group with a rectangle border', () => {
    const figure = draw({ ...group, borderType: 1 });
    expect(figure.shapes).toHaveLength(1);
  });

  it('draws a note with a dog-ear, and its text inside margins of 5', () => {
    const figure = draw({
      objectClass: 'DiagramModelNote',
      figureType: 0,
      bounds: bounds(0, 0, 185, 80),
      style: resolveStyle({ eClass: 'DiagramModelNote' }),
      text: 'A note',
      borderType: 0,
    });
    expect(figure.shapes[0]?.attributes.d).toBe(
      'M 0.5 0.5 L 184.5 0.5 L 184.5 66.5 L 171.5 79.5 L 0.5 79.5 Z',
    );
    expect(figure.label).toMatchObject({ marginWidth: 5, marginHeight: 5 });
    const plain = draw({
      objectClass: 'DiagramModelNote',
      figureType: 0,
      bounds: bounds(0, 0, 185, 80),
      style: resolveStyle({ eClass: 'DiagramModelNote' }),
      text: '',
      borderType: 2,
    });
    expect(plain.shapes[0]?.attributes).toMatchObject({ x: 0, width: 185, stroke: 'none' });
  });

  it('draws an and junction filled and an or junction open, with an ellipse anchor', () => {
    const input = element('Junction', 0, bounds(0, 0, 15, 15));
    const and = draw(input);
    expect(and.anchor).toEqual({ kind: 'ellipse' });
    expect(and.label).toBeUndefined();
    expect(and.shapes[0]?.attributes).toMatchObject({ cx: 7.5, rx: 7.5, fill: '#000000' });
    const or = draw({ ...input, junctionType: 'or' });
    expect(or.shapes[0]?.attributes).toMatchObject({
      cx: 7.5,
      rx: 7,
      fill: 'none',
      stroke: '#000000',
    });
  });

  it('draws other diagram objects as placeholders', () => {
    const figure = draw({
      objectClass: 'DiagramModelReference',
      figureType: 0,
      bounds: bounds(0, 0, 120, 55),
      style: resolveStyle({ eClass: 'DiagramModelReference' }),
      text: 'Another view',
    });
    expect(figure.fidelity).toBe('placeholder');
  });
});
