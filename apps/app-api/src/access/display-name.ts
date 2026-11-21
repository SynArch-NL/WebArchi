// A user's display name as the app-api stores it (#168): one line of text with at least one visible
// character. The name is written outside the web too, as in the salutation of the mail with a
// one-time code (codes.ts), where a line break would add lines of the name's own and a name of
// invisible characters would address nobody. The rule therefore holds where a name is stored (the
// access store, for every writer), and whatever writes a name stored before the rule reads it
// through the same function.

/**
 * The name on one line: every run of white space and control characters is one space, and the ends
 * are trimmed. `undefined` when no visible character is left, as of an empty name or one of
 * zero-width characters alone; a format character inside a name, such as a joiner, stays.
 */
export function oneLineName(raw: string): string | undefined {
  const name = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return /[^\s\p{Cf}]/u.test(name) ? name : undefined;
}
