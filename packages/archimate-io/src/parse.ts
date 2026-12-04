// Reads the XML of a .archimate file into the in-memory model of @webarchi/core.
//
// Follows how Archi loads a model: EMF's XML resource with ConverterExtendedMetadata and deferred
// ID references (ArchimateResourceFactory), then ModelCompatibility.checkErrors and
// isLaterModelVersion (EditorModelManager):
// - an XML error (a DOCTYPE included), an unknown namespace such as a canvas model, an unknown or
//   abstract class, and a reference to an ID that no object has reject the file;
// - elements nested deeper than MAX_XML_DEPTH reject the file, where Archi has no limit: the file
//   is an upload here, and the cost of reading it grows with the square of its depth
//   (xml-limits.ts);
// - an unknown attribute or element is left out, a value that cannot be read keeps its default,
//   and an object or reference of the wrong class is left out; all are reported as warnings;
// - text directly in the element of an object, which is no feature of its class, is left out as
//   EMF leaves it out, and reported as a warning, where Archi says nothing (issue #326);
// - a model saved by a later version of Archi is read, with a warning.
// The compatibility handlers and the model checker run on the result (iteration 3, worksets 6
// and 7).
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md): ModelCompatibility (archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/model/compatibility/
// ModelCompatibility.java) and the load options of ArchimateResourceFactory (archi-master/
// com.archimatetool.model/src/com/archimatetool/model/util/ArchimateResourceFactory.java). EMF's
// XML loading is rebuilt from its behaviour on saxes; no EMF (EPL) code is used.

import {
  ARCHIMATE_FILE_NAMESPACE,
  ARCHI_MODEL_VERSION,
  JUNCTION_TYPES,
  METAMODEL_ENUMS,
  createObject,
  type CreateOptions,
  getMetamodelClass,
  isDelegatedFeature,
  isSubtypeOf,
  type ArchimateModel,
  type MetamodelAttribute,
  type MetamodelClass,
  type ModelClassName,
  type ModelFeature,
} from '@webarchi/core';
import { SaxesParser, type SaxesTagNS } from 'saxes';

import {
  ArchimateParseError,
  issueSeverity,
  type ArchimateIssue,
  type ArchimateIssueCode,
} from './issues.ts';
import { parseEmfBoolean, parseJavaInt } from './java-values.ts';
import { compareVersionNumbers } from './version.ts';
import { MAX_XML_DEPTH } from './xml-limits.ts';
import {
  allowedClassesOf,
  classForXmlName,
  xmlFeatures,
  xmlNameOf,
  type XmlFeatures,
} from './xml-mapping.ts';

const XSI_NAMESPACE = 'http://www.w3.org/2001/XMLSchema-instance';
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';

/**
 * Values that a legacy type name implies. Archi reads `OrJunction` as a plain (and) junction;
 * WebArchi keeps it an or-junction.
 */
const LEGACY_TYPE_VALUES: ReadonlyMap<string, Readonly<Record<string, unknown>>> = new Map([
  ['OrJunction', { type: JUNCTION_TYPES.find((junction) => junction.name === 'or')?.value }],
]);

export interface ParseOptions {
  /** Creates the ID of an object that has none in the file; the default is an Archi-style ID. */
  readonly newId?: () => string;
}

export interface ParseResult {
  readonly model: ArchimateModel;
  /**
   * Problems that did not reject the file: those found while reading, in document order, then
   * those of the references, then the model version (at the position of the model).
   */
  readonly warnings: readonly ArchimateIssue[];
}

type Attribute = ModelFeature & { readonly kind: 'attribute' };
type Reference = ModelFeature & { readonly kind: 'reference' };
type MutableObject = Record<string, unknown> & { readonly eClass: string };

/** The open XML elements, innermost last. */
type Frame =
  | {
      readonly kind: 'object';
      readonly object: MutableObject;
      readonly features: XmlFeatures;
      /** The name of the element in the file, for a warning about it. */
      readonly name: string;
      /** Whether the text directly in the element has had its warning. */
      textReported: boolean;
    }
  | {
      readonly kind: 'text';
      readonly object: MutableObject;
      readonly feature: Attribute;
      text: string;
    }
  // Skipped content; `dropped` when it is an object that is left out, whose IDs are remembered.
  | { readonly kind: 'skip'; readonly dropped: boolean };

interface PendingReference {
  readonly object: MutableObject;
  readonly feature: Reference;
  readonly ids: readonly string[];
  readonly line: number;
  readonly column: number;
}

/** Ends the parse after a problem that has been recorded already. */
class StopParsing extends Error {}

/** Splits an IDREFS value as EMF does (on spaces, tabs, and line ends). */
function splitIds(value: string): string[] {
  return value.split(/[ \t\n\r\f]+/).filter((id) => id !== '');
}

/** The value of an attribute from its text, or `undefined` when EMF cannot read it. */
function attributeValue(attribute: MetamodelAttribute, text: string): unknown {
  switch (attribute.type) {
    case 'EString':
      return text;
    case 'EInt':
      return parseJavaInt(text);
    case 'EBoolean':
      return parseEmfBoolean(text);
    default: {
      const metamodelEnum = METAMODEL_ENUMS.find((item) => item.name === attribute.type);
      if (metamodelEnum === undefined) {
        throw new Error(`Unsupported attribute type ${attribute.type}`);
      }
      return metamodelEnum.literals.find((literal) => literal.literal === text)?.name;
    }
  }
}

class ArchimateXmlReader {
  readonly #createOptions: CreateOptions;
  readonly #parser = new SaxesParser({ xmlns: true, position: true });
  readonly #issues: ArchimateIssue[] = [];
  readonly #stack: Frame[] = [];
  readonly #pending: PendingReference[] = [];
  /** The class of every object by ID; for a duplicate ID the last object, as in EMF. */
  readonly #classById = new Map<string, string>();
  /** IDs inside objects that were left out. */
  readonly #droppedIds = new Set<string>();
  #model: MutableObject | undefined;
  /** Where the start tag of the model ends. */
  #modelPosition = { line: 0, column: 0 };

  constructor(options: ParseOptions) {
    this.#createOptions = options.newId === undefined ? {} : { newId: options.newId };
  }

  read(xml: string): ParseResult {
    const parser = this.#parser;
    parser.on('error', (error) => {
      this.#report('XmlError', `The file is not well-formed XML: ${error.message}`);
      throw new StopParsing();
    });
    parser.on('doctype', () => {
      this.#report('XmlError', 'A DOCTYPE is not allowed in a model file.');
      throw new StopParsing();
    });
    parser.on('opentag', (tag) => {
      this.#openTag(tag);
    });
    parser.on('text', (text) => {
      this.#appendText(text);
    });
    parser.on('cdata', (text) => {
      this.#appendText(text);
    });
    parser.on('closetag', () => {
      this.#closeTag();
    });
    try {
      parser.write(xml).close();
    } catch (error) {
      if (error instanceof StopParsing) {
        throw new ArchimateParseError(this.#issues);
      }
      throw error;
    }

    this.#resolveReferences();
    const model = this.#model;
    if (model === undefined || this.#issues.some((issue) => issue.severity === 'error')) {
      throw new ArchimateParseError(this.#issues);
    }
    if (compareVersionNumbers(model.version as string, ARCHI_MODEL_VERSION) > 0) {
      this.#report(
        'LaterModelVersion',
        `The model was saved with model version ${model.version as string}, later than ${ARCHI_MODEL_VERSION}; it may not be read completely.`,
        this.#modelPosition.line,
        this.#modelPosition.column,
      );
    }
    return { model: model as unknown as ArchimateModel, warnings: this.#issues };
  }

  #report(
    code: ArchimateIssueCode,
    message: string,
    line = this.#parser.line,
    column = this.#parser.column,
  ) {
    this.#issues.push({ code, severity: issueSeverity(code), message, line, column });
  }

  #openTag(tag: SaxesTagNS) {
    // Every open element has its frame, so the stack is as deep as the document nests here.
    if (this.#stack.length >= MAX_XML_DEPTH) {
      this.#report(
        'NestingTooDeep',
        `The file nests its elements deeper than ${String(MAX_XML_DEPTH)} levels.`,
      );
      throw new StopParsing();
    }
    const frame = this.#stack.at(-1);
    if (frame === undefined) {
      this.#openRoot(tag);
      return;
    }
    if (frame.kind === 'skip') {
      this.#skip(tag, frame.dropped);
      return;
    }
    const feature =
      frame.kind === 'object' && tag.uri === ''
        ? frame.features.elements.get(tag.local)
        : undefined;
    if (feature === undefined) {
      this.#report('UnknownFeature', `Feature '${tag.name}' not found.`);
      this.#skip(tag, false);
    } else if (feature.kind === 'attribute') {
      this.#stack.push({ kind: 'text', object: frame.object, feature, text: '' });
    } else {
      this.#openContained(tag, frame.object, feature);
    }
  }

  #openRoot(tag: SaxesTagNS) {
    if (tag.uri !== ARCHIMATE_FILE_NAMESPACE) {
      this.#report('UnknownPackage', `Package with uri '${tag.uri}' not found.`);
      this.#report('UnknownClass', `Class '${tag.local}' is not found or is abstract.`);
      this.#skip(tag, false);
      return;
    }
    const metamodelClass = this.#concreteClass(tag.local);
    if (metamodelClass === undefined) {
      this.#skip(tag, false);
      return;
    }
    if (metamodelClass.name !== 'ArchimateModel') {
      this.#report('NotAModel', `The file holds a '${tag.local}' instead of a model.`);
      this.#skip(tag, false);
      return;
    }
    this.#modelPosition = { line: this.#parser.line, column: this.#parser.column };
    this.#model = this.#openObject(tag, metamodelClass, tag.local);
  }

  /** Opens a contained object: the class of its `xsi:type`, or else the type of the feature. */
  #openContained(tag: SaxesTagNS, container: MutableObject, feature: Reference) {
    const xsiType = Object.values(tag.attributes).find(
      (attribute) => attribute.uri === XSI_NAMESPACE && attribute.local === 'type',
    )?.value;
    let typeName = feature.type;
    let metamodelClass: MetamodelClass | undefined;
    if (xsiType === undefined) {
      metamodelClass = this.#concreteClass(typeName, getMetamodelClass(typeName));
    } else {
      const separator = xsiType.indexOf(':');
      const prefix = separator < 0 ? '' : xsiType.slice(0, separator);
      typeName = xsiType.slice(separator + 1);
      const namespace = this.#parser.resolve(prefix);
      if (namespace !== ARCHIMATE_FILE_NAMESPACE) {
        this.#report(
          'UnknownPackage',
          namespace === undefined
            ? `Class '${xsiType}' is not found: the prefix '${prefix}' is not declared.`
            : `Package with uri '${namespace}' not found.`,
        );
        this.#skip(tag, false);
        return;
      }
      metamodelClass = this.#concreteClass(typeName);
    }
    if (metamodelClass === undefined) {
      this.#skip(tag, false);
      return;
    }
    if (!allowedClassesOf(feature).some((type) => isSubtypeOf(metamodelClass.name, type))) {
      this.#report(
        'IllegalValue',
        `Value '${typeName}' is not legal: '${tag.local}' cannot hold a ${xmlNameOf(metamodelClass)}.`,
      );
      this.#skip(tag, true);
      return;
    }
    const object = this.#openObject(tag, metamodelClass, typeName);
    if (feature.many) {
      (container[feature.name] as unknown[]).push(object);
    } else {
      container[feature.name] = object;
    }
  }

  /**
   * The class for an XML name (or the given class) if it is concrete, or `undefined` after
   * reporting an unknown class.
   */
  #concreteClass(name: string, metamodelClass = classForXmlName(name)): MetamodelClass | undefined {
    if (metamodelClass === undefined || metamodelClass.abstract || metamodelClass.interface) {
      this.#report('UnknownClass', `Class '${name}' is not found or is abstract.`);
      return undefined;
    }
    return metamodelClass;
  }

  /** Creates an object with its defaults, reads its attributes, and opens it. */
  #openObject(tag: SaxesTagNS, metamodelClass: MetamodelClass, typeName: string): MutableObject {
    // As in Archi, whose constructors give every identifiable object an ID, an object without an
    // id attribute keeps a new one.
    const object = createObject(
      metamodelClass.name as ModelClassName,
      {},
      this.#createOptions,
    ) as unknown as MutableObject;
    Object.assign(object, LEGACY_TYPE_VALUES.get(typeName));
    const features = xmlFeatures(metamodelClass.name);
    for (const attribute of Object.values(tag.attributes)) {
      if (attribute.uri === XMLNS_NAMESPACE || attribute.uri === XSI_NAMESPACE) {
        continue;
      }
      const feature = attribute.uri === '' ? features.attributes.get(attribute.local) : undefined;
      if (feature === undefined && isDelegatedFeature(metamodelClass.name, attribute.local)) {
        // Archi ignores it as well: the value belongs to the element or relationship.
        continue;
      }
      if (feature === undefined) {
        this.#report('UnknownFeature', `Feature '${attribute.name}' not found.`);
      } else if (feature.kind === 'attribute') {
        this.#setAttribute(object, feature, attribute.value);
      } else {
        this.#pending.push({
          object,
          feature,
          ids: splitIds(attribute.value),
          line: this.#parser.line,
          column: this.#parser.column,
        });
      }
    }
    this.#stack.push({ kind: 'object', object, features, name: tag.name, textReported: false });
    return object;
  }

  #setAttribute(object: MutableObject, feature: Attribute, text: string) {
    const value = attributeValue(feature, text);
    if (value === undefined) {
      this.#report('IllegalValue', `Value '${text}' is not legal for '${xmlNameOf(feature)}'.`);
      return;
    }
    object[feature.name] = value;
    if (feature.id === true && text !== '') {
      this.#classById.set(text, object.eClass);
    }
  }

  #skip(tag: SaxesTagNS, dropped: boolean) {
    const id = tag.attributes.id;
    if (dropped && id?.uri === '') {
      this.#droppedIds.add(id.value);
    }
    this.#stack.push({ kind: 'skip', dropped });
  }

  #appendText(text: string) {
    const frame = this.#stack.at(-1);
    if (frame?.kind === 'text') {
      frame.text += text;
    } else if (frame?.kind === 'object' && !frame.textReported && /[^ \t\n\r]/.test(text)) {
      // EMF drops the text of an element that holds an object, as it is no feature of the class.
      // It is a loss like any other, so it gets its warning: once for an element, however many
      // pieces the text comes in.
      frame.textReported = true;
      this.#report('UnexpectedText', `Text directly in '${frame.name}' is left out.`);
    }
  }

  #closeTag() {
    const frame = this.#stack.pop();
    if (frame?.kind === 'text') {
      this.#setAttribute(frame.object, frame.feature, frame.text);
    }
  }

  /** Resolves the ID references after the whole file is read (EMF's deferred IDREF resolution). */
  #resolveReferences() {
    for (const { object, feature, ids, line, column } of this.#pending) {
      const kept: string[] = [];
      for (const id of ids) {
        const className = this.#classById.get(id);
        const illegal = `Value '${id}' is not legal for '${xmlNameOf(feature)}'`;
        if (className === undefined && this.#droppedIds.has(id)) {
          this.#report('IllegalValue', `${illegal}: the object was left out.`, line, column);
        } else if (className === undefined) {
          this.#report('UnresolvedReference', `Unresolved reference '${id}'.`, line, column);
        } else if (!allowedClassesOf(feature).some((type) => isSubtypeOf(className, type))) {
          this.#report('IllegalValue', `${illegal}: it refers to a ${className}.`, line, column);
        } else {
          kept.push(id);
        }
      }
      if (feature.many) {
        object[feature.name] = kept;
      } else if (kept.length > 0) {
        // EMF sets a single reference once per ID; the last one stays.
        object[feature.name] = kept.at(-1);
      }
    }
  }
}

/**
 * Reads a model from the XML of a .archimate file. Throws {@link ArchimateParseError} when Archi
 * would reject the file; otherwise returns the model with the warnings.
 */
export function parseArchimateXml(xml: string, options: ParseOptions = {}): ParseResult {
  return new ArchimateXmlReader(options).read(xml);
}
