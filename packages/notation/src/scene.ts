// The scene of a view: everything a diagram engine draws, without the engine (archi-analysis
// §4.3, §4.4, §4.13). Objects with absolute bounds and their figures, and connections with their
// routes, in paint order.
//
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/model/DiagramModelUtils.java      shouldBeHiddenConnection, with
//     Archi's default preferences (nested connections on, all eleven relationship types hidden)
//   com.archimatetool.editor/…/diagram/figures/AbstractContainerFigure.java   getDefaultSize
//   com.archimatetool.editor/…/diagram/figures/AbstractDiagramModelObjectFigure.java
//     getDefaultSize: an object whose image fills it is as large as the image
//   com.archimatetool.editor/…/diagram/figures/IconicDelegate.java   getImagePath: an element's
//     object shows the image of its specialization unless its image source is its own
//   com.archimatetool.editor/…/diagram/figures/diagram/DiagramImageFigure.java   getDefaultSize
//   com.archimatetool.model/…/impl/DiagramModelReference.java   getName: a view reference has
//     the name of the view it refers to
//   com.archimatetool.editor/…/diagram/figures/diagram/LegendGraphics.java   isValid and update:
//     a legend lists the concepts of every ArchiMate component of its view, in an ArchiMate view
//     only (`legend.ts`)
//
// Rebuilt from the behaviour of draw2d and GEF (EPL-2.0), without their code:
//   - a width or height of -1 takes the preferred size of the figure (draw2d's XYLayout);
//   - the paint order: objects in the order of the model, each parent before its children, and
//     all connections above them in a layer of their own (GEF's layers);
//   - the bendpoints of a connection on a connection follow the reference point of that
//     connection's anchor, its middle (draw2d's RelativeBendpoint);
//   - the bounds of a connection as the remote figure of an orthogonal anchor: the box around its
//     points;
//   - the fan of straight connections between the same two ends (draw2d's FanRouter behind its
//     BendpointConnectionRouter, as Archi's AbstractDiagramPart sets them), in the order in which
//     GEF adds the connections' figures (AbstractGraphicalEditPart.refresh); checked against
//     Archi's images of test/fixtures/fan-router.archimate.
//
// The figures are drawn at (0, 0); an engine places each at its bounds, so that moving an object
// changes only its position. Every position is in integers, as in Archi, so that the drawing is
// the same as drawing at the bounds themselves.

import {
  DEFAULT_ARM_SETTINGS,
  LEGEND_FEATURE,
  getViewpoint,
  hidesNestedConnection,
  isAllowedConcept,
  parseLegendOptions,
  type ArmSettings,
  type ConceptType,
} from '@webarchi/core';

import {
  connectionPoints,
  ellipseAnchor,
  lineAnchor,
  orthogonalAnchor,
  type Anchor,
} from './anchors.ts';
import { defaultLineColour } from './colours.ts';
import {
  IMAGE_POSITION_FILL,
  IMAGE_POSITION_TOP_RIGHT,
  ghost,
  type FigureImage,
} from './figure-parts.ts';
import {
  labelWithStrength,
  layoutConnectionLabel,
  type ConnectionEnds,
  type ConnectionLabel,
} from './connection-labels.ts';
import { connectionStyle, lineConnectionStyle, type ConnectionStyle } from './connections.ts';
import { connectionLine } from './curves.ts';
import { legendEntries, legendSize, type FigureLegend, type LegendConcept } from './legend.ts';
import { manhattanPoints } from './manhattan.ts';
import {
  defaultSize,
  drawFigure,
  type FigureInput,
  resolveStyle,
  type Figure,
  type FigureStyle,
  type StyledObject,
} from './figures.ts';
import { bendpointsBetween, centre, type Bendpoint, type Bounds, type Point } from './geometry.ts';
import {
  DEFAULT_FONT,
  TEXT_ALIGNMENT_CENTER,
  layoutLabel,
  parseFont,
  type LabelLine,
  type TextMeasure,
} from './text.ts';

/** A diagram object of a view, as the core model holds it (the parts the scene reads). */
export interface ViewNode extends StyledObject {
  readonly id: string;
  readonly name?: string;
  readonly bounds?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly children?: readonly ViewNode[];
  readonly sourceConnections?: readonly ViewConnection[];
  readonly archimateElement?: string;
  /** The figure type of an element. */
  readonly type?: number;
  readonly borderType?: number;
  /** The text of a note. */
  readonly content?: string;
  /** Where an image shows (`IIconic`): 0 to 8 from the top left to the bottom right, 9 to fill. */
  readonly imagePosition?: number;
  /** The border colour of an image object. */
  readonly borderColor?: string;
  /** The view that a view reference refers to. */
  readonly referencedModel?: string;
  /** The IDs of the connections that end on it, in their order. */
  readonly targetConnections?: readonly string[];
}

/** A connection of a view, as the core model holds it. */
export interface ViewConnection {
  readonly eClass: string;
  readonly id: string;
  readonly name?: string;
  readonly source?: string;
  readonly target?: string;
  readonly archimateRelationship?: string;
  readonly bendpoints?: readonly Bendpoint[];
  readonly lineColor?: string;
  readonly lineWidth?: number;
  /** Of a plain connection: the bits of its line style and arrows. */
  readonly type?: number;
  readonly font?: string;
  readonly fontColor?: string;
  /** Where its label goes: 0 at the source, 1 in the middle, 2 at the target. */
  readonly textPosition?: number;
  readonly textAlignment?: number;
  readonly sourceConnections?: readonly ViewConnection[];
  /** The IDs of the connections that end on it, in their order. */
  readonly targetConnections?: readonly string[];
  readonly features?: readonly { readonly name: string; readonly value: string }[];
}

export interface ViewInput {
  readonly id: string;
  readonly eClass?: string;
  /** The viewpoint of an ArchiMate view; what it does not allow is drawn faded. */
  readonly viewpoint?: string;
  /** The router of its connections: 2 Manhattan, otherwise along the bendpoints. */
  readonly connectionRouterType?: number;
  readonly children?: readonly ViewNode[];
}

/** A concept that a view shows, as the view read model of the app-api gives it. */
export interface SceneConcept {
  readonly type: string;
  readonly name?: string;
  /** Of an access relationship: write, read, access, or readWrite. */
  readonly accessType?: string;
  /** Of an influence relationship: what its label shows behind the name. */
  readonly strength?: string;
  readonly directed?: boolean;
  readonly junctionType?: string;
  /** Its primary specialization, which a legend lists instead of its class. */
  readonly specialization?: { readonly id: string; readonly name: string };
  /** The image of its primary specialization: a path in the model's images. */
  readonly specializationImage?: string;
}

/** An image of the model, loaded: where the drawing finds it, and its natural size. */
export interface SceneImage {
  readonly href: string;
  readonly width: number;
  readonly height: number;
}

/** A view that a view reference refers to. */
export interface SceneView {
  /** ArchimateDiagramModel, SketchModel, or CanvasModel. */
  readonly type: string;
  readonly name: string;
}

/** What a scene draws besides the view and its concepts. */
export interface SceneResources {
  /** The images of the model that loaded, by their path; one that is missing is not drawn. */
  readonly images?: ReadonlyMap<string, SceneImage>;
  /** The views that the view's references refer to, by ID. */
  readonly views?: ReadonlyMap<string, SceneView>;
  /**
   * The text of every component with a label expression, rendered, by component ID: it replaces
   * the name or content that the component shows otherwise.
   */
  readonly labels?: ReadonlyMap<string, string>;
  /** The model's ARM settings, which decide the nested connections that are hidden; Archi's defaults without them. */
  readonly arm?: ArmSettings;
  /**
   * The model's default fill colours by class (its appearance defaults), which a legend with the
   * colour scheme User shows; Archi's colours for a class without one.
   */
  readonly fillColours?: Readonly<Record<string, string>>;
}

/** A view's read model as the app-api answers it, as far as a scene is built from it. */
export interface ViewReadModel {
  /** The concepts that the view shows, each with its ID. */
  readonly concepts: readonly (SceneConcept & { readonly id: string })[];
  /** The views that the view refers to. */
  readonly views: readonly { readonly id: string; readonly type: string; readonly name: string }[];
  /** The rendered text of every component with a label expression, by component ID. */
  readonly labels: Readonly<Record<string, string>>;
}

/** A model's read model as the app-api answers it, as far as a scene is built from it. */
export interface ModelReadModel {
  readonly arm: ArmSettings;
  readonly appearance: { readonly fillColours?: Readonly<Record<string, string>> };
}

/** The concepts of a view's read model, by ID, as a scene takes them. */
export function sceneConceptsOf(
  content: Pick<ViewReadModel, 'concepts'>,
): Map<string, SceneConcept> {
  return new Map(content.concepts.map(({ id, ...concept }) => [id, concept]));
}

/**
 * What a scene draws besides the view and its concepts, from the read models of the view and of
 * the model: the views, the labels, the model's ARM settings (Archi's defaults without the
 * model), its fill colours, and the images loaded. The same for every client that draws a view.
 */
export function sceneResourcesOf(
  content: Pick<ViewReadModel, 'views' | 'labels'>,
  model: ModelReadModel | undefined,
  images?: ReadonlyMap<string, SceneImage>,
): SceneResources {
  const fillColours = model?.appearance.fillColours;
  return {
    ...(images === undefined ? {} : { images }),
    views: new Map(content.views.map((each) => [each.id, { type: each.type, name: each.name }])),
    labels: new Map(Object.entries(content.labels)),
    arm: model?.arm ?? DEFAULT_ARM_SETTINGS,
    ...(fillColours === undefined ? {} : { fillColours }),
  };
}

/** What the objects of a scene are built from. */
interface ObjectContext {
  readonly concepts: ReadonlyMap<string, SceneConcept>;
  readonly images: ReadonlyMap<string, SceneImage>;
  readonly views: ReadonlyMap<string, SceneView>;
  readonly labels: ReadonlyMap<string, string>;
  readonly measure: TextMeasure;
  readonly allowed: (type: string) => boolean;
  /** The concepts that a legend lists, computed once; none outside an ArchiMate view. */
  readonly legendConcepts: () => readonly LegendConcept[] | undefined;
  readonly fillColours: Readonly<Record<string, string>>;
}

export interface SceneObject {
  readonly id: string;
  readonly parentId: string | undefined;
  readonly eClass: string;
  /** Absolute bounds. */
  readonly bounds: Bounds;
  /** The figure, drawn at (0, 0). */
  readonly figure: Figure;
  /** What the figure was drawn from, apart from its size: to draw it again at another size. */
  readonly drawing: Omit<FigureInput, 'bounds'>;
  /** The lines of the label, at (0, 0) like the figure. */
  readonly label: readonly LabelLine[];
  readonly style: FigureStyle;
  readonly text: string;
  readonly elementId?: string;
  readonly elementClass?: string;
}

export interface SceneConnection {
  readonly id: string;
  readonly eClass: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly relationshipId?: string;
  readonly relationshipClass?: string;
  /** Archi's bendpoints: offsets from the centres of the ends. */
  readonly bendpoints: readonly Bendpoint[];
  /** The route: the two ends and the absolute bendpoints between them. */
  readonly points: readonly Point[];
  /** The line drawn along the route, with Archi's curves and jumps (`connectionLine`). */
  readonly line: readonly Point[];
  /** The label, laid out; it is placed along the route when drawn. */
  readonly label?: ConnectionLabel;
  /**
   * The bounds of the figures at its ends when it was routed (an object's, or the box of a
   * connection's route), where a label at an end finds its side.
   */
  readonly ends?: ConnectionEnds;
  readonly style: ConnectionStyle;
  readonly lineColour: string;
  readonly lineWidth: number;
  readonly text: string;
  /** Hidden as Archi hides a connection between an object and the object it is nested in. */
  readonly hidden: boolean;
  /**
   * Its place among the connections that Archi's editor adds to its connection layer
   * (`connectionLayerOrder`), which orders a fan; a connection without one comes after them.
   */
  readonly layerOrder?: number;
}

export interface Scene {
  readonly viewId: string;
  /** How the connections are routed: along their bendpoints, or Manhattan. */
  readonly router: Router;
  /** In paint order. */
  readonly objects: readonly SceneObject[];
  /** In paint order, above all objects. */
  readonly connections: readonly SceneConnection[];
  /** The number of objects drawn as a placeholder, because the notation lacks their figure. */
  readonly placeholders: number;
  /** How the scene measures text, to draw a figure again at another size. */
  readonly measure: TextMeasure;
  /** The ARM settings that decide which nested connections are hidden; Archi's defaults without them. */
  readonly arm?: ArmSettings;
}

const ACCESS_TYPES: Readonly<Record<string, number>> = {
  write: 0,
  read: 1,
  access: 2,
  readWrite: 3,
};

/**
 * The path of the image that an object shows (`IconicDelegate.getImagePath`): for an element's
 * object, the image of its specialization unless its image source (`imageSource`) is its own;
 * otherwise its own image.
 */
export function imagePathOf(node: ViewNode, concept: SceneConcept | undefined): string | undefined {
  if (node.eClass === 'DiagramModelArchimateObject') {
    const source = node.features?.find((feature) => feature.name === 'imageSource')?.value;
    if (source !== '1') {
      return concept?.specializationImage;
    }
  }
  return node.imagePath === undefined || node.imagePath === '' ? undefined : node.imagePath;
}

/**
 * The paths of the images that the objects of a view show, each once, to load them; with a
 * legend, also the images of the specializations that it may list.
 */
export function viewImagePaths(
  view: ViewInput,
  concepts: ReadonlyMap<string, SceneConcept>,
): string[] {
  const paths = new Set<string>();
  const visit = (nodes: readonly ViewNode[] | undefined): boolean => {
    let legend = false;
    for (const node of nodes ?? []) {
      const path = isLegend(node)
        ? undefined
        : imagePathOf(node, conceptOf(node.archimateElement, concepts));
      if (path !== undefined) {
        paths.add(path);
      }
      legend = visit(node.children) || isLegend(node) || legend;
    }
    return legend;
  };
  if (visit(view.children) && isArchimateView(view)) {
    for (const concept of viewConcepts(view, concepts)) {
      if (concept.specializationImage !== undefined) {
        paths.add(concept.specializationImage);
      }
    }
  }
  return [...paths];
}

const isLegend = (node: ViewNode) =>
  node.eClass === 'DiagramModelNote' &&
  node.features?.some((feature) => feature.name === LEGEND_FEATURE) === true;

const isArchimateView = (view: ViewInput) =>
  view.eClass === undefined || view.eClass === 'ArchimateDiagramModel';

/**
 * The concepts of every ArchiMate object and connection of a view, nested or not, in the order of
 * the view; a concept as often as it shows.
 */
function viewConcepts(
  view: ViewInput,
  concepts: ReadonlyMap<string, SceneConcept>,
): SceneConcept[] {
  const found: SceneConcept[] = [];
  const add = (id: string | undefined) => {
    const concept = conceptOf(id, concepts);
    if (concept !== undefined) {
      found.push(concept);
    }
  };
  const connections = (list: readonly ViewConnection[] | undefined) => {
    for (const connection of list ?? []) {
      add(connection.archimateRelationship);
      connections(connection.sourceConnections);
    }
  };
  const visit = (nodes: readonly ViewNode[] | undefined) => {
    for (const node of nodes ?? []) {
      add(node.archimateElement);
      connections(node.sourceConnections);
      visit(node.children);
    }
  };
  visit(view.children);
  return found;
}

/** The legend that a note shows, if it is one in an ArchiMate view. */
function legendOf(node: ViewNode, context: ObjectContext): FigureLegend | undefined {
  if (node.eClass !== 'DiagramModelNote') {
    return undefined;
  }
  const value = node.features?.find((feature) => feature.name === LEGEND_FEATURE)?.value;
  const concepts = value === undefined ? undefined : context.legendConcepts();
  if (concepts === undefined) {
    return undefined;
  }
  const options = parseLegendOptions(value);
  return {
    entries: legendEntries(concepts, options, (type) => context.fillColours[type]),
    options,
    images: context.images,
  };
}

/** What the default size of a figure depends on. */
export type DefaultSizeInput = Pick<
  FigureInput,
  'objectClass' | 'elementClass' | 'figureType' | 'image' | 'legend' | 'style'
>;

/**
 * The default size of a figure (`getDefaultSize` of Archi's figures), which a width or height of
 * -1 and Default Size take:
 * - a legend: the size that its entries need, or 210 by 320 without any (`LegendFigure`);
 * - an image object with its image: the image's size (`DiagramImageFigure`);
 * - an object whose image fills it, unless it holds children: the image's size
 *   (`AbstractDiagramModelObjectFigure`);
 * - an object that holds children: its class's default size grown to 10 beyond its furthest
 *   child (`AbstractContainerFigure`);
 * - otherwise its class's default size (`defaultSize`, the UI providers').
 * `children` are the bounds of its children, relative to it.
 */
export function figureDefaultSize(
  drawing: DefaultSizeInput,
  children: readonly Bounds[],
  measure: TextMeasure,
): { width: number; height: number } {
  if (drawing.legend !== undefined) {
    return legendSize(drawing.legend, drawing.style.font, measure);
  }
  const { image } = drawing;
  if (
    image !== undefined &&
    (drawing.objectClass === 'DiagramModelImage' ||
      (image.position === IMAGE_POSITION_FILL && children.length === 0))
  ) {
    return { width: image.width, height: image.height };
  }
  let size = defaultSize(drawing.objectClass, drawing.elementClass, drawing.figureType);
  for (const child of children) {
    size = {
      width: Math.max(size.width, child.x + child.width + 10),
      height: Math.max(size.height, child.y + child.height + 10),
    };
  }
  return size;
}

/** The default size of an object of a scene (`figureDefaultSize`), for Default Size. */
export function objectDefaultSize(
  scene: Scene,
  object: SceneObject,
): { width: number; height: number } {
  const children = scene.objects
    .filter((child) => child.parentId === object.id)
    .map((child) => ({
      ...child.bounds,
      x: child.bounds.x - object.bounds.x,
      y: child.bounds.y - object.bounds.y,
    }));
  return figureDefaultSize(object.drawing, children, scene.measure);
}

/** The size of an object: its bounds, or its figure's default size for a width or height of -1. */
function sizeOf(
  node: ViewNode,
  context: ObjectContext,
  drawing: DefaultSizeInput = drawingOf(node, context),
): { width: number; height: number } {
  const bounds = node.bounds ?? { x: 0, y: 0, width: -1, height: -1 };
  if (bounds.width >= 0 && bounds.height >= 0) {
    return { width: bounds.width, height: bounds.height };
  }
  const preferred = figureDefaultSize(
    drawing,
    (node.children ?? []).map((child) => ({
      x: child.bounds?.x ?? 0,
      y: child.bounds?.y ?? 0,
      ...sizeOf(child, context),
    })),
    context.measure,
  );
  return {
    width: bounds.width >= 0 ? bounds.width : preferred.width,
    height: bounds.height >= 0 ? bounds.height : preferred.height,
  };
}

function conceptOf(id: string | undefined, concepts: ReadonlyMap<string, SceneConcept>) {
  return id === undefined || id === '' ? undefined : concepts.get(id);
}

/** What the figure of an object is drawn from, apart from its bounds. */
function drawingOf(node: ViewNode, context: ObjectContext): Omit<FigureInput, 'bounds'> {
  const concept = conceptOf(node.archimateElement, context.concepts);
  // A legend shows no image (`LegendFigure`, whose `displayImage` is off).
  const legend = legendOf(node, context);
  const path = legend === undefined ? imagePathOf(node, concept) : undefined;
  const loaded = path === undefined ? undefined : context.images.get(path);
  const image: FigureImage | undefined =
    loaded === undefined
      ? undefined
      : { ...loaded, position: node.imagePosition ?? IMAGE_POSITION_TOP_RIGHT };
  const own = resolveStyle(node, concept?.type, image !== undefined);
  const style = concept === undefined || context.allowed(concept.type) ? own : ghost(own);
  const referenced =
    node.referencedModel === undefined ? undefined : context.views.get(node.referencedModel);
  // The name of an element's object is the name of its element; a view reference shows the name
  // of its view; a label expression replaces either. A legend shows no text: its text is its name,
  // as its properties show it.
  const text =
    (legend === undefined ? undefined : (node.name ?? '')) ??
    context.labels.get(node.id) ??
    (node.eClass === 'DiagramModelNote'
      ? (node.content ?? '')
      : node.eClass === 'DiagramModelArchimateObject'
        ? (concept?.name ?? node.name ?? '')
        : node.eClass === 'DiagramModelReference'
          ? (referenced?.name ?? '')
          : (node.name ?? ''));
  return {
    objectClass: node.eClass,
    ...(concept === undefined ? {} : { elementClass: concept.type }),
    figureType: node.type ?? 0,
    style,
    text,
    ...(node.borderType === undefined ? {} : { borderType: node.borderType }),
    ...(concept?.junctionType === undefined ? {} : { junctionType: concept.junctionType }),
    ...(image === undefined ? {} : { image }),
    ...(referenced === undefined ? {} : { referencedClass: referenced.type }),
    ...(node.borderColor === undefined || node.borderColor === ''
      ? {}
      : { borderColour: node.borderColor }),
    ...(legend === undefined ? {} : { legend }),
  };
}

function sceneObject(
  node: ViewNode,
  parent: SceneObject | undefined,
  context: ObjectContext,
): SceneObject {
  const { measure } = context;
  const drawing = drawingOf(node, context);
  const size = sizeOf(node, context, drawing);
  const bounds = {
    x: (node.bounds?.x ?? 0) + (parent?.bounds.x ?? 0),
    y: (node.bounds?.y ?? 0) + (parent?.bounds.y ?? 0),
    ...size,
  };
  const { style, text } = drawing;
  const figure = drawFigure({ ...drawing, bounds: { x: 0, y: 0, ...size } }, measure);
  return {
    id: node.id,
    parentId: parent?.id,
    eClass: node.eClass,
    bounds,
    figure,
    drawing,
    label: figure.label === undefined ? [] : layoutLabel(text, figure.label, style.font, measure),
    style,
    text,
    ...(drawing.elementClass === undefined || node.archimateElement === undefined
      ? {}
      : { elementId: node.archimateElement, elementClass: drawing.elementClass }),
  };
}

function sceneConnection(
  connection: ViewConnection,
  owner: string,
  concepts: ReadonlyMap<string, SceneConcept>,
  hideJunctionArrows: ReadonlySet<string>,
  measure: TextMeasure,
  labels: ReadonlyMap<string, string>,
): SceneConnection {
  const relationship = conceptOf(connection.archimateRelationship, concepts);
  const sourceId = connection.source ?? owner;
  const targetId = connection.target ?? '';
  const accessType =
    relationship?.accessType === undefined ? undefined : ACCESS_TYPES[relationship.accessType];
  const style =
    relationship === undefined
      ? connection.eClass === 'DiagramModelConnection'
        ? lineConnectionStyle(connection.type ?? 0)
        : {}
      : connectionStyle(
          {
            eClass: relationship.type,
            ...(accessType === undefined ? {} : { accessType }),
            ...(relationship.directed === undefined ? {} : { directed: relationship.directed }),
          },
          hideJunctionArrows.has(sourceId),
          hideJunctionArrows.has(targetId),
        );
  const lineColour =
    connection.lineColor !== undefined && connection.lineColor.trim() !== ''
      ? connection.lineColor
      : defaultLineColour(connection.eClass);
  const feature = (name: string) =>
    connection.features?.find((candidate) => candidate.name === name)?.value;
  const nameVisible = feature('nameVisible') !== 'false';
  // A label expression replaces the name, when the name shows (AbstractDiagramConnectionFigure).
  const text = nameVisible
    ? labelWithStrength(
        labels.get(connection.id) ?? (relationship?.name ?? connection.name ?? '').trim(),
        relationship?.strength,
      )
    : '';
  const relative = Number(feature('textRelativePosition'));
  const label = layoutConnectionLabel(
    text,
    {
      font:
        connection.font === undefined || connection.font.trim() === ''
          ? DEFAULT_FONT
          : parseFont(connection.font),
      colour:
        connection.fontColor === undefined || connection.fontColor.trim() === ''
          ? '#000000'
          : connection.fontColor,
      ghosted: false,
      position: connection.textPosition ?? 1,
      relative: Number.isInteger(relative) ? relative : 2,
      alignment: connection.textAlignment ?? TEXT_ALIGNMENT_CENTER,
    },
    measure,
  );
  return {
    id: connection.id,
    eClass: connection.eClass,
    sourceId,
    targetId,
    ...(relationship === undefined || connection.archimateRelationship === undefined
      ? {}
      : { relationshipId: connection.archimateRelationship, relationshipClass: relationship.type }),
    bendpoints: connection.bendpoints ?? [],
    points: [],
    line: [],
    ...(label === undefined ? {} : { label }),
    style,
    lineColour,
    lineWidth: connection.lineWidth ?? 1,
    text,
    hidden: false,
  };
}

/** The box around a route, as the remote figure of an orthogonal anchor sees a connection. */
function boxAround(points: readonly Point[]): Bounds | undefined {
  if (points.length === 0) {
    return undefined;
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 };
}

/**
 * The distance between the connections of a fan (draw2d's FanRouter, its separation). Archi's image
 * of the fan router's model shows the value (`fan-router/id-view-fans.png` of
 * tests/gui/fixtures/archi-images/); how it was first found was not recorded (#312).
 */
export const FAN_SEPARATION = 10;

/** The two ends of a connection in either direction, which a fan shares. */
const fanKey = (connection: SceneConnection) =>
  connection.sourceId < connection.targetId
    ? `${connection.sourceId} ${connection.targetId}`
    : `${connection.targetId} ${connection.sourceId}`;

/**
 * The places of the connections in their fans (draw2d's AutomaticRouter): the visible connections
 * without bendpoints between the same two components, in either direction, from 1 in the order of
 * Archi's connection layer. An object's anchors are equal for all its connections, a junction's
 * too, and so are a connection's; a connection from a component to itself has no fan.
 */
function fanPlaces(connections: readonly SceneConnection[]): Map<string, number> {
  const fans = new Map<
    string,
    { readonly id: string; readonly order: number; readonly at: number }[]
  >();
  connections.forEach((connection, at) => {
    if (
      connection.hidden ||
      connection.bendpoints.length > 0 ||
      connection.sourceId === connection.targetId
    ) {
      return;
    }
    const key = fanKey(connection);
    const fan = fans.get(key) ?? [];
    fan.push({ id: connection.id, order: connection.layerOrder ?? Number.MAX_SAFE_INTEGER, at });
    fans.set(key, fan);
  });
  const places = new Map<string, number>();
  for (const fan of fans.values()) {
    fan
      .sort((one, other) => one.order - other.order || one.at - other.at)
      .forEach((member, index) => places.set(member.id, index + 1));
  }
  return places;
}

/**
 * The bend of a straight connection at its place in a fan (draw2d's FanRouter, rebuilt from the
 * behaviour that Archi's images show): none for the first; the others alternately to one side and
 * the other of the middle, one separation further every two. The sides are those of the
 * connection seen running east or south, whichever way it runs: the even places go to its left
 * (up for a line to the east, right for a line to the south), the odd ones to its right. As in
 * draw2d, the middle and the bend are whole numbers, cut toward zero.
 */
export function fanBend(start: Point, end: Point, place: number): Point | undefined {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) {
    return undefined;
  }
  const middle = { x: Math.trunc((start.x + end.x) / 2), y: Math.trunc((start.y + end.y) / 2) };
  const eastOrSouth = Math.abs(dx) > Math.abs(dy) ? dx > 0 : dy > 0;
  const ray = eastOrSouth ? { x: dx, y: dy } : { x: -dx, y: -dy };
  const length = Math.hypot(ray.x, ray.y);
  const step = Math.floor(place / 2) * (place % 2 === 0 ? 1 : -1) * FAN_SEPARATION;
  const bend = {
    x: Math.trunc(middle.x + (step * ray.y) / length),
    y: Math.trunc(middle.y - (step * ray.x) / length),
  };
  return bend.x === middle.x && bend.y === middle.y ? undefined : bend;
}

/**
 * The routes of the connections: each end on its object or on the middle of its connection, the
 * bendpoints between them. A connection on a connection is routed after that connection. Along
 * the bendpoints, straight connections between the same two ends fan out (`fanBend`); Manhattan
 * has no fan. With `only`, just those connections are routed, with the others of their fans and
 * what is attached to them; the others keep their route and stay the same objects.
 */
export function routeConnections(
  objects: readonly SceneObject[],
  connections: readonly SceneConnection[],
  only?: ReadonlySet<string>,
  router: Router = 'bendpoint',
): SceneConnection[] {
  const objectsById = new Map(objects.map((object) => [object.id, object]));
  const routed = new Map<string, readonly Point[]>();
  const wanted = only === undefined ? undefined : withFans(connections, only);
  // With `only`, the fans of the connections to route are all among them.
  const places =
    router === 'bendpoint'
      ? fanPlaces(
          wanted === undefined
            ? connections
            : connections.filter((connection) => wanted.has(connection.id)),
        )
      : new Map<string, number>();
  if (wanted !== undefined) {
    for (const connection of connections) {
      if (!wanted.has(connection.id)) {
        routed.set(connection.id, connection.points);
      }
    }
  }
  const byId = new Map(connections.map((connection) => [connection.id, connection]));

  const ready = (id: string) => objectsById.has(id) || routed.has(id) || !byId.has(id);
  const reference = (id: string): Point | undefined => {
    // Every anchor on an object has the centre of the object as its reference point.
    const object = objectsById.get(id);
    if (object !== undefined) {
      return centre(object.bounds);
    }
    const points = routed.get(id);
    return points === undefined || points.length === 0 ? undefined : lineAnchor(points).reference;
  };
  const remoteBounds = (id: string): Bounds | undefined =>
    objectsById.get(id)?.bounds ?? boxAround(routed.get(id) ?? []);
  const anchor = (id: string, remote: string): Anchor | undefined => {
    const object = objectsById.get(id);
    if (object !== undefined) {
      const { anchor: kind } = object.figure;
      return kind.kind === 'ellipse'
        ? ellipseAnchor(object.bounds)
        : orthogonalAnchor(object.bounds, kind.corner, remoteBounds(remote));
    }
    const points = routed.get(id);
    return points === undefined || points.length === 0 ? undefined : lineAnchor(points);
  };
  const route = (connection: SceneConnection) => {
    const source = anchor(connection.sourceId, connection.targetId);
    const target = anchor(connection.targetId, connection.sourceId);
    const from = reference(connection.sourceId);
    const to = reference(connection.targetId);
    if (source === undefined || target === undefined || from === undefined || to === undefined) {
      routed.set(connection.id, []);
      return;
    }
    const sourceObject = objectsById.get(connection.sourceId);
    const targetObject = objectsById.get(connection.targetId);
    if (router === 'manhattan' && sourceObject !== undefined && targetObject !== undefined) {
      // Manhattan routes leave out the bendpoints; their ends aim at each other's reference.
      const [start, end] = connectionPoints(source, target, []);
      if (start !== undefined && end !== undefined) {
        routed.set(
          connection.id,
          manhattanPoints(sourceObject.bounds, start, targetObject.bounds, end),
        );
        return;
      }
    }
    const bendpoints = bendpointsBetween(from, to, connection.bendpoints);
    const points = connectionPoints(source, target, bendpoints);
    const place = places.get(connection.id);
    const [start, end] = points;
    if (place !== undefined && points.length === 2 && start !== undefined && end !== undefined) {
      const bend = fanBend(start, end, place);
      routed.set(connection.id, bend === undefined ? points : [start, bend, end]);
      return;
    }
    routed.set(connection.id, points);
  };

  let pending =
    wanted === undefined
      ? [...connections]
      : connections.filter((connection) => wanted.has(connection.id));
  while (pending.length > 0) {
    const waiting = pending.filter(
      (connection) => !(ready(connection.sourceId) && ready(connection.targetId)),
    );
    const waits = new Set(waiting);
    for (const connection of pending) {
      if (!waits.has(connection)) {
        route(connection);
      }
    }
    if (waiting.length === pending.length) {
      // Connections that wait on each other in a circle have no route.
      for (const connection of waiting) {
        routed.set(connection.id, []);
      }
      break;
    }
    pending = waiting;
  }
  return connections.map((connection) => {
    if (wanted !== undefined && !wanted.has(connection.id)) {
      return connection;
    }
    const source = remoteBounds(connection.sourceId);
    const target = remoteBounds(connection.targetId);
    return {
      ...connection,
      points: routed.get(connection.id) ?? [],
      ends: {
        ...(source === undefined ? {} : { source }),
        ...(target === undefined ? {} : { target }),
      },
    };
  });
}

/**
 * The connections to route with some: the others of their fans, whose places may change with
 * them, and what is attached to any of those.
 */
function withFans(
  connections: readonly SceneConnection[],
  only: ReadonlySet<string>,
): ReadonlySet<string> {
  const keys = new Set(
    connections
      .filter((connection) => only.has(connection.id))
      .map((connection) => fanKey(connection)),
  );
  const wanted = new Set(only);
  for (const connection of connections) {
    if (keys.has(fanKey(connection))) {
      wanted.add(connection.id);
    }
  }
  let size = 0;
  while (wanted.size !== size) {
    size = wanted.size;
    for (const connection of connections) {
      if (wanted.has(connection.sourceId) || wanted.has(connection.targetId)) {
        wanted.add(connection.id);
      }
    }
  }
  return wanted;
}

/**
 * The order in which Archi's diagram editor adds the figures of a view's connections to its
 * connection layer, which orders a fan (GEF's AbstractGraphicalEditPart.refresh, rebuilt from its
 * behaviour): every object after its children, with its source connections and then its target
 * connections, each in their own order; a connection, once both its ends are there, adds the
 * connections attached to it in the same way. Without `targetConnections`, the connections that
 * end on a component come in the order of the view.
 */
export function connectionLayerOrder(view: ViewInput): Map<string, number> {
  const sources = new Map<string, readonly string[]>();
  const targets = new Map<string, string[]>();
  const listed = new Map<string, readonly string[]>();
  const collect = (owner: string, list: readonly ViewConnection[] | undefined) => {
    sources.set(
      owner,
      (list ?? []).map((connection) => connection.id),
    );
    for (const connection of list ?? []) {
      if (connection.target !== undefined) {
        const ending = targets.get(connection.target);
        if (ending === undefined) {
          targets.set(connection.target, [connection.id]);
        } else {
          ending.push(connection.id);
        }
      }
      if (connection.targetConnections !== undefined) {
        listed.set(connection.id, connection.targetConnections);
      }
      collect(connection.id, connection.sourceConnections);
    }
  };
  const read = (nodes: readonly ViewNode[] | undefined) => {
    for (const node of nodes ?? []) {
      if (node.targetConnections !== undefined) {
        listed.set(node.id, node.targetConnections);
      }
      collect(node.id, node.sourceConnections);
      read(node.children);
    }
  };
  read(view.children);
  /** The connections that end on a component: as it lists them, then any it does not list. */
  const targetsOf = (id: string) => {
    const ending = targets.get(id) ?? [];
    const endingHere = new Set(ending);
    const own = new Set((listed.get(id) ?? []).filter((each) => endingHere.has(each)));
    return [...own, ...ending.filter((each) => !own.has(each))];
  };

  const order = new Map<string, number>();
  const ends = new Map<string, number>();
  const refresh = (id: string) => {
    for (const each of sources.get(id) ?? []) {
      attach(each);
    }
    for (const each of targetsOf(id)) {
      attach(each);
    }
  };
  const attach = (id: string) => {
    if (!order.has(id)) {
      order.set(id, order.size);
    }
    const count = (ends.get(id) ?? 0) + 1;
    ends.set(id, count);
    if (count === 2) {
      refresh(id);
    }
  };
  const visit = (nodes: readonly ViewNode[] | undefined) => {
    for (const node of nodes ?? []) {
      visit(node.children);
      refresh(node.id);
    }
  };
  visit(view.children);
  return order;
}

/** Whether the view draws a connection: not hidden, with a route of two points or more. */
const isDrawn = (connection: SceneConnection) =>
  !connection.hidden && connection.points.length >= 2;

/** Whether two routes are the same points. */
const samePoints = (a: readonly Point[], b: readonly Point[]) =>
  a === b ||
  (a.length === b.length &&
    a.every((point, index) => {
      const other = b[index];
      return other?.x === point.x && other.y === point.y;
    }));

/** The box around a route, to tell whether two routes can cross at all. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function boxOf(points: readonly Point[]): Box {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom };
}

/** A pixel more on every side, for the rounding of a crossing to whole pixels. */
const meets = (a: Box, b: Box) =>
  a.left <= b.right + 1 && b.left <= a.right + 1 && a.top <= b.bottom + 1 && b.top <= a.bottom + 1;

/**
 * The lines that the connections draw along their routes, with curves and with jumps over the
 * other connections the view draws. A connection whose line stays the same stays the same object.
 *
 * With `previous`, the connections before a change whose lines were drawn: only the lines that the
 * change can alter are worked out again (performance plan, E3). Those are the lines of the
 * connections whose routes changed, came, or went, and of those whose routes meet the box of such
 * a route before or after the change; a jump lies where two routes cross, so no other line can
 * gain or lose one. The result is the same as without `previous`.
 */
export function drawnLines(
  connections: readonly SceneConnection[],
  previous?: readonly SceneConnection[],
): SceneConnection[] {
  const drawn = connections.filter(isDrawn);
  let redrawn: ((connection: SceneConnection) => boolean) | undefined;
  if (previous !== undefined) {
    const before = new Map(previous.map((connection) => [connection.id, connection]));
    const changed = new Set<string>();
    const regions: Box[] = [];
    for (const connection of connections) {
      const earlier = before.get(connection.id);
      before.delete(connection.id);
      if (
        earlier !== undefined &&
        isDrawn(earlier) === isDrawn(connection) &&
        samePoints(earlier.points, connection.points)
      ) {
        continue;
      }
      changed.add(connection.id);
      for (const route of [earlier, connection]) {
        if (route !== undefined && isDrawn(route)) {
          regions.push(boxOf(route.points));
        }
      }
    }
    // The connections that went.
    for (const gone of before.values()) {
      if (isDrawn(gone)) {
        regions.push(boxOf(gone.points));
      }
    }
    redrawn = (connection) => {
      if (changed.has(connection.id)) {
        return true;
      }
      if (regions.length === 0) {
        return false;
      }
      const box = boxOf(connection.points);
      return regions.some((region) => meets(region, box));
    };
  }
  return connections.map((connection) => {
    if (connection.hidden || connection.points.length < 2) {
      return connection.line.length === 0 ? connection : { ...connection, line: [] };
    }
    if (redrawn !== undefined && !redrawn(connection)) {
      return connection;
    }
    const line = connectionLine(
      connection.points,
      drawn.filter((other) => other !== connection).map((other) => other.points),
    );
    const unchanged =
      line.length === connection.line.length &&
      line.every((point, index) => {
        const before = connection.line[index];
        return before?.x === point.x && before.y === point.y;
      });
    return unchanged ? connection : { ...connection, line };
  });
}

/**
 * The connections that Archi hides because one end is nested in the other
 * (`DiagramModelUtils.shouldBeHiddenConnection`): between an object and its direct parent, a plain
 * connection always and a relationship's when the ARM settings hide its type, nothing when they do
 * not use nested connections; and a connection whose source, or else its target, is a hidden
 * connection.
 */
export function hiddenConnections(
  objects: readonly SceneObject[],
  connections: readonly SceneConnection[],
  arm: ArmSettings = DEFAULT_ARM_SETTINGS,
): Set<string> {
  const parents = new Map(objects.map((object) => [object.id, object.parentId]));
  const byId = new Map(connections.map((connection) => [connection.id, connection]));
  const hidden = new Set<string>();
  const visiting = new Set<string>();
  const isHidden = (connection: SceneConnection): boolean => {
    if (hidden.has(connection.id)) {
      return true;
    }
    if (visiting.has(connection.id)) {
      return false;
    }
    visiting.add(connection.id);
    const { sourceId, targetId } = connection;
    const nested =
      parents.has(sourceId) &&
      parents.has(targetId) &&
      (parents.get(targetId) === sourceId || parents.get(sourceId) === targetId);
    const source = byId.get(sourceId);
    const target = byId.get(targetId);
    const result =
      (nested && hidesNestedConnection(arm, connection.relationshipClass)) ||
      (source !== undefined && isHidden(source)) ||
      (source === undefined && target !== undefined && isHidden(target));
    if (result) {
      hidden.add(connection.id);
    }
    return result;
  };
  connections.forEach(isHidden);
  return hidden;
}

/**
 * The grey of a disabled draw2d shape (ColorConstants.buttonDarker), which a faded connection takes.
 * The image that Archi 5.5 drew on Windows of the kitchen sink's viewpoint view shows the value
 * (`da6638ac:tests/gui/fixtures/archi-5.5/kitchen-sink/id-view-viewpoint.png`); the one that Archi
 * 5.12.1 drew on Linux has `#acacab` there (#312).
 */
const GHOSTED_LINE = '#a0a0a0';

/**
 * The ArchiMate connections that the viewpoint does not allow: their relationship type, or an end
 * that is not allowed, recursively for ends that are connections themselves.
 */
function ghostedConnections(
  objects: readonly SceneObject[],
  connections: readonly SceneConnection[],
  allowed: (type: string) => boolean,
): Set<string> {
  const objectsById = new Map(objects.map((object) => [object.id, object]));
  const byId = new Map(connections.map((connection) => [connection.id, connection]));
  const result = new Map<string, boolean>();
  const isAllowed = (id: string): boolean => {
    const object = objectsById.get(id);
    if (object !== undefined) {
      return object.elementClass === undefined || allowed(object.elementClass);
    }
    const connection = byId.get(id);
    if (connection?.relationshipClass === undefined) {
      return true;
    }
    const known = result.get(id);
    if (known !== undefined) {
      return known;
    }
    result.set(id, true);
    const value =
      allowed(connection.relationshipClass) &&
      isAllowed(connection.sourceId) &&
      isAllowed(connection.targetId);
    result.set(id, value);
    return value;
  };
  return new Set(
    connections
      .filter(
        (connection) => connection.relationshipClass !== undefined && !isAllowed(connection.id),
      )
      .map((connection) => connection.id),
  );
}

/** How a view routes its connections (`connectionRouterType` of ArchimateDiagramModel). */
export type Router = 'bendpoint' | 'manhattan';

/** The router of a view: Manhattan for 2; the others, including the shortest path router that Archi no longer offers, along the bendpoints. */
export function routerOf(view: ViewInput): Router {
  return view.connectionRouterType === 2 ? 'manhattan' : 'bendpoint';
}

/** The scene of a view, with the concepts it shows. */
export function buildScene(
  view: ViewInput,
  concepts: ReadonlyMap<string, SceneConcept>,
  measure: TextMeasure,
  resources: SceneResources = {},
): Scene {
  const objects: SceneObject[] = [];
  const viewConnections: (readonly [ViewConnection, string])[] = [];
  const hideJunctionArrows = new Set<string>();
  const collect = (connections: readonly ViewConnection[] | undefined, owner: string) => {
    for (const connection of connections ?? []) {
      viewConnections.push([connection, owner]);
      collect(connection.sourceConnections, connection.id);
    }
  };
  // Archi ghosts what the viewpoint of an ArchiMate view does not allow
  // (VIEWPOINTS_GHOST_DIAGRAM_ELEMENTS, on by default; ViewpointManager.isAllowedDiagramModelComponent).
  const viewpoint =
    view.eClass === undefined || view.eClass === 'ArchimateDiagramModel'
      ? getViewpoint(view.viewpoint)
      : undefined;
  const allowed = (type: string) =>
    viewpoint === undefined || isAllowedConcept(viewpoint, type as ConceptType);
  let legendConcepts: readonly LegendConcept[] | undefined;
  const context: ObjectContext = {
    concepts,
    images: resources.images ?? new Map(),
    views: resources.views ?? new Map(),
    labels: resources.labels ?? new Map(),
    measure,
    allowed,
    legendConcepts: () => {
      if (!isArchimateView(view)) {
        return undefined;
      }
      legendConcepts ??= viewConcepts(view, concepts);
      return legendConcepts;
    },
    fillColours: resources.fillColours ?? {},
  };
  const visit = (nodes: readonly ViewNode[] | undefined, parent: SceneObject | undefined) => {
    for (const node of nodes ?? []) {
      const object = sceneObject(node, parent, context);
      objects.push(object);
      const hidesArrows = node.features?.some(
        (feature) => feature.name === 'hideJunctionArrows' && feature.value === 'true',
      );
      if (object.elementClass === 'Junction' && hidesArrows === true) {
        hideJunctionArrows.add(node.id);
      }
      collect(node.sourceConnections, node.id);
      visit(node.children, object);
    }
  };
  visit(view.children, undefined);
  const layer = connectionLayerOrder(view);
  const unrouted = viewConnections.map(([connection, owner]) => {
    const unroutedConnection = sceneConnection(
      connection,
      owner,
      concepts,
      hideJunctionArrows,
      measure,
      context.labels,
    );
    const layerOrder = layer.get(connection.id);
    return layerOrder === undefined ? unroutedConnection : { ...unroutedConnection, layerOrder };
  });
  const arm = resources.arm ?? DEFAULT_ARM_SETTINGS;
  const hidden = hiddenConnections(objects, unrouted, arm);
  const ghosted = ghostedConnections(objects, unrouted, allowed);
  const router = routerOf(view);
  const connections = drawnLines(
    routeConnections(
      objects,
      unrouted.map((connection) =>
        ghosted.has(connection.id)
          ? {
              ...connection,
              hidden: hidden.has(connection.id),
              lineColour: GHOSTED_LINE,
              ...(connection.label === undefined
                ? {}
                : { label: { ...connection.label, colour: GHOSTED_LINE, ghosted: true } }),
            }
          : { ...connection, hidden: hidden.has(connection.id) },
      ),
      undefined,
      router,
    ),
  );
  return {
    viewId: view.id,
    router,
    objects,
    connections,
    placeholders: objects.filter((object) => object.figure.fidelity === 'placeholder').length,
    measure,
    arm,
  };
}

/**
 * The scene with an object at other absolute bounds, its figure and label drawn again for the new
 * size. Nothing else changes: the caller moves what is nested in it and routes the connections.
 */
export function resizedObject(scene: Scene, id: string, bounds: Bounds): Scene {
  return {
    ...scene,
    objects: scene.objects.map((object) => {
      if (object.id !== id) {
        return object;
      }
      const size = { width: bounds.width, height: bounds.height };
      const figure = drawFigure(
        { ...object.drawing, bounds: { x: 0, y: 0, ...size } },
        scene.measure,
      );
      return {
        ...object,
        bounds,
        figure,
        label:
          figure.label === undefined
            ? []
            : layoutLabel(object.text, figure.label, object.style.font, scene.measure),
      };
    }),
  };
}

/** The scene with an object and everything nested in it moved, and the connections routed again. */
export function moveObject(scene: Scene, id: string, dx: number, dy: number): Scene {
  return moveObjects(scene, [id], dx, dy);
}

/**
 * The scene with objects, and what is nested in them, moved by the same distance, in one pass:
 * their connections routed once and the lines drawn once (performance plan, E4). None of the
 * objects may be nested in another of them, which would move it twice.
 */
export function moveObjects(scene: Scene, ids: readonly string[], dx: number, dy: number): Scene {
  const moved = new Set(ids);
  for (const object of scene.objects) {
    if (object.parentId !== undefined && moved.has(object.parentId)) {
      moved.add(object.id);
    }
  }
  const objects = scene.objects.map((object) =>
    moved.has(object.id)
      ? {
          ...object,
          bounds: { ...object.bounds, x: object.bounds.x + dx, y: object.bounds.y + dy },
        }
      : object,
  );
  // Only the connections on a moved object, and those on them, get another route.
  const affected = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const connection of scene.connections) {
      const touches = (end: string) => moved.has(end) || affected.has(end);
      if (
        !affected.has(connection.id) &&
        (touches(connection.sourceId) || touches(connection.targetId))
      ) {
        affected.add(connection.id);
        grew = true;
      }
    }
  }
  return {
    ...scene,
    objects,
    connections: drawnLines(
      routeConnections(objects, scene.connections, affected, scene.router),
      scene.connections,
    ),
  };
}

/**
 * The scene with a new connection, routed; hidden if Archi hides it. The other connections stay
 * the same objects: none of them can end on the new one yet.
 */
export function addConnection(
  scene: Scene,
  connection: Omit<SceneConnection, 'points' | 'line' | 'hidden'>,
): Scene {
  const added = { ...connection, points: [], line: [], hidden: false };
  const hidden = hiddenConnections(scene.objects, [...scene.connections, added], scene.arm).has(
    connection.id,
  );
  const connections = [...scene.connections, { ...added, hidden }];
  return {
    ...scene,
    connections: drawnLines(
      routeConnections(scene.objects, connections, new Set([connection.id]), scene.router),
    ),
  };
}

/** The extent of a scene: the box around all objects and routes. */
export function sceneExtent(scene: Scene): Bounds {
  const boxes = [
    ...scene.objects.map((object) => object.bounds),
    ...scene.connections.flatMap((connection) => {
      const box = boxAround(connection.points);
      return box === undefined ? [] : [box];
    }),
  ];
  if (boxes.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

/**
 * The reference points of a connection's ends, from which its bendpoints are offsets: the centre
 * of an object, or the middle of a connection (draw2d's RelativeBendpoint with Archi's anchors).
 */
export function endReferences(
  scene: Scene,
  connection: SceneConnection,
): { readonly from: Point; readonly to: Point } | undefined {
  const reference = (id: string): Point | undefined => {
    const object = scene.objects.find((each) => each.id === id);
    if (object !== undefined) {
      return centre(object.bounds);
    }
    const points = scene.connections.find((each) => each.id === id)?.points ?? [];
    return points.length === 0 ? undefined : lineAnchor(points).reference;
  };
  const from = reference(connection.sourceId);
  const to = reference(connection.targetId);
  return from === undefined || to === undefined ? undefined : { from, to };
}

/**
 * The bendpoint at a point of the model, as offsets from the reference points of the ends, in
 * whole units (ManualBendpointEditPolicy: `d1 = p - srcRef`, `d2 = p - tgtRef`).
 */
export function bendpointFrom(from: Point, to: Point, at: Point): Bendpoint {
  const x = Math.round(at.x);
  const y = Math.round(at.y);
  return { startX: x - from.x, startY: y - from.y, endX: x - to.x, endY: y - to.y };
}

/**
 * The scene with other bendpoints of a connection: it is routed again, and so are the connections
 * attached to it, whose ends follow its middle.
 */
export function withBendpoints(
  scene: Scene,
  connectionId: string,
  bendpoints: readonly Bendpoint[],
): Scene {
  const affected = new Set([connectionId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const connection of scene.connections) {
      if (
        !affected.has(connection.id) &&
        (affected.has(connection.sourceId) || affected.has(connection.targetId))
      ) {
        affected.add(connection.id);
        grew = true;
      }
    }
  }
  const connections = scene.connections.map((connection) =>
    connection.id === connectionId ? { ...connection, bendpoints } : connection,
  );
  return {
    ...scene,
    connections: drawnLines(
      routeConnections(scene.objects, connections, affected, scene.router),
      scene.connections,
    ),
  };
}
