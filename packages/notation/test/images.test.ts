import { ELEMENT_TYPES } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  drawFigure,
  imagePathOf,
  resolveStyle,
  sceneImageHrefs,
  sceneImageUses,
  sceneSvgDocument,
  viewImagePaths,
  type FigureImage,
  type FigureInput,
  type SceneConcept,
  type SceneImage,
  type SceneView,
  type SvgElement,
  type ViewInput,
  type ViewNode,
} from '../src/index.ts';
import {
  IMAGE_POSITION_FILL,
  LINE_STYLE_NONE,
  LINE_STYLE_SOLID,
  fittedImageSize,
  imageRect,
  imageShapes,
  outlineRect,
  withImage,
} from '../src/figure-parts.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

interface Placed {
  readonly href: unknown;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The images that shapes draw, in absolute coordinates, with the clip of each. */
function imagesIn(shapes: readonly SvgElement[], dx = 0, dy = 0): Placed[] {
  return shapes.flatMap((shape) => {
    if (shape.tag === 'image') {
      const { href, x, y, width, height } = shape.attributes;
      return [
        {
          href,
          x: Number(x) + dx,
          y: Number(y) + dy,
          width: Number(width),
          height: Number(height),
        },
      ];
    }
    const nested = shape.tag === 'svg';
    return imagesIn(
      shape.children ?? [],
      dx + (nested ? Number(shape.attributes.x) : 0),
      dy + (nested ? Number(shape.attributes.y) : 0),
    );
  });
}

const image = (position: number, width = 20, height = 10): FigureImage => ({
  href: '/image',
  width,
  height,
  position,
});

describe('where an image goes (IconicDelegate)', () => {
  const area = at(10, 20, 100, 60);

  it('takes one of nine positions in its area, at its natural size', () => {
    const corners = Array.from({ length: 9 }, (_, position) => {
      const [placed] = imagesIn(imageShapes(image(position), { area, clip: area }));
      return [placed?.x, placed?.y];
    });
    expect(corners).toEqual([
      [10, 20],
      [50, 20],
      [90, 20],
      [10, 45],
      [50, 45],
      [90, 45],
      [10, 70],
      [50, 70],
      [90, 70],
    ]);
  });

  it('goes in the bounds less the line, on whole pixels, as Archi 5.12 draws at scale 1', () => {
    const bounds = at(10, 20, 100, 60);
    expect([1, 2, 3].map((lineWidth) => imageRect(bounds, lineWidth))).toEqual([
      at(10, 20, 99, 59),
      at(11, 21, 98, 58),
      at(11, 21, 97, 57),
    ]);
    // The outline itself covers whole pixels with its middle on half ones.
    expect(outlineRect(bounds, 3)).toEqual(at(11.5, 21.5, 97, 57));
    expect(imageRect(bounds, 3, false)).toEqual(bounds);
  });

  it('moves by the offset of each side it lies against', () => {
    const offsets = { top: 5, right: -4, bottom: -2, left: 3 };
    expect(imagesIn(imageShapes(image(0), { area, clip: area, offsets }))[0]).toMatchObject({
      x: 13,
      y: 25,
    });
    expect(imagesIn(imageShapes(image(8), { area, clip: area, offsets }))[0]).toMatchObject({
      x: 86,
      y: 68,
    });
  });

  it('covers its clip bounds in the fill position, centred, keeping its proportions', () => {
    const clip = at(0, 0, 100, 50);
    expect(imagesIn(imageShapes(image(9, 20, 20), { area: clip, clip }))[0]).toEqual({
      href: '/image',
      x: 0,
      y: -25,
      width: 100,
      height: 100,
    });
    expect(imagesIn(imageShapes(image(9, 40, 10), { area: clip, clip }))[0]).toEqual({
      href: '/image',
      x: -50,
      y: 0,
      width: 200,
      height: 50,
    });
  });

  it('is scaled down to fit in its bounds when it is larger, keeping its proportions (#215)', () => {
    // A picture of 400 by 200 in an object of 100 by 60: scaled to 100 by 50, at its position.
    const big = (position: number) =>
      imagesIn(imageShapes(image(position, 400, 200), { area, clip: area }))[0];
    expect(big(2)).toEqual({ href: '/image', x: 10, y: 20, width: 100, height: 50 });
    expect(big(4)).toMatchObject({ x: 10, y: 25, width: 100, height: 50 });
    expect(big(8)).toMatchObject({ x: 10, y: 30, width: 100, height: 50 });
    // Taller than wide: the height decides.
    expect(imagesIn(imageShapes(image(0, 30, 300), { area, clip: area }))[0]).toMatchObject({
      width: 6,
      height: 60,
    });
    // Within the clip bounds, which may be smaller than the area.
    expect(
      imagesIn(imageShapes(image(0, 400, 200), { area, clip: at(10, 20, 50, 60) }))[0],
    ).toMatchObject({ width: 50, height: 25 });
  });

  it('fits in the room that its position leaves, as a node or a tab leaves it, rounded exactly', () => {
    // A node: the area less the box's edge at the top and the right, within the whole bounds.
    const node = imagesIn(
      imageShapes(image(0, 1024, 1024), { area: at(0, 14, 106, 41), clip: at(0, 0, 120, 55) }),
    )[0];
    expect(node).toMatchObject({ x: 0, y: 14, width: 41, height: 41 });
    // A group's tab: an offset at the top, which the image lies below.
    const tab = imagesIn(
      imageShapes(image(0, 1024, 1024), {
        area: at(0, 0, 200, 100),
        clip: at(0, 0, 200, 100),
        offsets: { top: 18, right: 0, bottom: 0, left: 0 },
      }),
    )[0];
    expect(tab).toMatchObject({ x: 0, y: 18, width: 82, height: 82 });
    // An offset counts only in the positions at its side: in the middle, the tab's offset does not.
    const middle = imagesIn(
      imageShapes(image(4, 1024, 1024), {
        area: at(0, 0, 200, 100),
        clip: at(0, 0, 200, 100),
        offsets: { top: 18, right: 0, bottom: 0, left: 0 },
      }),
    )[0];
    expect(middle).toMatchObject({ x: 50, y: 0, width: 100, height: 100 });
    // A scaled image lies in its room, also at the right of a clip smaller than its area.
    const right = imagesIn(
      imageShapes(image(2, 400, 200), { area: at(10, 20, 100, 60), clip: at(10, 20, 50, 60) }),
    )[0];
    expect(right).toMatchObject({ x: 10, y: 20, width: 50, height: 25 });
    // The side that limits it takes the room's size exactly.
    expect(fittedImageSize({ width: 300, height: 300 }, { width: 120, height: 55 })).toEqual({
      width: 55,
      height: 55,
    });
    // Without room, no size.
    expect(fittedImageSize({ width: 300, height: 300 }, { width: -2, height: 40 })).toEqual({
      width: 0,
      height: 0,
    });
  });

  it("keeps its natural size when it fits, and Archi's cover in the fill position", () => {
    expect(fittedImageSize({ width: 20, height: 10 }, area)).toEqual({ width: 20, height: 10 });
    expect(fittedImageSize({ width: 100, height: 60 }, area)).toEqual({ width: 100, height: 60 });
    expect(imagesIn(imageShapes(image(9, 400, 200), { area, clip: area }))[0]).toMatchObject({
      width: 120,
      height: 60,
    });
  });

  it('is clipped to its bounds', () => {
    const [wrapper] = imageShapes(image(4), { area, clip: at(0, 0, 50, 30) });
    expect(wrapper?.tag).toBe('svg');
    expect(wrapper?.attributes).toMatchObject({ x: 0, y: 0, width: 50, height: 30 });
    expect(wrapper?.attributes.overflow).toBe('hidden');
  });

  it('lies between the fill and the outline of the shape before it', () => {
    const shape: SvgElement = {
      tag: 'rect',
      attributes: { fill: '#ffffff', 'fill-opacity': 0.5, stroke: '#000000', 'stroke-width': 1 },
    };
    const line: SvgElement = { tag: 'path', attributes: { fill: 'none', stroke: '#000000' } };
    const picture = imageShapes(image(0), { area, clip: area });
    const shapes = withImage([shape, line], picture, { area, clip: area });
    expect(shapes.map((each) => each.tag)).toEqual(['rect', 'svg', 'rect', 'path']);
    expect(shapes[0]?.attributes).toEqual({ fill: '#ffffff', 'fill-opacity': 0.5, stroke: 'none' });
    expect(shapes[2]?.attributes).toEqual({ fill: 'none', stroke: '#000000', 'stroke-width': 1 });
    expect(
      withImage([shape, line], picture, { area, clip: area, split: false }).map((each) => each.tag),
    ).toEqual(['rect', 'svg', 'path']);
  });
});

function element(
  elementClass: string,
  figureType: number,
  picture: FigureImage | undefined,
  bounds = at(10, 20, 120, 55),
): FigureInput {
  return {
    objectClass: 'DiagramModelArchimateObject',
    elementClass,
    figureType,
    bounds,
    style: resolveStyle(
      { eClass: 'DiagramModelArchimateObject' },
      elementClass,
      picture !== undefined,
    ),
    text: 'A name',
    ...(picture === undefined ? {} : { image: picture }),
  };
}

describe('the image of a figure', () => {
  it('lies in the rectangle of the outline of a box, between its fill and outline, without the icon', () => {
    const figure = drawFigure(element('BusinessActor', 0, image(2, 16, 16)), APPROXIMATE_MEASURE);
    expect(figure.shapes.map((shape) => shape.tag)).toEqual(['rect', 'svg', 'rect']);
    expect(imagesIn(figure.shapes)[0]).toMatchObject({ x: 113, y: 20 });
    expect(figure.shapes[1]?.attributes).toMatchObject({ x: 10, y: 20, width: 119, height: 54 });
  });

  it('keeps clear of the parts of own figures, as each figure places it', () => {
    // A process arrow: below its band and left of its head.
    const process = (position: number) =>
      imagesIn(
        drawFigure(
          element('BusinessProcess', 1, image(position, 10, 10), at(0, 0, 120, 55)),
          APPROXIMATE_MEASURE,
        ).shapes,
      )[0];
    expect(process(0)).toMatchObject({ x: 0, y: 11 });
    expect(process(8)).toMatchObject({ x: 87, y: 34 });
    // An application component: right of its tabs.
    expect(
      imagesIn(
        drawFigure(
          element('ApplicationComponent', 1, image(0, 10, 10), at(0, 0, 120, 55)),
          APPROXIMATE_MEASURE,
        ).shapes,
      )[0],
    ).toMatchObject({ x: 20, y: 0 });
    // A node: on the front of the box.
    expect(
      imagesIn(
        drawFigure(element('Node', 1, image(0, 10, 10), at(0, 0, 120, 55)), APPROXIMATE_MEASURE)
          .shapes,
      )[0],
    ).toMatchObject({ x: 0, y: 14 });
  });

  describe('with a wide line, which moves the graphics that Archi draws it in', () => {
    const bounds = at(10, 20, 120, 55);
    const style = (lineWidth: number, lineStyle: number) => ({ lineWidth, lineStyle });
    /** The bounds that clip the image of an object: what Archi draws it in. */
    const clipOf = (input: FigureInput, lineWidth: number, lineStyle = LINE_STYLE_SOLID) => {
      const figure = drawFigure(
        { ...input, bounds, style: { ...input.style, ...style(lineWidth, lineStyle) } },
        APPROXIMATE_MEASURE,
      );
      const { x, y, width, height } =
        figure.shapes.find((shape) => shape.tag === 'svg')?.attributes ?? {};
      return [x, y, width, height];
    };
    const elements = ELEMENT_TYPES.filter((each) => each !== 'Junction');
    const layers = (...kinds: string[]) =>
      ['Business', 'Application', 'Technology'].flatMap((layer) => kinds.map((k) => layer + k));
    /** Archi's own figures that never call `applyLineWidthOffset`, and so move nothing. */
    const still = new Set([
      ...layers('Collaboration', 'Interface', 'Interaction'),
      ...['BusinessActor', 'SystemSoftware', 'CommunicationNetwork', 'DistributionNetwork'],
      ...['Path', 'Equipment', 'Material', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle'],
      ...['Meaning', 'CourseOfAction', 'WorkPackage', 'Plateau', 'Gap', 'Location'],
    ]);
    /** Those that draw their image in the rectangle of the outline, and not in their bounds. */
    const inOutline = new Set(['BusinessObject', 'DataObject', 'Contract', 'Product']);
    /** The boxes (figure 0) with their image in their whole bounds, or in an area of their own. */
    const boxInBounds = new Set([
      ...layers('Process', 'Function', 'Interaction', 'Event', 'Service'),
      ...['ImplementationEvent', 'Capability', 'CourseOfAction', 'ValueStream', 'WorkPackage'],
      ...['Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement'],
      ...['Constraint', 'Meaning', 'Value', 'Grouping'],
    ]);

    it('lies a pixel right and down at a width of 3, in each figure that Archi moves', () => {
      const own = elements.map((each) => [each, clipOf(element(each, 1, image(9)), 3)]);
      expect(own).toEqual(
        elements.map((each) => [
          each,
          still.has(each)
            ? [10, 20, 120, 55]
            : inOutline.has(each)
              ? [11, 21, 117, 52]
              : [11, 21, 120, 55],
        ]),
      );
      const boxes = elements.map((each) => [each, clipOf(element(each, 0, image(9)), 3)]);
      expect(boxes).toEqual(
        elements.map((each) => [
          each,
          boxInBounds.has(each) ? [11, 21, 120, 55] : [11, 21, 117, 52],
        ]),
      );
    });

    it('stays in the bounds at a width of 1 or 2, and without an outline', () => {
      const all = [
        ...elements.filter((each) => !inOutline.has(each)).map((each) => [each, 1] as const),
        ...[...boxInBounds].map((each) => [each, 0] as const),
      ].map(([each, figureType]) => element(each, figureType, image(9)));
      for (const lineWidth of [1, 2]) {
        expect(new Set(all.map((each) => clipOf(each, lineWidth).join(' ')))).toEqual(
          new Set(['10 20 120 55']),
        );
      }
      // Only the boxes can lose their outline; an own figure draws it always.
      expect(clipOf(element('BusinessProcess', 0, image(9)), 3, LINE_STYLE_NONE)).toEqual([
        10, 20, 120, 55,
      ]);
      expect(clipOf(element('BusinessProcess', 1, image(9)), 3, LINE_STYLE_NONE)).toEqual([
        11, 21, 120, 55,
      ]);
    });

    it('moves with the bounds in every position, and in a group and a note', () => {
      const place = (input: FigureInput, position: number, lineWidth: number) => {
        const wide = { ...input.style, ...style(lineWidth, LINE_STYLE_SOLID) };
        const { shapes } = drawFigure(
          { ...input, bounds, style: wide, image: image(position) },
          APPROXIMATE_MEASURE,
        );
        const [placed] = imagesIn(shapes);
        return [placed?.x, placed?.y];
      };
      const other = (objectClass: string, borderType: number): FigureInput => ({
        objectClass,
        figureType: 0,
        bounds,
        borderType,
        style: resolveStyle({ eClass: objectClass }, undefined, true),
        text: 'A name',
      });
      const inputs = [
        element('BusinessProcess', 0, image(0)),
        element('Artifact', 1, image(0)),
        // A group, in its two borders, and a note with its dog-ear.
        ...[other('DiagramModelGroup', 0), other('DiagramModelGroup', 1)],
        other('DiagramModelNote', 0),
      ];
      for (const input of inputs) {
        for (let position = 0; position <= IMAGE_POSITION_FILL; position += 1) {
          const [x, y] = place(input, position, 1);
          expect(place(input, position, 3)).toEqual([Number(x) + 1, Number(y) + 1]);
          expect(place(input, position, 2)).toEqual([x, y]);
        }
      }
    });
  });

  it('shows none on a junction', () => {
    const figure = drawFigure(
      element('Junction', 0, image(4), at(0, 0, 15, 15)),
      APPROXIMATE_MEASURE,
    );
    expect(imagesIn(figure.shapes)).toEqual([]);
  });
});

const IMAGES: ReadonlyMap<string, SceneImage> = new Map([
  ['images/customer.png', { href: '/i/customer', width: 16, height: 16 }],
  ['images/own.png', { href: '/i/own', width: 12, height: 12 }],
  ['images/big.png', { href: '/i/big', width: 200, height: 100 }],
]);

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  [
    'customer',
    { type: 'BusinessActor', name: 'Customer', specializationImage: 'images/customer.png' },
  ],
  ['server', { type: 'Node', name: 'Server' }],
  ['missing', { type: 'Node', name: 'Missing', specializationImage: 'images/missing.png' }],
]);

const VIEWS: ReadonlyMap<string, SceneView> = new Map([
  ['relationships', { type: 'ArchimateDiagramModel', name: 'Relationships' }],
  ['sketch', { type: 'SketchModel', name: 'Sketch' }],
]);

const object = (id: string, concept: string, extra: Partial<ViewNode> = {}): ViewNode => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  bounds: at(0, 0, 120, 55),
  ...extra,
});

function scene(children: ViewNode[]) {
  const view: ViewInput = { id: 'v', eClass: 'ArchimateDiagramModel', children };
  return buildScene(view, CONCEPTS, APPROXIMATE_MEASURE, { images: IMAGES, views: VIEWS });
}

describe('the images of a scene', () => {
  const ownImage = { imagePath: 'images/own.png', features: [{ name: 'imageSource', value: '1' }] };

  it("shows a specialization's image, unless the object's own image source is chosen", () => {
    expect(imagePathOf(object('a', 'customer'), CONCEPTS.get('customer'))).toBe(
      'images/customer.png',
    );
    expect(imagePathOf(object('b', 'customer', ownImage), CONCEPTS.get('customer'))).toBe(
      'images/own.png',
    );
    // The image source of the specialization shows its image only: not the object's own.
    expect(
      imagePathOf(object('c', 'server', { imagePath: 'images/own.png' }), CONCEPTS.get('server')),
    ).toBeUndefined();
    expect(
      viewImagePaths(
        {
          id: 'v',
          children: [
            object('a', 'customer'),
            object('b', 'server', ownImage),
            object('d', 'customer'),
          ],
        },
        CONCEPTS,
      ),
    ).toEqual(['images/customer.png', 'images/own.png']);
  });

  it('draws a loaded image at its position, and the icon only without one', () => {
    const result = scene([
      object('a', 'customer', { imagePosition: 4 }),
      object('b', 'missing'),
      object('c', 'server', ownImage),
    ]);
    const [a, b, c] = result.objects;
    // In the middle of the rectangle of its outline, 119 by 54.
    expect(imagesIn(a?.figure.shapes ?? [])).toEqual([
      { href: '/i/customer', x: 51, y: 19, width: 16, height: 16 },
    ]);
    expect(a?.style.iconVisible).toBe(false);
    // An image that did not load is not drawn, and the icon shows.
    expect(imagesIn(b?.figure.shapes ?? [])).toEqual([]);
    expect(b?.style.iconVisible).toBe(true);
    // At the top right by default.
    expect(imagesIn(c?.figure.shapes ?? [])[0]).toMatchObject({ href: '/i/own', x: 107, y: 0 });
  });

  it('draws an image object at the size of its image, with its border', () => {
    const result = scene([
      {
        eClass: 'DiagramModelImage',
        id: 'i',
        imagePath: 'images/big.png',
        borderColor: '#000000',
        bounds: at(704, 324, -1, -1),
      },
      { eClass: 'DiagramModelImage', id: 'j', bounds: at(0, 0, -1, -1) },
    ]);
    const [withPicture, without] = result.objects;
    expect(withPicture?.bounds).toEqual(at(704, 324, 200, 100));
    expect(imagesIn(withPicture?.figure.shapes ?? [])).toEqual([
      { href: '/i/big', x: 0, y: 0, width: 199, height: 99 },
    ]);
    expect(withPicture?.figure.shapes[1]?.attributes).toMatchObject({
      x: 0.5,
      y: 0.5,
      width: 199,
      height: 99,
      fill: 'none',
      stroke: '#000000',
    });
    // Without an image: white, at Archi's default size, and without a border.
    expect(without?.bounds).toEqual(at(0, 0, 200, 150));
    expect(without?.figure.shapes).toHaveLength(1);
    expect(without?.figure.shapes[0]?.attributes).toMatchObject({ fill: '#ffffff' });
  });

  it("draws a view reference with its view's name and the icon of its view's class", () => {
    const reference = (id: string, referencedModel: string): ViewNode => ({
      eClass: 'DiagramModelReference',
      id,
      referencedModel,
      bounds: at(0, 0, 140, 60),
    });
    const [archimate, sketch, gone] = scene([
      reference('r', 'relationships'),
      reference('s', 'sketch'),
      reference('t', 'deleted'),
    ]).objects;
    expect(archimate?.text).toBe('Relationships');
    expect(archimate?.style.fillColour).toBe('#dcebeb');
    expect(archimate?.figure.fidelity).toBe('archi');
    // The icon at 18 plus the line width from the right, 6 down.
    expect(archimate?.figure.shapes[1]?.attributes).toMatchObject({
      x: 121,
      y: 6,
      fill: '#dcf0fa',
    });
    expect(sketch?.figure.shapes[1]?.attributes).toMatchObject({ fill: '#fff7ad' });
    expect(gone?.text).toBe('');
  });

  it('exports the images within the document', () => {
    const result = scene([object('a', 'customer')]);
    expect(sceneImageHrefs(result)).toEqual(['/i/customer']);
    const { markup } = sceneSvgDocument(result, {
      hrefs: new Map([['/i/customer', 'data:image/png;base64,AAAA']]),
    });
    expect(markup).toContain('href="data:image/png;base64,AAAA"');
    expect(markup).not.toContain('/i/customer');
  });

  it('counts how often the figures draw an image, as often as the document holds it', () => {
    const result = scene([
      object('a', 'customer'),
      object('b', 'customer'),
      object('c', 'server', ownImage),
      object('d', 'customer'),
    ]);
    expect([...sceneImageUses(result)]).toEqual([
      ['/i/customer', 3],
      ['/i/own', 1],
    ]);
    const { markup } = sceneSvgDocument(result);
    expect(markup.match(/href="\/i\/customer"/g)).toHaveLength(3);
    expect(markup.match(/href="\/i\/own"/g)).toHaveLength(1);
  });
});
