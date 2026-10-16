// Quick Add: the entries of the popup that adds an object at the pointer, and its filter.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md),
// com.archimatetool.editor/…/diagram/actions/NewElementHandler.java: the entries (addEClasses with
// VIEWPOINTS_HIDE_PALETTE_ELEMENTS) and the label of the legend.
//
// The filter is Eclipse's SearchPattern with RULE_SUBSTRING_MATCH and its DEFAULT_MATCH_RULES, and
// the bold parts are JFace's StyledStringHighlighter. Both are EPL-2.0 and not in this repository;
// their behaviour as Eclipse documents it is rebuilt here, not their code:
// - an empty filter shows everything (RULE_BLANK_MATCH);
// - a filter that ends with a space or "<" matches the whole label (RULE_EXACT_MATCH);
// - `*` matches any text and `?` one character, anywhere in the label (RULE_PATTERN_MATCH with
//   RULE_SUBSTRING_MATCH);
// - otherwise the filter matches a part of the label (RULE_SUBSTRING_MATCH), or its humps, each
//   starting with a capital, the starts of the label's words in order (RULE_CAMELCASE_MATCH:
//   "BuAc" and "BA" match "Business Actor");
// - letters are compared without case, except the capitals of a camel case filter.

import { ELEMENT_CATEGORIES, type ViewpointDefinition } from './generated/metamodel.ts';
import type { ConceptType } from './generated/metamodel.ts';
import { defaultName } from './tree.ts';
import { isAllowedConcept } from './viewpoints.ts';

/** An entry of the Quick Add popup. */
export type QuickAddEntry =
  | { readonly kind: 'element'; readonly elementType: string }
  | { readonly kind: 'object'; readonly eClass: 'DiagramModelNote' | 'DiagramModelGroup' }
  | { readonly kind: 'legend' };

/** The order of the element types in Quick Add: Other first, the Junction last. */
const ORDER = [
  'other',
  'strategy',
  'business',
  'application',
  'technology',
  'physical',
  'motivation',
  'implementationMigration',
  'connector',
] as const;

/**
 * The entries of the Quick Add popup (`NewElementHandler`): the element types of Other, Strategy,
 * Business, Application, Technology, Physical, Motivation, and Implementation and Migration, and
 * the Junction, limited to the viewpoint unless `hideByViewpoint` is off; then Note, Group, and
 * Legend.
 */
export function quickAddEntries(
  viewpoint: ViewpointDefinition,
  hideByViewpoint = true,
): QuickAddEntry[] {
  const types = ORDER.flatMap(
    (id) => ELEMENT_CATEGORIES.find((category) => category.id === id)?.elementTypes ?? [],
  ).filter(
    (elementType) => !hideByViewpoint || isAllowedConcept(viewpoint, elementType as ConceptType),
  );
  return [
    ...types.map((elementType): QuickAddEntry => ({ kind: 'element', elementType })),
    { kind: 'object', eClass: 'DiagramModelNote' },
    { kind: 'object', eClass: 'DiagramModelGroup' },
    { kind: 'legend' },
  ];
}

/** The label of an entry: the default name of its class, or "Legend". */
export function quickAddLabel(entry: QuickAddEntry): string {
  switch (entry.kind) {
    case 'element':
      return defaultName(entry.elementType);
    case 'object':
      return defaultName(entry.eClass);
    case 'legend':
      return 'Legend';
  }
}

/** A part of a label that a filter matches, from `start` up to `end`. */
export interface MatchedPart {
  readonly start: number;
  readonly end: number;
}

const lower = (text: string) => text.toLowerCase();

const SYNTAX = /[.*+?^${}()|[\]\\/]/g;

/** A piece of a pattern as a regular expression: `?` any character, the rest literally. */
const pieceSource = (piece: string) =>
  piece
    .split('?')
    .map((part) => part.replace(SYNTAX, '\\$&'))
    .join('.');

/**
 * The parts of a label that a pattern with `*` and `?` matches, anywhere in it or, for an exact
 * match, the whole of it; or nothing. The parts are the pattern's pieces between the `*`s.
 */
function wildcardParts(pattern: string, label: string, whole: boolean): MatchedPart[] | undefined {
  const source = pattern
    .split('*')
    .map((piece) => `(${pieceSource(piece)})`)
    .join('.*?');
  const match = new RegExp(whole ? `^${source}$` : source, 'isud').exec(label);
  if (match?.indices === undefined) {
    return undefined;
  }
  return match.indices
    .slice(1)
    .filter((range): range is [number, number] => range !== undefined && range[1] > range[0])
    .map(([start, end]) => ({ start, end }));
}

/** The starts of the words of a label: after a non-letter, or at a capital. */
function humpStarts(label: string): number[] {
  const starts: number[] = [];
  for (let index = 0; index < label.length; index++) {
    const char = label[index] ?? '';
    const before = label[index - 1] ?? ' ';
    const isWordChar = /[\p{L}\p{N}]/u.test(char);
    if (isWordChar && (!/[\p{L}\p{N}]/u.test(before) || /\p{Lu}/u.test(char))) {
      starts.push(index);
    }
  }
  return starts;
}

/** The parts of a label that a camel case filter matches, or nothing. */
function camelCaseParts(filter: string, label: string): MatchedPart[] | undefined {
  const humps = filter.split(/(?=\p{Lu})/u).filter((hump) => hump.length > 0);
  if (humps.length < 2 || !/^\p{Lu}/u.test(humps[1] ?? '')) {
    return undefined;
  }
  const starts = humpStarts(label);
  const parts: MatchedPart[] = [];
  let next = 0;
  for (const hump of humps) {
    const start = starts[next];
    if (start === undefined) {
      return undefined;
    }
    const head = hump[0] ?? '';
    const text = label.slice(start, start + hump.length);
    const sameHead = /\p{Lu}/u.test(head)
      ? text.startsWith(head)
      : lower(text[0] ?? '') === lower(head);
    if (!sameHead || lower(text.slice(1)) !== lower(hump.slice(1)) || text.length < hump.length) {
      return undefined;
    }
    parts.push({ start, end: start + hump.length });
    next++;
  }
  return parts;
}

/**
 * The parts of a label that a Quick Add filter matches, for the bold text, or nothing when it
 * does not match. An empty filter matches with no parts.
 */
export function quickAddMatch(filter: string, label: string): MatchedPart[] | undefined {
  if (filter.length === 0) {
    return [];
  }
  const exact = filter.endsWith(' ') || filter.endsWith('<');
  const pattern = exact ? filter.slice(0, -1) : filter;
  if (pattern.length === 0) {
    return [];
  }
  if (/[*?]/.test(pattern) || exact) {
    return wildcardParts(pattern, label, exact);
  }
  const at = lower(label).indexOf(lower(pattern));
  if (at >= 0) {
    return [{ start: at, end: at + pattern.length }];
  }
  return camelCaseParts(pattern, label);
}
