// The rule of a number field in both shells (#305), after the spinners of Archi's property
// sections: a field takes whole numbers within bounds, such as an opacity from 0 to 255 or a
// legend's rows per column. Each shell draws the field and says when its text applies (the classic
// shell's `SpinnerControl`, the touch shell's `NumberInput`).

/**
 * The whole number that a text holds, or nothing for any other text: an empty one, a fraction such
 * as 1.9, or the exponent that a number field takes, such as 1e2, which no count of rows means.
 */
export function wholeNumberOf(text: string): number | undefined {
  const trimmed = text.trim();
  return /^[-+]?\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

/**
 * The number that a field applies for the text typed: its whole number, or the nearest bound when
 * it is out of range; nothing for a text that is no whole number, for which the field shows the
 * stored value again.
 */
export function wholeNumberWithin(text: string, min: number, max: number): number | undefined {
  const typed = wholeNumberOf(text);
  return typed === undefined ? undefined : Math.min(max, Math.max(min, typed));
}
