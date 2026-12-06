// A small element tree of an XML document, read with saxes, with the parts of JDOM's Element that
// Archi's exchange importer uses: children by namespace and name, attributes by namespace and
// name, the parent, and the text (`getText`) and normalised text (`getTextNormalize`) of an
// element. The behaviour of JDOM (org.jdom2.Element, org.jdom2.Text.normalizeString) is rebuilt
// on saxes; no JDOM code is used.
//
// A DOCTYPE is refused, as `archimate-io` refuses it in a model file: the exchange format has
// none, and an XML parser that expands entities from a DOCTYPE is open to attacks. Elements nested
// deeper than `MAX_XML_DEPTH` are refused too, at once: the cost of reading grows with the square
// of the depth (issue #290; `archimate-io`, xml-limits.ts).

import { MAX_XML_DEPTH } from '@webarchi/archimate-io';
import { SaxesParser, type SaxesTagNS } from 'saxes';

/** The namespace of `xml:` attributes such as `xml:lang`. */
export const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';

/** The namespace of namespace declarations, which are not attributes of the element. */
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';

/** An element of a read document. */
export interface XmlElement {
  /** The namespace URI of the element, or '' for none. */
  readonly namespace: string;
  /** The local name of the element. */
  readonly name: string;
  /** The attributes by their key: `{namespace}name`, or the name for an attribute without one. */
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly XmlElement[];
  readonly parent: XmlElement | undefined;
  /** The text directly in the element, its text and CDATA parts joined (`getText`). */
  readonly text: string;
  /** The line of the start tag, from 1. */
  readonly line: number;
}

/** Thrown for a document that is not well-formed XML, with the line and column of the error. */
export class XmlReadError extends Error {
  readonly line: number | undefined;
  readonly column: number | undefined;

  constructor(message: string, line?: number, column?: number) {
    super(message);
    this.name = 'XmlReadError';
    this.line = line;
    this.column = column;
  }
}

interface MutableElement {
  namespace: string;
  name: string;
  attributes: Map<string, string>;
  children: MutableElement[];
  parent: MutableElement | undefined;
  text: string;
  line: number;
}

function attributeKey(namespace: string, name: string): string {
  return namespace === '' ? name : `{${namespace}}${name}`;
}

/** The root element of an XML document. Throws {@link XmlReadError} for one that is not well-formed. */
export function readXml(text: string): XmlElement {
  const parser = new SaxesParser({ xmlns: true, position: true });
  const stack: MutableElement[] = [];
  let root: MutableElement | undefined;
  let failure: XmlReadError | undefined;
  // Every refusal stops the reading where it is found: the first failure is thrown from its
  // handler, through the parser, to the catch below.
  const refuse = (message: string): never => {
    failure ??= new XmlReadError(message, parser.line, parser.column);
    throw failure;
  };
  parser.on('error', (error) => refuse(error.message));
  parser.on('doctype', () => refuse('A DOCTYPE is not allowed.'));
  parser.on('opentag', (tag: SaxesTagNS) => {
    if (stack.length >= MAX_XML_DEPTH) {
      // What follows may nest far deeper still.
      refuse(`The document nests its elements deeper than ${String(MAX_XML_DEPTH)} levels.`);
    }
    const attributes = new Map<string, string>();
    for (const attribute of Object.values(tag.attributes)) {
      if (attribute.uri === XMLNS_NAMESPACE) {
        continue;
      }
      attributes.set(attributeKey(attribute.uri, attribute.local), attribute.value);
    }
    const parent = stack.at(-1);
    const element: MutableElement = {
      namespace: tag.uri,
      name: tag.local,
      attributes,
      children: [],
      parent,
      text: '',
      line: parser.line,
    };
    if (parent === undefined) {
      root = element;
    } else {
      parent.children.push(element);
    }
    stack.push(element);
  });
  const addText = (value: string) => {
    const current = stack.at(-1);
    if (current !== undefined) {
      current.text += value;
    }
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('closetag', () => {
    stack.pop();
  });
  try {
    parser.write(text).close();
  } catch (error) {
    failure ??= new XmlReadError(error instanceof Error ? error.message : String(error));
  }
  if (failure !== undefined) {
    throw failure;
  }
  if (root === undefined) {
    throw new XmlReadError('The document has no root element.');
  }
  return root;
}

/** What stops the scan of {@link nestsTooDeep}. */
const STOP_SCAN = new Error('The scan has ended');

/**
 * Whether a document nests its elements deeper than `MAX_XML_DEPTH`, read for its elements alone
 * and stopped at the limit or at the first error (issue #360): a document that is refused for its
 * depth is refused for it before its validation, whose refusal is in the words of its library.
 * A document that is not well-formed nests too deep only when it does before its error; its other
 * problems are for the validation and the reader.
 */
export function nestsTooDeep(text: string): boolean {
  const parser = new SaxesParser();
  let depth = 0;
  let tooDeep = false;
  parser.on('opentag', () => {
    depth += 1;
    if (depth > MAX_XML_DEPTH) {
      tooDeep = true;
      throw STOP_SCAN;
    }
  });
  parser.on('closetag', () => {
    depth -= 1;
  });
  parser.on('error', () => {
    throw STOP_SCAN;
  });
  try {
    parser.write(text).close();
  } catch {
    // Stopped at the limit or at an error, which the parser may pass on in an error of its own.
  }
  return tooDeep;
}

/** The value of an attribute, by its name and namespace ('' for none). */
export function attributeOf(element: XmlElement, name: string, namespace = ''): string | undefined {
  return element.attributes.get(attributeKey(namespace, name));
}

/**
 * The children of each element by namespace and name, made when first asked: the importer asks
 * an element of thousands of children for its label once for every child.
 */
const CHILDREN_BY_NAME = new WeakMap<XmlElement, Map<string, readonly XmlElement[]>>();

/** The children with the namespace and name, in document order (`getChildren`). */
export function childrenOf(
  element: XmlElement,
  namespace: string,
  name: string,
): readonly XmlElement[] {
  let byName = CHILDREN_BY_NAME.get(element);
  if (byName === undefined) {
    const grouped = new Map<string, XmlElement[]>();
    for (const child of element.children) {
      const key = `${child.namespace} ${child.name}`;
      const list = grouped.get(key);
      if (list === undefined) {
        grouped.set(key, [child]);
      } else {
        list.push(child);
      }
    }
    byName = grouped;
    CHILDREN_BY_NAME.set(element, byName);
  }
  return byName.get(`${namespace} ${name}`) ?? [];
}

/** The first child with the namespace and name (`getChild`). */
export function childOf(
  element: XmlElement,
  namespace: string,
  name: string,
): XmlElement | undefined {
  return childrenOf(element, namespace, name)[0];
}

/**
 * The text with XML white space (space, tab, line feed, carriage return) trimmed and every inner
 * run of it made one space (`Text.normalizeString`, which `getTextNormalize` uses).
 */
export function normaliseText(text: string): string {
  return text
    .split(/[ \t\n\r]+/)
    .filter((part) => part !== '')
    .join(' ');
}
