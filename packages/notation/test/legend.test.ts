// Legends (iteration 13, workset 9), against Archi's LegendGraphics: the entries of a view, their
// order and colours, the rows and columns with their margins, the icon origins, a
// specialization's image, the default size, and the figure in a scene.

import {
  DEFAULT_LEGEND_OPTIONS,
  LEGEND_COLORS_NONE,
  LEGEND_COLORS_USER,
  LEGEND_SORT_NAME,
  legendOptionsString,
  type LegendOptions,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  LEGEND_DEFAULT_SIZE,
  buildScene,
  defaultFillColour,
  drawLegendEntries,
  junctionIcon,
  figureDefaultSize,
  layoutLegend,
  legendEntries,
  legendIconOrigin,
  legendSize,
  objectDefaultSize,
  relationshipIcon,
  resolveStyle,
  svgMarkup,
  viewImagePaths,
  type LegendConcept,
  type SceneConcept,
  type SceneImage,
  type SvgElement,
  type TextMeasure,
  type ViewInput,
  type ViewNode,
} from '../src/index.ts';
import { drawFilledIcon } from '../src/icons.ts';

/** Six pixels a character, a line of 15 with an ascent of 12: Segoe UI 9 on Windows. */
const MEASURE: TextMeasure = {
  width: (text) => text.length * 6,
  lineHeight: () => 15,
  ascent: () => 12,
};
const FONT = resolveStyle({ eClass: 'DiagramModelNote' }).font;
const options = (changes: Partial<LegendOptions> = {}): LegendOptions => ({
  ...DEFAULT_LEGEND_OPTIONS,
  ...changes,
});

const actor: LegendConcept = { type: 'BusinessActor' };
const component: LegendConcept = { type: 'ApplicationComponent' };
const goal: LegendConcept = { type: 'Goal' };
const capability: LegendConcept = { type: 'Capability' };
const serving: LegendConcept = { type: 'ServingRelationship' };
const access: LegendConcept = { type: 'AccessRelationship' };
const customer: LegendConcept = {
  type: 'BusinessActor',
  specialization: { id: 'p1', name: 'Customer' },
  specializationImage: 'images/customer.png',
};
const uses: LegendConcept = {
  type: 'ServingRelationship',
  specialization: { id: 'p2', name: 'Uses' },
};

const labels = (entries: readonly { label: string }[]) => entries.map((entry) => entry.label);

describe('the entries of a legend (LegendGraphics.update)', () => {
  it('lists each class once, by category and then by name, with relationships last', () => {
    const entries = legendEntries(
      [serving, goal, component, actor, actor, capability, access, serving],
      options(),
    );
    expect(labels(entries)).toEqual([
      'Capability',
      'Business Actor',
      'Application Component',
      'Goal',
      'Access relation',
      'Serving relation',
    ]);
  });

  it('puts a material with the physical elements, after those of the technology layer', () => {
    // Since Archi 5.11 a material is no technology element (its TechnologyObject is gone).
    const entries = legendEntries(
      [{ type: 'Equipment' }, { type: 'Material' }, { type: 'Node' }, { type: 'Artifact' }],
      options(),
    );
    expect(labels(entries)).toEqual(['Artifact', 'Node', 'Equipment', 'Material']);
  });

  it('sorts the elements by name alone with the sort method Name', () => {
    const entries = legendEntries(
      [serving, goal, component, actor, capability],
      options({ sortMethod: LEGEND_SORT_NAME }),
    );
    expect(labels(entries)).toEqual([
      'Application Component',
      'Business Actor',
      'Capability',
      'Goal',
      'Serving relation',
    ]);
  });

  it('lists a specialization by its name instead of its class, as the options choose', () => {
    const all = legendEntries([actor, customer, serving, uses], options());
    expect(labels(all)).toEqual(['Business Actor', 'Customer', 'Serving relation', 'Uses']);
    expect(all.find((entry) => entry.label === 'Customer')).toMatchObject({
      key: 'p1',
      iconClass: 'BusinessActor',
      imagePath: 'images/customer.png',
    });
    expect(
      labels(
        legendEntries(
          [actor, customer, serving, uses],
          options({ specializationElements: false, relations: false }),
        ),
      ),
    ).toEqual(['Business Actor', 'Uses']);
    expect(
      labels(
        legendEntries(
          [actor, customer, serving, uses],
          options({ elements: false, specializationRelations: false }),
        ),
      ),
    ).toEqual(['Customer', 'Serving relation']);
  });

  it('colours the icons by the scheme: Core, User with the model’s colours, or None', () => {
    expect(legendEntries([actor], options())[0]?.background).toBe(
      defaultFillColour('BusinessActor'),
    );
    expect(
      legendEntries([actor, goal], options({ colorScheme: LEGEND_COLORS_USER }), (type) =>
        type === 'BusinessActor' ? '#123456' : undefined,
      ).map((entry) => entry.background),
    ).toEqual(['#123456', defaultFillColour('Goal')]);
    expect(
      legendEntries([actor], options({ colorScheme: LEGEND_COLORS_NONE }))[0]?.background,
    ).toBeUndefined();
  });
});

describe('the rows and columns of a legend (LegendGraphics.drawLegend)', () => {
  const bounds = { x: 100, y: 50, width: 210, height: 320 };
  const entries = legendEntries([actor, component, goal, serving, access], options());

  it('puts the rows 22 apart, the icon 5 in and the text 26 after it', () => {
    const layout = layoutLegend(entries, options(), bounds, FONT, MEASURE);
    expect(layout.rows[0]).toMatchObject({ iconX: 105, midY: 66, textX: 131, textY: 58 });
    expect(layout.rows[1]).toMatchObject({ iconX: 105, midY: 88, textX: 131, textY: 80 });
    // Five rows of 22 and the margins of 5.
    expect(layout.height).toBe(5 * 22 + 10);
    // The widest text, "Application Component", with the margins.
    expect(layout.width).toBe(5 + 21 * 6 + 5 + 26);
  });

  it('starts a column after the rows per column, as wide as its widest text and the offset', () => {
    const layout = layoutLegend(
      entries,
      options({ rowsPerColumn: 2, widthOffset: 10 }),
      bounds,
      FONT,
      MEASURE,
    );
    const widest = 21 * 6 + 31;
    expect(layout.rows.map((row) => [row.iconX, row.midY])).toEqual([
      [105, 66],
      [105, 88],
      [105 + widest + 10, 66],
      [105 + widest + 10, 88],
      // The second column as wide as "Access relation".
      [105 + widest + 10 + 15 * 6 + 31 + 10, 66],
    ]);
    expect(layout.height).toBe(2 * 22 + 10);
    expect(layout.width).toBe(5 + widest + 10 + 15 * 6 + 31 + 10 + 16 * 6 + 31);
  });

  it('takes a row as high as a font that is higher than 22', () => {
    const tall: TextMeasure = { ...MEASURE, lineHeight: () => 30 };
    const layout = layoutLegend(entries.slice(0, 2), options(), bounds, FONT, tall);
    expect(layout.rows.map((row) => [row.midY, row.textY])).toEqual([
      [70, 55],
      [100, 85],
    ]);
    expect(layout.height).toBe(70);
  });

  it('is 210 by 320 without entries (LegendFigure.getDefaultSize)', () => {
    expect(legendSize({ entries: [], options: options() }, FONT, MEASURE)).toEqual(
      LEGEND_DEFAULT_SIZE,
    );
    expect(legendSize({ entries, options: options() }, FONT, MEASURE)).toEqual({
      width: 5 + 21 * 6 + 31,
      height: 120,
    });
  });
});

describe('the icons of a legend (LegendGraphics.drawIcon)', () => {
  it('puts each class’s icon at its own origin, and every relationship at the same', () => {
    expect(legendIconOrigin('ApplicationComponent', 10, 20)).toEqual({ x: 17, y: 27 });
    expect(legendIconOrigin('BusinessActor', 10, 20)).toEqual({ x: 18, y: 12 });
    expect(legendIconOrigin('DistributionNetwork', 10, 20)).toEqual({ x: 15, y: 20 });
    expect(legendIconOrigin('TriggeringRelationship', 10, 20)).toEqual({ x: 14, y: 13 });
    expect(legendIconOrigin('SpecializationRelationship', 10, 20)).toEqual({ x: 14, y: 13 });
  });

  it('fills what each element’s icon delegate fills (drawFilledIcon)', () => {
    const fills = (type: string) =>
      drawFilledIcon(type, '#abcdef')
        .filter((shape) => shape.attributes.fill === '#abcdef')
        .map((shape) => shape.tag);
    // An event: the body without the notch, by the even-odd rule.
    expect(fills('BusinessEvent')).toEqual(['path']);
    expect(drawFilledIcon('BusinessEvent', '#abcdef')[0]?.attributes['fill-rule']).toBe('evenodd');
    // An artifact: the whole page, its open outline closed.
    expect(fills('Artifact')).toEqual(['polygon']);
    // A role and a stakeholder: each fill before the outline it lies under.
    expect(drawFilledIcon('BusinessRole', '#abcdef').map((shape) => shape.tag)).toEqual([
      'path',
      'path',
      'ellipse',
      'ellipse',
    ]);
    // A path, a plateau, and a work package fill nothing.
    for (const type of ['Path', 'Plateau', 'WorkPackage']) {
      expect(fills(type), type).toEqual([]);
    }
    expect(drawFilledIcon('Junction', '#abcdef')).toEqual([]);
  });

  it('draws a junction in the colour of the scheme, or in black', () => {
    const colours = (shapes: readonly SvgElement[]) =>
      new Set(shapes.flatMap((shape) => [shape.attributes.fill, shape.attributes.stroke]));
    expect(colours(junctionIcon('#123456'))).toEqual(new Set(['none', '#123456']));
    const layout = layoutLegend(
      legendEntries([{ type: 'Junction' }], options({ colorScheme: LEGEND_COLORS_NONE })),
      options(),
      { x: 0, y: 0, width: 0, height: 0 },
      FONT,
      MEASURE,
    );
    const [icon] = drawLegendEntries(layout, FONT, '#000000', 12);
    expect(colours(icon?.children ?? [])).toEqual(new Set(['none', '#000000']));
  });

  it('draws every relationship’s icon delegate', () => {
    for (const type of [
      'AccessRelationship',
      'AggregationRelationship',
      'AssignmentRelationship',
      'AssociationRelationship',
      'CompositionRelationship',
      'FlowRelationship',
      'InfluenceRelationship',
      'RealizationRelationship',
      'ServingRelationship',
      'SpecializationRelationship',
      'TriggeringRelationship',
    ]) {
      expect(relationshipIcon(type).length, type).toBeGreaterThan(0);
    }
    const flow = relationshipIcon('FlowRelationship').map(svgMarkup).join('');
    expect(flow).toContain('stroke-dasharray="3 1.5"');
  });

  it('fills an element’s icon with its colour, and draws a specialization’s image in 16 by 16', () => {
    const entries = legendEntries([actor, customer], options());
    const layout = layoutLegend(
      entries,
      options(),
      { x: 0, y: 0, width: 0, height: 0 },
      FONT,
      MEASURE,
    );
    const images = new Map<string, SceneImage>([
      ['images/customer.png', { href: '/i/customer', width: 40, height: 20 }],
    ]);
    const shapes = drawLegendEntries(layout, FONT, '#000000', 12, images);
    // The actor's head filled, as BusinessActorFigure's delegate fills it; its body is lines.
    const [icon] = shapes;
    expect(icon?.tag).toBe('g');
    expect(icon?.children?.map((shape) => [shape.tag, shape.attributes.fill])).toEqual([
      ['ellipse', defaultFillColour('BusinessActor')],
      ['ellipse', undefined],
      ['path', undefined],
    ]);
    // Scaled to 16 by 8 and centred in the icon at (icon x + 4, mid y - 8).
    expect(shapes[1]?.attributes).toMatchObject({
      href: '/i/customer',
      x: 5 + 4,
      y: 5 + 22 + 11 - 8 + 4,
      width: 16,
      height: 8,
    });
    const texts = shapes.at(-1)?.children ?? [];
    expect(texts.map((text) => [text.text, text.attributes.x, text.attributes.y])).toEqual([
      ['Business Actor', 31, 8 + 12],
      ['Customer', 31, 30 + 12],
    ]);
  });
});

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Client' }],
  [
    'customer',
    {
      type: 'BusinessActor',
      name: 'Customer',
      specialization: { id: 'p1', name: 'Customer' },
      specializationImage: 'images/customer.png',
    },
  ],
  ['app', { type: 'ApplicationComponent', name: 'CRM' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
]);

const legendNote = (extra: Partial<ViewNode> = {}): ViewNode => ({
  eClass: 'DiagramModelNote',
  id: 'legend',
  name: 'Legend',
  content: 'not shown',
  bounds: { x: 300, y: 10, width: 210, height: 320 },
  features: [{ name: 'legend', value: legendOptionsString(DEFAULT_LEGEND_OPTIONS) }],
  ...extra,
});

const view = (children: ViewNode[], eClass = 'ArchimateDiagramModel'): ViewInput => ({
  id: 'v',
  eClass,
  children,
});

const elementOf = (concept: string, index: number): ViewNode => ({
  eClass: 'DiagramModelArchimateObject',
  id: `o${String(index)}`,
  archimateElement: concept,
  bounds: { x: 0, y: index * 80, width: 120, height: 55 },
});
const elementsOf = (concepts: string[]): ViewNode[] => concepts.map(elementOf);

const textsOf = (shapes: readonly SvgElement[]): string[] =>
  shapes.flatMap((shape) =>
    shape.tag === 'text' ? [shape.text ?? ''] : textsOf(shape.children ?? []),
  );

describe('a legend in a scene (LegendFigure)', () => {
  const o0 = elementOf('actor', 0);
  const o1 = elementOf('app', 1);
  const nodes: ViewNode[] = [
    {
      ...o0,
      sourceConnections: [
        {
          eClass: 'DiagramModelArchimateConnection',
          id: 'c',
          source: 'o0',
          target: 'o1',
          archimateRelationship: 'serves',
        },
      ],
    },
    {
      ...o1,
      children: elementsOf(['customer']).map((child) => ({ ...child, id: 'nested' })),
    },
    legendNote(),
  ];

  it('lists the concepts of the view’s objects and connections, nested or not', () => {
    const scene = buildScene(view(nodes), CONCEPTS, MEASURE);
    const legend = scene.objects.find((object) => object.id === 'legend');
    expect(legend?.drawing.legend?.entries.map((entry) => entry.label)).toEqual([
      'Business Actor',
      'Customer',
      'Application Component',
      'Serving relation',
    ]);
    // A rectangle with the entries, and no text of its own.
    expect(legend?.figure.label).toBeUndefined();
    expect(legend?.label).toEqual([]);
    expect(textsOf(legend?.figure.shapes ?? [])).toEqual([
      'Business Actor',
      'Customer',
      'Application Component',
      'Serving relation',
    ]);
    expect(legend?.figure.shapes[0]?.tag).toBe('rect');
  });

  it('is a plain note outside an ArchiMate view', () => {
    const scene = buildScene(view([legendNote()], 'SketchModel'), CONCEPTS, MEASURE);
    const note = scene.objects[0];
    expect(note?.drawing.legend).toBeUndefined();
    expect(note?.text).toBe('not shown');
  });

  it('loads the images of the specializations that a legend may list', () => {
    const concepts = CONCEPTS;
    expect(viewImagePaths(view(nodes), concepts)).toEqual(['images/customer.png']);
    expect(viewImagePaths(view(nodes.slice(0, 2)), concepts)).toEqual([
      // The nested object shows its specialization's image itself.
      'images/customer.png',
    ]);
    expect(
      viewImagePaths(view([{ ...o0, archimateElement: 'actor' }, legendNote()]), concepts),
    ).toEqual([]);
  });

  it('takes the colours of the scheme User from the model', () => {
    const scene = buildScene(
      view([
        ...elementsOf(['actor']),
        legendNote({
          features: [
            {
              name: 'legend',
              value: legendOptionsString({ ...DEFAULT_LEGEND_OPTIONS, colorScheme: 2 }),
            },
          ],
        }),
      ]),
      CONCEPTS,
      MEASURE,
      { fillColours: { BusinessActor: '#abcdef' } },
    );
    expect(scene.objects.at(-1)?.drawing.legend?.entries[0]?.background).toBe('#abcdef');
  });
});

describe('the default size of a figure (getDefaultSize, for -1 and Default Size)', () => {
  const style = resolveStyle({ eClass: 'DiagramModelArchimateObject' });
  const element = {
    objectClass: 'DiagramModelArchimateObject',
    elementClass: 'Node',
    figureType: 0,
    style,
  };

  it('is the class’s default, grown to 10 beyond the furthest child', () => {
    expect(figureDefaultSize(element, [], MEASURE)).toEqual({ width: 120, height: 55 });
    expect(
      figureDefaultSize(element, [{ x: 100, y: 20, width: 120, height: 55 }], MEASURE),
    ).toEqual({ width: 230, height: 85 });
  });

  it('is the image’s size for an image object, and for an object that its image fills', () => {
    const image = { href: '/i', width: 40, height: 30 };
    expect(
      figureDefaultSize(
        {
          objectClass: 'DiagramModelImage',
          figureType: 0,
          style,
          image: { ...image, position: 2 },
        },
        [],
        MEASURE,
      ),
    ).toEqual({ width: 40, height: 30 });
    expect(
      figureDefaultSize({ ...element, image: { ...image, position: 9 } }, [], MEASURE),
    ).toEqual({ width: 40, height: 30 });
    // Not for an image in another position, nor for a container with children.
    expect(
      figureDefaultSize({ ...element, image: { ...image, position: 2 } }, [], MEASURE),
    ).toEqual({ width: 120, height: 55 });
    expect(
      figureDefaultSize(
        { ...element, image: { ...image, position: 9 } },
        [{ x: 0, y: 0, width: 10, height: 10 }],
        MEASURE,
      ),
    ).toEqual({ width: 120, height: 55 });
  });

  it('is what a legend needs, in a scene and for Default Size', () => {
    const scene = buildScene(
      view([
        ...elementsOf(['actor', 'app']),
        legendNote({ bounds: { x: 300, y: 10, width: -1, height: -1 } }),
      ]),
      CONCEPTS,
      MEASURE,
    );
    const legend = scene.objects.find((object) => object.id === 'legend');
    const needed = { width: 5 + 21 * 6 + 31, height: 2 * 22 + 10 };
    expect(legend?.bounds).toMatchObject(needed);
    expect(legend === undefined ? undefined : objectDefaultSize(scene, legend)).toEqual(needed);
  });

  it('is the image’s size for Default Size of an image object', () => {
    const scene = buildScene(
      view([
        {
          eClass: 'DiagramModelImage',
          id: 'image',
          imagePath: 'images/customer.png',
          bounds: { x: 0, y: 0, width: 200, height: 150 },
        },
      ]),
      CONCEPTS,
      MEASURE,
      { images: new Map([['images/customer.png', { href: '/i', width: 64, height: 48 }]]) },
    );
    const image = scene.objects[0];
    expect(image === undefined ? undefined : objectDefaultSize(scene, image)).toEqual({
      width: 64,
      height: 48,
    });
  });
});
