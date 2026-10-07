// Minimal XML element tree on top of saxes, for the generator's small Archi source files.

import { SaxesParser } from 'saxes';

/**
 * @typedef {object} XmlElement
 * @property {string} name qualified tag name, for example `ecore:EPackage`
 * @property {Record<string, string>} attributes attributes by qualified name
 * @property {XmlElement[]} children child elements in document order
 * @property {string} text concatenated text content directly inside this element
 */

/**
 * Parses an XML document into an element tree. Well-formedness errors throw.
 * @param {string} source
 * @returns {XmlElement} the root element
 */
export function parseXml(source) {
  const parser = new SaxesParser();
  /** @type {XmlElement[]} */
  const roots = [];
  /** @type {XmlElement[]} */
  const stack = [];

  parser.on('opentag', (tag) => {
    /** @type {XmlElement} */
    const element = { name: tag.name, attributes: { ...tag.attributes }, children: [], text: '' };
    const parent = stack.at(-1);
    if (parent) {
      parent.children.push(element);
    } else {
      roots.push(element);
    }
    stack.push(element);
  });
  parser.on('text', (text) => {
    const current = stack.at(-1);
    if (current) {
      current.text += text;
    }
  });
  parser.on('cdata', (text) => {
    const current = stack.at(-1);
    if (current) {
      current.text += text;
    }
  });
  parser.on('closetag', () => {
    stack.pop();
  });

  parser.write(source).close();

  const [root] = roots;
  if (!root) {
    throw new Error('XML document has no root element');
  }
  return root;
}

/**
 * @param {XmlElement} element
 * @param {string} name
 * @returns {XmlElement[]} the direct children with the given tag name
 */
export function childrenNamed(element, name) {
  return element.children.filter((child) => child.name === name);
}
