// Java's comparisons of strings that Archi's rules use, for the same answers in WebArchi:
// `String.trim`, `String.equalsIgnoreCase`, and `String.compareToIgnoreCase`. They compare UTF-16
// units, each mapped to one unit in upper case and then in lower case, as `Character.toUpperCase`
// and `Character.toLowerCase` map a `char`; a unit whose case mapping in JavaScript has more than
// one unit (such as `ß` to `SS`) stays as it is, as in Java.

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
 * A UTF-16 unit in upper case and then in lower case, as Java compares them without case. Java maps
 * `İ` (U+0130) to `i` in lower case, its simple mapping, where JavaScript adds a combining dot.
 */
function folded(unit: string): number {
  const upper = unit.toUpperCase();
  const single = upper.length === 1 ? upper : unit;
  if (single === 'İ') {
    return 0x69;
  }
  const lower = single.toLowerCase();
  return (lower.length === 1 ? lower : single).charCodeAt(0);
}

/** Java's `String.compareToIgnoreCase`. */
export function compareToIgnoreCase(a: string, b: string): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const [unitA, unitB] = [a.charAt(index), b.charAt(index)];
    if (unitA !== unitB) {
      const difference = folded(unitA) - folded(unitB);
      if (difference !== 0) {
        return difference;
      }
    }
  }
  return a.length - b.length;
}

/** Java's `String.equalsIgnoreCase`. */
export function equalsIgnoreCase(a: string, b: string): boolean {
  return a.length === b.length && compareToIgnoreCase(a, b) === 0;
}
