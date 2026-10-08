// Text values as Java and EMF read them, so attribute values of a .archimate file get the same
// outcome as in Archi.

const JAVA_INT_MIN = -2147483648;
const JAVA_INT_MAX = 2147483647;

/**
 * An integer as Java's `Integer.parseInt` reads it: an optional sign and decimal digits within
 * the range of a Java int; anything else, including spaces, is `undefined`. Unlike Java, only
 * ASCII digits are accepted.
 */
export function parseJavaInt(text: string): number | undefined {
  if (!/^[+-]?[0-9]+$/.test(text)) {
    return undefined;
  }
  const value = Number(text);
  if (value < JAVA_INT_MIN || value > JAVA_INT_MAX) {
    return undefined;
  }
  // Java has no negative zero: "-0" is 0.
  return value === 0 ? 0 : value;
}

/** A boolean as EMF reads it: `true` or `false` in any case; anything else is `undefined`. */
export function parseEmfBoolean(text: string): boolean | undefined {
  if (/^true$/i.test(text)) {
    return true;
  }
  return /^false$/i.test(text) ? false : undefined;
}
