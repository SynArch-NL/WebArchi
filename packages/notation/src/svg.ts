// An engine-neutral description of SVG elements: the figures of the notation produce it, and each
// diagram engine turns it into its own form (DOM nodes, JointJS markup, or SVG text).

/** An SVG element with its attributes and children; text elements hold their text. */
export interface SvgElement {
  readonly tag:
    | 'svg'
    | 'g'
    | 'rect'
    | 'path'
    | 'circle'
    | 'ellipse'
    | 'polygon'
    | 'polyline'
    | 'line'
    | 'text'
    | 'defs'
    | 'linearGradient'
    | 'stop'
    | 'clipPath'
    | 'image';
  readonly attributes: Readonly<Record<string, string | number>>;
  readonly children?: readonly SvgElement[];
  readonly text?: string;
}

export function svgElement(
  tag: SvgElement['tag'],
  attributes: Readonly<Record<string, string | number | undefined>>,
  children?: readonly SvgElement[],
): SvgElement {
  const defined: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) {
      defined[name] = value;
    }
  }
  return children === undefined
    ? { tag, attributes: defined }
    : { tag, attributes: defined, children };
}

/** A number as SVG writes it: without a trailing `.0` and without floating point noise. */
export function svgNumber(value: number): string {
  return String(Math.round(value * 1000) / 1000 + 0);
}

/** Path data from commands and their numbers, for example `['M', 0, 0, 'L', 10, 0, 'Z']`. */
export function pathData(parts: readonly (string | number)[]): string {
  return parts.map((part) => (typeof part === 'number' ? svgNumber(part) : part)).join(' ');
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\u00a0': '&#160;',
};

function escape(text: string): string {
  return text.replace(/[&<>"\u00a0]/g, (character) => ESCAPES[character] ?? character);
}

/** The SVG text of an element, for tests, exports, and engines that take markup. */
export function svgMarkup(element: SvgElement): string {
  const attributes = Object.entries(element.attributes)
    .map(
      ([name, value]) =>
        ` ${name}="${escape(typeof value === 'number' ? svgNumber(value) : value)}"`,
    )
    .join('');
  const content =
    element.text === undefined
      ? (element.children ?? []).map(svgMarkup).join('')
      : escape(element.text);
  return content === ''
    ? `<${element.tag}${attributes}/>`
    : `<${element.tag}${attributes}>${content}</${element.tag}>`;
}
