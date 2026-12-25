// Writes an element tree as JDOM's XMLOutputter writes it with `Format.getPrettyFormat()`, which
// Archi's exchange exporter uses (com.archimatetool.jdom/…/JDOMUtils.write2XMLFile):
// - the declaration `<?xml version="1.0" encoding="UTF-8"?>`, then the root, each followed by
//   the line separator, CRLF by default as in JDOM;
// - two spaces of indentation per level; an element with child elements has each on its own
//   line, an element with text only has it on the line of its tags;
// - text trimmed of XML white space at both ends (TextMode.TRIM), and an element whose text is
//   then empty written as `<name />`, with a space before the slash;
// - in text, & < > escaped, a carriage return as `&#xD;`, a line feed as the line separator; in
//   attributes also " and tab, line feed, and carriage return as character references;
//   characters outside the Basic Multilingual Plane as character references (`&#x1f600;`).
// The behaviour of JDOM 2.0.6 (org.jdom2.output.Format, AbstractXMLOutputProcessor) is rebuilt;
// no JDOM code is used. Characters that XML does not allow are left out, where JDOM refuses the
// text with an exception.

/** An element to write: its qualified name, attributes in order, and either children or text. */
export interface XmlOut {
  readonly name: string;
  readonly attributes: (readonly [string, string])[];
  readonly children: XmlOut[];
  text?: string;
}

/** A new element to write. */
export function element(name: string, attributes: (readonly [string, string])[] = []): XmlOut {
  return { name, attributes: [...attributes], children: [] };
}

/** Characters that XML 1.0 does not allow, including unpaired surrogates. */
/* eslint-disable no-control-regex -- control characters are what it removes */
const NOT_XML =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/* eslint-enable no-control-regex */

const XML_WHITE_SPACE = ' \t\n\r';

/** A text without XML's white space at its ends, which leaves the white space inside unread. */
function trimXmlSpace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && XML_WHITE_SPACE.includes(text.charAt(start))) {
    start += 1;
  }
  while (end > start && XML_WHITE_SPACE.includes(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(start, end);
}

function codePointReference(pair: string): string {
  return `&#x${(pair.codePointAt(0) ?? 0).toString(16)};`;
}

function escapeText(value: string, lineSeparator: string): string {
  return value.replace(/[&<>\r\n]|[\uD800-\uDBFF][\uDC00-\uDFFF]/g, (match) => {
    switch (match) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '\r':
        return '&#xD;';
      case '\n':
        return lineSeparator;
      default:
        return codePointReference(match);
    }
  });
}

function escapeAttribute(value: string): string {
  return value
    .replace(NOT_XML, '')
    .replace(/[&<>"\r\t\n]|[\uD800-\uDBFF][\uDC00-\uDFFF]/g, (match) => {
      switch (match) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case '\r':
          return '&#xD;';
        case '\t':
          return '&#x9;';
        case '\n':
          return '&#xA;';
        default:
          return codePointReference(match);
      }
    });
}

function writeElement(lines: string[], out: XmlOut, depth: number, lineSeparator: string): void {
  const indent = '  '.repeat(depth);
  const start = `${indent}<${out.name}${out.attributes
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('')}`;
  if (out.children.length > 0) {
    lines.push(`${start}>`);
    for (const child of out.children) {
      writeElement(lines, child, depth + 1, lineSeparator);
    }
    lines.push(`${indent}</${out.name}>`);
    return;
  }
  const text = trimXmlSpace((out.text ?? '').replace(NOT_XML, ''));
  lines.push(
    text === '' ? `${start} />` : `${start}>${escapeText(text, lineSeparator)}</${out.name}>`,
  );
}

/** The document of a root element, as JDOM's pretty format writes it in UTF-8. */
export function writeXml(root: XmlOut, lineSeparator: '\r\n' | '\n' = '\r\n'): string {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>'];
  writeElement(lines, root, 0, lineSeparator);
  return lines.join(lineSeparator) + lineSeparator;
}
