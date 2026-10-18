// Writes a model in the Open Group Exchange Format 3.1 exactly as Archi's exporter does. Ported
// from Archi (MIT, see THIRD_PARTY_NOTICES.md):
//   org.opengroup.archimate.xmlexchange/…/XMLModelExporter.java   the order and form of everything
//   org.opengroup.archimate.xmlexchange/…/XMLExchangeUtils.java   getNegativeOffsetForDiagram
//   com.archimatetool.editor/…/model/DiagramModelUtils.java       absolute bounds and bendpoints
//   com.archimatetool.editor/…/ui/ColorFactory.java               the default fill and line colours
//
// What the format cannot hold is left out, as Archi leaves it out: sketch and canvas views, every
// specialization of a concept but its first (written as the property `specialization`), images,
// figures, text alignment and position, gradients, line styles, features, the properties of
// folders, groups, notes, and connections, and the documentation of connections. An ID that
// starts with a digit gets Archi's prefix `id-`, which the XSD's NCName requires.
//
// Deviations: Archi writes the font of the platform for an object without one (Segoe UI 9 on
// Windows); WebArchi writes Archi's default view font on Windows unless told another one. Archi's
// option to copy the XSD files next to the file has no counterpart: a browser downloads one file.

import {
  ARCHI_ID_PREFIX,
  DEFAULT_VIEW_FONT,
  featureInteger,
  isElementType,
  isRelationshipType,
  parseFontData,
  visitModel,
  type ArchimateDiagramModel,
  type ArchimateModel,
  type Folder,
  type FontData,
  type ModelObject,
} from '@webarchi/core';
import {
  absoluteBounds,
  bendpointPositions,
  defaultFillColour,
  defaultLineColour,
  parseColour,
  type Bounds,
  type Point,
  type Rgb,
} from '@webarchi/notation';

import { element, writeXml, type XmlOut } from '../xml/write.ts';
import {
  ARCHIMATE3_NAMESPACE,
  ARCHIMATE3_SCHEMA_LOCATION,
  DC_NAMESPACE,
  DC_SCHEMA_LOCATION,
  DUBLIN_CORE_TERMS,
  XSI_NAMESPACE,
  conceptNameOf,
  viewpointNameOf,
  type DublinCoreTerm,
} from './globals.ts';

export interface ExchangeExportOptions {
  /** Whether to write the folders as `organizations` ("Include Folder Organization"). */
  readonly organizations?: boolean;
  /** The language code of `xml:lang` on every text, such as `en`; none when not given. */
  readonly language?: string;
  /** The Dublin Core metadata; only the terms with a value are written. */
  readonly metadata?: Partial<Readonly<Record<DublinCoreTerm, string>>>;
  /** The font of objects without one of their own; Archi's default view font on Windows. */
  readonly defaultFont?: FontData;
  /** The line separator; CRLF, as JDOM writes on every platform. */
  readonly lineSeparator?: '\r\n' | '\n';
}

type Fields = Readonly<Record<string, unknown>>;

/** What a diagram component has in the exporter: its fields, class, and place in the view. */
interface Placed {
  readonly object: Fields & { readonly eClass: string; readonly id: string };
  readonly bounds: Bounds;
  /** The absolute bounds. */
  readonly absolute: Bounds;
  readonly parent: Placed | undefined;
}

const DEFAULT_BOUNDS: Bounds = { x: 0, y: 0, width: -1, height: -1 };

const ELEMENT_FOLDERS = [
  'strategy',
  'business',
  'application',
  'technology',
  'motivation',
  'implementation_migration',
  'other',
] as const;

const ACCESS_TYPE_NAMES: Readonly<Record<number, string>> = {
  1: 'Read',
  3: 'ReadWrite',
  2: 'Access',
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Archi's `checkID`: the prefix `id-` before an ID that starts with a digit. */
export function exchangeId(id: string): string {
  return /^\p{Nd}/u.test(id) ? `${ARCHI_ID_PREFIX}${id}` : id;
}

function boundsOf(object: Fields): Bounds {
  const bounds = object.bounds as Bounds | undefined;
  return bounds ?? DEFAULT_BOUNDS;
}

function isArchimateObject(object: Fields): boolean {
  return object.eClass === 'DiagramModelArchimateObject';
}

function isConnection(object: Fields): boolean {
  return (
    object.eClass === 'DiagramModelConnection' ||
    object.eClass === 'DiagramModelArchimateConnection'
  );
}

function childrenOf(object: Fields): readonly Fields[] {
  return (object.children as readonly Fields[] | undefined) ?? [];
}

/** The concepts of a folder and its sub-folders: its own first (`getElements`). */
function folderContents(folder: Folder, list: ModelObject[]): void {
  for (const object of folder.elements) {
    list.push(object);
  }
  for (const sub of folder.folders) {
    folderContents(sub, list);
  }
}

class Exporter {
  readonly #model: ArchimateModel;
  readonly #options: ExchangeExportOptions;
  readonly #font: FontData;
  #propertyDefinitions = new Map<string, string>();
  #offset: Point = { x: 0, y: 0 };
  #placed = new Map<string, Placed>();

  constructor(model: ArchimateModel, options: ExchangeExportOptions) {
    this.#model = model;
    this.#options = options;
    this.#font = options.defaultFont ?? DEFAULT_VIEW_FONT;
  }

  #hasMetadata(): boolean {
    return DUBLIN_CORE_TERMS.some((term) => (this.#options.metadata?.[term] ?? '') !== '');
  }

  write(): string {
    const hasMetadata = this.#hasMetadata();
    // JDOM writes the element's own namespace first, then the others sorted by their prefix
    // (NamespaceStack.pushStack): dc before xsi.
    const attributes: [string, string][] = [
      ['xmlns', ARCHIMATE3_NAMESPACE],
      ...(hasMetadata ? [['xmlns:dc', DC_NAMESPACE] as [string, string]] : []),
      ['xmlns:xsi', XSI_NAMESPACE],
    ];
    let schemaLocation = `${ARCHIMATE3_NAMESPACE} ${ARCHIMATE3_SCHEMA_LOCATION}`;
    if (hasMetadata) {
      schemaLocation += ` ${DC_NAMESPACE} ${DC_SCHEMA_LOCATION}`;
    }
    attributes.push(['xsi:schemaLocation', schemaLocation]);
    attributes.push(['identifier', exchangeId(this.#model.id)]);
    const root = element('model', attributes);

    this.#propertyDefinitions = this.#uniquePropertyKeys();
    this.#text(this.#model.name, root, 'name', true);
    this.#text(this.#model.purpose, root, 'documentation', false);
    this.#properties(this.#model as unknown as Fields, root);
    if (hasMetadata) {
      this.#metadata(root);
    }
    this.#elements(root);
    this.#relationships(root);
    if (this.#options.organizations === true) {
      this.#organizations(root);
    }
    this.#propertyDefinitionsElement(root);
    this.#views(root);
    return writeXml(root, this.#options.lineSeparator ?? '\r\n');
  }

  // ========================================= Text ======================================

  #withLanguage(out: XmlOut, value: string): void {
    out.text = value;
    if (this.#options.language !== undefined) {
      out.attributes.push(['xml:lang', this.#options.language]);
    }
  }

  /** `writeTextToElement`: a child with the text, always when mandatory, else when not empty. */
  #text(value: unknown, parent: XmlOut, name: string, mandatory: boolean): void {
    const content = text(value);
    if (mandatory || content !== '') {
      const child = element(name);
      parent.children.push(child);
      this.#withLanguage(child, content);
    }
  }

  // ========================================= Metadata ======================================

  #metadata(root: XmlOut): void {
    const metadata = element('metadata');
    root.children.push(metadata);
    metadata.children.push({ ...element('schema'), text: 'Dublin Core' });
    metadata.children.push({ ...element('schemaversion'), text: '1.1' });
    for (const term of DUBLIN_CORE_TERMS) {
      const value = this.#options.metadata?.[term] ?? '';
      if (value !== '') {
        metadata.children.push({ ...element(`dc:${term}`), text: value });
      }
    }
  }

  // ========================================= Concepts ======================================

  #folder(type: string): Folder | undefined {
    return this.#model.folders.find((folder) => folder.type === type);
  }

  #elements(root: XmlOut): void {
    const elements = element('elements');
    for (const type of ELEMENT_FOLDERS) {
      const folder = this.#folder(type);
      if (folder === undefined) {
        continue;
      }
      const list: ModelObject[] = [];
      folderContents(folder, list);
      for (const object of list) {
        if (isElementType(object.eClass)) {
          this.#element(object as unknown as Fields, elements);
        }
      }
    }
    if (elements.children.length > 0) {
      root.children.push(elements);
    }
  }

  #element(concept: Fields, parent: XmlOut): void {
    const out = element('element', [
      ['identifier', exchangeId(text(concept.id))],
      ['xsi:type', conceptNameOf(text(concept.eClass), text(concept.type)) ?? ''],
    ]);
    parent.children.push(out);
    this.#text(concept.name, out, 'name', true);
    this.#text(concept.documentation, out, 'documentation', false);
    this.#properties(concept, out);
  }

  #relationships(root: XmlOut): void {
    const relationships = element('relationships');
    const folder = this.#folder('relations');
    if (folder !== undefined) {
      const list: ModelObject[] = [];
      folderContents(folder, list);
      for (const object of list) {
        if (isRelationshipType(object.eClass)) {
          this.#relationship(object as unknown as Fields, relationships);
        }
      }
    }
    if (relationships.children.length > 0) {
      root.children.push(relationships);
    }
  }

  #relationship(relationship: Fields, parent: XmlOut): void {
    const eClass = text(relationship.eClass);
    const out = element('relationship', [
      ['identifier', exchangeId(text(relationship.id))],
      ['source', exchangeId(text(relationship.source))],
      ['target', exchangeId(text(relationship.target))],
      ['xsi:type', conceptNameOf(eClass) ?? ''],
    ]);
    parent.children.push(out);
    if (eClass === 'InfluenceRelationship') {
      const strength = text(relationship.strength);
      if (strength !== '') {
        out.attributes.push(['modifier', strength]);
      }
    } else if (eClass === 'AccessRelationship') {
      const accessType = typeof relationship.accessType === 'number' ? relationship.accessType : 0;
      out.attributes.push(['accessType', ACCESS_TYPE_NAMES[accessType] ?? 'Write']);
    } else if (eClass === 'AssociationRelationship') {
      if (relationship.directed === true) {
        out.attributes.push(['isDirected', 'true']);
      }
    }
    this.#text(relationship.name, out, 'name', false);
    this.#text(relationship.documentation, out, 'documentation', false);
    this.#properties(relationship, out);
  }

  // ========================================= Organizations ======================================

  #organizations(root: XmlOut): void {
    const organizations = element('organizations');
    for (const folder of this.#model.folders) {
      if (folder.elements.length > 0 || folder.folders.length > 0) {
        this.#folderItem(folder, organizations);
      }
    }
    if (organizations.children.length > 0) {
      root.children.push(organizations);
    }
  }

  #folderItem(folder: Folder, parent: XmlOut): void {
    const item = element('item');
    parent.children.push(item);
    this.#text(folder.name, item, 'label', false);
    this.#text(folder.documentation, item, 'documentation', false);
    for (const sub of folder.folders) {
      this.#folderItem(sub, item);
    }
    for (const object of folder.elements) {
      // Sketch views are not written (canvas views are not read into a model at all).
      if (object.eClass === 'SketchModel') {
        continue;
      }
      item.children.push(element('item', [['identifierRef', exchangeId(object.id)]]));
    }
  }

  // ========================================= Properties ======================================

  /** `getAllUniquePropertyKeysForModel`: the keys, sorted, with `propid-` and the order found. */
  #uniquePropertyKeys(): Map<string, string> {
    const keys = new Map<string, string>();
    let count = 1;
    const found = { specialization: false };
    visitModel(this.#model, (object) => {
      if (object === this.#model) {
        return;
      }
      if (object.eClass === 'Property') {
        if (!keys.has(object.key)) {
          keys.set(object.key, `propid-${String(count++)}`);
        }
      }
      const profiles = (object as unknown as Fields).profiles;
      if (Array.isArray(profiles) && profiles.length > 0 && object.eClass !== 'ArchimateModel') {
        found.specialization = true;
      }
    });
    if (found.specialization) {
      keys.set('Specialization', 'specialization');
    }
    // A TreeMap of Strings: sorted by UTF-16 code units, as JavaScript compares strings.
    return new Map([...keys].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }

  #properties(owner: Fields, parent: XmlOut): void {
    const properties = element('properties');
    const list = (owner.properties as readonly Fields[] | undefined) ?? [];
    for (const property of list) {
      const key = text(property.key);
      if (key !== '') {
        const reference = this.#propertyDefinitions.get(key);
        if (reference !== undefined) {
          this.#propertyValue(properties, reference, text(property.value));
        }
      }
    }
    const profileIds = owner.profiles;
    if (owner.eClass !== 'ArchimateModel' && Array.isArray(profileIds) && profileIds.length > 0) {
      const primary = this.#model.profiles.find((profile) => profile.id === profileIds[0]);
      if (primary !== undefined) {
        this.#propertyValue(properties, 'specialization', primary.name);
      }
    }
    if (properties.children.length > 0) {
      parent.children.push(properties);
    }
  }

  #propertyValue(properties: XmlOut, reference: string, value: string): void {
    const property = element('property', [['propertyDefinitionRef', reference]]);
    properties.children.push(property);
    const valueElement = element('value');
    property.children.push(valueElement);
    this.#withLanguage(valueElement, value);
  }

  #propertyDefinitionsElement(root: XmlOut): void {
    if (this.#propertyDefinitions.size === 0) {
      return;
    }
    const definitions = element('propertyDefinitions');
    root.children.push(definitions);
    for (const [name, identifier] of this.#propertyDefinitions) {
      const definition = element('propertyDefinition', [
        ['identifier', identifier],
        ['type', 'string'],
      ]);
      definitions.children.push(definition);
      definition.children.push({ ...element('name'), text: name });
    }
  }

  // ========================================= Views ======================================

  #views(root: XmlOut): void {
    const diagramsFolder = this.#folder('diagrams');
    const views: Fields[] = [];
    if (diagramsFolder !== undefined) {
      visitModel(diagramsFolder, (object) => {
        if (object.eClass.endsWith('DiagramModel') || object.eClass === 'SketchModel') {
          views.push(object as unknown as Fields);
        }
      });
    }
    if (views.length === 0) {
      return;
    }
    const viewsElement = element('views');
    root.children.push(viewsElement);
    const diagrams = element('diagrams');
    viewsElement.children.push(diagrams);
    for (const view of views) {
      if (view.eClass === 'ArchimateDiagramModel') {
        this.#placeView(view);
        this.#offset = this.#negativeOffset(view);
        this.#view(view, diagrams);
      }
    }
  }

  #placeView(view: Fields): void {
    this.#placed = placeView(view);
  }

  #bendpoints(connection: Fields): Point[] {
    return absoluteBendpoints(connection, this.#placed);
  }

  #negativeOffset(view: Fields): Point {
    return negativeOffset(view, this.#placed);
  }

  #view(view: Fields, parent: XmlOut): void {
    const out = element('view', [
      ['identifier', exchangeId(text(view.id))],
      ['xsi:type', 'Diagram'],
    ]);
    parent.children.push(out);
    const viewpoint = viewpointNameOf(text(view.viewpoint));
    if (viewpoint !== undefined && viewpoint !== '') {
      out.attributes.push(['viewpoint', viewpoint]);
    }
    this.#text(view.name, out, 'name', true);
    this.#text(view.documentation, out, 'documentation', false);
    this.#properties(view, out);
    for (const child of childrenOf(view)) {
      this.#node(child, out);
    }
    this.#connections(view, out);
  }

  #node(object: Fields, parent: XmlOut): void {
    switch (object.eClass) {
      case 'DiagramModelArchimateObject':
        this.#archimateNode(object, parent);
        break;
      case 'DiagramModelGroup':
        this.#groupNode(object, parent);
        break;
      case 'DiagramModelNote':
        this.#noteNode(object, parent);
        break;
      case 'DiagramModelReference':
        this.#referenceNode(object, parent);
        break;
      default:
        // Images and other objects are not in the format.
        break;
    }
  }

  #boundsAttributes(object: Fields): [string, string][] {
    const placed = this.#placed.get(text(object.id));
    const absolute = placed?.absolute ?? boundsOf(object);
    return [
      ['x', String(absolute.x - this.#offset.x)],
      ['y', String(absolute.y - this.#offset.y)],
      ['w', String(absolute.width)],
      ['h', String(absolute.height)],
    ];
  }

  #archimateNode(object: Fields, parent: XmlOut): void {
    const out = element('node', [
      ['identifier', exchangeId(text(object.id))],
      ['elementRef', exchangeId(text(object.archimateElement))],
      ['xsi:type', 'Element'],
      ...this.#boundsAttributes(object),
    ]);
    parent.children.push(out);
    this.#nodeStyle(object, out);
    for (const child of childrenOf(object)) {
      this.#node(child, out);
    }
  }

  #groupNode(group: Fields, parent: XmlOut): void {
    const out = element('node', [
      ['identifier', exchangeId(text(group.id))],
      ...this.#boundsAttributes(group),
      ['xsi:type', 'Container'],
    ]);
    parent.children.push(out);
    this.#text(group.name, out, 'label', false);
    this.#text(group.documentation, out, 'documentation', false);
    this.#nodeStyle(group, out);
    for (const child of childrenOf(group)) {
      this.#node(child, out);
    }
  }

  #noteNode(note: Fields, parent: XmlOut): void {
    const out = element('node', [
      ['identifier', exchangeId(text(note.id))],
      ['xsi:type', 'Label'],
      ...this.#boundsAttributes(note),
    ]);
    parent.children.push(out);
    this.#text(note.content, out, 'label', false);
    this.#nodeStyle(note, out);
  }

  #referenceNode(reference: Fields, parent: XmlOut): void {
    const out = element('node', [
      ['identifier', exchangeId(text(reference.id))],
      ['xsi:type', 'Label'],
      ...this.#boundsAttributes(reference),
    ]);
    parent.children.push(out);
    // The name of a view reference is the name of the view it references.
    const referenced = this.#viewById(text(reference.referencedModel));
    this.#text(referenced?.name, out, 'label', false);
    this.#nodeStyle(reference, out);
    // Only references to ArchiMate views are written; one to a sketch or canvas is a label.
    if (referenced?.eClass === 'ArchimateDiagramModel') {
      out.children.push(element('viewRef', [['ref', exchangeId(text(referenced.id))]]));
    }
  }

  #viewById(id: string): Fields | undefined {
    let found: Fields | undefined;
    const diagrams = this.#folder('diagrams');
    if (diagrams !== undefined && id !== '') {
      visitModel(diagrams, (object) => {
        if (found === undefined && (object as unknown as Fields).id === id) {
          found = object as unknown as Fields;
        }
      });
    }
    return found;
  }

  // ========================================= Styles ======================================

  #nodeStyle(object: Fields, parent: XmlOut): void {
    const style = element('style');
    parent.children.push(style);
    const fill =
      parseJavaColour(object.fillColor) ??
      parseColour(defaultFillColour(this.#colourClass(object)));
    if (fill !== undefined) {
      style.children.push(colourElement('fillColor', fill, numberOr(object.alpha, 255)));
    }
    this.#lineColour(object, style, featureInteger(object, 'lineAlpha', 255));
    style.children.push(this.#fontElement(object));
  }

  /** The class whose default colour an object has: its element's class for an element. */
  #colourClass(object: Fields): string {
    if (isArchimateObject(object)) {
      const element = this.#conceptClass(text(object.archimateElement));
      return element ?? 'DiagramModelArchimateObject';
    }
    if (object.eClass === 'DiagramModelArchimateConnection') {
      return 'DiagramModelArchimateConnection';
    }
    return text(object.eClass);
  }

  #conceptClasses: Map<string, string> | undefined;

  #conceptClass(id: string): string | undefined {
    if (this.#conceptClasses === undefined) {
      const classes = new Map<string, string>();
      for (const folder of this.#model.folders) {
        visitModel(folder, (object) => {
          const fields = object as unknown as Fields;
          if (typeof fields.id === 'string') {
            classes.set(fields.id, object.eClass);
          }
        });
      }
      this.#conceptClasses = classes;
    }
    return this.#conceptClasses.get(id);
  }

  #lineColour(object: Fields, style: XmlOut, alpha: number | undefined): void {
    const colour =
      parseJavaColour(object.lineColor) ??
      parseColour(defaultLineColour(this.#colourClass(object)));
    if (colour !== undefined) {
      style.children.push(colourElement('lineColor', colour, alpha));
    }
  }

  #fontElement(object: Fields): XmlOut {
    const font = element('font');
    const value = object.font;
    const data = typeof value === 'string' ? parseFontData(value) : this.#font;
    if (data !== undefined) {
      // SWT's FontData.getHeight rounds the height to whole points.
      font.attributes.push(['name', data.name], ['size', String(Math.trunc(0.5 + data.height))]);
      const style = [data.bold ? 'bold' : '', data.italic ? 'italic' : '']
        .filter((part) => part !== '')
        .join(' ');
      if (style !== '') {
        font.attributes.push(['style', style]);
      }
    }
    font.children.push(
      colourElement('color', parseJavaColour(object.fontColor) ?? BLACK, undefined),
    );
    return font;
  }

  #connections(view: Fields, parent: XmlOut): void {
    visitModel(view as unknown as ModelObject, (object) => {
      const fields = object as unknown as Fields;
      if (fields.eClass === 'DiagramModelArchimateConnection') {
        if (!this.#isNested(fields)) {
          this.#connection(fields, parent);
        }
      } else if (fields.eClass === 'DiagramModelConnection') {
        this.#connection(fields, parent);
      }
    });
  }

  /** `isNestedConnection`: between two element objects of which one is a child of the other. */
  #isNested(connection: Fields): boolean {
    const source = this.#placed.get(text(connection.source));
    const target = this.#placed.get(text(connection.target));
    if (
      source === undefined ||
      target === undefined ||
      !isArchimateObject(source.object) ||
      !isArchimateObject(target.object)
    ) {
      return false;
    }
    return source.parent === target || target.parent === source;
  }

  #connection(connection: Fields, parent: XmlOut): void {
    const attributes: [string, string][] = [['identifier', exchangeId(text(connection.id))]];
    if (connection.eClass === 'DiagramModelArchimateConnection') {
      attributes.push(['relationshipRef', exchangeId(text(connection.archimateRelationship))]);
      attributes.push(['xsi:type', 'Relationship']);
    } else {
      attributes.push(['xsi:type', 'Line']);
    }
    attributes.push(['source', exchangeId(text(connection.source))]);
    attributes.push(['target', exchangeId(text(connection.target))]);
    const out = element('connection', attributes);
    parent.children.push(out);

    const style = element('style');
    out.children.push(style);
    const lineWidth = numberOr(connection.lineWidth, 1) ?? 1;
    if (lineWidth !== 1) {
      style.attributes.push(['lineWidth', String(lineWidth)]);
    }
    this.#lineColour(connection, style, undefined);
    style.children.push(this.#fontElement(connection));

    // Bendpoints are not written for a connection to or from a connection.
    const source = this.#placed.get(text(connection.source));
    const target = this.#placed.get(text(connection.target));
    if (source === undefined || target === undefined) {
      return;
    }
    for (const point of this.#bendpoints(connection)) {
      out.children.push(
        element('bendpoint', [
          ['x', String(point.x - this.#offset.x)],
          ['y', String(point.y - this.#offset.y)],
        ]),
      );
    }
  }
}

/** Every object of a view by its ID, with its absolute bounds and its parent. */
function placeView(view: Fields): Map<string, Placed> {
  const placed = new Map<string, Placed>();
  const place = (object: Fields, parent: Placed | undefined) => {
    const bounds = boundsOf(object);
    const entry: Placed = {
      object: object as Placed['object'],
      bounds,
      absolute: absoluteBounds(bounds, parent === undefined ? [] : [parent.absolute]),
      parent,
    };
    placed.set(text(object.id), entry);
    for (const child of childrenOf(object)) {
      place(child, entry);
    }
  };
  for (const child of childrenOf(view)) {
    place(child, undefined);
  }
  return placed;
}

/** `getAbsoluteBendpointPositions`: none when an end is a connection. */
function absoluteBendpoints(connection: Fields, placed: ReadonlyMap<string, Placed>): Point[] {
  const source = placed.get(text(connection.source));
  const target = placed.get(text(connection.target));
  if (source === undefined || target === undefined) {
    return [];
  }
  return bendpointPositions(
    source.absolute,
    target.absolute,
    (connection.bendpoints as
      readonly { startX: number; startY: number; endX: number; endY: number }[] | undefined) ?? [],
  );
}

/** `getNegativeOffsetForDiagram`: the least x and y of the top objects and all bendpoints, at most 0. */
function negativeOffset(view: Fields, placed: ReadonlyMap<string, Placed>): Point {
  let x = 0;
  let y = 0;
  for (const child of childrenOf(view)) {
    const bounds = boundsOf(child);
    x = Math.min(bounds.x, x);
    y = Math.min(bounds.y, y);
    visitModel(child as unknown as ModelObject, (object) => {
      if (isConnection(object as unknown as Fields)) {
        for (const point of absoluteBendpoints(object as unknown as Fields, placed)) {
          x = Math.min(x, point.x);
          y = Math.min(y, point.y);
        }
      }
    });
  }
  return { x, y };
}

/**
 * The offset that the exporter takes from every position of a view, so that none is negative
 * (`XMLExchangeUtils.getNegativeOffsetForDiagram`).
 */
export function negativeOffsetForDiagram(view: ArchimateDiagramModel): Point {
  const fields = view as unknown as Fields;
  return negativeOffset(fields, placeView(fields));
}

const BLACK: Rgb = { red: 0, green: 0, blue: 0 };

function numberOr(value: unknown, fallback: number): number | undefined {
  return typeof value === 'number' ? value : fallback;
}

/** `ColorFactory.convertStringToRGB`: `#rrggbb` exactly, else nothing. */
function parseJavaColour(value: unknown): Rgb | undefined {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
    ? parseColour(value)
    : undefined;
}

/** `writeRGBAttributes`: r, g, b, and the alpha as a percentage when there is one. */
function colourElement(name: string, rgb: Rgb, alpha: number | undefined): XmlOut {
  const attributes: [string, string][] = [
    ['r', String(rgb.red)],
    ['g', String(rgb.green)],
    ['b', String(rgb.blue)],
  ];
  if (alpha !== undefined) {
    // Math.round(((float)alpha / 255) * 100) in Java's float arithmetic; halves round up.
    const percentage = Math.fround(Math.fround(alpha / 255) * 100);
    attributes.push(['a', String(Math.floor(Math.fround(percentage + 0.5)))]);
  }
  return element(name, attributes);
}

/** The model as an exchange file, as Archi's "Export Model To Open Exchange File" writes it. */
export function writeExchangeXml(
  model: ArchimateModel,
  options: ExchangeExportOptions = {},
): string {
  return new Exporter(model, options).write();
}
