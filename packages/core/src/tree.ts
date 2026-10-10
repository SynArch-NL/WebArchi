// The labels and order of the model tree, rebuilt from Archi (ADR-0011):
//   com.archimatetool.editor/…/ui/ArchiLabelProvider.java       getLabel, getLabelNormalised
//   com.archimatetool.editor/…/utils/StringUtils.java           isSet, normaliseNewLineCharacters
//   com.archimatetool.editor/…/views/tree/TreeModelViewer.java  the comparator and the text of a
//                                                               relationship in the tree
//
// Deviation from Archi: Archi sorts with Java's Collator for the default locale, WebArchi with
// Intl.Collator('en'), its closest equivalent (decision G: English as the base language). The two
// can differ for rare characters.

import { DEFAULT_NAMES, TOOL_DEFAULT_NAMES } from './generated/metamodel.ts';

/** Line breaks, as Archi's `normaliseNewLineCharacters` replaces them with one space. */
const LINE_BREAKS = /(\r\n|\r|\n)+/g;

/** Text with every run of line breaks as one space (`normaliseNewLineCharacters`). */
export function normaliseLineBreaks(text: string): string {
  return text.replace(LINE_BREAKS, ' ');
}

/** Archi's default name of a class: a concept type, a folder, or a kind of view. */
export function defaultName(className: string): string {
  return (
    (DEFAULT_NAMES as Readonly<Record<string, string>>)[className] ??
    (TOOL_DEFAULT_NAMES as Readonly<Record<string, string>>)[className] ??
    ''
  );
}

/**
 * The label of an object, as Archi's model tree shows it: the name with its line breaks replaced
 * by one space, or the default name of its class when the name is empty.
 */
export function treeLabel(className: string, name: string | undefined): string {
  const label = name !== undefined && name.length > 0 ? name : defaultName(className);
  return normaliseLineBreaks(label);
}

/** The text of a relationship in the model tree: "label (source label - target label)". */
export function relationshipTreeText(
  label: string,
  sourceLabel: string,
  targetLabel: string,
): string {
  return `${label} (${sourceLabel} - ${targetLabel})`;
}

/** What the order of the model tree needs to know of a node. */
export interface TreeSortKey {
  /** Folders come before every other node. */
  readonly isFolder: boolean;
  /** Only user folders are sorted by label; the other folders keep the model order. */
  readonly isUserFolder: boolean;
  /** The label of {@link treeLabel}, not the text of a relationship. */
  readonly label: string;
  /** The place in the model, which decides between nodes that the comparator finds equal. */
  readonly position: number;
}

const collator = new Intl.Collator('en');

/** Compares two labels as the model tree does, also for the lists that Archi does not order. */
export function compareLabels(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * Archi's comparator of the model tree (`TreeModelViewer`): folders before other nodes; two
 * folders of which one is not a user folder are equal; the rest by label. Nodes that compare
 * equal keep the model order, as Archi's stable sort keeps them.
 */
export function compareTreeNodes(a: TreeSortKey, b: TreeSortKey): number {
  if (a.isFolder !== b.isFolder) {
    return a.isFolder ? -1 : 1;
  }
  const byLabel =
    a.isFolder && (!a.isUserFolder || !b.isUserFolder) ? 0 : compareLabels(a.label, b.label);
  return byLabel !== 0 ? byLabel : a.position - b.position;
}

/** The nodes in the order of the model tree, as a new array. */
export function sortTreeNodes<T extends TreeSortKey>(nodes: readonly T[]): T[] {
  return [...nodes].sort(compareTreeNodes);
}
