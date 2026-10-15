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
//   the figure's font (iteration 13).
// What to edit is a pure function of the scene; the editor commits it as one operation.

import type { Operation } from '@webarchi/app-api-client';
import type { Bounds, Scene } from '@webarchi/notation';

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
  /** Where the editor goes: the object's bounds, or a box around the connection's middle. */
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
  // The editor sits around the middle of the route, where Archi places the label by default.
  const middle = connection.points[Math.floor(connection.points.length / 2)] ??
    connection.points[0] ?? { x: 0, y: 0 };
  const bounds = { x: middle.x - 60, y: middle.y - 10, width: 120, height: 20 };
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
