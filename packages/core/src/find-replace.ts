// Find and replace: which names match, what a replace makes of them, and the order in which a view
// and the model tree are searched.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…:
//   ui/findreplace/AbstractFindReplaceProvider.java   getSearchStringPattern, getReplacedString,
//                                                     canFind, canReplace
//   diagram/DiagramEditorFindReplaceProvider.java     getMatchingEditParts, matches,
//                                                     getStringFromEditPart, findNextEditPart
//   views/tree/TreeModelViewerFindReplaceProvider.java matches, findNextElement
//
// Deviations from Archi (refinement of iteration 14):
// - Whole Word applies to a replace too; Archi replaces every occurrence of the text.
// - The replacement is inserted as typed; Archi reads `$` and `\` in it as a regular expression's
//   replacement, so that `$1` fails.
// - The order of the model tree is the app-api's (`sortTreeNodes`); the tree's candidates come
//   from it in that order.
// - Whole Word takes the letters, marks, and digits of every script as word characters, so that
//   "Café" is a whole word in "Café Bar" and "Co" is none in "Coördinatie"; JavaScript's `\b`
//   knows the ASCII ones only (review of iteration 14).

import type { AnyDiagramModel } from './generated/model-types.ts';

type Fields = Readonly<Record<string, unknown>>;

export interface FindOptions {
  /** Case Sensitive: off compares without case, as Unicode folds it. */
  readonly caseSensitive?: boolean;
  /** Whole Word: the text between word boundaries. */
  readonly wholeWord?: boolean;
}

/** Whether a text can be searched for: it is not empty (`canFind`, `StringUtils.isSet`). */
export function canFind(find: string | undefined): find is string {
  return find !== undefined && find.length > 0;
}

/** Whether a replace can be made: a text to find and a replacement, which may be empty. */
export function canReplace(find: string | undefined, replace: string | undefined): boolean {
  return canFind(find) && replace !== undefined;
}

const SYNTAX = /[.*+?^${}()|[\]\\/]/g;

/** A word character of any script: a letter, a mark, a digit, or the underscore. */
const WORD = '[\\p{L}\\p{M}\\p{N}_]';
const WORD_CHARACTER = new RegExp(`^${WORD}$`, 'u');

/**
 * The text between word boundaries, as `\b` sets them, with the word characters of every script:
 * a text that starts or ends with a word character has none beside it there, and one that starts
 * or ends with another character has one beside it.
 */
function wholeWordSource(literal: string, find: string): string {
  const isWord = (character: string | undefined) =>
    character !== undefined && WORD_CHARACTER.test(character);
  // The first and the last code point, also beyond the Basic Multilingual Plane.
  const before = isWord(/^./su.exec(find)?.[0]) ? `(?<!${WORD})` : `(?<=${WORD})`;
  const after = isWord(/.$/su.exec(find)?.[0]) ? `(?!${WORD})` : `(?=${WORD})`;
  return `${before}${literal}${after}`;
}

/** The pattern of a text to find, taken literally (`getSearchStringPattern`). */
function findPattern(find: string, options: FindOptions, global: boolean): RegExp {
  const literal = find.replace(SYNTAX, '\\$&');
  const source = options.wholeWord === true ? wholeWordSource(literal, find) : literal;
  return new RegExp(source, `${global ? 'g' : ''}${options.caseSensitive === true ? 'u' : 'iu'}`);
}

/** Whether a text holds the text to find (`String.matches(getSearchStringPattern)`). */
export function matchesFindText(
  text: string | undefined,
  find: string | undefined,
  options: FindOptions = {},
): boolean {
  return text !== undefined && canFind(find) && findPattern(find, options, false).test(text);
}

/**
 * A text with every occurrence of the text to find replaced (`getReplacedString`), the
 * replacement inserted as typed.
 */
export function replacedText(
  text: string,
  find: string,
  replace: string,
  options: FindOptions = {},
): string {
  return canFind(find) ? text.replace(findPattern(find, options, true), () => replace) : text;
}

/**
 * The next candidate that matches, from the one after `from` forward or backward
 * (`findNextElement`, `findNextEditPart`); from the first or the last when `from` is not given.
 * With `wrap`, as a view searches, the search starts again from the first or last when it finds
 * nothing after `from`; the model tree does not wrap around.
 */
export function findNext<T extends { readonly id: string }>(
  candidates: readonly T[],
  matches: (candidate: T) => boolean,
  from: string | undefined,
  options: { readonly forward: boolean; readonly wrap: boolean },
): T | undefined {
  if (candidates.length === 0) {
    return undefined;
  }
  const step = options.forward ? 1 : -1;
  const start =
    from === undefined
      ? options.forward
        ? 0
        : candidates.length - 1
      : candidates.findIndex((candidate) => candidate.id === from) + step;
  for (let index = start; index >= 0 && index < candidates.length; index += step) {
    const candidate = candidates[index];
    if (candidate !== undefined && matches(candidate)) {
      return candidate;
    }
  }
  return from !== undefined && options.wrap
    ? findNext(candidates, matches, undefined, options)
    : undefined;
}

// ---- The model tree ----

/** What the model tree's search sees of a node. */
export interface TreeFindCandidate {
  readonly id: string;
  readonly kind: 'model' | 'folder' | 'element' | 'relationship' | 'view';
  /** The folder's type, for a folder; only user folders can be renamed. */
  readonly folderType?: string;
  readonly name: string | undefined;
}

export interface TreeFindOptions extends FindOptions {
  /** Include Folders: user folders match too. */
  readonly includeFolders?: boolean;
  /** Include Relations: relationships match too. */
  readonly includeRelations?: boolean;
}

/**
 * Whether a node of the model tree matches (`TreeModelViewerFindReplaceProvider.matches`): its
 * name holds the text; a folder only with Include Folders and when it can be renamed, a user
 * folder; a relationship only with Include Relations.
 */
export function matchesInTree(
  candidate: TreeFindCandidate,
  find: string | undefined,
  options: TreeFindOptions = {},
): boolean {
  if (candidate.kind === 'folder') {
    if (options.includeFolders !== true || candidate.folderType !== 'user') {
      return false;
    }
  }
  if (candidate.kind === 'relationship' && options.includeRelations !== true) {
    return false;
  }
  return matchesFindText(candidate.name, find, options);
}

// ---- A view ----

/** What the search of a view sees of a component. */
export interface ViewFindCandidate {
  readonly id: string;
  /** The text searched: a note's text, or the name the component shows. */
  readonly text: string | undefined;
  /** Whether the component can be selected; a hidden connection cannot. */
  readonly selectable: boolean;
}

export interface ViewFindSource {
  /** The name of a concept that the view shows. */
  readonly conceptName: (id: string) => string | undefined;
  /** The name of a view that a view reference shows. */
  readonly viewName: (id: string) => string | undefined;
  /** Whether a connection is hidden, as a nested connection is. */
  readonly hidden?: (connectionId: string) => boolean;
}

const TEXT_CLASSES = new Set(['DiagramModelNote', 'SketchModelSticky']);

/**
 * The text that the search of a view reads from a component (`getStringFromEditPart`): the text
 * of a note, the name of a component's concept or of a view reference's view, or its own name.
 */
function searchedText(component: Fields, source: ViewFindSource): string | undefined {
  const text = (name: string) =>
    typeof component[name] === 'string' ? component[name] : undefined;
  if (TEXT_CLASSES.has(String(component.eClass))) {
    return text('content');
  }
  const concept = text('archimateElement') ?? text('archimateRelationship');
  if (concept !== undefined) {
    return source.conceptName(concept);
  }
  const view = text('referencedModel');
  if (component.eClass === 'DiagramModelReference') {
    return view === undefined ? undefined : source.viewName(view);
  }
  return text('name');
}

/**
 * The components of a view in the order of its search (`getMatchingEditParts`): each object, then
 * with Include Relations the connections that start at it, then its nested objects. A connection
 * that starts at a connection is not searched, as Archi does not search it; the view itself is not.
 */
export function viewFindCandidates(
  view: AnyDiagramModel,
  source: ViewFindSource,
  options: { readonly includeRelations?: boolean } = {},
): ViewFindCandidate[] {
  const result: ViewFindCandidate[] = [];
  const visit = (object: Fields) => {
    result.push({ id: String(object.id), text: searchedText(object, source), selectable: true });
    if (options.includeRelations === true) {
      const connections = Array.isArray(object.sourceConnections)
        ? (object.sourceConnections as Fields[])
        : [];
      for (const connection of connections) {
        const id = String(connection.id);
        result.push({
          id,
          text: searchedText(connection, source),
          selectable: source.hidden?.(id) !== true,
        });
      }
    }
    const children = Array.isArray(object.children) ? (object.children as Fields[]) : [];
    children.forEach(visit);
  };
  const children = (view as unknown as Fields).children;
  (Array.isArray(children) ? (children as Fields[]) : []).forEach(visit);
  return result;
}

/** Whether a component of a view matches (`DiagramEditorFindReplaceProvider.matches`). */
export function matchesInView(
  candidate: ViewFindCandidate,
  find: string | undefined,
  options: FindOptions = {},
): boolean {
  return candidate.selectable && matchesFindText(candidate.text, find, options);
}
