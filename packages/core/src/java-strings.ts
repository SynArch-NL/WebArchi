// Java's comparisons of strings that Archi's rules use, for the same answers in WebArchi:
// `String.trim`, `String.equalsIgnoreCase`, and `String.compareToIgnoreCase`. They compare UTF-16
// units, and where two differ, the characters they belong to: a surrogate pair is one character, as
// Java compares since Java 16 (Archi runs on Java 21). Each character is mapped to one character in
// upper case and then in lower case, as `Character.toUpperCase` and `Character.toLowerCase` map a
// code point; a character whose case mapping in JavaScript has more than one character (such as
// `ß` to `SS`) stays as it is, as in Java.

/** Java's `String.trim`: without the characters up to U+0020 at either end. */
export function javaTrim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) <= 0x20) {
    start++;
  }
  while (end > start && value.charCodeAt(end - 1) <= 0x20) {
    end--;
  }
  return value.slice(start, end);
}

/**
 * A character in upper case and then in lower case, as Java compares them without case. Java maps
 * `İ` (U+0130) to `i` in lower case, its simple mapping, where JavaScript adds a combining dot.
 */
function folded(codePoint: number): number {
  const character = String.fromCodePoint(codePoint);
  const one = (text: string) =>
    text.length === String.fromCodePoint(text.codePointAt(0) ?? 0).length;
  const upper = character.toUpperCase();
  const single = one(upper) ? upper : character;
  if (single === 'İ') {
    return 0x69;
  }
  const lower = single.toLowerCase();
  return (one(lower) ? lower : single).codePointAt(0) ?? codePoint;
}

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The character of the unit at `index`: a surrogate with its other half, or else the unit; and
 * whether it also takes the next unit, a high surrogate's low one.
 */
function characterAt(text: string, index: number): { codePoint: number; takesNext: boolean } {
  const unit = text.charCodeAt(index);
  if (isLowSurrogate(unit) && index > 0 && isHighSurrogate(text.charCodeAt(index - 1))) {
    return { codePoint: text.codePointAt(index - 1) ?? unit, takesNext: false };
  }
  if (
    isHighSurrogate(unit) &&
    index + 1 < text.length &&
    isLowSurrogate(text.charCodeAt(index + 1))
  ) {
    return { codePoint: text.codePointAt(index) ?? unit, takesNext: true };
  }
  return { codePoint: unit, takesNext: false };
}

/** Java's `String.compareToIgnoreCase`. */
export function compareToIgnoreCase(a: string, b: string): number {
  for (let indexA = 0, indexB = 0; indexA < a.length && indexB < b.length; indexA++, indexB++) {
    const [unitA, unitB] = [a.charCodeAt(indexA), b.charCodeAt(indexB)];
    if (unitA === unitB || folded(unitA) === folded(unitB)) {
      continue;
    }
    const characterA = characterAt(a, indexA);
    const characterB = characterAt(b, indexB);
    indexA += characterA.takesNext ? 1 : 0;
    indexB += characterB.takesNext ? 1 : 0;
    const difference = folded(characterA.codePoint) - folded(characterB.codePoint);
    if (difference !== 0) {
      return difference;
    }
  }
  return a.length - b.length;
}

/** Java's `String.equalsIgnoreCase`. */
export function equalsIgnoreCase(a: string, b: string): boolean {
  return a.length === b.length && compareToIgnoreCase(a, b) === 0;
}
