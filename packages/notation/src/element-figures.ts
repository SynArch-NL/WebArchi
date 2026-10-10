// Figure type 1 of elements: each element's own ArchiMate shape, ported from Archi (MIT,
// THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/elements/: the
// `drawFigure`, figure delegates, text boxes (`calculateTextControlBounds`), and text margins of
//   ProcessFigureDelegate, ServiceFigureDelegate, BoxFigureDelegate (node), DeviceFigure,
//   ApplicationComponentFigure, BusinessActorFigure, CylinderFigureDelegate (role),
//   CollaborationFigure, InterfaceFigure, EventFigure, FunctionFigure, InteractionFigure,
//   ObjectFigure, ContractFigure, RepresentationFigure, DeliverableFigure, ProductFigure,
//   ArtifactFigure, SystemSoftwareFigure, CommunicationNetworkFigure, DistributionNetworkFigure,
//   PathFigure, EquipmentFigure, FacilityFigure, and MaterialFigure.
//
// These figures draw their outline solid and always, whatever the line style: only the boxes of
// figure type 0, the motivation octagon, groups, groupings, and notes follow it. Java's integer
// arithmetic is kept (`toInt`), and its single-precision floats where they change a pixel.

import { darkerColour } from './colours.ts';
import {
  LINE_STYLE_SOLID,
  NO_CORNER,
  TEXT_MARGIN,
  arcParts,
  ellipseShape,
  figurePosition,
  fillOnly,
  labelBox,
  onPixels,
  outlineRect,
  paint,
  pathShape,
  rectShape,
  shrink,
  strokeOnly,
  textBoxWithIcon,
  waveParts,
  type Figure,
  type FigureInput,
  type FigureStyle,
} from './figure-parts.ts';
import { toInt, type Bounds } from './geometry.ts';
import type { SvgElement } from './svg.ts';
import {
  TEXT_ALIGNMENT_CENTER,
  TEXT_ALIGNMENT_RIGHT,
  TEXT_POSITION_BOTTOM,
  TEXT_POSITION_CENTRE,
  TEXT_POSITION_TOP,
  type LabelBox,
} from './text.ts';

/** The style of an own figure: its outline is solid and always drawn. */
const solid = (style: FigureStyle): FigureStyle => ({ ...style, lineStyle: LINE_STYLE_SOLID });

const ORTHOGONAL = { kind: 'orthogonal', corner: NO_CORNER } as const;

/** A figure with the anchor that most own figures have, and the label in its whole bounds. */
function figure(input: FigureInput, shapes: SvgElement[], label?: LabelBox): Figure {
  return {
    shapes,
    anchor: ORTHOGONAL,
    label: label ?? labelBox(input.bounds, input.style),
    fidelity: 'archi',
  };
}

/** The bounds less half the line width on every side, rounded up (`shrink(ceil(lineWidth / 2))`). */
const inside = (input: FigureInput) => shrink(input.bounds, Math.ceil(input.style.lineWidth / 2));

/** The text box of figures with a band at the top: its text below the band. */
function belowBand(input: FigureInput, band: number): LabelBox {
  const { bounds, style } = input;
  return style.textPosition === TEXT_POSITION_TOP
    ? labelBox({ ...bounds, y: bounds.y + band }, style)
    : labelBox(bounds, style);
}

/** Process: an arrow (`ProcessFigureDelegate`). */
function processFigure(input: FigureInput): Figure {
  const { bounds } = input;
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth);
  const x1 = x + Math.fround(width * Math.fround(0.7));
  const y1 = y + toInt(height / 5);
  const y2 = y + height - toInt(height / 5);
  const lineOffset = style.lineWidth / 2;
  const text =
    style.textPosition === TEXT_POSITION_TOP
      ? { ...bounds, y: bounds.y + toInt(bounds.height / 5) }
      : bounds;
  return figure(
    input,
    [
      pathShape(
        [
          'M',
          x,
          y1,
          'L',
          x1,
          y1,
          'L',
          x1,
          y + lineOffset,
          'L',
          x + width,
          y + toInt(height / 2),
          'L',
          x1,
          y + height - lineOffset,
          'L',
          x1,
          y2,
          'L',
          x,
          y2,
          'Z',
        ],
        paint(style, style.fillColour),
      ),
    ],
    labelBox(text, style),
  );
}

/** Service: a rounded rectangle with round ends (`ServiceFigureDelegate`). */
function serviceFigure(input: FigureInput): Figure {
  const { bounds } = input;
  const style = solid(input.style);
  const arc = {
    width: Math.min(bounds.height, toInt((bounds.width * 8) / 10)),
    height: bounds.height,
  };
  return {
    shapes: [rectShape(outlineRect(bounds, style.lineWidth), paint(style, style.fillColour), arc)],
    anchor: { kind: 'orthogonal', corner: arc },
    label: labelBox(bounds, style),
    fidelity: 'archi',
  };
}

const BOX_EDGE = 14;

/** Node: a box in perspective (`BoxFigureDelegate`). */
function nodeFigure(input: FigureInput): Figure {
  const { bounds } = input;
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth);
  const e = BOX_EDGE;
  const outline = [
    'M',
    x,
    y + e,
    'L',
    x + e,
    y,
    'L',
    x + width,
    y,
    'L',
    x + width,
    y + height - e,
    'L',
    x + width - e,
    y + height,
    'L',
    x,
    y + height,
    'Z',
  ];
  // The text box (BoxFigureDelegate.calculateTextControlBounds); figure type 1 has no icon.
  const edgeOffset = e + 1;
  let text = { ...bounds };
  if (style.textPosition === TEXT_POSITION_TOP) {
    text = { ...text, y: text.y + e };
  } else if (style.textPosition === TEXT_POSITION_CENTRE) {
    text = { ...text, y: text.y + toInt(e / 2) };
  }
  if (style.textAlignment === TEXT_ALIGNMENT_CENTER) {
    text = { ...text, width: text.width - edgeOffset };
  } else if (style.textAlignment === TEXT_ALIGNMENT_RIGHT) {
    text =
      style.textPosition === TEXT_POSITION_TOP
        ? { ...text, width: text.width - toInt(edgeOffset / 2) }
        : { ...text, width: text.width - edgeOffset };
  }
  return figure(
    input,
    [
      pathShape(outline, { ...paint(style, darkerColour(style.fillColour)), stroke: 'none' }),
      rectShape({ x, y: y + e, width: width - e, height: height - e }, fillOnly(style)),
      pathShape(outline, paint(style, 'none')),
      pathShape(
        [
          'M',
          x,
          y + e,
          'L',
          x + width - e,
          y + e,
          'L',
          x + width,
          y,
          'M',
          x + width - e,
          y + e,
          'L',
          x + width - e,
          y + height,
        ],
        paint(style, 'none'),
      ),
    ],
    labelBox(text, style),
  );
}

/** Device: a screen on a stand (`DeviceFigure`). */
function deviceFigure(input: FigureInput): Figure {
  const { bounds } = input;
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth);
  const indent = toInt(height / 5);
  const lw = style.lineWidth;
  const top = { x, y, width, height: height - indent + 1 };
  const stand = [
    'M',
    x + lw,
    y + height,
    'L',
    x + 15 + 1,
    y + height - indent + 1,
    'L',
    x + width - 15,
    y + height - indent + 1,
    'L',
    x + width - lw,
    y + height,
    'Z',
  ];
  return figure(input, [
    rectShape(top, paint(style, style.fillColour), { width: 30, height: 30 }),
    pathShape(stand, paint(style, darkerColour(style.fillColour))),
  ]);
}

/** Application component: a box with two tabs (`ApplicationComponentFigure`). */
function componentFigure(input: FigureInput): Figure {
  const { bounds } = input;
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth);
  const indent = 10;
  const darker = darkerColour(style.fillColour);
  return figure(
    input,
    [
      rectShape({ x: x + indent, y, width: width - indent, height }, fillOnly(style)),
      pathShape(
        [
          'M',
          x + indent,
          y + 10,
          'L',
          x + indent,
          y,
          'L',
          x + width,
          y,
          'L',
          x + width,
          y + height,
          'L',
          x + indent,
          y + height,
          'L',
          x + indent,
          y + 43,
          'M',
          x + indent,
          y + 23,
          'L',
          x + indent,
          y + 30,
        ],
        paint(style, 'none'),
      ),
      rectShape({ x, y: y + 10, width: indent * 2, height: 13 }, paint(style, darker)),
      rectShape({ x, y: y + 30, width: indent * 2, height: 13 }, paint(style, darker)),
    ],
    labelBox({ ...bounds, x: bounds.x + 18, width: bounds.width - 18 }, style),
  );
}

/** Business actor: a stick figure (`BusinessActorFigure`), its text without a top margin. */
function actorFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const lw = style.lineWidth;
  const rect = figurePosition(input.bounds, 2 / 3, style);
  const d = Math.min(toInt(rect.width / 2), toInt(rect.height / 3));
  const cx = rect.x + toInt(rect.width / 2);
  const cy = rect.y + toInt((rect.height + lw) / 2);
  const neck = cy - toInt(d / 2);
  const hips = neck + d;
  const feet = neck + d * 2 - lw;
  const arms = cy - toInt(d / 4);
  return figure(
    input,
    onPixels(
      [
        ellipseShape(
          { x: cx - toInt(d / 2), y: cy - d - toInt(d / 2), width: d, height: d },
          paint(style, style.fillColour),
        ),
        pathShape(
          [
            'M',
            cx,
            neck,
            'L',
            cx,
            hips,
            'M',
            cx,
            hips,
            'L',
            cx - d,
            feet,
            'M',
            cx,
            hips,
            'L',
            cx + d,
            feet,
            'M',
            cx - d,
            arms,
            'L',
            cx + d,
            arms,
          ],
          { ...strokeOnly(style), 'stroke-linecap': 'round' },
        ),
      ],
      lw,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Business role: a cylinder on its side (`CylinderFigureDelegate`). */
function roleFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const end = toInt(width / 4);
  const right = x + width - end;
  return figure(input, [
    pathShape(
      [
        ...arcParts(x, y, end, height, 90, 180),
        ...arcParts(right, y, end, height, 270, 180, 'L'),
        'Z',
      ],
      paint(style, style.fillColour),
    ),
    pathShape(arcParts(right, y, end, height, 90, 180), strokeOnly(style)),
  ]);
}

/** Collaboration: two overlapping circles (`CollaborationFigure`). */
function collaborationFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 1.5, style);
  let diameter: number;
  let x1 = rect.x;
  if (rect.width <= rect.height) {
    diameter = (rect.width / 3) * 2;
  } else {
    diameter = Math.min(rect.height, (rect.width / 3) * 2);
    x1 += rect.width / 2 - diameter * 0.75;
  }
  const x2 = x1 + diameter / 2;
  const y = rect.y + (rect.height - diameter) / 2;
  const circles = [x1, x2].map((x) => ({ x, y, width: diameter, height: diameter }));
  return figure(
    input,
    onPixels(
      [
        ...circles.map((circle) => ellipseShape(circle, fillOnly(style))),
        ...circles.map((circle) => ellipseShape(circle, strokeOnly(style))),
      ],
      style.lineWidth,
    ),
    // Its icon offset counts in figure type 1 too.
    textBoxWithIcon(input, 20),
  );
}

/** Interface: a circle (`InterfaceFigure`), its text without a top margin. */
function interfaceFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 1, style);
  return figure(
    input,
    onPixels([ellipseShape(rect, paint(style, style.fillColour))], style.lineWidth),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Event: a notch on the left and a round right side (`EventFigure`). */
function eventFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const indent = Math.min(toInt(height / 3), toInt(width / 3));
  const centreY = y + toInt(height / 2) - 1;
  const arcStart = x + width - indent;
  const lineOffset = style.lineWidth / 2;
  return figure(input, [
    pathShape(
      [
        'M',
        x + lineOffset,
        y,
        'L',
        x + indent,
        centreY,
        'L',
        x + lineOffset,
        y + height,
        'L',
        arcStart,
        y + height,
        ...arcParts(arcStart - indent, y, indent * 2, height, -90, 180, 'L'),
        'Z',
      ],
      paint(style, style.fillColour),
    ),
  ]);
}

/** Function: a bookmark pointing up (`FunctionFigure`). */
function functionFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const y1 = y + toInt(height / 5);
  const y2 = y + height - toInt(height / 5);
  const middle = x + toInt(width / 2);
  return figure(input, [
    pathShape(
      [
        'M',
        x,
        y + height,
        'L',
        x,
        y1,
        'L',
        middle,
        y,
        'L',
        x + width,
        y1,
        'L',
        x + width,
        y + height,
        'L',
        middle,
        y2,
        'Z',
      ],
      paint(style, style.fillColour),
    ),
  ]);
}

/** Interaction: two halves of a circle apart (`InteractionFigure`), no top margin. */
function interactionFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 1 / 0.86, style);
  const fraction = Math.fround(0.86);
  const gap = Math.fround(1 - fraction);
  let diameter: number;
  let x1 = rect.x;
  let x2: number;
  if (rect.width <= rect.height) {
    diameter = Math.fround(rect.width * fraction);
    x2 = rect.x + rect.width;
  } else {
    diameter = Math.min(rect.height, Math.fround(rect.width * Math.fround(0.85)));
    // Java adds the float to the int and truncates it.
    x1 = toInt(x1 + ((rect.width - diameter) / 2 - (diameter * gap) / 2));
    x2 = toInt(x1 + diameter + diameter * gap);
  }
  const y = rect.y + (rect.height - diameter) / 2;
  return figure(
    input,
    onPixels(
      [
        pathShape(
          [
            ...arcParts(x1, y, diameter, diameter, 90, 180),
            'Z',
            ...arcParts(x2 - diameter, y, diameter, diameter, 270, 180),
            'Z',
          ],
          paint(style, style.fillColour),
        ),
      ],
      style.lineWidth,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

const OBJECT_BAND = 12;

/** Business object and data object: a box with a band at the top (`ObjectFigureDelegate`). */
function objectFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = outlineRect(input.bounds, style.lineWidth);
  return figure(
    input,
    [
      rectShape(rect, paint(style, style.fillColour)),
      pathShape(
        ['M', rect.x, rect.y + OBJECT_BAND, 'L', rect.x + rect.width, rect.y + OBJECT_BAND],
        strokeOnly(style),
      ),
    ],
    belowBand(input, OBJECT_BAND - TEXT_MARGIN),
  );
}

/** Contract: an object with a second band at the bottom (`ContractFigureDelegate`). */
function contractFigure(input: FigureInput): Figure {
  const object = objectFigure(input);
  const { bounds, style } = input;
  const bottom = bounds.y + bounds.height - OBJECT_BAND;
  const line = onPixels(
    [pathShape(['M', bounds.x, bottom, 'L', bounds.x + bounds.width, bottom], strokeOnly(style))],
    style.lineWidth,
  );
  const label =
    style.textPosition === TEXT_POSITION_BOTTOM
      ? labelBox({ ...bounds, y: bounds.y - (OBJECT_BAND - TEXT_MARGIN) }, style)
      : object.label;
  return {
    ...object,
    shapes: [...object.shapes, ...line],
    ...(label === undefined ? {} : { label }),
  };
}

/** Deliverable: a sheet with a wave at the bottom (`DeliverableFigure`). */
function deliverableFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = outlineRect(input.bounds, style.lineWidth);
  return figure(input, [pathShape(waveParts(rect, 8, 0), paint(style, style.fillColour))]);
}

/** Representation: a smaller wave and a band at the top (`RepresentationFigure`). */
function representationFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = outlineRect(input.bounds, style.lineWidth);
  return figure(
    input,
    [
      pathShape(waveParts(rect, 6, 0), paint(style, style.fillColour)),
      pathShape(
        ['M', rect.x, rect.y + OBJECT_BAND, 'L', rect.x + rect.width, rect.y + OBJECT_BAND],
        strokeOnly(style),
      ),
    ],
    belowBand(input, OBJECT_BAND - TEXT_MARGIN - 1),
  );
}

/** Product: a box with a tab at the top left (`ProductFigure`). */
function productFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = outlineRect(input.bounds, style.lineWidth);
  const middle = rect.x + toInt(rect.width / 2);
  return figure(
    input,
    [
      rectShape(rect, paint(style, style.fillColour)),
      pathShape(
        ['M', rect.x, rect.y + OBJECT_BAND, 'L', middle, rect.y + OBJECT_BAND, 'L', middle, rect.y],
        strokeOnly(style),
      ),
    ],
    belowBand(input, OBJECT_BAND - TEXT_MARGIN - 1),
  );
}

const FOLD = 18;

/** Artifact: a sheet with a folded corner (`ArtifactFigure`). */
function artifactFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const right = x + width;
  return figure(
    input,
    [
      pathShape(
        [
          'M',
          x,
          y,
          'L',
          right - FOLD,
          y,
          'L',
          right,
          y + FOLD,
          'L',
          right,
          y + height,
          'L',
          x,
          y + height,
          'Z',
        ],
        fillOnly(style),
      ),
      pathShape(
        ['M', right - FOLD, y, 'L', right, y + FOLD, 'L', right - FOLD, y + FOLD, 'Z'],
        fillOnly(style, darkerColour(style.fillColour)),
      ),
      pathShape(
        [
          'M',
          x,
          y,
          'L',
          right - FOLD,
          y,
          'L',
          right,
          y + FOLD,
          'L',
          right,
          y + height,
          'L',
          x,
          y + height,
          'Z',
        ],
        strokeOnly(style),
      ),
      pathShape(
        ['M', right, y + FOLD, 'L', right - FOLD, y + FOLD, 'L', right - FOLD, y],
        strokeOnly(style),
      ),
    ],
    // Its icon offset counts in figure type 1 too, for the fold.
    textBoxWithIcon(input, 22),
  );
}

/** System software: a circle with another behind it (`SystemSoftwareFigure`). */
function systemSoftwareFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(input.bounds, 1, style);
  const diameter = toInt(rect.width / 3) * 2;
  const x1 = rect.x + toInt((rect.width - diameter) / 4);
  const x2 = x1 + toInt(diameter / 6);
  const y1 = rect.y + toInt((rect.height - diameter) / 2);
  const y2 = y1 + toInt(diameter / 6);
  return figure(
    input,
    onPixels(
      [
        ellipseShape(
          { x: x2, y: y1, width: diameter, height: diameter },
          paint(style, style.fillColour),
        ),
        ellipseShape(
          { x: x1, y: y2, width: diameter, height: diameter },
          paint(style, style.fillColour),
        ),
      ],
      style.lineWidth,
    ),
  );
}

/** Communication network: four dots joined by lines, in the line colour (`CommunicationNetworkFigure`). */
function communicationNetworkFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(input.bounds, 1, style);
  const maxSize = Math.min(rect.width, rect.height);
  const blob = toInt(Math.max(10, Math.sqrt(rect.width * rect.height) / 7));
  const blobRadius = blob / 2;
  const lineWidth = toInt(blob / 4);
  const heightOffset = toInt(maxSize / 4);
  const widthOffset = toInt(maxSize / 3);
  const centreX = rect.x + toInt(rect.width / 2);
  const centreY = rect.y + toInt(rect.height / 2);
  const x = centreX - widthOffset;
  const y = centreY - heightOffset;
  const w = widthOffset * 2;
  const h = heightOffset * 2;
  const indent = w / 5;
  const dots = [
    { x, y: y + h - blob },
    { x: x + w - indent - blob, y: y + h - blob },
    { x: x + indent, y },
    { x: x + w - blob, y },
  ];
  const x1 = x + blobRadius;
  const y1 = y + h - blobRadius;
  const x2 = x1 + w - indent - blob;
  const lineColour = { ...style, fillColour: style.lineColour, alpha: style.lineAlpha };
  return figure(
    input,
    onPixels(
      [
        ...dots.map((dot) =>
          ellipseShape({ ...dot, width: blob, height: blob }, fillOnly(lineColour)),
        ),
        pathShape(
          [
            'M',
            x1,
            y1,
            'L',
            x2,
            y1,
            'L',
            x + w - blobRadius,
            y + blobRadius,
            'L',
            x + indent + blobRadius,
            y + blobRadius,
            'L',
            x1,
            y1,
          ],
          strokeOnly(style, lineWidth),
        ),
      ],
      lineWidth,
    ),
  );
}

const ARROW_ANGLE = Math.cos((60 * Math.PI) / 180);

/**
 * Distribution network and path: arrows at both ends, with a filled double line or a dashed line
 * between them (`DistributionNetworkFigure`, `PathFigure`).
 */
function networkFigure(input: FigureInput, path: boolean): Figure {
  const style = solid(input.style);
  const { bounds } = input;
  const lineWidth = toInt(Math.max(3, Math.sqrt(bounds.width * bounds.height) / 24));
  const rect = shrink(figurePosition(bounds, 5 / 3, style), lineWidth);
  const size = Math.min(rect.height, toInt(rect.width / (1 + ARROW_ANGLE) / 2));
  const arrow = { width: toInt(size * ARROW_ANGLE), height: size };
  const middle = rect.y + toInt(rect.height / 2);
  const right = rect.x + rect.width;
  const fifth = toInt(arrow.height / 5);
  const line1 = { x1: rect.x + fifth, x2: right - fifth, y: middle - fifth };
  const line2 = { ...line1, y: middle + fifth };
  const half = toInt(arrow.height / 2);
  const shapes: SvgElement[] = [];
  if (!path) {
    shapes.push(
      pathShape(
        [
          'M',
          line1.x1,
          line1.y,
          'L',
          line1.x2,
          line1.y,
          'L',
          right,
          middle,
          'L',
          line1.x2,
          line2.y,
          'L',
          line2.x1,
          line2.y,
          'L',
          rect.x,
          middle,
          'Z',
        ],
        fillOnly(style),
      ),
    );
  }
  const stroke = { ...strokeOnly(style, lineWidth), 'stroke-linecap': 'round' };
  shapes.push(
    pathShape(
      [
        'M',
        rect.x + arrow.width,
        middle - half,
        'L',
        rect.x,
        middle,
        'L',
        rect.x + arrow.width,
        middle + half,
        'M',
        right - arrow.width,
        middle - half,
        'L',
        right,
        middle,
        'L',
        right - arrow.width,
        middle + half,
      ],
      { ...stroke, 'stroke-linejoin': 'round' },
    ),
    path
      ? pathShape(['M', rect.x, middle, 'L', right, middle], {
          ...strokeOnly(style, lineWidth),
          'stroke-dasharray': `${String(lineWidth * 2)} ${String(lineWidth)}`,
        })
      : pathShape(
          [
            'M',
            line1.x1,
            line1.y,
            'L',
            line1.x2,
            line1.y,
            'M',
            line2.x1,
            line2.y,
            'L',
            line2.x2,
            line2.y,
          ],
          stroke,
        ),
  );
  return figure(input, onPixels(shapes, lineWidth));
}

/** A point turned around a centre by degrees, clockwise on the screen (`rotatePoint`). */
function rotate(
  point: { x: number; y: number },
  centre: { x: number; y: number },
  degrees: number,
) {
  const angle = (degrees * Math.PI) / 180;
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  return {
    x: dx * Math.cos(angle) - dy * Math.sin(angle) + centre.x,
    y: dx * Math.sin(angle) + dy * Math.cos(angle) + centre.y,
  };
}

/** The outline of a cog with eight teeth in a square box (`getPathShape` of EquipmentFigure). */
function cogParts(rect: Bounds): (string | number)[] {
  const size = Math.min(rect.width, rect.height);
  const centre = { x: rect.x + toInt(size / 2), y: rect.y + toInt(size / 2) };
  const xMargin = toInt((rect.width - size) / 2);
  const yMargin = toInt((rect.height - size) / 2);
  const first = { x: rect.x + toInt(size / 2), y: rect.y };
  const second = { x: rect.x + toInt(size / 2) - size / 5.9, y: rect.y + size / 6.5 };
  const at = (point: { x: number; y: number }) => [
    Math.fround(point.x) + xMargin,
    Math.fround(point.y) + yMargin,
  ];
  let outer = rotate(first, centre, 14);
  let inner = rotate(rotate(second, centre, 22), centre, 23);
  const parts: (string | number)[] = ['M', ...at(first), 'L', ...at(outer), 'L', ...at(inner)];
  inner = rotate(inner, centre, 22);
  parts.push('L', ...at(inner));
  for (let tooth = 0; tooth < 7; tooth += 1) {
    outer = rotate(outer, centre, 31);
    parts.push('L', ...at(outer));
    outer = rotate(outer, centre, 14);
    parts.push('L', ...at(outer));
    inner = rotate(inner, centre, 23);
    parts.push('L', ...at(inner));
    inner = rotate(inner, centre, 22);
    parts.push('L', ...at(inner));
  }
  parts.push('Z');
  return parts;
}

/** Equipment: two cogs (`EquipmentFigure`), no top margin. */
function equipmentFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(shrink(input.bounds, 2), 1, style);
  const centreX = rect.x + toInt(rect.width / 2);
  const centreY = rect.y + toInt(rect.height / 2);
  const size = Math.min(rect.width, rect.height);
  const width1 = toInt((size * 2) / 3);
  const rect1 = {
    x: centreX - toInt((width1 * 2) / 3),
    y: centreY - toInt(width1 / 2) + toInt(width1 / 4),
    width: width1,
    height: width1,
  };
  const width2 = toInt(size / 2);
  const rect2 = {
    x: centreX,
    y: toInt(centreY - Math.fround(width2 * Math.fround(0.96))),
    width: width2,
    height: width2,
  };
  /** The hole of a cog (`drawCircle`). */
  const hole = (cog: Bounds) => {
    const third = toInt(cog.width / 3);
    return {
      x: cog.x + toInt(cog.width / 2) - toInt(cog.width / 2) + third,
      y: cog.y + toInt(cog.height / 2) - toInt(cog.height / 2) + third,
      width: third,
      height: third,
    };
  };
  return figure(
    input,
    onPixels(
      [
        pathShape(cogParts(rect1), fillOnly(style)),
        pathShape(cogParts(rect2), fillOnly(style)),
        pathShape(cogParts(rect1), strokeOnly(style)),
        pathShape(cogParts(rect2), strokeOnly(style)),
        ellipseShape(hole(rect1), strokeOnly(style)),
        ellipseShape(hole(rect2), strokeOnly(style)),
      ],
      style.lineWidth,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Facility: a factory with a saw-tooth roof (`FacilityFigure`), no top margin. */
function facilityFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(outlineRect(input.bounds, style.lineWidth), 1, style);
  const size = Math.min(rect.width, rect.height);
  const x = rect.x + toInt((rect.width - size) / 2);
  const y = rect.y + toInt((rect.height - size) / 2);
  const xTooth = toInt(size / 4) + toInt(size / 20);
  const yTooth = toInt(size / 5);
  const roof = y + size / 2;
  return figure(
    input,
    [
      pathShape(
        [
          'M',
          x,
          y,
          'L',
          x,
          y + size,
          'L',
          x + size,
          y + size,
          'L',
          x + size,
          roof,
          'L',
          x + size - xTooth,
          roof + yTooth,
          'L',
          x + size - xTooth,
          roof,
          'L',
          x + size - 2 * xTooth,
          roof + yTooth,
          'L',
          x + size - 2 * xTooth,
          roof,
          'L',
          x + size - 3 * xTooth,
          roof + yTooth,
          'L',
          x + size - 3 * xTooth,
          y,
          'Z',
        ],
        paint(style, style.fillColour),
      ),
    ],
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Material: a hexagon with three lines inside (`MaterialFigure`), no top margin. */
function materialFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 10 / 9, style);
  let width = rect.width;
  let height = rect.height;
  if (rect.width <= rect.height) {
    height = rect.width - toInt(rect.width / 10);
  } else {
    width = Math.min(rect.height + toInt(rect.width / 10), rect.width);
  }
  const x = rect.x + toInt((rect.width - width) / 2);
  const y = rect.y + toInt((rect.height - height) / 2);
  return figure(
    input,
    onPixels(
      [
        pathShape(
          [
            'M',
            x + toInt(width / 4),
            y,
            'L',
            x,
            y + toInt(height / 2),
            'L',
            x + toInt(width / 4),
            y + height,
            'L',
            x + toInt((3 * width) / 4),
            y + height,
            'L',
            x + width,
            y + toInt(height / 2),
            'L',
            x + toInt((3 * width) / 4),
            y,
            'Z',
          ],
          paint(style, style.fillColour),
        ),
        pathShape(
          [
            'M',
            x + toInt((3 * width) / 8),
            y + toInt(height / 10),
            'L',
            x + toInt(width / 6),
            y + toInt(height / 2),
            'M',
            x + toInt(width / 3),
            y + height - toInt(height / 7),
            'L',
            x + width - toInt(width / 3),
            y + height - toInt(height / 7),
            'M',
            x + width - toInt((3 * width) / 8),
            y + toInt(height / 10),
            'L',
            x + width - toInt(width / 6),
            y + toInt(height / 2),
          ],
          strokeOnly(style),
        ),
      ],
      style.lineWidth,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

const byLayer = (kind: string, draw: (input: FigureInput) => Figure) =>
  ['Business', 'Application', 'Technology'].map((layer) => [layer + kind, draw] as const);

const OWN_FIGURES: ReadonlyMap<string, (input: FigureInput) => Figure> = new Map([
  ...byLayer('Process', processFigure),
  ...byLayer('Service', serviceFigure),
  ...byLayer('Collaboration', collaborationFigure),
  ...byLayer('Interface', interfaceFigure),
  ...byLayer('Event', eventFigure),
  ...byLayer('Function', functionFigure),
  ...byLayer('Interaction', interactionFigure),
  ['ImplementationEvent', eventFigure],
  ['Node', nodeFigure],
  ['Device', deviceFigure],
  ['ApplicationComponent', componentFigure],
  ['BusinessActor', actorFigure],
  ['BusinessRole', roleFigure],
  ['BusinessObject', objectFigure],
  ['DataObject', objectFigure],
  ['Contract', contractFigure],
  ['Representation', representationFigure],
  ['Deliverable', deliverableFigure],
  ['Product', productFigure],
  ['Artifact', artifactFigure],
  ['SystemSoftware', systemSoftwareFigure],
  ['CommunicationNetwork', communicationNetworkFigure],
  ['DistributionNetwork', (input: FigureInput) => networkFigure(input, false)],
  ['Path', (input: FigureInput) => networkFigure(input, true)],
  ['Equipment', equipmentFigure],
  ['Facility', facilityFigure],
  ['Material', materialFigure],
]);

/** Figure type 1 of an element class, or nothing when the notation lacks it yet. */
export function ownFigure(input: FigureInput, elementClass: string): Figure | undefined {
  return OWN_FIGURES.get(elementClass)?.(input);
}
