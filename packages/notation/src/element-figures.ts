// Figure type 1 of elements: each element's own ArchiMate shape, ported from Archi (MIT,
// THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/elements/: the
// `drawFigure`, figure delegates, text boxes (`calculateTextControlBounds`), and text margins of
//   ProcessFigureDelegate, ServiceFigureDelegate, BoxFigureDelegate (node), DeviceFigure,
//   ApplicationComponentFigure, BusinessActorFigure, CylinderFigureDelegate (role),
//   CollaborationFigure, InterfaceFigure, EventFigure, FunctionFigure, InteractionFigure,
//   ObjectFigure, ContractFigure, RepresentationFigure, DeliverableFigure, ProductFigure,
//   ArtifactFigure, SystemSoftwareFigure, CommunicationNetworkFigure, DistributionNetworkFigure,
//   PathFigure, EquipmentFigure, FacilityFigure, MaterialFigure, StakeholderFigure (a cylinder),
//   DriverFigure, AssessmentFigure, GoalFigure, OutcomeFigure, PrincipleFigure, RequirementFigure and
//   ConstraintFigure (ParallelogramFigureDelegate), MeaningFigure, ValueFigure, ResourceFigure,
//   CapabilityFigure, ValueStreamFigure, CourseOfActionFigure, WorkPackageFigure, PlateauFigure,
//   GapFigure, and LocationFigure. The grouping's own figure needs the text's width and is in
//   figures.ts. Each figure puts an image where its `drawIconImage` call puts it: most in their
//   whole bounds, which the offset of a wide line moves in some (`movedImage`), some in an area or
//   with offsets of their own. Draw2d's precise points, which round down to whole pixels, are
//   rebuilt (`floorPoint`).
//
// These figures draw their outline solid and always, whatever the line style: only the boxes of
// figure type 0, the motivation octagon, groups, groupings, and notes follow it. Java's integer
// arithmetic is kept (`toInt`), and its single-precision floats where they change a pixel.

import { darkerColour } from './colours.ts';
import {
  IMAGE_POSITION_TOP_RIGHT,
  LINE_STYLE_SOLID,
  NO_CORNER,
  TEXT_MARGIN,
  arcParts,
  ellipseShape,
  figurePosition,
  fillOnly,
  imageRect,
  labelBox,
  movedBounds,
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
  type ImageOffsets,
  type ImagePlacement,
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
function figure(
  input: FigureInput,
  shapes: SvgElement[],
  label?: LabelBox,
  image?: ImagePlacement,
): Figure {
  return {
    shapes,
    anchor: ORTHOGONAL,
    label: label ?? labelBox(input.bounds, input.style),
    fidelity: 'archi',
    ...(image === undefined ? {} : { image }),
  };
}

/** The rectangle of `applyLineWidthOffset` that an own figure positions its image in. */
const lineRect = (input: FigureInput) => imageRect(input.bounds, input.style.lineWidth);

/** The whole bounds, which `applyLineWidthOffset` moves with everything that is drawn after it. */
const movedArea = (input: FigureInput) => movedBounds(input.bounds, input.style.lineWidth);

/**
 * An image in the whole bounds, by offsets at its sides, for the figures that call
 * `applyLineWidthOffset` before they draw it: those with their outline on `outlineRect`. A figure
 * that Archi draws on its bounds as they are (`onPixels`) moves no image and names no placement.
 */
const movedImage = (input: FigureInput, offsets: Partial<ImageOffsets> = {}): ImagePlacement => ({
  area: movedArea(input),
  clip: movedArea(input),
  offsets: { top: 0, right: 0, bottom: 0, left: 0, ...offsets },
});

const imagePosition = (input: FigureInput) => input.image?.position ?? IMAGE_POSITION_TOP_RIGHT;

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
  const rect = lineRect(input);
  const band = toInt(rect.height / 5) + 1;
  const image = movedImage(input, {
    top: band,
    right: -toInt(Math.fround(rect.width * Math.fround(0.2))),
    bottom: -band,
  });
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
    image,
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
  const rect = lineRect(input);
  return {
    shapes: [rectShape(outlineRect(bounds, style.lineWidth), paint(style, style.fillColour), arc)],
    anchor: { kind: 'orthogonal', corner: arc },
    label: labelBox(bounds, style),
    fidelity: 'archi',
    image: {
      area: {
        x: rect.x + toInt(arc.width / 6),
        y: rect.y + toInt(arc.height / 6),
        width: rect.width - toInt(arc.width / 3),
        height: rect.height - toInt(arc.height / 3),
      },
      clip: movedArea(input),
    },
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
    nodeImage(input),
  );
}

/** The image of a node: on the front of the box, after both fills (`BoxFigureDelegate`). */
function nodeImage(input: FigureInput): ImagePlacement {
  const rect = lineRect(input);
  return {
    area: {
      x: rect.x,
      y: rect.y + BOX_EDGE,
      width: rect.width - BOX_EDGE,
      height: rect.height - BOX_EDGE,
    },
    clip: movedArea(input),
    after: 2,
  };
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
  const rect = lineRect(input);
  return figure(
    input,
    [
      rectShape(top, paint(style, style.fillColour), { width: 30, height: 30 }),
      pathShape(stand, paint(style, darkerColour(style.fillColour))),
    ],
    undefined,
    {
      area: {
        x: rect.x + 3,
        y: rect.y + 3,
        width: rect.width - 6,
        height: rect.height - toInt(rect.height / 5) - 6,
      },
      clip: movedArea(input),
    },
  );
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
    movedImage(input, { left: indent * 2 }),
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

/** Business role and stakeholder: a cylinder on its side (`CylinderFigureDelegate`). */
function roleFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const end = toInt(width / 4);
  const right = x + width - end;
  const shapes = [
    pathShape(
      [
        ...arcParts(x, y, end, height, 90, 180),
        ...arcParts(right, y, end, height, 270, 180, 'L'),
        'Z',
      ],
      paint(style, style.fillColour),
    ),
    pathShape(arcParts(right, y, end, height, 90, 180), strokeOnly(style)),
  ];
  return figure(input, shapes, undefined, movedImage(input));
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
  const shapes = [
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
  ];
  return figure(input, shapes, undefined, movedImage(input));
}

/** Function: a bookmark pointing up (`FunctionFigure`). */
function functionFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const y1 = y + toInt(height / 5);
  const y2 = y + height - toInt(height / 5);
  const middle = x + toInt(width / 2);
  const rect = lineRect(input);
  const band = toInt(rect.height / 5);
  const position = imagePosition(input);
  const image = movedImage(
    input,
    position === 0 || position === 2
      ? { top: band }
      : position === 7
        ? { bottom: -band }
        : position === 6 || position === 8
          ? { bottom: -toInt(band / 3) }
          : {},
  );
  return figure(
    input,
    [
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
    ],
    undefined,
    image,
  );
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
    { area: lineRect(input), clip: lineRect(input) },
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
  return figure(
    input,
    [pathShape(waveParts(rect, 8, 0), paint(style, style.fillColour))],
    undefined,
    movedImage(input),
  );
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
    movedImage(input),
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
    { area: lineRect(input), clip: lineRect(input) },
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
    movedImage(input),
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
    movedImage(input),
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

/**
 * Where the line from (x1, y1) through (x2, y2) leaves the circle around a centre
 * (`getCircleIntersection` of AssessmentFigure and CourseOfActionFigure), or nothing.
 */
function circleIntersection(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  xCenter: number,
  yCenter: number,
  radius: number,
): { x: number; y: number } | undefined {
  const baX = x2 - x1;
  const baY = y2 - y1;
  const caX = xCenter - x1;
  const caY = yCenter - y1;
  const a = baX * baX + baY * baY;
  const bBy2 = baX * caX + baY * caY;
  const c = caX * caX + caY * caY - radius * radius;
  const pBy2 = bBy2 / a;
  const q = c / a;
  const disc = pBy2 * pBy2 - q;
  if (disc < 0) {
    return undefined;
  }
  const scaling = -pBy2 + Math.sqrt(disc);
  return { x: x1 - baX * scaling, y: y1 - baY * scaling };
}

/** A point on whole pixels, as draw2d's precise points round down. */
const floorPoint = (point: { x: number; y: number }) => ({
  x: Math.floor(point.x + 1e-9),
  y: Math.floor(point.y + 1e-9),
});

/** The paint of a part filled with the line colour, at the line's opacity. */
const lineFill = (style: FigureStyle) =>
  fillOnly({ ...style, fillColour: style.lineColour, alpha: style.lineAlpha });

/** Resource: a battery (`ResourceFigure`). */
function resourceFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const nub = { width: toInt(width / 12), height: toInt(height / 3) };
  const a1 = 5;
  const a2 = 3;
  const right = x + width;
  const body = right - nub.width;
  const nubTop = y + toInt((height - nub.height) / 2);
  const nubBottom = nubTop + nub.height;
  const lineTop = y + toInt(height / 5);
  const lineBottom = y + toInt((height * 4) / 5);
  const gap = toInt(width / 6);
  const shapes = [
    pathShape(
      [
        'M',
        x + a1,
        y,
        'L',
        body - a1,
        y,
        'C',
        body - a1,
        y,
        body,
        y,
        body,
        y + a1,
        'L',
        body,
        nubTop,
        'L',
        right - a1,
        nubTop,
        'C',
        right - a2,
        nubTop,
        right,
        nubTop,
        right,
        nubTop + a2,
        'L',
        right,
        nubBottom - a1,
        'C',
        right,
        nubBottom - a2,
        right,
        nubBottom,
        right - a2,
        nubBottom,
        'L',
        body,
        nubBottom,
        'L',
        body,
        y + height - a1,
        'C',
        body,
        y + height - a1,
        body,
        y + height,
        body - a1,
        y + height,
        'L',
        x + a1,
        y + height,
        'C',
        x + a1,
        y + height,
        x,
        y + height,
        x,
        y + height - a1,
        'L',
        x,
        y + a1,
        'C',
        x,
        y + a1,
        x,
        y,
        x + a1,
        y,
      ],
      paint(style, style.fillColour),
    ),
    pathShape(
      [
        'M',
        body,
        nubTop,
        'L',
        body,
        nubBottom,
        ...[1, 2, 3].flatMap((n) => ['M', x + gap * n, lineTop, 'L', x + gap * n, lineBottom]),
      ],
      strokeOnly(style),
    ),
  ];
  return figure(input, shapes, undefined, movedImage(input));
}

/** Capability: three steps of blocks (`CapabilityFigure`), no top margin. */
function capabilityFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = outlineRect(figurePosition(input.bounds, 1, style), style.lineWidth);
  const block = Math.min(rect.height / 3, rect.width / 3);
  const length = block * 3;
  const x = rect.x + (rect.width - length) / 2;
  const y = rect.y + (rect.height - length) / 2;
  return figure(
    input,
    [
      pathShape(
        [
          'M',
          x,
          y + 3 * block,
          'L',
          x,
          y + 2 * block,
          'L',
          x + block,
          y + 2 * block,
          'L',
          x + block,
          y + block,
          'L',
          x + 2 * block,
          y + block,
          'L',
          x + 2 * block,
          y,
          'L',
          x + 3 * block,
          y,
          'L',
          x + 3 * block,
          y + 3 * block,
          'Z',
        ],
        paint(style, style.fillColour),
      ),
      pathShape(
        [
          'M',
          x + block,
          y + 3 * block,
          'L',
          x + block,
          y + 2 * block,
          'M',
          x + 2 * block,
          y + 3 * block,
          'L',
          x + 2 * block,
          y + block,
          'M',
          x + block,
          y + 2 * block,
          'L',
          x + 3 * block,
          y + 2 * block,
          'M',
          x + 2 * block,
          y + block,
          'L',
          x + 3 * block,
          y + block,
        ],
        strokeOnly(style),
      ),
    ],
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
    movedImage(input),
  );
}

/** Value stream: a chevron (`ValueStreamFigure`). */
function valueStreamFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const indent = Math.min(toInt(height / 2), toInt(width / 2));
  const centreY = y + toInt(height / 2);
  const point = x + width - indent;
  const lineOffset = style.lineWidth / 2;
  const rect = lineRect(input);
  const inset = Math.min(toInt(rect.height / 2), toInt(rect.width / 2));
  const position = imagePosition(input);
  const image = movedImage(
    input,
    position === 0 || position === 6
      ? { left: 10 }
      : position === 2 || position === 8
        ? { right: -inset }
        : position === 3
          ? { left: inset }
          : position === 5
            ? { right: -10 }
            : {},
  );
  return figure(
    input,
    [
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
          point,
          y + height,
          'L',
          x + width,
          centreY,
          'L',
          point,
          y,
          'Z',
        ],
        paint(style, style.fillColour),
      ),
    ],
    undefined,
    image,
  );
}

/** Course of action: a target hit by an arrow from the lower left (`CourseOfActionFigure`). */
function courseOfActionFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const lw = style.lineWidth;
  const rect = figurePosition(inside(input), 1.24, style);
  const radiusOf = (box: Bounds) =>
    Math.min(Math.round(box.height / 2.5), Math.round(box.width / 3.1));
  const radius = radiusOf(rect);
  const figureWidth = toInt(radius * 3.1);
  const figureHeight = toInt(radius * 2.5);
  const cx = rect.x + rect.width - radius - toInt((rect.width - figureWidth) / 2);
  const cy = rect.y + radius + toInt((rect.height - figureHeight) / 2);
  const radius2 = Math.round((radius * 2) / 3 - toInt(lw / 2));
  const radius3 = Math.round(radius / 3 - toInt(lw / 2));
  const x = Math.round(cx - radius * 2);
  const y = Math.round(cy + radius * 2);
  const shapes: SvgElement[] = [
    ...onPixels(
      [
        ellipseShape(
          { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 },
          paint(style, style.fillColour),
        ),
        ellipseShape(
          { x: cx - radius2, y: cy - radius2, width: radius2 * 2, height: radius2 * 2 },
          strokeOnly(style),
        ),
      ],
      lw,
    ),
    ellipseShape(
      { x: cx - radius3, y: cy - radius3, width: radius3 * 2, height: radius3 * 2 },
      lineFill(style),
    ),
  ];
  const hit = circleIntersection(
    x,
    y,
    cx - radius3,
    cy - radius3,
    cx - radius3,
    cy - radius3,
    radius,
  );
  if (hit !== undefined) {
    const point = floorPoint(hit);
    const arrowLength = toInt(radius3 * 1.5);
    const arrowWidth = Math.max(3, toInt(arrowLength / 5));
    shapes.push(
      pathShape(
        [
          'M',
          point.x,
          point.y,
          'L',
          point.x - arrowLength,
          point.y - toInt(arrowLength / 3),
          'L',
          point.x - toInt(arrowLength / 3),
          point.y + arrowLength,
          'Z',
        ],
        lineFill(style),
      ),
      ...onPixels(
        [
          pathShape(
            [
              'M',
              x,
              rect.y + rect.height - 1,
              'L',
              x + toInt((point.x - x) / 3),
              point.y + toInt((y - point.y) / 3),
              'L',
              point.x - arrowWidth,
              point.y + arrowWidth,
            ],
            strokeOnly(style, arrowWidth),
          ),
        ],
        arrowWidth,
      ),
    );
  }
  return figure(input, shapes, labelBox(input.bounds, style, TEXT_MARGIN, 0));
}

/** The radius of the round motivation figures: even, and inside the box (`getRadius`). */
function evenRadius(rect: Bounds): number {
  const radius = Math.min(toInt(rect.height / 2), toInt(rect.width / 2));
  return radius - (radius % 2);
}

/** Driver: a wheel with eight spokes (`DriverFigure`), no top margin. */
function driverFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { bounds } = input;
  const rect = figurePosition(bounds, 1, style);
  const lineWidth = toInt(Math.sqrt(bounds.width * bounds.height) / 20);
  const radius = evenRadius(rect);
  const rim = radius - Math.round(radius / 10) - toInt(lineWidth / 2);
  const cx = rect.x + toInt(rect.width / 2);
  const cy = rect.y + toInt(rect.height / 2);
  const at = (degrees: number) => ({
    x: Math.round(cx + radius * Math.cos((degrees * Math.PI) / 180)),
    y: Math.round(cy + radius * Math.sin((degrees * Math.PI) / 180)),
  });
  const [topLeft, bottomRight, bottomLeft, topRight] = [225, 45, 135, 315].map(at);
  const hub = Math.round(radius / 4);
  return figure(
    input,
    [
      ...onPixels(
        [
          ellipseShape(
            { x: cx - rim, y: cy - rim, width: rim * 2, height: rim * 2 },
            { ...paint(style, style.fillColour), 'stroke-width': lineWidth },
          ),
        ],
        lineWidth,
      ),
      ...onPixels(
        [
          pathShape(
            [
              'M',
              topLeft?.x ?? cx,
              topLeft?.y ?? cy,
              'L',
              bottomRight?.x ?? cx,
              bottomRight?.y ?? cy,
              'M',
              cx - radius,
              cy,
              'L',
              cx + radius,
              cy,
              'M',
              bottomLeft?.x ?? cx,
              bottomLeft?.y ?? cy,
              'L',
              topRight?.x ?? cx,
              topRight?.y ?? cy,
              'M',
              cx,
              cy - radius,
              'L',
              cx,
              cy + radius,
            ],
            strokeOnly(style, 1),
          ),
        ],
        1,
      ),
      ellipseShape({ x: cx - hub, y: cy - hub, width: hub * 2, height: hub * 2 }, lineFill(style)),
    ],
    labelBox(bounds, style, TEXT_MARGIN, 0),
  );
}

/** Assessment: a magnifying glass (`AssessmentFigure`), no top margin. */
function assessmentFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const lw = style.lineWidth;
  const rect = figurePosition(input.bounds, 1, style);
  const radius = Math.min(Math.round(rect.height / 2.5), Math.round(rect.width / 2.5));
  const size = toInt(radius * 2.5) - lw - 1;
  const cx = rect.x + rect.width - radius - toInt((rect.width - size) / 2);
  const cy = rect.y + radius + toInt((rect.height - size) / 2);
  const x1 = toInt(cx - radius * 2.5);
  const y1 = toInt(cy + radius * 2.5);
  const hit = circleIntersection(x1, y1, cx, cy, cx, cy, radius);
  const shapes: SvgElement[] = [
    ellipseShape(
      { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 },
      paint(style, style.fillColour),
    ),
  ];
  if (hit !== undefined) {
    shapes.push(
      pathShape(
        ['M', Math.round(hit.x), Math.round(hit.y - 1), 'L', x1 + radius + 1, y1 - radius - 1],
        strokeOnly(style),
      ),
    );
  }
  return figure(input, onPixels(shapes, lw), labelBox(input.bounds, style, TEXT_MARGIN, 0));
}

/** Goal: a target (`GoalFigure`), no top margin. */
function goalFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 1, style);
  const radius = evenRadius(rect);
  const cx = rect.x + toInt(rect.width / 2);
  const cy = rect.y + toInt(rect.height / 2);
  const lineOffset = style.lineWidth / 2;
  const ring = Math.round((radius * 2) / 3 - lineOffset);
  const bull = Math.round(ring / 3 - lineOffset);
  return figure(
    input,
    [
      ...onPixels(
        [
          ellipseShape(
            { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 },
            paint(style, style.fillColour),
          ),
          ellipseShape(
            { x: cx - ring, y: cy - ring, width: ring * 2, height: ring * 2 },
            strokeOnly(style),
          ),
        ],
        style.lineWidth,
      ),
      ellipseShape(
        { x: cx - bull, y: cy - bull, width: bull * 2, height: bull * 2 },
        lineFill(style),
      ),
    ],
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Outcome: a target with an arrow in it (`OutcomeFigure`), no top margin. */
function outcomeFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const lw = style.lineWidth;
  const rect = figurePosition(inside(input), 1, style);
  const radiusOf = (box: Bounds) =>
    Math.min(Math.round(box.height / 2.2), Math.round(box.width / 2.2));
  const centreOf = (box: Bounds) => {
    const r = radiusOf(box);
    const size = toInt(r * 2.2);
    return {
      x: box.x + r + toInt((box.width - size) / 2),
      y: box.y + box.height - r - toInt((box.height - size) / 2),
    };
  };
  const radius = radiusOf(rect);
  const { x: cx, y: cy } = centreOf(rect);
  const radius2 = Math.round((radius * 2) / 3 - toInt(lw / 2));
  const radius3 = Math.round(radius / 3 - toInt(lw / 2));
  const arrowLength = toInt(radius3 * 0.8);
  const arrowWidth = Math.max(2, toInt(arrowLength / 6));
  const tip = centreOf({ ...rect, width: rect.width - 1 });
  const ratio = 1.2;
  const from = {
    x: toInt(cx + ratio * (radius - arrowLength * 1.2)),
    y: toInt(cy + ratio * (arrowLength * 1.2 - radius)),
  };
  const corner = { x: toInt(cx + radius * ratio), y: toInt(cy - radius * ratio) };
  return figure(
    input,
    [
      ...onPixels(
        [
          ellipseShape(
            { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 },
            paint(style, style.fillColour),
          ),
          ...[radius2, radius3].map((r) =>
            ellipseShape({ x: cx - r, y: cy - r, width: r * 2, height: r * 2 }, strokeOnly(style)),
          ),
        ],
        lw,
      ),
      pathShape(
        [
          'M',
          tip.x - arrowWidth,
          tip.y + arrowWidth,
          'L',
          tip.x + arrowLength,
          tip.y,
          'L',
          tip.x,
          tip.y - arrowLength,
          'Z',
        ],
        lineFill(style),
      ),
      ...onPixels(
        [
          pathShape(
            [
              'M',
              cx,
              cy,
              'L',
              toInt(cx + radius * ratio - 0.5 * arrowLength),
              toInt(cy - radius * ratio + 0.5 * arrowLength),
              'M',
              from.x,
              from.y,
              'L',
              corner.x,
              corner.y + arrowLength + arrowWidth,
              'M',
              from.x,
              from.y,
              'L',
              corner.x - arrowLength - arrowWidth,
              corner.y,
            ],
            strokeOnly(style, arrowWidth),
          ),
        ],
        arrowWidth,
      ),
    ],
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Principle: a rounded square with an exclamation mark (`PrincipleFigure`). */
function principleFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 1, style);
  const { x, y, width, height } = rect;
  const fractionX = toInt(width / 24);
  const fractionY = toInt(height / 24);
  const corner = Math.min(fractionX, fractionY);
  const cx = x + toInt(width / 2);
  let mark = Math.max(1, Math.round((height - 2 * style.lineWidth) / 20));
  if (mark >= toInt(width / 2)) {
    mark = Math.max(1, toInt(width / 4));
  }
  const narrow = Math.round(0.8 * mark);
  return figure(input, [
    ...onPixels(
      [
        pathShape(
          [
            'M',
            x + corner,
            y + corner,
            'C',
            x + fractionX * 8,
            y,
            x + fractionX * 16,
            y,
            x + width - corner,
            y + corner,
            'C',
            x + width,
            y + fractionY * 8,
            x + width,
            y + fractionY * 16,
            x + width - corner,
            y + height - corner,
            'C',
            x + fractionX * 16,
            y + height,
            x + fractionX * 8,
            y + height,
            x + corner,
            y + height - corner,
            'C',
            x,
            y + fractionY * 16,
            x,
            y + fractionY * 8,
            x + corner,
            y + corner,
            'Z',
          ],
          paint(style, style.fillColour),
        ),
      ],
      style.lineWidth,
    ),
    pathShape(
      [
        'M',
        cx - mark,
        y + 3 * mark,
        'L',
        cx + mark,
        y + 3 * mark,
        'L',
        cx + narrow,
        y + height - 7 * mark,
        'L',
        cx - narrow,
        y + height - 7 * mark,
        'Z',
        'M',
        cx + narrow,
        y + height - 5 * mark,
        'L',
        cx - narrow,
        y + height - 5 * mark,
        'L',
        cx - narrow,
        y + height - 3 * mark,
        'L',
        cx + narrow,
        y + height - 3 * mark,
        'Z',
      ],
      lineFill(style),
    ),
  ]);
}

const FLANGE = 16;

/** Requirement and constraint: a parallelogram, a constraint with a slash (`ParallelogramFigureDelegate`). */
function parallelogramFigure(input: FigureInput, slash: boolean): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = outlineRect(input.bounds, style.lineWidth);
  const shapes = [
    pathShape(
      [
        'M',
        x + FLANGE,
        y,
        'L',
        x + width,
        y,
        'L',
        x + width - FLANGE,
        y + height,
        'L',
        x,
        y + height,
        'Z',
      ],
      paint(style, style.fillColour),
    ),
  ];
  if (slash) {
    shapes.push(pathShape(['M', x + FLANGE + 20, y, 'L', x + 20, y + height], strokeOnly(style)));
  }
  return figure(input, shapes, undefined, movedImage(input));
}

/** Meaning: a cloud (`MeaningFigure`). */
function meaningFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const { x, y, width, height } = figurePosition(input.bounds, 5 / 3, style);
  const gx = width / 12;
  const gy = height / 7;
  const p = (u: number, v: number) => [x + u * gx, y + v * gy];
  return figure(
    input,
    onPixels(
      [
        pathShape(
          [
            'M',
            ...p(1, 2),
            'C',
            ...p(0, 0),
            ...p(2, 0),
            ...p(3, 1),
            'C',
            ...p(4, 0),
            ...p(6, 0),
            ...p(7, 1),
            'C',
            ...p(8, 0),
            ...p(10, 0),
            ...p(10, 1),
            'C',
            ...p(12, 0),
            ...p(12, 2),
            ...p(11, 3),
            'C',
            ...p(12, 3),
            ...p(12, 4),
            ...p(11, 5),
            'C',
            ...p(11, 7),
            ...p(8, 7),
            ...p(7, 6),
            'C',
            ...p(6, 7),
            ...p(2, 7),
            ...p(2, 5),
            'C',
            ...p(0, 5),
            ...p(0, 3),
            ...p(1, 2),
            'Z',
            'M',
            ...p(0.5, 5.5),
            'C',
            ...p(1, 5),
            ...p(2, 5.5),
            ...p(1.5, 6),
            'C',
            ...p(1, 6.5),
            ...p(0, 6),
            ...p(0.5, 5.5),
            'Z',
          ],
          paint(style, style.fillColour),
        ),
      ],
      style.lineWidth,
    ),
  );
}

/** Value: an ellipse (`ValueFigure`). */
function valueFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = lineRect(input);
  const top = toInt(rect.height / 6);
  const left = toInt(rect.width / 6);
  const position = imagePosition(input);
  const image = movedImage(
    input,
    position === 0
      ? { top, left }
      : position === 2
        ? { top, right: -left }
        : position === 6
          ? { bottom: -top, left }
          : position === 8
            ? { bottom: -top, right: -left }
            : {},
  );
  return figure(
    input,
    [ellipseShape(outlineRect(input.bounds, style.lineWidth), paint(style, style.fillColour))],
    undefined,
    image,
  );
}

/** Work package: a loop of an arrow, in the line colour (`WorkPackageFigure`). */
function workPackageFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(input.bounds, 8 / 7, style);
  const unit = rect.width / 8;
  const lineWidth = toInt(unit);
  const radius = toInt(2.5 * unit);
  const left = rect.x + unit / 2;
  const top = rect.y + unit / 2;
  // The arc ends at the bottom of its circle, at 270 degrees.
  const end = { x: left + radius, y: top + radius * 2 };
  const tip = { x: end.x + 3 * unit, y: end.y };
  return figure(
    input,
    onPixels(
      [
        pathShape([...arcParts(left, top, radius * 2, radius * 2, -25, 295), 'L', tip.x, tip.y], {
          ...strokeOnly(style, lineWidth),
          'stroke-linecap': 'round',
        }),
        pathShape(
          [
            'M',
            tip.x,
            tip.y,
            'L',
            tip.x,
            tip.y - 1.5 * unit,
            'L',
            tip.x + 2 * unit,
            tip.y,
            'L',
            tip.x,
            tip.y + 1.5 * unit,
            'Z',
          ],
          lineFill(style),
        ),
      ],
      lineWidth,
    ),
  );
}

/** Plateau: three thick lines in steps (`PlateauFigure`), no top margin. */
function plateauFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(input.bounds, 5 / 3.5, style);
  const lineWidth = toInt(Math.max(7, Math.sqrt(rect.width * rect.height) / 16));
  const size = Math.min(rect.width, rect.height);
  const x = rect.x + toInt((rect.width - size) / 2);
  const y = rect.y + toInt((rect.height - size) / 2);
  const sixth = (n: number) => toInt((n * size) / 6);
  const quarter = (n: number) => toInt((n * size) / 4);
  return figure(
    input,
    onPixels(
      [
        pathShape(
          [
            'M',
            x,
            y + quarter(3),
            'L',
            x + size - sixth(2),
            y + quarter(3),
            'M',
            x + sixth(1),
            y + quarter(2),
            'L',
            x + size - sixth(1),
            y + quarter(2),
            'M',
            x + sixth(2),
            y + quarter(1),
            'L',
            x + size,
            y + quarter(1),
          ],
          strokeOnly(style, lineWidth),
        ),
      ],
      lineWidth,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Gap: a circle crossed by two lines (`GapFigure`), no top margin. */
function gapFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(inside(input), 5 / 3, style);
  const widthFraction = 3 * (rect.width / 10);
  const radius =
    rect.height < rect.width ? Math.min(rect.height / 2, widthFraction) : widthFraction;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const x1 = toInt(cx - (radius + radius / 2));
  const x2 = toInt(cx + (radius + radius / 2));
  const y1 = toInt(cy - radius / 4);
  const y2 = toInt(cy + radius / 4);
  return figure(
    input,
    onPixels(
      [
        ellipseShape(
          { x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 },
          paint(style, style.fillColour),
        ),
        pathShape(['M', x1, y1, 'L', x2, y1, 'M', x1, y2, 'L', x2, y2], strokeOnly(style)),
      ],
      style.lineWidth,
    ),
    labelBox(input.bounds, style, TEXT_MARGIN, 0),
  );
}

/** Location: a map pin (`LocationFigure`), no top margin. */
function locationFigure(input: FigureInput): Figure {
  const style = solid(input.style);
  const rect = figurePosition(input.bounds, 1, style);
  const size = Math.min(rect.width, rect.height);
  const yMargin = toInt((rect.height - size + style.lineWidth + 1) / 2);
  const cx = rect.x + toInt(rect.width / 2);
  const diameter = toInt(size / 4) * 3;
  return figure(
    input,
    onPixels(
      [
        pathShape(
          [
            ...arcParts(cx - diameter / 2, rect.y + yMargin, diameter, diameter, -35, 250),
            'L',
            cx,
            rect.y + rect.height - yMargin,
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
  ['Stakeholder', roleFigure],
  ['Driver', driverFigure],
  ['Assessment', assessmentFigure],
  ['Goal', goalFigure],
  ['Outcome', outcomeFigure],
  ['Principle', principleFigure],
  ['Requirement', (input: FigureInput) => parallelogramFigure(input, false)],
  ['Constraint', (input: FigureInput) => parallelogramFigure(input, true)],
  ['Meaning', meaningFigure],
  ['Value', valueFigure],
  ['Resource', resourceFigure],
  ['Capability', capabilityFigure],
  ['ValueStream', valueStreamFigure],
  ['CourseOfAction', courseOfActionFigure],
  ['WorkPackage', workPackageFigure],
  ['Plateau', plateauFigure],
  ['Gap', gapFigure],
  ['Location', locationFigure],
]);

/** Figure type 1 of an element class, or nothing when the notation lacks it yet. */
export function ownFigure(input: FigureInput, elementClass: string): Figure | undefined {
  return OWN_FIGURES.get(elementClass)?.(input);
}
