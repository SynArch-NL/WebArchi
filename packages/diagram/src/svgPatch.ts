// Drawing a new drawing into the DOM node of an older one (performance plan, D2): when the two
// have the same shape, the node and its children stay, and only what changed is set. The engine
// patches a connection whose route, line, or label moved this way (`dom.ts`). Internal to the
// engine: not exported from the package.

import { svgNumber, type SvgElement } from '@webarchi/notation';

/** The value of an attribute as the DOM holds it. */
export function svgAttribute(value: string | number): string {
  return typeof value === 'number' ? svgNumber(value) : value;
}

/**
 * Whether a node has the shape of a drawing: the same tags and children all the way down, a text
 * where the drawing has one, and no text where it has none.
 */
function sameShape(node: Element, element: SvgElement): boolean {
  if (node.localName !== element.tag) {
    return false;
  }
  const children = element.children ?? [];
  if (element.text !== undefined) {
    return children.length === 0 && node.children.length === 0;
  }
  return (
    node.childNodes.length === children.length &&
    children.every((child, index) => {
      const existing = node.childNodes[index];
      return existing instanceof Element && sameShape(existing, child);
    })
  );
}

/** Gives a node of the same shape the attributes and text of a drawing; `kept` attributes stay. */
function patchNode(node: Element, element: SvgElement, kept: ReadonlySet<string>): void {
  const { attributes } = element;
  for (const name of node.getAttributeNames()) {
    if (!Object.hasOwn(attributes, name) && !kept.has(name)) {
      node.removeAttribute(name);
    }
  }
  for (const [name, value] of Object.entries(attributes)) {
    const wanted = svgAttribute(value);
    if (node.getAttribute(name) !== wanted) {
      node.setAttribute(name, wanted);
    }
  }
  if (element.text !== undefined && node.textContent !== element.text) {
    node.textContent = element.text;
  }
  (element.children ?? []).forEach((child, index) => {
    const existing = node.children[index];
    if (existing !== undefined) {
      patchNode(existing, child, NONE);
    }
  });
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Draws a drawing into the node that shows an older one, when the two have the same shape: the
 * changed attributes and texts are set, and the node and its children stay. Answers whether it
 * could; `kept` names the node's own attributes that the drawing does not have.
 */
export function patchSvgElement(
  node: Element,
  element: SvgElement,
  kept: ReadonlySet<string> = NONE,
): boolean {
  if (!sameShape(node, element)) {
    return false;
  }
  patchNode(node, element, kept);
  return true;
}
