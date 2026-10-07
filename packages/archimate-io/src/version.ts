// Model version numbers, compared as Archi compares them.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md): StringUtils.compareVersionNumbers and
// versionNumberAsInt (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/utils/
// StringUtils.java).

import { parseJavaInt } from './java-values.ts';

/**
 * A version number as one integer: `major << 16`, plus `minor << 8`, plus `patch`, in Java int
 * arithmetic. An empty version, more than three parts, or a part that is not an integer gives 0.
 */
export function versionNumberAsInt(version: string | undefined): number {
  if (version === undefined || version === '') {
    return 0;
  }
  // Java's String.split drops trailing empty parts: "5.0." has two parts.
  const parts = version.split('.');
  while (parts.at(-1) === '') {
    parts.pop();
  }
  if (parts.length === 0 || parts.length > 3) {
    return 0;
  }
  const numbers: number[] = [];
  for (const part of parts) {
    const value = parseJavaInt(part);
    if (value === undefined) {
      return 0;
    }
    numbers.push(value);
  }
  const [major = 0, minor = 0, patch = 0] = numbers;
  return ((major << 16) + (minor << 8) + patch) | 0;
}

/** -1, 0, or 1 as `newer` is lower than, equal to, or higher than `older`. */
export function compareVersionNumbers(
  newer: string | undefined,
  older: string | undefined,
): number {
  return Math.sign(versionNumberAsInt(newer) - versionNumberAsInt(older));
}
