// Reads a model from the Open Group Exchange Format exactly as Archi's importer does. Ported from
// Archi (MIT, see THIRD_PARTY_NOTICES.md):
//   org.opengroup.archimate.xmlexchange/…/XMLModelImporter.java   the reading of everything
//   org.opengroup.archimate.xmlexchange/…/XMLTypeMapper.java      concept and viewpoint names
//   com.archimatetool.editor/…/diagram/ArchimateDiagramModelFactory.java   new diagram objects
//   com.archimatetool.editor/…/model/DiagramModelUtils.java       relative bounds and bendpoints
//   com.archimatetool.model/…/impl/DiagramModelArchimateConnection.java    connect sets the ends
//
// The file is not validated here; validateExchangeXml does that first, as Archi validates before
// it imports. IDs are kept as they are; concepts go to their default folders, and to sub-folders
// that the organizations name; coordinates become relative to the parent again; the attachments
// of a connection become bendpoints at their midpoints; nested connections are added for every
// relationship between an element and an element nested in it that the view does not draw.
//
// Deviations, recorded in the commit summary:
// - a colour, opacity, or font equal to Archi's inbuilt default is stored as nothing, where
//   Archi stores the value that the file states; both look the same, and the model stays as it
//   was exported;
// - a relationship type among the elements, or an element type among the relationships, is
//   refused with the message of an unknown type, where Archi fails with a ClassCastException;
// - a number that is not one is refused with a message, where Archi fails with a
//   NumberFormatException.

import {
  ARCHI_MODEL_VERSION,
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_VIEW_FONT,
  createArchiId,
  createModel,
  createObject,
  defaultFolderType,
  defaultName,
  fontDataString,
  isDefaultViewFont,
  isElementType,
  isRelationshipType,
  newComponent,
  profileByNameAndType,
  putFeature,
  visitModel,
  type ArchimateModel,
  type Feature,
  type FontData,
  type ModelObject,
  type Profile,
} from '@webarchi/core';
import {
  bendpointAt,
  defaultFillColour,
  defaultLineColour,
  relativeBounds,
  type Bounds,
} from '@webarchi/notation';

import {
  XML_NAMESPACE,
  attributeOf,
  childOf,
  childrenOf,
  normaliseText,
  readXml,
  type XmlElement,
} from '../xml/read.ts';
import { ARCHIMATE3_NAMESPACE, XSI_NAMESPACE, conceptClassOf, viewpointIdOf } from './globals.ts';

export interface ExchangeImportOptions {
  /** The language whose texts are taken when a text has several (Archi's locale); `en`. */
  readonly language?: string;
  /** Creates the IDs of new objects: the default folders and the nested connections. */
  readonly newId?: () => string;
}

/** Thrown for a file that cannot be read as a model, with Archi's message. */
export class ExchangeImportError extends Error {
  readonly line: number | undefined;

  constructor(message: string, line?: number) {
    super(message);
    this.name = 'ExchangeImportError';
    this.line = line;
  }
}

// The importer builds the model in place, as Archi does, and returns it as the immutable model.
type Mutable = Record<string, unknown> & { eClass: string; id: string };

interface Node {
  readonly object: Mutable;
  /** The absolute bounds that the file states. */
  readonly absolute: Bounds;
  readonly parent: Node | undefined;
}

const NS = ARCHIMATE3_NAMESPACE;

/** The access types of the format; any other value is Write, Archi's default. */
const ACCESS_TYPES_BY_NAME: ReadonlyMap<string, number> = new Map([
  ['Access', 2],
  ['Read', 1],
  ['ReadWrite', 3],
]);

function list(object: Mutable, feature: string): Mutable[] {
  return object[feature] as Mutable[];
}

function fileNumber(value: string, line: number): number {
  if (!/^[-+]?\d+$/.test(value.trim())) {
    throw new ExchangeImportError(`Not a whole number: "${value}"`, line);
  }
  return Number.parseInt(value, 10);
}

function hasValue(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

class Importer {
  readonly #language: string;
  readonly #newId: () => string;
  readonly #model: Mutable;
  readonly #propertyDefinitions = new Map<string, string>();
  readonly #concepts = new Map<string, Mutable>();
  /** The folder that contains each concept and view. */
  readonly #containers = new Map<Mutable, Mutable>();
  /**
   * The concepts and views of each folder while reading, in order: a Set keeps the order, and
   * moves an object out of a folder of thousands at once (EMF's containment list).
   */
  readonly #contents = new Map<Mutable, Set<Mutable>>();
  readonly #nodes = new Map<string, Node>();
  readonly #connections = new Map<string, Mutable>();
  readonly #diagrams = new Map<string, Mutable>();
  readonly #references = new Map<Mutable, string>();
  readonly #views: Mutable[] = [];
  /** The relationships of each source, in the order their source was set (`getSourceRelationships`). */
  readonly #sourceRelationships = new Map<string, Mutable[]>();

  constructor(options: ExchangeImportOptions) {
    this.#language = options.language ?? 'en';
    this.#newId = options.newId ?? createArchiId;
    this.#model = createModel('', { newId: this.#newId }) as unknown as Mutable;
    this.#model.version = ARCHI_MODEL_VERSION;
  }

  read(root: XmlElement): ArchimateModel {
    if (root.namespace !== NS || root.name !== 'model') {
      throw new ExchangeImportError('The file is not an Open Exchange model.', root.line);
    }
    this.#parsePropertyDefinitions(childOf(root, NS, 'propertyDefinitions'));
    this.#parseRoot(root);
    this.#parseElements(childOf(root, NS, 'elements'));
    this.#parseRelationships(childOf(root, NS, 'relationships'));
    const views = childOf(root, NS, 'views');
    if (views !== undefined) {
      this.#parseViews(childOf(views, NS, 'diagrams'));
    }
    for (const organizations of childrenOf(root, NS, 'organizations')) {
      for (const item of childrenOf(organizations, NS, 'item')) {
        this.#parseItem(item);
      }
    }
    for (const [folder, contents] of this.#contents) {
      folder.elements = [...contents];
    }
    return this.#model as unknown as ArchimateModel;
  }

  // ========================================= Text ======================================

  /** `getChildElementText`: the child in the language, else the first; `undefined` if none. */
  #text(parent: XmlElement, name: string, normalise: boolean): string | undefined {
    const children = childrenOf(parent, NS, name);
    const chosen =
      children.find((child) => attributeOf(child, 'lang', XML_NAMESPACE) === this.#language) ??
      children[0];
    if (chosen === undefined) {
      return undefined;
    }
    return normalise ? normaliseText(chosen.text) : chosen.text;
  }

  // ========================================= Properties ======================================

  #parsePropertyDefinitions(definitions: XmlElement | undefined): void {
    if (definitions === undefined) {
      return;
    }
    for (const definition of childrenOf(definitions, NS, 'propertyDefinition')) {
      const identifier = attributeOf(definition, 'identifier');
      const name = this.#text(definition, 'name', false);
      if (identifier !== undefined && name !== undefined) {
        this.#propertyDefinitions.set(identifier, name);
      }
    }
  }

  #addProperties(owner: Mutable, parent: XmlElement): void {
    const properties = childOf(parent, NS, 'properties');
    if (properties === undefined) {
      return;
    }
    for (const property of childrenOf(properties, NS, 'property')) {
      const reference = attributeOf(property, 'propertyDefinitionRef');
      if (reference === undefined) {
        continue;
      }
      const key = this.#propertyDefinitions.get(reference);
      if (key === undefined) {
        continue;
      }
      const value = this.#text(property, 'value', true) ?? '';
      // Only concepts have specializations (IProfiles); the model's own profiles are the
      // definitions, so a model's "specialization" stays a property, as in Archi.
      if (
        reference === 'specialization' &&
        owner.eClass !== 'ArchimateModel' &&
        Array.isArray(owner.profiles)
      ) {
        this.#addSpecialization(owner, value);
      } else {
        list(owner, 'properties').push(createObject('Property', { key, value }) as never);
      }
    }
  }

  #addSpecialization(concept: Mutable, name: string): void {
    const profiles = this.#model.profiles as Profile[];
    let profile = profileByNameAndType(profiles, name, concept.eClass);
    if (profile === undefined) {
      profile = createObject(
        'Profile',
        { name, conceptType: concept.eClass },
        { newId: this.#newId },
      );
      profiles.push(profile);
    }
    const ids = concept.profiles as string[];
    if (!ids.includes(profile.id)) {
      ids.push(profile.id);
    }
  }

  // ========================================= Model and concepts ======================================

  #parseRoot(root: XmlElement): void {
    const id = attributeOf(root, 'identifier');
    if (id !== undefined) {
      this.#model.id = id;
    }
    const name = this.#text(root, 'name', true);
    if (name !== undefined) {
      this.#model.name = name;
    }
    const documentation = this.#text(root, 'documentation', false);
    if (documentation !== undefined) {
      this.#model.purpose = documentation;
    }
    this.#addProperties(this.#model, root);
  }

  #topFolder(type: string): Mutable {
    const folder = list(this.#model, 'folders').find((candidate) => candidate.type === type);
    if (folder === undefined) {
      throw new Error(`The model has no ${type} folder.`);
    }
    return folder;
  }

  /** `getDefaultFolderForObject`. */
  #defaultFolder(object: Mutable): Mutable {
    return this.#topFolder(defaultFolderType(object.eClass) ?? 'other');
  }

  #addToFolder(folder: Mutable, object: Mutable): void {
    const current = this.#containers.get(object);
    if (current === folder) {
      return;
    }
    if (current !== undefined) {
      this.#contents.get(current)?.delete(object);
    }
    const contents = this.#contents.get(folder) ?? new Set<Mutable>();
    contents.add(object);
    this.#contents.set(folder, contents);
    this.#containers.set(object, folder);
  }

  #createConcept(type: string, kind: 'element' | 'relationship', line: number): Mutable {
    const eClass = conceptClassOf(type);
    const fits =
      eClass !== undefined &&
      (kind === 'element' ? isElementType(eClass) : isRelationshipType(eClass));
    if (!fits) {
      throw new ExchangeImportError(
        kind === 'element'
          ? `Element for type: ${type} not found.`
          : `Relation for type: ${type} not found.`,
        line,
      );
    }
    const concept = createObject(
      eClass as 'BusinessActor',
      {},
      { newId: this.#newId },
    ) as never as Mutable;
    if (type === 'OrJunction') {
      concept.type = 'or';
    }
    return concept;
  }

  #parseElements(elements: XmlElement | undefined): void {
    if (elements === undefined) {
      throw new ExchangeImportError('No Elements found');
    }
    for (const child of childrenOf(elements, NS, 'element')) {
      const type = attributeOf(child, 'type', XSI_NAMESPACE);
      if (type === undefined) {
        continue;
      }
      const element = this.#createConcept(type, 'element', child.line);
      const id = attributeOf(child, 'identifier');
      if (id !== undefined) {
        element.id = id;
      }
      this.#addToFolder(this.#defaultFolder(element), element);
      const name = this.#text(child, 'name', true);
      if (name !== undefined) {
        element.name = name;
      }
      const documentation = this.#text(child, 'documentation', false);
      if (documentation !== undefined) {
        element.documentation = documentation;
      }
      this.#addProperties(element, child);
      this.#concepts.set(element.id, element);
    }
  }

  #parseRelationships(relationships: XmlElement | undefined): void {
    if (relationships === undefined) {
      return;
    }
    const ends: {
      relationship: Mutable;
      source: string | undefined;
      target: string | undefined;
    }[] = [];
    const folder = this.#topFolder('relations');
    for (const child of childrenOf(relationships, NS, 'relationship')) {
      const type = attributeOf(child, 'type', XSI_NAMESPACE);
      if (type === undefined) {
        continue;
      }
      const relationship = this.#createConcept(type, 'relationship', child.line);
      const id = attributeOf(child, 'identifier');
      if (id !== undefined) {
        relationship.id = id;
      }
      this.#addToFolder(folder, relationship);
      const name = this.#text(child, 'name', true);
      if (name !== undefined) {
        relationship.name = name;
      }
      const documentation = this.#text(child, 'documentation', false);
      if (documentation !== undefined) {
        relationship.documentation = documentation;
      }
      this.#addProperties(relationship, child);
      if (relationship.eClass === 'AccessRelationship') {
        const accessType = attributeOf(child, 'accessType');
        if (accessType !== undefined) {
          relationship.accessType = ACCESS_TYPES_BY_NAME.get(accessType) ?? 0;
        }
      } else if (relationship.eClass === 'InfluenceRelationship') {
        const strength = attributeOf(child, 'modifier');
        if (strength !== undefined) {
          relationship.strength = strength;
        }
      } else if (relationship.eClass === 'AssociationRelationship') {
        if (attributeOf(child, 'isDirected')?.toLowerCase() === 'true') {
          relationship.directed = true;
        }
      }
      this.#concepts.set(relationship.id, relationship);
      ends.push({
        relationship,
        source: attributeOf(child, 'source'),
        target: attributeOf(child, 'target'),
      });
    }
    for (const { relationship, source, target } of ends) {
      const sourceConcept = source === undefined ? undefined : this.#concepts.get(source);
      if (sourceConcept === undefined) {
        throw new ExchangeImportError(`Source Concept not found for id: ${String(source)}`);
      }
      const targetConcept = target === undefined ? undefined : this.#concepts.get(target);
      if (targetConcept === undefined) {
        throw new ExchangeImportError(`Target Concept not found for id: ${String(target)}`);
      }
      this.#setEnds(relationship, sourceConcept.id, targetConcept.id);
    }
  }

  // ========================================= Organizations ======================================

  #parseItem(item: XmlElement): void {
    if (!this.#addObjectItemToFolder(item)) {
      this.#subFolder(item, this.#topFolderInHierarchy(item));
    }
    for (const child of childrenOf(item, NS, 'item')) {
      this.#parseItem(child);
    }
  }

  #addObjectItemToFolder(item: XmlElement): boolean {
    const object = this.#itemObject(item);
    if (object === undefined) {
      return false;
    }
    const folder = this.#subFolder(item.parent, this.#defaultFolder(object));
    if (folder !== undefined) {
      this.#addToFolder(folder, object);
    }
    return folder !== undefined;
  }

  #itemObject(item: XmlElement): Mutable | undefined {
    const reference = attributeOf(item, 'identifierRef');
    if (!hasValue(reference) || childrenOf(item, NS, 'item').length > 0) {
      return undefined;
    }
    return this.#concepts.get(reference) ?? this.#diagrams.get(reference);
  }

  /** `getSubFolder`: the folders of the item's hierarchy below `folder`, made where missing. */
  #subFolder(item: XmlElement | undefined, folder: Mutable | undefined): Mutable | undefined {
    if (folder === undefined) {
      return undefined;
    }
    let current = folder;
    for (const element of this.#hierarchy(item)) {
      const name = this.#text(element, 'label', true) ?? '';
      const documentation = this.#text(element, 'documentation', true) ?? '';
      const top = this.#topLevelFolder(element);
      if (top !== undefined) {
        top.documentation = documentation;
      } else {
        current = this.#createSubFolder(current, name, documentation);
      }
    }
    return current;
  }

  #createSubFolder(parent: Mutable, name: string, documentation: string): Mutable {
    const existing = list(parent, 'folders').find((folder) => folder.name === name);
    if (existing !== undefined) {
      return existing;
    }
    const folder = createObject(
      'Folder',
      { name, documentation },
      { newId: this.#newId },
    ) as unknown as Mutable;
    list(parent, 'folders').push(folder);
    return folder;
  }

  /** The items from the top item down to `item`. */
  #hierarchy(item: XmlElement | undefined): XmlElement[] {
    const items: XmlElement[] = [];
    let current = item;
    while (current !== undefined && current.name !== 'organizations') {
      items.unshift(current);
      current = current.parent;
    }
    return items;
  }

  #topFolderInHierarchy(item: XmlElement): Mutable | undefined {
    let current: XmlElement | undefined = item;
    while (current !== undefined && current.name !== 'organizations') {
      const folder = this.#topLevelFolder(current);
      if (folder !== undefined) {
        return folder;
      }
      current = current.parent;
    }
    return undefined;
  }

  /** The top folder whose name is the label of a top item (`getTopLevelArchiFolder`). */
  #topLevelFolder(item: XmlElement): Mutable | undefined {
    if (item.parent?.name !== 'organizations') {
      return undefined;
    }
    const name = this.#text(item, 'label', true);
    return list(this.#model, 'folders').find((folder) => folder.name === name);
  }

  // ========================================= Views ======================================

  #parseViews(diagrams: XmlElement | undefined): void {
    if (diagrams === undefined) {
      return;
    }
    const folder = this.#topFolder('diagrams');
    for (const viewElement of childrenOf(diagrams, NS, 'view')) {
      const view = createObject(
        'ArchimateDiagramModel',
        {},
        { newId: this.#newId },
      ) as unknown as Mutable;
      this.#addToFolder(folder, view);
      this.#views.push(view);
      const id = attributeOf(viewElement, 'identifier');
      if (id !== undefined) {
        view.id = id;
        this.#diagrams.set(id, view);
      }
      const viewpoint = attributeOf(viewElement, 'viewpoint');
      if (viewpoint !== undefined) {
        view.viewpoint = viewpointIdOf(viewpoint);
      }
      const name = this.#text(viewElement, 'name', true);
      if (name !== undefined) {
        view.name = name;
      }
      const documentation = this.#text(viewElement, 'documentation', false);
      if (documentation !== undefined) {
        view.documentation = documentation;
      }
      this.#addProperties(view, viewElement);
      this.#addNodes(view, undefined, viewElement);
      this.#addConnections(viewElement);
      this.#addNestedConnections(view);
    }
    for (const [reference, viewId] of this.#references) {
      const view = this.#diagrams.get(viewId);
      if (view === undefined) {
        throw new ExchangeImportError(`View not found for reference: ${viewId}`);
      }
      reference.referencedModel = view.id;
    }
  }

  #addNodes(container: Mutable, parent: Node | undefined, parentElement: XmlElement): void {
    for (const nodeElement of childrenOf(parentElement, NS, 'node')) {
      const object = this.#createNode(nodeElement);
      const identifier = attributeOf(nodeElement, 'identifier');
      if (identifier !== undefined) {
        object.id = identifier;
      }
      list(container, 'children').push(object);
      const absolute = this.#nodeBounds(nodeElement);
      object.bounds = createObject(
        'Bounds',
        parent === undefined ? absolute : relativeBounds(absolute, [parent.absolute]),
      );
      this.#addNodeStyle(object, childOf(nodeElement, NS, 'style'));
      const node: Node = { object, absolute, parent };
      this.#nodes.set(object.id, node);
      if (Array.isArray(object.children)) {
        this.#addNodes(object, node, nodeElement);
      }
    }
  }

  #createNode(nodeElement: XmlElement): Mutable {
    const elementRef = attributeOf(nodeElement, 'elementRef');
    if (hasValue(elementRef)) {
      const concept = this.#concepts.get(elementRef);
      if (concept === undefined || !isElementType(concept.eClass)) {
        throw new ExchangeImportError(`Element not found for id: ${elementRef}`, nodeElement.line);
      }
      // ArchimateDiagramModelFactory.createDiagramModelArchimateObject with Archi's defaults.
      return newComponent(
        createObject(
          'DiagramModelArchimateObject',
          { archimateElement: concept.id },
          { newId: this.#newId },
        ) as unknown as Mutable,
        { eClass: 'DiagramModelArchimateObject', conceptType: concept.eClass },
        DEFAULT_APPEARANCE_DEFAULTS,
      );
    }
    const type = attributeOf(nodeElement, 'type', XSI_NAMESPACE);
    const isGroup = type === 'Container';
    const isLabel = type === 'Label';
    const hasChildren = childrenOf(nodeElement, NS, 'node').length > 0;
    const viewRef = childOf(nodeElement, NS, 'viewRef');
    if (isGroup || hasChildren) {
      const group = newComponent(
        createObject(
          'DiagramModelGroup',
          { name: defaultName('DiagramModelGroup') },
          { newId: this.#newId },
        ) as unknown as Mutable,
        { eClass: 'DiagramModelGroup' },
        DEFAULT_APPEARANCE_DEFAULTS,
      );
      const name = this.#text(nodeElement, 'label', true);
      if (name !== undefined) {
        group.name = name;
      }
      const documentation = this.#text(nodeElement, 'documentation', false);
      if (documentation !== undefined) {
        group.documentation = documentation;
      }
      return group;
    }
    if (isLabel && viewRef !== undefined) {
      const reference = createObject(
        'DiagramModelReference',
        {},
        { newId: this.#newId },
      ) as unknown as Mutable;
      this.#references.set(reference, attributeOf(viewRef, 'ref') ?? '');
      return reference;
    }
    const note = newComponent(
      createObject('DiagramModelNote', {}, { newId: this.#newId }) as unknown as Mutable,
      { eClass: 'DiagramModelNote' },
      DEFAULT_APPEARANCE_DEFAULTS,
    );
    const content = this.#text(nodeElement, 'label', false);
    if (content !== undefined) {
      note.content = content;
    }
    return note;
  }

  #nodeBounds(nodeElement: XmlElement): Bounds {
    const x = attributeOf(nodeElement, 'x');
    const y = attributeOf(nodeElement, 'y');
    const w = attributeOf(nodeElement, 'w');
    const h = attributeOf(nodeElement, 'h');
    if (!hasValue(x) || !hasValue(y) || !hasValue(w) || !hasValue(h)) {
      throw new ExchangeImportError('Co-ordinate value not found', nodeElement.line);
    }
    const line = nodeElement.line;
    return {
      x: fileNumber(x, line),
      y: fileNumber(y, line),
      width: fileNumber(w, line),
      height: fileNumber(h, line),
    };
  }

  // ========================================= Styles ======================================

  /** The class whose inbuilt default colours an object has. */
  #colourClass(object: Mutable): string {
    if (object.eClass === 'DiagramModelArchimateObject') {
      return this.#concepts.get(String(object.archimateElement))?.eClass ?? object.eClass;
    }
    return object.eClass;
  }

  #addNodeStyle(object: Mutable, style: XmlElement | undefined): void {
    if (style === undefined) {
      return;
    }
    const colourClass = this.#colourClass(object);
    const fill = childOf(style, NS, 'fillColor');
    setColour(object, 'fillColor', this.#rgb(fill), defaultFillColour(colourClass));
    object.alpha = alphaOf(fill);
    const line = childOf(style, NS, 'lineColor');
    setColour(object, 'lineColor', this.#rgb(line), defaultLineColour(colourClass));
    const lineAlpha = alphaOf(line);
    object.features = putFeature(
      object.features as readonly Feature[],
      'lineAlpha',
      String(lineAlpha),
      '255',
    );
    this.#addFont(object, childOf(style, NS, 'font'));
  }

  #addConnectionStyle(connection: Mutable, style: XmlElement | undefined): void {
    if (style === undefined) {
      return;
    }
    const lineWidth = attributeOf(style, 'lineWidth');
    if (hasValue(lineWidth)) {
      let width = fileNumber(lineWidth, style.line);
      if (width < 0) {
        width = 1;
      }
      if (width > 3) {
        width = 3;
      }
      connection.lineWidth = width;
    }
    setColour(
      connection,
      'lineColor',
      this.#rgb(childOf(style, NS, 'lineColor')),
      defaultLineColour(connection.eClass),
    );
    this.#addFont(connection, childOf(style, NS, 'font'));
  }

  #addFont(object: Mutable, font: XmlElement | undefined): void {
    if (font === undefined) {
      return;
    }
    let data: FontData = DEFAULT_VIEW_FONT;
    const name = attributeOf(font, 'name');
    if (hasValue(name)) {
      data = { ...data, name };
    }
    const size = attributeOf(font, 'size');
    if (hasValue(size)) {
      const points = Number(size);
      if (!Number.isFinite(points)) {
        throw new ExchangeImportError(`Not a number: "${size}"`, font.line);
      }
      data = { ...data, height: Math.trunc(points) };
    }
    const style = attributeOf(font, 'style');
    if (hasValue(style)) {
      data = { ...data, bold: style.includes('bold'), italic: style.includes('italic') };
    }
    if (isDefaultViewFont(data) || data.height <= 0 || data.name.includes('|')) {
      delete object.font;
    } else {
      object.font = fontDataString(data);
    }
    setColour(object, 'fontColor', this.#rgb(childOf(font, NS, 'color')), '#000000');
  }

  /** `getRGBColorString`: `#rrggbb` of the r, g, and b of a colour element. */
  #rgb(colour: XmlElement | undefined): string | undefined {
    if (colour === undefined) {
      return undefined;
    }
    const red = attributeOf(colour, 'r');
    const green = attributeOf(colour, 'g');
    const blue = attributeOf(colour, 'b');
    if (!hasValue(red) || !hasValue(green) || !hasValue(blue)) {
      throw new ExchangeImportError('RGB value not found', colour.line);
    }
    const hex = (value: string) =>
      Math.min(255, Math.max(0, fileNumber(value, colour.line)))
        .toString(16)
        .padStart(2, '0');
    return `#${hex(red)}${hex(green)}${hex(blue)}`;
  }

  // ========================================= Connections ======================================

  #addConnections(viewElement: XmlElement): void {
    const created: { connection: Mutable; element: XmlElement }[] = [];
    for (const connectionElement of childrenOf(viewElement, NS, 'connection')) {
      const relationshipRef = attributeOf(connectionElement, 'relationshipRef');
      let connection: Mutable;
      if (hasValue(relationshipRef)) {
        const relationship = this.#concepts.get(relationshipRef);
        if (relationship === undefined || !isRelationshipType(relationship.eClass)) {
          throw new ExchangeImportError(
            `Relationship not found for id: ${relationshipRef}`,
            connectionElement.line,
          );
        }
        connection = createObject(
          'DiagramModelArchimateConnection',
          { archimateRelationship: relationship.id },
          { newId: this.#newId },
        ) as unknown as Mutable;
      } else {
        connection = createObject(
          'DiagramModelConnection',
          {},
          { newId: this.#newId },
        ) as unknown as Mutable;
      }
      const identifier = attributeOf(connectionElement, 'identifier');
      if (identifier !== undefined) {
        connection.id = identifier;
      }
      created.push({ connection, element: connectionElement });
      this.#connections.set(connection.id, connection);
    }
    for (const { connection, element } of created) {
      const sourceRef = attributeOf(element, 'source') ?? '';
      const source = this.#connectable(sourceRef);
      if (source === undefined) {
        throw new ExchangeImportError(
          `Source concept not found for id: ${sourceRef}`,
          element.line,
        );
      }
      const targetRef = attributeOf(element, 'target') ?? '';
      const target = this.#connectable(targetRef);
      if (target === undefined) {
        throw new ExchangeImportError(
          `Target concept not found for id: ${targetRef}`,
          element.line,
        );
      }
      if (connection.eClass === 'DiagramModelArchimateConnection') {
        if (!isArchimateComponent(source)) {
          throw new ExchangeImportError(
            `Source is not an ArchiMate component for id: ${sourceRef}`,
            element.line,
          );
        }
        if (!isArchimateComponent(target)) {
          throw new ExchangeImportError(
            `Target is not an ArchiMate component for id: ${targetRef}`,
            element.line,
          );
        }
      } else if (
        (isArchimateComponent(source) && isArchimateComponent(target)) ||
        isConnectionObject(source) ||
        isConnectionObject(target)
      ) {
        // Archi drops a line between ArchiMate components, and one to or from a connection.
        continue;
      }
      this.#connect(connection, source, target);
      this.#addBendpoints(connection, element);
      this.#addConnectionStyle(connection, childOf(element, NS, 'style'));
    }
  }

  #connectable(id: string): Mutable | undefined {
    return this.#nodes.get(id)?.object ?? this.#connections.get(id);
  }

  /** `connect`: the connection in the source's and the target's lists, and the relationship's ends. */
  #connect(connection: Mutable, source: Mutable, target: Mutable): void {
    connection.source = source.id;
    connection.target = target.id;
    list(source, 'sourceConnections').push(connection);
    (target.targetConnections as string[]).push(connection.id);
    if (connection.eClass === 'DiagramModelArchimateConnection') {
      const relationship = this.#concepts.get(String(connection.archimateRelationship));
      const sourceConcept = conceptOf(source);
      const targetConcept = conceptOf(target);
      if (
        relationship !== undefined &&
        sourceConcept !== undefined &&
        targetConcept !== undefined
      ) {
        this.#setEnds(relationship, sourceConcept, targetConcept);
      }
    }
  }

  #point(element: XmlElement): { x: number; y: number } {
    const x = attributeOf(element, 'x');
    const y = attributeOf(element, 'y');
    if (!hasValue(x) || !hasValue(y)) {
      throw new ExchangeImportError('Bendpoint co-ordinate value not found', element.line);
    }
    return { x: fileNumber(x, element.line), y: fileNumber(y, element.line) };
  }

  /** `createBendPointFromAbsolutePosition`, for a connection between two objects. */
  #addBendpointAt(connection: Mutable, point: { x: number; y: number }): void {
    const source = this.#nodes.get(String(connection.source));
    const target = this.#nodes.get(String(connection.target));
    if (source === undefined || target === undefined) {
      return;
    }
    list(connection, 'bendpoints').push(
      createObject(
        'DiagramModelBendpoint',
        bendpointAt(source.absolute, target.absolute, point),
      ) as never,
    );
  }

  /** `addAttachmentpoint`: a bendpoint halfway between two points, in whole numbers. */
  #addMidpoint(connection: Mutable, from: XmlElement, to: XmlElement): void {
    const a = this.#point(from);
    const b = this.#point(to);
    this.#addBendpointAt(connection, {
      x: a.x + Math.trunc((b.x - a.x) / 2),
      y: a.y + Math.trunc((b.y - a.y) / 2),
    });
  }

  #addBendpoints(connection: Mutable, element: XmlElement): void {
    if (
      this.#connections.has(String(connection.source)) ||
      this.#connections.has(String(connection.target))
    ) {
      return;
    }
    const sourceAttachment = childOf(element, NS, 'sourceAttachment');
    const targetAttachment = childOf(element, NS, 'targetAttachment');
    const bendpoints = childrenOf(element, NS, 'bendpoint');
    if (
      sourceAttachment !== undefined &&
      targetAttachment !== undefined &&
      bendpoints.length === 0
    ) {
      this.#addMidpoint(connection, sourceAttachment, targetAttachment);
      return;
    }
    const first = bendpoints[0];
    if (sourceAttachment !== undefined && first !== undefined) {
      this.#addMidpoint(connection, sourceAttachment, first);
    }
    for (const bendpoint of bendpoints) {
      this.#addBendpointAt(connection, this.#point(bendpoint));
    }
    const last = bendpoints.at(-1);
    if (targetAttachment !== undefined && last !== undefined) {
      this.#addMidpoint(connection, targetAttachment, last);
    }
  }

  /**
   * `addNestedConnections`: a connection for every relationship between an element and an
   * element nested directly in it that the view does not draw, both ways.
   */
  #addNestedConnections(view: Mutable): void {
    visitModel(view as unknown as ModelObject, (visited) => {
      const parent = visited as unknown as Mutable;
      if (parent.eClass !== 'DiagramModelArchimateObject') {
        return;
      }
      for (const child of list(parent, 'children')) {
        if (child.eClass !== 'DiagramModelArchimateObject') {
          continue;
        }
        const parentElement = String(parent.archimateElement);
        const childElement = String(child.archimateElement);
        for (const relationship of this.#sourceRelationshipsOf(parentElement)) {
          if (relationship.target === childElement && !hasConnection(parent, child, relationship)) {
            this.#nestedConnection(relationship, parent, child);
          }
        }
        for (const relationship of this.#sourceRelationshipsOf(childElement)) {
          if (
            relationship.target === parentElement &&
            !hasConnection(child, parent, relationship)
          ) {
            this.#nestedConnection(relationship, child, parent);
          }
        }
      }
    });
  }

  #sourceRelationshipsOf(conceptId: string): readonly Mutable[] {
    return [...(this.#sourceRelationships.get(conceptId) ?? [])];
  }

  /** The ends of a relationship; a new source takes it from the old source's list to the new one's. */
  #setEnds(relationship: Mutable, source: string, target: string): void {
    const previous = relationship.source;
    if (previous !== source || !this.#sourceRelationships.get(source)?.includes(relationship)) {
      if (typeof previous === 'string') {
        const old = this.#sourceRelationships.get(previous);
        const index = old?.indexOf(relationship) ?? -1;
        if (old !== undefined && index >= 0) {
          old.splice(index, 1);
        }
      }
      const list = this.#sourceRelationships.get(source) ?? [];
      list.push(relationship);
      this.#sourceRelationships.set(source, list);
    }
    relationship.source = source;
    relationship.target = target;
  }

  #nestedConnection(relationship: Mutable, source: Mutable, target: Mutable): void {
    const connection = createObject(
      'DiagramModelArchimateConnection',
      { archimateRelationship: relationship.id },
      { newId: this.#newId },
    ) as unknown as Mutable;
    this.#connect(connection, source, target);
  }
}

function isConnectionObject(object: Mutable): boolean {
  return (
    object.eClass === 'DiagramModelConnection' ||
    object.eClass === 'DiagramModelArchimateConnection'
  );
}

function isArchimateComponent(object: Mutable): boolean {
  return (
    object.eClass === 'DiagramModelArchimateObject' ||
    object.eClass === 'DiagramModelArchimateConnection'
  );
}

function conceptOf(component: Mutable): string | undefined {
  const id =
    component.eClass === 'DiagramModelArchimateObject'
      ? component.archimateElement
      : component.archimateRelationship;
  return typeof id === 'string' ? id : undefined;
}

/** `hasDiagramModelArchimateConnection`. */
function hasConnection(source: Mutable, target: Mutable, relationship: Mutable): boolean {
  return list(source, 'sourceConnections').some(
    (connection) =>
      connection.eClass === 'DiagramModelArchimateConnection' &&
      connection.archimateRelationship === relationship.id &&
      connection.source === source.id &&
      connection.target === target.id,
  );
}

/** A colour stored as nothing when it is the inbuilt default. */
function setColour(
  object: Mutable,
  feature: string,
  value: string | undefined,
  fallback: string,
): void {
  if (value === undefined || value === fallback.toLowerCase()) {
    Reflect.deleteProperty(object, feature);
  } else {
    object[feature] = value;
  }
}

/** `getRGBAlphaValue`: the percentage as 0 to 255, 255 when there is none. */
function alphaOf(colour: XmlElement | undefined): number {
  const alpha = colour === undefined ? undefined : attributeOf(colour, 'a');
  if (!hasValue(alpha)) {
    return 255;
  }
  const percentage = fileNumber(alpha, colour?.line ?? 0);
  // Math.round(((float)alpha * 255) / 100) in Java's float arithmetic.
  return Math.floor(Math.fround(Math.fround(Math.fround(percentage * 255) / 100) + 0.5));
}

/** The model of an exchange file, as Archi's "Import Model From Open Exchange File" reads it. */
export function parseExchangeXml(
  text: string,
  options: ExchangeImportOptions = {},
): ArchimateModel {
  return new Importer(options).read(readXml(text));
}
