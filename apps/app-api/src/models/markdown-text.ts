// Documentation as plain text, for the label expression `${documentation}`: what Archi's
// `MarkdownConverter.toText` gives (archi-master/com.archimatetool.markdown, MIT). Archi parses
// CommonMark with autolinks, inserted text, strikethrough, and tables, and writes the text with
// commonmark-java's TextContentRenderer (BSD-2-Clause, THIRD_PARTY_NOTICES.md) with a blank line
// between blocks. Its own rules: a link shows its destination only, and HTML shows nothing.
//
// The writer (TextContentWriter) and the text of each node (CoreTextContentNodeRenderer and the
// text renderers of the strikethrough, inserted text, and table extensions) are ported from
// commonmark-java 0.30, the version that Archi bundles, onto the tokens of markdown-it, the parser
// that the web app renders documentation with. The test fixture holds what commonmark-java gives
// for each case (`test/fixtures/markdown-text/`).
//
// Deviations, where markdown-it parses differently from commonmark-java, as the web app does too:
// - only a double tilde is strikethrough, where commonmark-java also takes a single one;
// - an address that starts with "www." without a scheme stays text, where Archi's autolinks make
//   it a link to http://www…, and so write that.

import { isJavaBlank } from '@webarchi/core';
import MarkdownIt from 'markdown-it';
import insert from 'markdown-it-ins';

import { boundTables } from './markdown-table.ts';

type Token = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number];

const markdown = new MarkdownIt({ html: true, linkify: true }).use(insert);
// The rows of the text's tables end without the empty cells beyond the web's bound (issue #475).
boundTables(markdown);
// The text keeps a destination as it is written: no URL encoding, and no refused protocols, since
// nothing becomes a link.
markdown.normalizeLink = (url) => url;
markdown.validateLink = () => true;

/** commonmark-java's TextContentWriter with `LineBreakRendering.SEPARATE_BLOCKS`. */
class TextWriter {
  #text = '';
  #last = '';
  #separator: string | undefined;
  readonly #prefixes: string[] = [];
  readonly #tight: boolean[] = [];

  whitespace(): void {
    if (this.#last !== '' && this.#last !== ' ') {
      this.write(' ');
    }
  }

  colon(): void {
    if (this.#last !== '' && this.#last !== ':') {
      this.write(':');
    }
  }

  line(): void {
    this.#append('\n');
    this.#writePrefixes();
  }

  block(): void {
    this.#separator = this.#tight.at(-1) === true ? '\n' : '\n\n';
  }

  resetBlock(): void {
    this.#separator = undefined;
  }

  write(text: string): void {
    if (this.#separator !== undefined) {
      for (const character of this.#separator) {
        this.#append(character);
        this.#writePrefixes();
      }
      this.#separator = undefined;
    }
    this.#append(text);
  }

  pushPrefix(prefix: string): void {
    this.#prefixes.push(prefix);
  }

  popPrefix(): void {
    this.#prefixes.pop();
  }

  pushTight(tight: boolean): void {
    this.#tight.push(tight);
  }

  popTight(): void {
    this.#tight.pop();
  }

  toString(): string {
    return this.#text;
  }

  #writePrefixes(): void {
    for (const prefix of this.#prefixes) {
      this.#append(prefix);
    }
  }

  #append(text: string): void {
    this.#text += text;
    if (text.length > 0) {
      this.#last = text.at(-1) ?? '';
    }
  }
}

/** A node of the document: an open and close token with what lies between, or one token. */
interface MarkdownNode {
  readonly type: string;
  readonly token: Token;
  readonly children: MarkdownNode[];
}

function treeOf(tokens: readonly Token[]): MarkdownNode[] {
  const root: MarkdownNode[] = [];
  const levels: MarkdownNode[][] = [root];
  for (const token of tokens) {
    const level = levels.at(-1) ?? root;
    if (token.nesting === 1) {
      const node: MarkdownNode = { type: token.type.replace(/_open$/, ''), token, children: [] };
      level.push(node);
      levels.push(node.children);
    } else if (token.nesting === -1) {
      levels.pop();
    } else {
      level.push({ type: token.type, token, children: treeOf(token.children ?? []) });
    }
  }
  return root;
}

/** An attribute of a token, as text. */
function attribute(token: Token, name: string): string | undefined {
  const value = token.attrGet(name);
  return value === null ? undefined : String(value);
}

const stripTrailingNewline = (text: string) => (text.endsWith('\n') ? text.slice(0, -1) : text);

/** A list is tight unless one of its items has a paragraph that markdown-it shows as one. */
const isTight = (list: MarkdownNode) =>
  !list.children.some((item) =>
    item.children.some((child) => child.type === 'paragraph' && !child.token.hidden),
  );

interface ListHolder {
  readonly marker: string;
  /** The number of the next item of an ordered list. */
  counter?: number;
}

/** The text of the nodes, as commonmark-java's text renderers write each kind. */
function render(nodes: readonly MarkdownNode[], writer: TextWriter, lists: ListHolder[]): void {
  nodes.forEach((node, index) => {
    const children = () => {
      render(node.children, writer, lists);
    };
    switch (node.type) {
      case 'paragraph':
      case 'heading':
        children();
        writer.block();
        break;
      case 'blockquote':
        writer.write('«');
        children();
        writer.resetBlock();
        writer.write('»');
        writer.block();
        break;
      case 'bullet_list':
      case 'ordered_list': {
        const start = Number(attribute(node.token, 'start') ?? 1);
        writer.pushTight(isTight(node));
        lists.push(
          node.type === 'ordered_list'
            ? { marker: node.token.markup, counter: start }
            : { marker: node.token.markup },
        );
        children();
        writer.popTight();
        writer.block();
        lists.pop();
        break;
      }
      case 'list_item': {
        const list = lists.at(-1);
        const marker =
          list?.counter === undefined
            ? (list?.marker ?? '')
            : `${String(list.counter)}${list.marker}`;
        writer.write(marker);
        writer.write(' ');
        writer.pushPrefix(' '.repeat(marker.length + 1));
        children();
        writer.block();
        writer.popPrefix();
        if (list?.counter !== undefined) {
          list.counter += 1;
        }
        break;
      }
      case 'fence':
      case 'code_block':
        writer.write(stripTrailingNewline(node.token.content));
        writer.block();
        break;
      case 'hr':
        writer.write('***');
        writer.block();
        break;
      case 'table':
        writer.pushTight(true);
        children();
        writer.popTight();
        writer.block();
        break;
      case 'tr':
        children();
        writer.block();
        break;
      case 'th':
      case 'td':
        children();
        // A delimiter after every cell but the last of the row.
        if (index < nodes.length - 1) {
          writer.write('|');
          writer.whitespace();
        }
        break;
      case 'text':
        writer.write(node.token.content);
        break;
      case 'softbreak':
      case 'hardbreak':
        writer.line();
        break;
      case 'code_inline':
        writer.write(`"${node.token.content}"`);
        break;
      case 's':
        writer.write('/');
        children();
        writer.write('/');
        break;
      case 'link': {
        // Archi's own rule: the destination only.
        const destination = attribute(node.token, 'href') ?? '';
        if (destination !== '') {
          writer.write(destination);
        }
        break;
      }
      case 'image':
        writeImage(node, writer, lists);
        break;
      case 'html_block':
      case 'html_inline':
        // Archi's own rule: HTML shows nothing.
        break;
      default:
        // The document, inline content, emphasis, strong emphasis, inserted text, and the parts
        // of a table: their content only.
        children();
    }
  });
}

/** An image as commonmark-java's `writeLink` writes it: "alt" (title: destination). */
function writeImage(node: MarkdownNode, writer: TextWriter, lists: ListHolder[]): void {
  const title = attribute(node.token, 'title');
  const destination = attribute(node.token, 'src') ?? '';
  const hasChild = node.children.length > 0;
  const hasTitle = title !== undefined && title !== destination;
  const hasDestination = destination !== '';
  if (hasChild) {
    writer.write('"');
    render(node.children, writer, lists);
    writer.write('"');
    if (hasTitle || hasDestination) {
      writer.whitespace();
      writer.write('(');
    }
  }
  if (hasTitle) {
    writer.write(title);
    if (hasDestination) {
      writer.colon();
      writer.whitespace();
    }
  }
  if (hasDestination) {
    writer.write(destination);
  }
  if (hasChild && (hasTitle || hasDestination)) {
    writer.write(')');
  }
}

/** Markdown as plain text; blank text stays as it is (`MarkdownConverter.toText`). */
export function markdownText(source: string): string {
  if (isJavaBlank(source)) {
    return source;
  }
  const writer = new TextWriter();
  render(treeOf(markdown.parse(source, {})), writer, []);
  return writer.toString();
}
