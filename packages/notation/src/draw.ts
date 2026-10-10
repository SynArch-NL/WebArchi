// The drawing of the parts of a scene, the same for every diagram engine: an engine only places
// and updates these drawings.

import { drawConnection } from './connections.ts';
import type { SceneConnection, SceneObject } from './scene.ts';
import { svgElement, type SvgElement } from './svg.ts';
import { drawLabel } from './text.ts';

/**
 * The drawing of an object at (0, 0): its figure and its label. The label is clipped to its box,
 * as draw2d clips it; a nested `svg` element does that without an id.
 */
export function drawObject(object: SceneObject): SvgElement[] {
  const shapes = [...object.figure.shapes];
  const box = object.figure.label?.bounds;
  if (object.label.length === 0 || box === undefined) {
    return shapes;
  }
  const label = drawLabel(object.label, object.style.font, object.style.fontColour);
  return [
    ...shapes,
    svgElement(
      'svg',
      {
        x: box.x,
        y: box.y,
        width: Math.max(0, box.width),
        height: Math.max(0, box.height),
        overflow: 'hidden',
      },
      [svgElement('g', { transform: `translate(${-box.x} ${-box.y})` }, [label])],
    ),
  ];
}

/** The drawing of a connection, or nothing for a connection that is hidden or has no route. */
export function drawSceneConnection(connection: SceneConnection): SvgElement | undefined {
  if (connection.hidden || connection.points.length < 2) {
    return undefined;
  }
  return drawConnection(
    connection.points,
    connection.style,
    connection.lineColour,
    connection.lineWidth,
  );
}
