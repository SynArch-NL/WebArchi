import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  IMAGE_MARGIN,
  buildScene,
  drawScene,
  imageBounds,
  sceneSvgDocument,
  type Bounds,
  type SceneConcept,
  type ViewInput,
  type ViewNode,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number): Bounds => ({
  x,
  y,
  width,
  height,
});

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
  ['serves', { type: 'ServingRelationship', name: '' }],
]);

function element(
  id: string,
  archimateElement: string,
  bounds: Bounds,
  extra: Partial<ViewNode> = {},
): ViewNode {
  return { eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra };
}

const scene = (view: ViewInput) => buildScene(view, CONCEPTS, APPROXIMATE_MEASURE);

describe('the image of a view', () => {
  it('covers what the view draws with a margin of 10, as Archi exports it', () => {
    const view = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(40, 30, 120, 55)),
        element('r', 'role', at(300, 200, 120, 55)),
      ],
    });
    expect(imageBounds(view)).toEqual({
      x: 40 - IMAGE_MARGIN,
      y: 30 - IMAGE_MARGIN,
      width: 420 - 40 + 2 * IMAGE_MARGIN,
      height: 255 - 30 + 2 * IMAGE_MARGIN,
    });
  });

  it('is 100 by 100 at the origin for a view that draws nothing', () => {
    expect(imageBounds(scene({ id: 'v', children: [] }))).toEqual(at(0, 0, 100, 100));
  });

  it('includes the decorations of connections that reach beyond the objects', () => {
    // A serving relationship from below up to the actor, whose arrow is 3 wide either way, and a
    // connection with a bendpoint far to the left.
    const view = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(100, 100, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c',
              source: 'a',
              target: 'r',
              archimateRelationship: 'serves',
              bendpoints: [{ startX: -150, startY: 0, endX: -150, endY: -200 }],
            },
          ],
        }),
        element('r', 'role', at(100, 300, 120, 55)),
      ],
    });
    const bounds = imageBounds(view);
    const connection = view.connections[0];
    const leftmost = Math.min(...(connection?.points.map((point) => point.x) ?? []));
    // Archi draws a connection 10 wider on every side, for its jumps.
    expect(bounds.x).toBe(Math.floor(leftmost) - 10 - IMAGE_MARGIN);
    expect(bounds.x).toBeLessThan(100 - IMAGE_MARGIN);
  });

  it('is a standalone SVG document with the image area as its view box', () => {
    const view = scene({
      id: 'v',
      children: [element('a', 'actor', at(40, 30, 120, 55), { name: 'Customer' })],
    });
    const { markup, bounds } = sceneSvgDocument(view);
    expect(markup.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(markup).toContain(
      `width="${String(bounds.width)}" height="${String(bounds.height)}" viewBox="30 20 ${String(bounds.width)} ${String(bounds.height)}"`,
    );
    expect(markup).toContain('translate(40 30)');
    expect(markup).not.toContain('fill="#ffffff" x=');
    expect(drawScene(view)).toHaveLength(1);
  });

  it('scales its size, not its view box, and can lie on a background', () => {
    const view = scene({ id: 'v', children: [element('a', 'actor', at(0, 0, 120, 55))] });
    const { markup, bounds } = sceneSvgDocument(view, { scale: 2, background: '#ffffff' });
    expect(markup).toContain(
      `width="${String(bounds.width * 2)}" height="${String(bounds.height * 2)}" viewBox="-10 -10 ${String(bounds.width)} ${String(bounds.height)}"`,
    );
    expect(markup).toMatch(/<rect x="-10" y="-10" width="140" height="75" fill="#ffffff"\/>/);
  });
});
