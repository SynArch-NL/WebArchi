// What the picker of the touch shell offers to create (touch-shell-plan §2.4, "New"): the element
// types that the view's viewpoint allows, in the order of Quick Add (`quickAddEntries`: Other
// first, the Junction last), and the model's specializations of those types, by name as the
// palette sorts them, after the view's own objects of Quick Add: Note, Group, and Legend (#174),
// which a view built from nothing needs first; with an empty field, the entries used last in this
// browser before them all. Of those, the specializations are a model's and are kept for the user's
// session only (#301, browserStorage.ts); the types stay for the browser.

import {
  compareLabels,
  defaultName,
  getViewpoint,
  isAllowedConcept,
  isElementType,
  quickAddEntries,
  quickAddLabel,
  type ConceptType,
} from '@webarchi/core';

import { readStoredJson, writeStoredJson } from '../browserStorage.ts';

/** A specialization of the model, as the menus offer it. */
export interface NewProfile {
  readonly id: string;
  readonly name: string;
  readonly conceptType: string;
  /** Where the browser finds its image, which is its icon; none without one. */
  readonly imageUrl?: string;
}

/** An entry of "New": an element type, or a specialization of one. */
export interface NewEntry {
  /** The key of the entry, also for the types used last: the type, or the specialization. */
  readonly key: string;
  readonly elementType: string;
  readonly profile?: { readonly id: string; readonly name: string };
  /** The name of the type or the specialization. */
  readonly label: string;
  /**
   * A view's own object instead of an element: a note, a group, or a legend, which is a note;
   * `elementType` then names its icon.
   */
  readonly object?: {
    readonly eClass: 'DiagramModelNote' | 'DiagramModelGroup';
    readonly legend?: boolean;
  };
}

const MAX_RECENT = 5;

/** The key of an entry of an element type, or of a specialization. */
export const typeKey = (elementType: string) => `type:${elementType}`;
export const profileKey = (profileId: string) => `profile:${profileId}`;

/**
 * The entries of "New" for a view of a viewpoint, with the specializations of the model; the
 * entries used last, by their keys, first.
 */
export function newEntries(
  viewpoint: string | undefined,
  profiles: readonly NewProfile[],
  recent: readonly string[] = [],
): NewEntry[] {
  const definition = getViewpoint(viewpoint);
  const types = quickAddEntries(definition).flatMap((entry): NewEntry[] =>
    entry.kind === 'element'
      ? [
          {
            key: typeKey(entry.elementType),
            elementType: entry.elementType,
            label: defaultName(entry.elementType),
          },
        ]
      : [],
  );
  const specializations = profiles
    .filter(
      (profile) =>
        isElementType(profile.conceptType) &&
        isAllowedConcept(definition, profile.conceptType as ConceptType),
    )
    .sort((a, b) => compareLabels(a.name, b.name))
    .map((profile): NewEntry => ({
      key: profileKey(profile.id),
      elementType: profile.conceptType,
      profile: { id: profile.id, name: profile.name },
      label: profile.name,
    }));
  const objects = quickAddEntries(definition).flatMap((entry): NewEntry[] => {
    switch (entry.kind) {
      case 'object':
        return [
          {
            key: `object:${entry.eClass}`,
            elementType: entry.eClass,
            label: quickAddLabel(entry),
            object: { eClass: entry.eClass },
          },
        ];
      case 'legend':
        return [
          {
            key: 'object:legend',
            elementType: 'DiagramModelLegend',
            label: quickAddLabel(entry),
            object: { eClass: 'DiagramModelNote', legend: true },
          },
        ];
      default:
        return [];
    }
  });
  const all = [...objects, ...types, ...specializations];
  const first = recent.flatMap((key) => all.filter((entry) => entry.key === key));
  return [...first, ...all.filter((entry) => !first.includes(entry))];
}

/** The keys of the entries used last in this browser, newest first. */
export function recentTypes(): readonly string[] {
  const stored = readStoredJson('recentTypes');
  return Array.isArray(stored)
    ? stored.filter((each): each is string => typeof each === 'string').slice(0, MAX_RECENT)
    : [];
}

/** Notes that an entry was used. */
export function rememberType(key: string): void {
  const next = [key, ...recentTypes().filter((each) => each !== key)].slice(0, MAX_RECENT);
  // Without storage, "New" keeps the order of Quick Add.
  writeStoredJson('recentTypes', next);
}
