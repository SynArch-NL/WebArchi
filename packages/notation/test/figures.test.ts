import { describe, expect, it } from 'vitest';

import { ELEMENT_TYPES } from '@webarchi/core';

import {
  APPROXIMATE_MEASURE,
  defaultSize,
  drawFigure,
  resolveStyle,
  svgMarkup,
  type FigureInput,
} from '../src/index.ts';
import { iconOf } from '../src/icons.ts';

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

  it('hides the icon behind an image it shows, unless it should always show', () => {
    expect(resolveStyle({ eClass: 'DiagramModelArchimateObject' }, 'Node', true).iconVisible).toBe(
      false,
    );
    // An image path alone hides nothing: the image may come from elsewhere, or not load.
    expect(
      resolveStyle({ eClass: 'DiagramModelArchimateObject', imagePath: 'images/a.png' }, 'Node')
        .iconVisible,
    ).toBe(true);
    expect(
      resolveStyle(
        {
          eClass: 'DiagramModelArchimateObject',
          features: [{ name: 'iconVisible', value: '1' }],
        },
        'Node',
        true,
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

describe('gradients', () => {
  it('fill from the fill colour to white, past the far side, in four directions', () => {
    const input = element('BusinessActor', 0);
    const withGradient = (gradient: number) =>
      draw({ ...input, style: { ...input.style, gradient } });
    const top = withGradient(0);
    // The definition comes first, and the box fills with it.
    expect(top.shapes[0]?.tag).toBe('defs');
    const gradient = top.shapes[0]?.children?.[0];
    expect(gradient?.attributes).toMatchObject({ x1: 0, y1: 0, x2: 0, y2: 1.15 });
    expect(gradient?.children?.map((stop) => stop.attributes['stop-color'])).toEqual([
      '#ffffb5',
      '#ffffff',
    ]);
    expect(top.shapes[1]?.attributes.fill).toBe(`url(#${String(gradient?.attributes.id)})`);
    expect(withGradient(1).shapes[0]?.children?.[0]?.attributes).toMatchObject({ x2: 1.15 });
    expect(withGradient(2).shapes[0]?.children?.[0]?.attributes).toMatchObject({
      x1: 1,
      x2: -0.15,
    });
    expect(withGradient(3).shapes[0]?.children?.[0]?.attributes).toMatchObject({
      y1: 1,
      y2: -0.15,
    });
    // Without a gradient, nothing changes.
    expect(draw(input).shapes[0]?.tag).toBe('rect');
    expect(
      resolveStyle(
        { eClass: 'DiagramModelArchimateObject', features: [{ name: 'gradient', value: '2' }] },
        'BusinessActor',
      ).gradient,
    ).toBe(2);
  });

  it('do not fill the parts in other colours', () => {
    const input = element('Node', 1, bounds(0, 0, 120, 55));
    const figure = draw({ ...input, style: { ...input.style, gradient: 0 } });
    // The darker side of the node keeps its colour; its front fills with the gradient.
    expect(figure.shapes[1]?.attributes.fill).toBe('#b4cfa4');
    expect(String(figure.shapes[2]?.attributes.fill)).toMatch(/^url\(#webarchi-gradient-0-/);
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

  it('marks no element type as a placeholder in figure type 1', () => {
    for (const type of ELEMENT_TYPES) {
      expect(draw(element(type, 1)).fidelity, type).toBe('archi');
    }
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
  const BUSINESS_TO_PHYSICAL = [
    ...['Business', 'Application', 'Technology'].flatMap((layer) =>
      ['Process', 'Function', 'Interaction', 'Event', 'Service', 'Collaboration', 'Interface'].map(
        (kind) => layer + kind,
      ),
    ),
    'BusinessActor',
    'BusinessRole',
    'BusinessObject',
    'Contract',
    'Representation',
    'Product',
    'ApplicationComponent',
    'DataObject',
    'Node',
    'Device',
    'SystemSoftware',
    'CommunicationNetwork',
    'Path',
    'Artifact',
    'Equipment',
    'Facility',
    'DistributionNetwork',
    'Material',
  ];

  it('draws every business, application, technology, and physical element in its own shape', () => {
    for (const type of BUSINESS_TO_PHYSICAL) {
      const figure = draw(element(type, 1, bounds(0, 0, 120, 55)));
      expect(figure.fidelity, type).toBe('archi');
      expect(figure.shapes.length, type).toBeGreaterThan(0);
      // The outline is solid, whatever the line style: only boxes follow it.
      const dashed = element(type, 1, bounds(0, 0, 120, 55));
      const markup = draw({ ...dashed, style: { ...dashed.style, lineStyle: 1 } })
        .shapes.map(svgMarkup)
        .join('');
      expect(markup, type).not.toContain('stroke-dasharray="8 4"');
    }
  });

  it('draws the strategy, motivation, and implementation and migration elements in their own shapes', () => {
    const others = [
      'Resource',
      'Capability',
      'ValueStream',
      'CourseOfAction',
      'Stakeholder',
      'Driver',
      'Assessment',
      'Goal',
      'Outcome',
      'Principle',
      'Requirement',
      'Constraint',
      'Meaning',
      'Value',
      'WorkPackage',
      'Deliverable',
      'ImplementationEvent',
      'Plateau',
      'Gap',
      'Location',
      'Grouping',
    ];
    for (const type of others) {
      const figure = draw(element(type, 1, bounds(0, 0, 120, 55)));
      expect(figure.fidelity, type).toBe('archi');
      expect(figure.shapes.map(svgMarkup).join('').length, type).toBeGreaterThan(80);
    }
  });

  it('draws a goal as a target of three rings and a constraint with its slash', () => {
    const goal = draw(element('Goal', 1, bounds(0, 0, 120, 55)));
    // Inside 1 pixel: 118 by 53; a square of 53 at x 33, its centre at 33 + 26, a radius of 26.
    expect(goal.shapes[0]?.children?.[0]?.attributes).toMatchObject({ cx: 59, cy: 27, rx: 26 });
    expect(goal.shapes[1]?.attributes).toMatchObject({
      rx: 5,
      fill: element('Goal', 1).style.lineColour,
    });
    expect(goal.label).toMatchObject({ marginHeight: 0 });
    const constraint = draw(element('Constraint', 1, bounds(0, 0, 120, 55)));
    expect(constraint.shapes[1]?.attributes.d).toBe('M 36.5 0.5 L 20.5 54.5');
  });

  it('draws a grouping as a tab as wide as its name and a box, dashed', () => {
    const grouping = draw(element('Grouping', 1, bounds(0, 0, 400, 140)));
    // 399 / 1.4 = 285 wide, more than the name needs.
    expect(grouping.shapes[0]?.attributes).toMatchObject({
      width: 285,
      height: 18,
      stroke: 'none',
    });
    expect(grouping.shapes[1]?.attributes).toMatchObject({ 'stroke-dasharray': '8 4' });
    expect(grouping.shapes[2]).toMatchObject({
      tag: 'rect',
      attributes: { x: 0.5, width: 285, height: 18, fill: 'none', 'stroke-dasharray': '8 4' },
    });
    expect(defaultSize('DiagramModelArchimateObject', 'Grouping', 1)).toEqual({
      width: 400,
      height: 140,
    });
  });

  it('draws an actor as a stick figure in the middle, its text without a top margin', () => {
    const figure = draw(element('BusinessActor', 1, bounds(0, 0, 120, 55)));
    // 2/3 of the height wide, centred: x 42, width 36; a head of 18 at its centre.
    const [group] = figure.shapes;
    expect(group?.attributes.transform).toBe('translate(0.5 0.5)');
    expect(group?.children?.[0]?.attributes).toMatchObject({ cx: 60, cy: 10, rx: 9, ry: 9 });
    expect(group?.children?.[1]?.attributes.d).toBe(
      'M 60 19 L 60 37 M 60 37 L 42 54 M 60 37 L 78 54 M 42 24 L 78 24',
    );
    expect(figure.label).toMatchObject({ marginWidth: 4, marginHeight: 0 });
  });

  it('draws a role as a cylinder whose ends join along its sides', () => {
    const figure = draw(element('BusinessRole', 1, bounds(0, 0, 120, 55)));
    // The outline rectangle is 119 by 54 at half a pixel; an end is 119 / 4 = 29 wide.
    expect(figure.shapes[0]?.attributes.d).toMatch(
      /^M 15 0\.5 A 14\.5 27 0 0 0 15 54\.5 L 105 54\.5 A/,
    );
    expect(figure.shapes[1]?.attributes).toMatchObject({ fill: 'none' });
  });

  it('draws the bands of objects, contracts, representations, and products, with the text below', () => {
    const object = draw(element('BusinessObject', 1, bounds(0, 0, 120, 55)));
    expect(object.shapes[1]?.attributes.d).toBe('M 0.5 12.5 L 119.5 12.5');
    expect(object.label?.bounds).toEqual(bounds(0, 8, 120, 55));
    const contract = draw(element('Contract', 1, bounds(0, 0, 120, 55)));
    expect(contract.shapes.map(svgMarkup).join('')).toContain('M 0 43 L 120 43');
    const product = draw(element('Product', 1, bounds(0, 0, 120, 55)));
    expect(product.shapes[1]?.attributes.d).toBe('M 0.5 12.5 L 59.5 12.5 L 59.5 0.5');
    expect(product.label?.bounds).toEqual(bounds(0, 7, 120, 55));
  });

  it('dashes a path and fills a distribution network between their arrows', () => {
    const path = draw(element('Path', 1, bounds(0, 0, 120, 55)))
      .shapes.map(svgMarkup)
      .join('');
    // A line of 3 for 120 by 55: dashes of 6 and 3, and no fill.
    expect(path).toContain('stroke-dasharray="6 3"');
    expect(path).not.toContain('fill-opacity');
    const network = draw(element('DistributionNetwork', 1, bounds(0, 0, 120, 55)))
      .shapes.map(svgMarkup)
      .join('');
    expect(network).toContain('fill="#c9e7b7"');
    expect(network).not.toContain('stroke-dasharray');
  });

  it('draws two cogs for equipment, and a factory for a facility, in a square', () => {
    const equipment = draw(element('Equipment', 1, bounds(0, 0, 120, 55)));
    const cogs = equipment.shapes[0]?.children ?? [];
    expect(cogs.filter((cog) => cog.tag === 'path')).toHaveLength(4);
    expect(cogs.filter((cog) => cog.tag === 'ellipse')).toHaveLength(2);
    // Eight teeth of four corners, after the first three points.
    expect(String(cogs[0]?.attributes.d).match(/L/g)).toHaveLength(2 + 1 + 7 * 4);
    const facility = draw(element('Facility', 1, bounds(0, 0, 120, 55)));
    expect(String(facility.shapes[0]?.attributes.d).match(/L/g)).toHaveLength(9);
  });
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
    // The outline of the tab: a rectangle of its own, as wide as its fill (Archi 5.12).
    expect(figure.shapes[2]).toMatchObject({
      tag: 'rect',
      attributes: { x: 0.5, y: 0.5, width: 199, height: 18, fill: 'none', stroke: '#939696' },
    });
    expect(figure.label?.bounds).toEqual(bounds(0, -2, 400, 140));
  });

  it('widens the tab of a group to its name', () => {
    const narrow = draw({ ...group, bounds: bounds(0, 0, 60, 100) });
    // The name is 53 pixels by the approximate measure; with 8 pixels of room, 61, at most 59.
    expect(narrow.shapes[0]?.attributes.width).toBe(59);
    const wide = draw({ ...group, bounds: bounds(0, 0, 100, 100) });
    expect(wide.shapes[0]?.attributes.width).toBe(61);
    // A tab as wide as the group ends at the group's own right side.
    expect(narrow.shapes[2]?.attributes).toMatchObject({ x: 0.5, width: 59 });
    expect(narrow.shapes[1]?.attributes).toMatchObject({ x: 0.5, width: 59 });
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
      objectClass: 'SketchModelSticky',
      figureType: 0,
      bounds: bounds(0, 0, 120, 55),
      style: resolveStyle({ eClass: 'SketchModelSticky' }),
      text: 'A sticky',
    });
    expect(figure.fidelity).toBe('placeholder');
  });
});
