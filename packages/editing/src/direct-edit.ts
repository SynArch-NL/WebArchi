// Direct editing of a label in a view, as Archi's edit parts open their cell editors
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/editparts/
// ArchimateElementEditPart, diagram/GroupEditPart, diagram/NoteEditPart,
// diagram/DiagramModelReferenceEditPart, DiagramConnectionEditPart, and the policies
// PartDirectEditTitlePolicy and NoteEditPart.NoteDirectEditPolicy):
// - an element's object edits the name of its element, a group its own name, a note its content
//   (several lines), a connection the name of its relationship or its own;
// - a reference, a junction, an image, and a legend (LegendEditPart) have no editable label;
// - the name is "Rename", the content of a note "Content";
// - the editor shows the text in the font and colour of the figure, as Archi's cell editors take
//   the figure's font (iteration 13);
// - the editor of a connection sits on its label, also where a connection without a text would
//   place it (diagram/figures/connections/AbstractDiagramConnectionFigure, and
//   diagram/directedit/MultiLineTextDirectEditManager; #328, #368).
// What to edit is a pure function of the scene; the editor commits it as one operation.

import type { Operation } from '@webarchi/app-api-client';
import {
  CONNECTION_TEXT_MIDDLE,
  placeConnectionLabel,
  type Bounds,
  type Point,
  type Scene,
  type SceneConnection,
} from '@webarchi/notation';

/** What a direct edit changes: a field of a concept or of the component itself. */
export interface LabelEdit {
  /** The object or connection whose label is edited. */
  readonly id: string;
  readonly kind: 'object' | 'connection';
  readonly target:
    | {
        readonly kind: 'concept';
        readonly id: string;
        readonly conceptKind: 'element' | 'relationship';
      }
    | { readonly kind: 'component'; readonly id: string };
  readonly field: 'name' | 'content';
  /** The text as stored, to begin with. */
  readonly text: string;
  /** Several lines, as a note's content; a name is one line. */
  readonly multiLine: boolean;
  /** Where the editor goes: the object's bounds, or a box around the connection's label. */
  readonly bounds: Bounds;
  /** The text alignment of the object (1 left, 2 centre, 4 right), for the editor's text. */
  readonly textAlignment: number;
  /** The font of the component as Archi stores it (SWT's string), if it has one. */
  readonly font?: string;
  /** The font colour of the component, if it has one. */
  readonly fontColour?: string;
}

/** The stored texts that the scene does not carry as such. */
export interface LabelTexts {
  /** The name of a concept. */
  readonly conceptName: (conceptId: string) => string;
  /** A stored field of a component: its name or its content. */
  readonly componentText: (componentId: string, field: 'name' | 'content') => string;
  /** The text alignment stored on a component, if any. */
  readonly textAlignment?: (componentId: string) => number | undefined;
  /**
   * The text position stored on a connection (0 at the source, 1 in the middle, 2 at the target),
   * if any: where the label of a connection without a text would be placed.
   */
  readonly textPosition?: (connectionId: string) => number | undefined;
  /**
   * The relative position stored on a connection (`textRelativePosition`), if any: where the label
   * of a connection without a text would be placed beside the middle of its route.
   */
  readonly textRelativePosition?: (connectionId: string) => number | undefined;
  /** The font and font colour stored on a component, if any. */
  readonly font?: (componentId: string) => {
    readonly font?: string;
    readonly fontColour?: string;
  };
}

const NOT_EDITABLE = new Set(['DiagramModelReference', 'DiagramModelImage']);

/** The direct edit of an object or connection, or nothing when its label cannot be edited. */
export function labelEditOf(scene: Scene, id: string, texts: LabelTexts): LabelEdit | undefined {
  const stored = texts.font?.(id);
  const font = {
    ...(stored?.font === undefined || stored.font === '' ? {} : { font: stored.font }),
    ...(stored?.fontColour === undefined || stored.fontColour === ''
      ? {}
      : { fontColour: stored.fontColour }),
  };
  const object = scene.objects.find((each) => each.id === id);
  if (object !== undefined) {
    if (
      NOT_EDITABLE.has(object.eClass) ||
      object.elementClass === 'Junction' ||
      object.drawing.legend !== undefined
    ) {
      return undefined;
    }
    const textAlignment = texts.textAlignment?.(id) ?? 2;
    if (object.elementId !== undefined) {
      return {
        id,
        kind: 'object',
        target: { kind: 'concept', id: object.elementId, conceptKind: 'element' },
        field: 'name',
        text: texts.conceptName(object.elementId),
        multiLine: false,
        bounds: object.bounds,
        textAlignment,
        ...font,
      };
    }
    if (object.eClass === 'DiagramModelNote') {
      return {
        id,
        kind: 'object',
        target: { kind: 'component', id },
        field: 'content',
        text: texts.componentText(id, 'content'),
        multiLine: true,
        bounds: object.bounds,
        textAlignment,
        ...font,
      };
    }
    return {
      id,
      kind: 'object',
      target: { kind: 'component', id },
      field: 'name',
      text: texts.componentText(id, 'name'),
      multiLine: false,
      bounds: object.bounds,
      textAlignment,
      ...font,
    };
  }
  const connection = scene.connections.find((each) => each.id === id);
  if (connection === undefined || connection.hidden) {
    return undefined;
  }
  const bounds = connectionEditorBounds(
    connection,
    texts.textPosition?.(id),
    texts.textRelativePosition?.(id),
  );
  if (connection.relationshipId !== undefined) {
    return {
      id,
      kind: 'connection',
      target: { kind: 'concept', id: connection.relationshipId, conceptKind: 'relationship' },
      field: 'name',
      text: texts.conceptName(connection.relationshipId),
      multiLine: false,
      bounds,
      textAlignment: 2,
      ...font,
    };
  }
  return {
    id,
    kind: 'connection',
    target: { kind: 'component', id },
    field: 'name',
    text: texts.componentText(id, 'name'),
    multiLine: false,
    bounds,
    textAlignment: 2,
    ...font,
  };
}

/** The size of the editor of a connection's name, whatever the size of its label. */
const EDITOR_WIDTH = 120;
const EDITOR_HEIGHT = 20;
/** A label in the middle that is centred on the route, not beside it (`ConnectionLabel.relative`). */
const RELATIVE_CENTRE = 2;

/**
 * Where the editor of a connection goes: on its label, as Archi's cell editor sits on the label of
 * the connection's figure (DiagramConnectionEditPart.createDirectEditManager, with
 * AbstractDiagramConnectionFigure.getConnectionLabel), so at the place that the label's text
 * position and the route give it (#328).
 *
 * The editor is centred on the label as it is placed. A connection without a text has no label in
 * the scene, but Archi still places its hidden label by the text position
 * (AbstractDiagramConnectionFigure.setLabelLocator and setText) and opens the cell editor on it
 * (MultiLineTextDirectEditManager, its cell editor locator, on the label's bounds). So the editor
 * is centred on a label without width, one editor high, placed by the stored text position and
 * relative position: at the source or the target just past the figure at that end, where the first
 * text then appears (#368), and in the middle on the middle of the route, which for a route without
 * bendpoints is the middle between its two ends, or beside it by the relative position: 5 past
 * half the editor's height above or below it, over the line of a text placed there, or 5 left or
 * right of it, where such a text begins or ends. A route of one point, which can carry no label,
 * puts the editor on it.
 */
function connectionEditorBounds(
  connection: SceneConnection,
  textPosition: number | undefined,
  relative: number | undefined,
): Bounds {
  const { points, ends } = connection;
  const label = connection.label ?? {
    width: 0,
    height: EDITOR_HEIGHT,
    position: textPosition ?? CONNECTION_TEXT_MIDDLE,
    relative: relative ?? RELATIVE_CENTRE,
  };
  const placed = placeConnectionLabel(label, points, ends);
  return centredOn(
    placed === undefined
      ? (points[0] ?? { x: 0, y: 0 })
      : {
          x: placed.x + Math.trunc(placed.width / 2),
          y: placed.y + Math.trunc(placed.height / 2),
        },
  );
}

const centredOn = (centre: Point): Bounds => ({
  x: centre.x - EDITOR_WIDTH / 2,
  y: centre.y - EDITOR_HEIGHT / 2,
  width: EDITOR_WIDTH,
  height: EDITOR_HEIGHT,
});

/** The operation of a committed edit, with the version that the edit expects. */
export function labelEditOperation(edit: LabelEdit, value: string, expected: string): Operation {
  const target =
    edit.target.kind === 'concept'
      ? { kind: 'concept' as const, id: edit.target.id }
      : { kind: 'component' as const, id: edit.target.id };
  return edit.field === 'content'
    ? { type: 'setContent', target, content: value, expected }
    : { type: 'rename', target, name: value, expected };
}
