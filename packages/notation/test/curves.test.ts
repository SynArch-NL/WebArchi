import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  DEFAULT_FONT,
  DEFAULT_ID_PREFIX,
  buildScene,
  drawScene,
  drawConnectionLabel,
  drawSceneConnection,
  idSafe,
  layoutConnectionLabel,
  lineConnectionStyle,
  lineConnectionType,
  placeConnectionLabel,
  svgElement,
  svgMarkup,
  type Point,
  type SceneConcept,
  type ViewNode,
} from '../src/index.ts';
import { connectionLine } from '../src/curves.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('the line of a connection', () => {
  it('keeps a straight route as it is', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(connectionLine(route, [])).toEqual(route);
  });

  it('rounds a bendpoint with an arc of at most 14, in five steps', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const line = connectionLine(route, []);
    // The start, the end of the first straight piece, five steps of the arc, its last point, the end.
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line.at(-1)).toEqual({ x: 100, y: 100 });
    expect(line).toHaveLength(2 + 5 + 2);
    // The corner itself is cut off: no point of the line is the bendpoint.
    expect(line.some((point) => point.x === 100 && point.y === 0)).toBe(false);
    for (const point of line.slice(1, -1)) {
      expect(Math.hypot(point.x - 100, point.y - 0)).toBeLessThanOrEqual(15);
    }
    // Without curves, the bendpoint stays.
    expect(connectionLine(route, [], { curves: false })).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
  });

  it('jumps over a crossing connection that runs at a smaller angle, and only one of the two jumps', () => {
    const vertical: Point[] = [
      { x: 50, y: -50 },
      { x: 50, y: 50 },
    ];
    const horizontal: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    // The vertical line runs at 90 degrees, more than the horizontal one: it jumps.
    const jumping = connectionLine(vertical, [horizontal]);
    expect(jumping).toHaveLength(2 + 7);
    for (const point of jumping.slice(1, -1)) {
      // A half circle of 5 around the crossing, on whole pixels.
      const radius = Math.hypot(point.x - 50, point.y - 0);
      expect(radius).toBeGreaterThan(4.4);
      expect(radius).toBeLessThan(5.6);
    }
    expect(connectionLine(horizontal, [vertical])).toEqual(horizontal);
    // Not near the ends of either line.
    expect(
      connectionLine(vertical, [
        [
          { x: 47, y: 0 },
          { x: 100, y: 0 },
        ],
      ]),
    ).toEqual(vertical);
    expect(connectionLine(vertical, [horizontal], { jumps: false })).toEqual(vertical);
  });
});

describe('plain connections', () => {
  it('take their line style and arrows from the bits of their type', () => {
    expect(lineConnectionStyle(0)).toEqual({
      dash: undefined,
      source: undefined,
      target: undefined,
    });
    // 3: a filled arrow at the target, dashed.
    const dashed = lineConnectionStyle(3);
    expect(dashed.dash).toBe('4');
    expect(dashed.target).toMatchObject({ closed: true, fill: 'line', scaleX: 10, scaleY: 6 });
    // 52: hollow arrows at both ends, dotted.
    const dotted = lineConnectionStyle(52);
    expect(dotted.dash).toBe('1 4');
    expect(dotted.source).toMatchObject({ fill: 'white', scaleY: 7 });
    expect(dotted.target).toMatchObject({ fill: 'white', scaleY: 7 });
    // An open arrow at the source; a filled one wins over the other kinds.
    expect(lineConnectionStyle(128).source).toMatchObject({ closed: false, scaleX: 8 });
    expect(lineConnectionStyle(8 | 32 | 128).source).toMatchObject({ closed: true, fill: 'line' });
  });

  it('name their line style and arrows, as the properties show them', () => {
    expect(lineConnectionType(0)).toEqual({ lineStyle: 'solid', source: 'none', target: 'none' });
    expect(lineConnectionType(52)).toEqual({
      lineStyle: 'dotted',
      source: 'hollow',
      target: 'hollow',
    });
    // A filled arrow before an open one, and an open one before a hollow one.
    expect(lineConnectionType(2 | 1 | 16 | 64 | 32 | 128)).toEqual({
      lineStyle: 'dashed',
      source: 'line',
      target: 'fill',
    });
  });
});

describe('connection labels', () => {
  const label = (text: string, position: number, alignment = 2) =>
    layoutConnectionLabel(
      text,
      { font: DEFAULT_FONT, colour: '#000000', ghosted: false, position, relative: 2, alignment },
      { width: (value) => value.length * 6, lineHeight: () => 15, ascent: () => 12 },
    );

  it('are as wide as their longest line, a line of text per line break', () => {
    expect(label('', 1)).toBeUndefined();
    expect(label('calls\nevery day', 1)).toMatchObject({ width: 54, height: 30 });
  });

  it('sit centred on the middle of the route, or near an end on the right of the line', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const middle = label('call', 1);
    expect(middle === undefined ? undefined : placeConnectionLabel(middle, route)).toEqual(
      at(100 - 12, 0 - 7, 24, 15),
    );
    // At the source of a line to the right: 14 along it and 4 below it.
    const source = label('call', 0);
    expect(source === undefined ? undefined : placeConnectionLabel(source, route)).toEqual(
      at(14, 4, 24, 15),
    );
    // At the target, reached from above on its top side: the axes swap, so the label ends 14
    // before the end along the line, and sits 4 to its right.
    const target = label('call', 2);
    expect(target === undefined ? undefined : placeConnectionLabel(target, route)).toEqual(
      at(104, 71, 24, 15),
    );
  });

  it('near an end, take the side of the figure there (Archi 5.5’s images of the formatting model)', () => {
    const atTarget = label('At target', 2);
    const atSource = label('At source', 0);
    // A line that reaches the left side of its target: the label ends 14 before it, 4 below.
    expect(
      atTarget === undefined
        ? undefined
        : placeConnectionLabel(
            atTarget,
            [
              { x: 430, y: 178 },
              { x: 610, y: 178 },
            ],
            { target: at(610, 150, 120, 55) },
          ),
    ).toEqual(at(610 - 14 - 54, 182, 54, 15));
    // A line that leaves the bottom of its source: 14 down along it, 4 to its right.
    expect(
      atSource === undefined
        ? undefined
        : placeConnectionLabel(
            atSource,
            [
              { x: 370, y: 205 },
              { x: 370, y: 245 },
              { x: 130, y: 205 },
            ],
            { source: at(310, 150, 120, 55) },
          ),
    ).toEqual(at(374, 219, 54, 15));
    // The side comes from the figure, not the way the line goes: a steep line from the right
    // side of a wide figure still takes that side, 4 below the line at 14 along.
    expect(
      atSource === undefined
        ? undefined
        : placeConnectionLabel(
            atSource,
            [
              { x: 430, y: 190 },
              { x: 450, y: 230 },
            ],
            { source: at(310, 150, 120, 55) },
          ),
    ).toEqual(at(444, 190 + 28 + 4, 54, 15));
  });

  // An SVG text drops the spaces that it begins with and draws a run as one; draw2d draws them all.
  it('keep every space of a line that shows, as wide as it was measured', () => {
    const drawn = (text: string, alignment: number) => {
      const placed = label(`${text}\nthe longest line`, 1, alignment);
      const group =
        placed === undefined ? undefined : drawConnectionLabel(placed, at(10, 0, placed.width, 30));
      const [line] = group?.children ?? [];
      return line && [line.text, line.attributes.x];
    };
    const wide = 'the longest line'.length * 6;
    expect(drawn(' ++', 1)).toEqual(['\u00a0++', 10]);
    expect(drawn(' ++', 2)).toEqual(['\u00a0++', 10 + (wide - 18) / 2]);
    expect(drawn(' ++', 4)).toEqual(['\u00a0++', 10 + wide - 18]);
    expect(drawn('   ++', 1)).toEqual(['\u00a0\u00a0 ++', 10]);
    expect(drawn('   ++', 2)).toEqual(['\u00a0\u00a0 ++', 10 + (wide - 30) / 2]);
    expect(drawn('   ++', 4)).toEqual(['\u00a0\u00a0 ++', 10 + wide - 30]);
    expect(drawn('Effect:  ++', 1)).toEqual(['Effect:\u00a0 ++', 10]);
    // An export writes such a space so that it can be seen.
    expect(svgMarkup({ tag: 'text', attributes: {}, text: '\u00a0++' })).toBe(
      '<text>&#160;++</text>',
    );
  });

  it('leave the line out under them, and are drawn with their connection', () => {
    const concepts: ReadonlyMap<string, SceneConcept> = new Map([
      ['a', { type: 'BusinessActor', name: 'A' }],
      ['b', { type: 'BusinessRole', name: 'B' }],
      ['assigned', { type: 'AssignmentRelationship', name: 'is assigned' }],
    ]);
    const element = (id: string, bounds: ReturnType<typeof at>, extra: Partial<ViewNode> = {}) => ({
      eClass: 'DiagramModelArchimateObject',
      id,
      archimateElement: id,
      bounds,
      ...extra,
    });
    const scene = buildScene(
      {
        id: 'v',
        children: [
          element('a', at(0, 0, 120, 55), {
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c 1',
                source: 'a',
                target: 'b',
                archimateRelationship: 'assigned',
              },
            ],
          }),
          element('b', at(300, 0, 120, 55)),
        ],
      },
      concepts,
      APPROXIMATE_MEASURE,
    );
    const connection = scene.connections[0];
    expect(connection?.label?.lines.map((line) => line.text)).toEqual(['is assigned']);
    const drawing = connection === undefined ? undefined : drawSceneConnection(connection);
    const markup = drawing === undefined ? '' : svgMarkup(drawing);
    // The space of the ID as its code point, so that no other ID gives the same name.
    expect(markup).toContain('<clipPath id="webarchi-label-c_20_1">');
    expect(markup).toContain('clip-path="url(#webarchi-label-c_20_1)"');
    expect(markup).toContain('>is assigned</text>');
  });

  it('names the clip path of every connection apart, whatever characters its ID has', () => {
    const names = ['c 1', 'c.1', 'c:1', 'c_1', 'c_20_1', 'c-1'].map(idSafe);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => /^[A-Za-z0-9_-]+$/.test(name))).toBe(true);
  });
});

describe('the IDs of the clip paths of labels', () => {
  const concepts: ReadonlyMap<string, SceneConcept> = new Map([
    ['a', { type: 'BusinessActor', name: 'A' }],
    ['b', { type: 'BusinessRole', name: 'B' }],
    ['assigned', { type: 'AssignmentRelationship', name: 'is assigned' }],
  ]);
  const scene = buildScene(
    {
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelArchimateObject',
          id: 'a',
          archimateElement: 'a',
          bounds: at(0, 0, 120, 55),
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'a',
              target: 'b',
              archimateRelationship: 'assigned',
            },
          ],
        },
        {
          eClass: 'DiagramModelArchimateObject',
          id: 'b',
          archimateElement: 'b',
          bounds: at(300, 0, 120, 55),
        },
      ],
    },
    concepts,
    APPROXIMATE_MEASURE,
  );

  it('start with the prefix of the drawing, so that two drawings of a scene in one document do not share them', () => {
    const connection = scene.connections[0];
    if (connection === undefined) {
      throw new Error('No connection');
    }
    const own = svgMarkup(drawSceneConnection(connection, 'webarchi-d7-') ?? svgElement('g', {}));
    expect(own).toContain('<clipPath id="webarchi-d7-label-c1">');
    expect(own).toContain('clip-path="url(#webarchi-d7-label-c1)"');
    // A whole scene passes its prefix on; an exported image keeps Archi's own name.
    const outline = drawScene(scene, 'webarchi-outline-x-').map(svgMarkup).join('');
    expect(outline).toContain('<clipPath id="webarchi-outline-x-label-c1">');
    expect(drawScene(scene).map(svgMarkup).join('')).toContain(
      `<clipPath id="${DEFAULT_ID_PREFIX}label-c1">`,
    );
  });
});
