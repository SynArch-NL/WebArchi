// Where the root element of an XML text begins, for the checks that tell a file's kind by its root
// element without parsing the text.

/** The index behind `end`, looked for from `from`, or `undefined` for a text without it. */
function behind(text: string, end: string, from: number): number | undefined {
  const at = text.indexOf(end, from);
  return at < 0 ? undefined : at + end.length;
}

function spaceEnd(text: string, from: number): number {
  const space = /\s*/y;
  space.lastIndex = from;
  space.exec(text);
  return space.lastIndex;
}

/** The index behind a document type declaration that begins at `from`, its own subset included. */
function doctypeEnd(text: string, from: number): number | undefined {
  const mark = /[[>]/g;
  mark.lastIndex = from;
  const first = mark.exec(text);
  if (first === null) {
    return undefined;
  }
  if (first[0] === '>') {
    return mark.lastIndex;
  }
  // The subset ends at the first bracket with nothing but white space before the closing mark.
  for (
    let close = text.indexOf(']', mark.lastIndex);
    close >= 0;
    close = text.indexOf(']', close + 1)
  ) {
    const after = spaceEnd(text, close + 1);
    if (text[after] === '>') {
      return after + 1;
    }
  }
  return undefined;
}

/**
 * The index at which the root element of an XML text begins: behind the white space (a byte order
 * mark included), the processing instructions (the XML declaration among them), the comments, and,
 * where `doctype` allows one, the document type declaration. It stops at the first part that is
 * none of these or that does not end. It walks over the text once, so that its cost grows with the
 * length of the text alone, whatever the text holds.
 */
export function xmlRootStart(text: string, options: { readonly doctype?: boolean } = {}): number {
  let at = spaceEnd(text, 0);
  for (;;) {
    let end: number | undefined;
    if (text.startsWith('<?', at)) {
      end = behind(text, '?>', at + 2);
    } else if (text.startsWith('<!--', at)) {
      end = behind(text, '-->', at + 4);
    } else if (options.doctype === true && text.startsWith('<!DOCTYPE', at)) {
      end = doctypeEnd(text, at);
    }
    if (end === undefined) {
      return at;
    }
    at = spaceEnd(text, end);
  }
}
