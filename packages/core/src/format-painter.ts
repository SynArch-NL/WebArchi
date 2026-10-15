// The Format Painter: what painting the format of one diagram component onto another changes.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…/diagram/tools/:
//   FormatPainterTool.java   createCommand (each command only when it changes the target) and
//                            isPaintableObject
//   FormatPainterInfo.java   the snapshot of the source and the colour of the cursor
//
// Deviations from Archi:
// - The result is the formats that change, for one `setFormat`, instead of a compound command.
// - The default fill colours, which Archi takes from the user's preferences or its inbuilt ones,
//   come from the caller, so that `core` holds no colours of the notation.
// - The image path is copied only within the source's model (`copyImage`): Archi copies the
//   image's bytes into another model's archive.

import {
  exposesFeature,
  hasIcon,
  isFormattedConnection,
  isFormattedObject,
  readFormat,
  sameFormatValue,
  type ComponentKind,
  type FormatName,
  type Formats,
} from './formats.ts';

type Fields = Readonly<Record<string, unknown>>;

/** A component as the Format Painter takes it: its JSON and what it is. */
export interface PaintedComponent {
  readonly component: Fields;
  readonly kind: ComponentKind;
}

export interface PaintOptions {
  /** The fill colour that an object without one shows (`ColorFactory.getDefaultFillColor`). */
  readonly defaultFillColour: (kind: ComponentKind) => string;
  /** Whether the target is in the source's model, so that the image path can be copied. */
  readonly copyImage: boolean;
}

/** Whether a component takes and receives formats: an object or connection, not a junction or image. */
export function isPaintable(kind: ComponentKind): boolean {
  if (kind.eClass === 'DiagramModelArchimateObject') {
    return kind.conceptType !== 'Junction';
  }
  if (kind.eClass === 'DiagramModelImage') {
    return false;
  }
  return isFormattedObject(kind) || isFormattedConnection(kind);
}

const FONT_CLASSES = new Set([
  'DiagramModelArchimateObject',
  'DiagramModelGroup',
  'DiagramModelNote',
  'DiagramModelReference',
  'DiagramModelImage',
  'DiagramModelArchimateConnection',
  'DiagramModelConnection',
]);
const TEXT_POSITION_CLASSES = new Set([
  'DiagramModelArchimateObject',
  'DiagramModelGroup',
  'DiagramModelNote',
  'DiagramModelReference',
]);
const BORDER_TYPE_CLASSES = new Set(['DiagramModelGroup', 'DiagramModelNote']);

/**
 * The formats that painting `source` onto `target` changes, as `FormatPainterTool.createCommand`
 * makes its commands: per interface that both have, each format that the target's UI provider
 * exposes, and only those whose value differs. Fill colours are compared as shown, so that a
 * default and its explicit colour are the same, and the source's shown colour is written.
 */
export function paintedFormats(
  source: PaintedComponent,
  target: PaintedComponent,
  options: PaintOptions,
): Formats {
  const result: Record<string, unknown> = {};
  const exposes = (name: string) => exposesFeature(target.kind, name);
  const copy = (
    name: FormatName,
    value: unknown = readFormat(source.component, source.kind, name),
  ) => {
    if (!sameFormatValue(name, readFormat(target.component, target.kind, name), value)) {
      result[name] = value;
    }
  };
  const both = (classes: ReadonlySet<string>) =>
    classes.has(source.kind.eClass) && classes.has(target.kind.eClass);

  // IFontAttribute: every diagram object and connection.
  if (both(FONT_CLASSES)) {
    for (const name of ['font', 'fontColor'] as const) {
      if (exposes(name)) {
        copy(name);
      }
    }
    // ILineObject: the same classes.
    for (const name of ['lineColor', 'lineWidth'] as const) {
      if (exposes(name)) {
        copy(name);
      }
    }
  }
  // IBorderObject: image objects, which are never painted.
  if (
    source.kind.eClass === 'DiagramModelImage' &&
    target.kind.eClass === 'DiagramModelImage' &&
    exposes('borderColor')
  ) {
    copy('borderColor');
  }
  // IBorderType, between components of the same class.
  if (
    both(BORDER_TYPE_CLASSES) &&
    source.kind.eClass === target.kind.eClass &&
    exposes('borderType')
  ) {
    copy('borderType');
  }
  // ITextPosition: objects with a text position, not connections.
  if (both(TEXT_POSITION_CLASSES) && exposes('textPosition')) {
    copy('textPosition');
  }
  // ITextAlignment: objects and connections.
  if (both(FONT_CLASSES) && exposes('textAlignment')) {
    copy('textAlignment');
  }
  // IDiagramModelObject.
  if (isFormattedObject(source.kind) && isFormattedObject(target.kind)) {
    if (exposes('fillColor')) {
      const shown = (painted: PaintedComponent) =>
        (
          readFormat(painted.component, painted.kind, 'fillColor') ??
          options.defaultFillColour(painted.kind)
        ).toLowerCase();
      const sourceFill = shown(source);
      if (sourceFill !== shown(target)) {
        result.fillColor = sourceFill;
      }
    }
    for (const name of [
      'alpha',
      'lineAlpha',
      'lineStyle',
      'gradient',
      'deriveElementLineColor',
    ] as const) {
      if (exposes(name)) {
        copy(name);
      }
    }
    if (hasIcon(target.kind)) {
      for (const name of ['iconVisible', 'iconColor'] as const) {
        if (exposes(name)) {
          copy(name);
        }
      }
    }
  }
  // IDiagramModelArchimateObject.
  if (
    source.kind.eClass === 'DiagramModelArchimateObject' &&
    target.kind.eClass === 'DiagramModelArchimateObject' &&
    exposes('imageSource')
  ) {
    copy('imageSource');
  }
  // IDiagramModelConnection: the label position, and the line style of a plain connection.
  if (isFormattedConnection(source.kind) && isFormattedConnection(target.kind)) {
    if (exposes('textPosition')) {
      copy('textPosition');
    }
    if (target.kind.eClass === 'DiagramModelConnection' && exposes('type')) {
      copy('connectionStyle');
    }
  }
  // IIconic: the image and its position.
  if (both(TEXT_POSITION_CLASSES) && exposes('imagePath')) {
    if (options.copyImage) {
      copy('imagePath');
    }
    if (exposes('imagePosition')) {
      copy('imagePosition');
    }
  }
  return result;
}
