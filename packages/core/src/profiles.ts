// The rules of a model's specializations (profiles): finding and matching them by name and concept
// type, their usage and order, and what Archi's Specializations Manager accepts.
//
// Ported from Archi (MIT, see THIRD_PARTY_NOTICES.md):
// - ArchimateModelUtils.hasProfileByNameAndType, getProfileByNameAndType,
//   findProfilesForConceptType, findProfilesUsage, isMatchingProfile, and sortProfiles
//   (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/ArchimateModelUtils.java);
// - ProfilesManagerDialog.isValidProfileNameAndType, generateNewProfileName, canHaveImage, the
//   rename of its Name column, the concept types of its Restricted To column, and why that column
//   cannot change a specialization in use (archi-master/com.archimatetool.editor/src/com/
//   archimatetool/editor/tools/ProfilesManagerDialog.java).

import { isElementType, isRelationshipType } from './metamodel.ts';
import { equalsIgnoreCase, compareToIgnoreCase } from './java-strings.ts';
import { isJavaBlank } from './label-expressions.ts';
import { visitModel } from './model.ts';
import { compareLabels, defaultName } from './tree.ts';
import { ELEMENT_TYPES, RELATIONSHIP_TYPES } from './generated/metamodel.ts';
import type { ArchimateModel } from './generated/model-types.ts';

/** What the rules need of a specialization: its name and the class it specializes. */
export interface ProfileLike {
  readonly name: string;
  readonly conceptType?: string;
}

/**
 * The first specialization with the name, compared without case, and exactly the concept type
 * (`getProfileByNameAndType`).
 */
export function profileByNameAndType<T extends ProfileLike>(
  profiles: Iterable<T>,
  name: string,
  conceptType: string,
): T | undefined {
  for (const profile of profiles) {
    if (equalsIgnoreCase(profile.name, name) && profile.conceptType === conceptType) {
      return profile;
    }
  }
  return undefined;
}

/** Whether a specialization has the name, compared without case, and the concept type. */
export function hasProfileByNameAndType(
  profiles: Iterable<ProfileLike>,
  name: string,
  conceptType: string,
): boolean {
  return profileByNameAndType(profiles, name, conceptType) !== undefined;
}

/** Whether two specializations have the same name, compared without case, and concept type. */
export function isMatchingProfile(a: ProfileLike, b: ProfileLike): boolean {
  return (
    a.conceptType !== undefined &&
    a.conceptType === b.conceptType &&
    equalsIgnoreCase(a.name, b.name)
  );
}

/** The specializations of exactly a concept type, in the model's order. */
export function profilesForConceptType<T extends ProfileLike>(
  profiles: readonly T[],
  conceptType: string,
): T[] {
  return profiles.filter((profile) => profile.conceptType === conceptType);
}

/**
 * The concepts that have each specialization, by the specialization's ID, in the model's order
 * (`findProfilesUsage`); a specialization that no concept has is left out.
 */
export function profilesUsage(model: ArchimateModel): Map<string, string[]> {
  const usage = new Map<string, string[]>();
  visitModel(model, (object) => {
    const { profiles, id } = object as { readonly profiles?: unknown; readonly id?: unknown };
    if (Array.isArray(profiles) && typeof id === 'string') {
      for (const profile of profiles) {
        if (typeof profile === 'string') {
          const concepts = usage.get(profile) ?? [];
          concepts.push(id);
          usage.set(profile, concepts);
        }
      }
    }
  });
  return usage;
}

/** 0 for an element type, 1 for a relationship type, 2 otherwise, as `sortProfiles` groups them. */
function groupOf(profile: ProfileLike): number {
  const type = profile.conceptType ?? '';
  return isElementType(type) ? 0 : isRelationshipType(type) ? 1 : 2;
}

/**
 * The specializations sorted as the palette and the menus show them (`sortProfiles`): those of
 * elements, then of relationships, then the others, each by name.
 */
export function sortProfiles<T extends ProfileLike>(
  profiles: readonly T[],
  compare: (a: string, b: string) => number = compareLabels,
): T[] {
  return [...profiles].sort((a, b) => groupOf(a) - groupOf(b) || compare(a.name, b.name));
}

/**
 * Whether a specialization may have the name and concept type among the others
 * (`isValidProfileNameAndType`): a name that is not blank, which no specialization of the type
 * has, compared without case.
 */
export function isValidProfileName(
  profiles: Iterable<ProfileLike>,
  name: string,
  conceptType: string,
): boolean {
  return !isJavaBlank(name) && !hasProfileByNameAndType(profiles, name, conceptType);
}

/**
 * Whether the Specializations Manager renames a specialization: to a name that differs from its
 * own only in case, or to a valid one for its type. `profiles` holds every specialization, the
 * renamed one included.
 */
export function canRenameProfile(
  profiles: Iterable<ProfileLike>,
  profile: ProfileLike,
  name: string,
): boolean {
  return (
    equalsIgnoreCase(profile.name, name) ||
    isValidProfileName(profiles, name, profile.conceptType ?? '')
  );
}

/**
 * Whether the Specializations Manager gives a specialization another concept type: not while a
 * concept has it, and only when no specialization of the new type has its name. The same type
 * again is no change.
 */
export function canChangeProfileType(
  profiles: Iterable<ProfileLike>,
  profile: ProfileLike,
  conceptType: string,
  used: boolean,
): boolean {
  return !used && isValidProfileName(profiles, profile.name, conceptType);
}

/** The name of a new specialization: "Specialization 1", or the first number free for the type. */
export function newProfileName(profiles: Iterable<ProfileLike>, conceptType: string): string {
  const all = [...profiles];
  for (let index = 1; ; index++) {
    const name = `Specialization ${String(index)}`;
    if (isValidProfileName(all, name, conceptType)) {
      return name;
    }
  }
}

/** Whether a specialization of a concept type can have an image: an element's, not a Junction's. */
export function canHaveProfileImage(conceptType: string): boolean {
  return isElementType(conceptType) && conceptType !== 'Junction';
}

/**
 * The concept types that a specialization can restrict to, as the Specializations Manager offers
 * them: every element type (Junction included) and relationship type, sorted by their names,
 * compared without case.
 */
export const PROFILE_CONCEPT_TYPES: readonly string[] = [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES]
  .map((type) => ({ type, name: defaultName(type) }))
  .sort((a, b) => compareToIgnoreCase(a.name, b.name))
  .map(({ type }) => type);
