// The regular expressions of the label renderers. Ported from Archi (MIT, THIRD_PARTY_NOTICES.md),
// in com.archimatetool.editor/…/ui/textrender/: ITextRenderer (the prefixes), NameRenderer,
// DocumentationRenderer, TypeRenderer, SpecializationRenderer, PropertiesRenderer,
// TextContentRenderer, IfRenderer, and WordWrapRenderer. Kept apart from the renderers in
// `label-expressions.ts` so that their tests can reach them (issue #500); the package's entry does
// not export them.
//
// Each pattern matches in time linear in the text that it scans: every repetition has, at each
// position, at most one alternative that can go on, and stops at the start of the next expression.
// The one change to Archi's patterns is in the text of `${if:…}` and `${nvl:…}` (`ACCEPTED_CHAR`,
// issue #500).

// The prefixes (ITextRenderer): one optional group, of a core prefix or a connection prefix.
const CORE_PREFIXES = 'mfolder|vfolder|model|view|source|target|parent';
const CONNECTION_PREFIXES =
  '(?:connection:|triggering:|access:|specialization:|composition:|assignment:|aggregation:|' +
  'realization:|serving:|influence:|flow:|association:)(?:source|target)';
const ALL_PREFIXES_GROUP = `(${CORE_PREFIXES}|${CONNECTION_PREFIXES})?`;
const START = String.raw`\$` + ALL_PREFIXES_GROUP + String.raw`\{`;
const NOT_START = `(?!${START})`;
const KEY = `(${NOT_START}[^}])+`;

const pattern = (source: string) => new RegExp(source, 'g');
export const NAME = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{name\}`);
export const DOCUMENTATION = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{(documentation|doc)\}`);
export const TYPE = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{type\}`);
export const SPECIALIZATION = pattern(String.raw`\$${ALL_PREFIXES_GROUP}\{specialization\}`);
export const PROPERTY_VALUE = pattern(String.raw`${START}property:(${KEY})\}`);
export const PROPERTIES = pattern(String.raw`${START}properties\}`);
export const PROPERTIES_VALUES = pattern(String.raw`${START}propertiesvalues\}`);
export const FILTERED_PROPERTIES = pattern(String.raw`${START}properties:([^:]*):(${KEY})\}`);
export const CONTENT = pattern(String.raw`\$(connection:(?:source|target))?\{content\}`);
/**
 * A character of the text of `${if:…}` and `${nvl:…}`: one that is no colon, brace, or backslash,
 * or an escaped backslash. Archi's `acceptedChar` (IfRenderer) also takes an escaped colon, which
 * `TEXT_WITHOUT_EXPRESSIONS` already takes as its first alternative, so that a run of n escaped
 * colons matched in 2^n ways, which a backtracking engine (JavaScript's, as Java's) tries one by
 * one when the expression does not close: each escaped colon doubled the time (issue #500). Without
 * it, the text matches the same strings with the same groups: the lookahead before it never fails at
 * a backslash, so both alternatives matched the same two characters, and the first was always tried
 * first.
 */
const ACCEPTED_CHAR = String.raw`(?:[^:}\\]|\\\\)`;
const TEXT_WITHOUT_EXPRESSIONS = String.raw`(?:\\:|${NOT_START}${ACCEPTED_CHAR})*`;
const T = TEXT_WITHOUT_EXPRESSIONS;
export const IF_THEN_ELSE = pattern(String.raw`\$\{if:(?<IF>${T}):(?<THEN>${T}):(?<ELSE>${T})\}`);
export const IF_THEN = pattern(String.raw`\$\{if:(?<IF>${T}):(?<THEN>${T})\}`);
export const NVL = pattern(String.raw`\$\{nvl:(?<COND>${T}):(?<ALT>${T})\}`);
export const WORD_WRAP = pattern(String.raw`\$\{wordwrap:([0-9]+):(${KEY})\}`);
