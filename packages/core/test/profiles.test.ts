// The rules of specializations, with the cases of Archi's ArchimateModelUtilsTests
// (hasProfileByNameAndType_Model, findProfilesForConceptType, findProfilesUsage, isMatchingProfile)
// and the rules of ProfilesManagerDialog, which Archi does not test.

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  canChangeProfileType,
  canHaveProfileImage,
  canRenameProfile,
  createModel,
  createObject,
  defaultName,
  hasProfileByNameAndType,
  isMatchingProfile,
  isValidProfileName,
  matchingProfile,
  newProfileName,
  PROFILE_CONCEPT_TYPES,
  profileByNameAndType,
  profilesForConceptType,
  profilesUsage,
  sortProfiles,
  type ArchimateModel,
  type Profile,
} from '../src/index.ts';

const profile = (id: string, name: string, conceptType: string): Profile =>
  createObject('Profile', { id, name, conceptType });

describe('finding specializations (ArchimateModelUtils)', () => {
  it('hasProfileByNameAndType_Model: the name without case, the type exactly', () => {
    const profiles: Profile[] = [];
    expect(hasProfileByNameAndType(profiles, 'profile', 'BusinessActor')).toBe(false);
    profiles.push(profile('p', 'profile', 'BusinessActor'));
    expect(hasProfileByNameAndType(profiles, 'profile', 'BusinessActor')).toBe(true);
    expect(hasProfileByNameAndType(profiles, 'ProFile', 'BusinessActor')).toBe(true);
    profiles[0] = profile('p', 'profile', 'BusinessRole');
    expect(hasProfileByNameAndType(profiles, 'profile', 'BusinessActor')).toBe(false);
    expect(hasProfileByNameAndType(profiles, 'ProFile', 'BusinessActor')).toBe(false);
    profiles[0] = profile('p', 'profile2', 'BusinessActor');
    expect(hasProfileByNameAndType(profiles, 'profile', 'BusinessActor')).toBe(false);
  });

  it('getProfileByNameAndType answers the first match, as the paste matches it', () => {
    const first = profile('a', 'Oscar', 'BusinessActor');
    const second = profile('b', 'OSCAR', 'BusinessActor');
    expect(profileByNameAndType([first, second], 'oscar', 'BusinessActor')).toBe(first);
    expect(matchingProfile([first, second], 'OsCaR', 'BusinessActor')).toBe(first);
    expect(matchingProfile([first], 'Oscar', 'BusinessRole')).toBeUndefined();
  });

  it('findProfilesForConceptType: the specializations of a class, in the model order', () => {
    const profiles = [
      profile('1', 'A', 'BusinessActor'),
      profile('2', 'B', 'BusinessActor'),
      profile('3', 'C', 'BusinessRole'),
    ];
    expect(profilesForConceptType(profiles, 'BusinessActor').map(({ id }) => id)).toEqual([
      '1',
      '2',
    ]);
    expect(profilesForConceptType(profiles, 'BusinessRole').map(({ id }) => id)).toEqual(['3']);
    expect(profilesForConceptType(profiles, 'BusinessEvent')).toEqual([]);
  });

  it('isMatchingProfile: the same name without case and the same type', () => {
    const oscar = profile('1', 'Oscar', 'BusinessActor');
    expect(isMatchingProfile(oscar, profile('2', 'OSCAR', 'BusinessActor'))).toBe(true);
    expect(isMatchingProfile(oscar, profile('2', 'OSCAR2', 'BusinessActor'))).toBe(false);
    expect(isMatchingProfile(oscar, profile('2', 'OSCAR', 'BusinessRole'))).toBe(false);
  });

  it('compares names without case as Java does, not by the length of their upper case', () => {
    // `ß` has no single upper case unit: Java compares it as it is, so it matches no `SS`.
    expect(hasProfileByNameAndType([profile('1', 'Straße', 'Node')], 'STRASSE', 'Node')).toBe(
      false,
    );
    expect(hasProfileByNameAndType([profile('1', 'Straße', 'Node')], 'STRAßE', 'Node')).toBe(true);
  });
});

describe('the usage of specializations (findProfilesUsage, findProfileUsage)', () => {
  function modelWith(...concepts: { id: string; profiles: string[] }[]): ArchimateModel {
    const empty = createModel('Usage');
    return {
      ...empty,
      profiles: [profile('p', 'P', 'BusinessActor'), profile('q', 'Q', 'BusinessActor')],
      folders: empty.folders.map((folder) =>
        folder.type === 'business'
          ? {
              ...folder,
              elements: concepts.map(({ id, profiles }) =>
                createObject('BusinessActor', { id, name: id, profiles }),
              ),
            }
          : folder,
      ),
    };
  }

  it('is empty when no concept has a specialization', () => {
    expect(profilesUsage(modelWith()).size).toBe(0);
  });

  it('lists the concepts of each specialization in the model order', () => {
    const usage = profilesUsage(
      modelWith(
        { id: 'e1', profiles: ['p'] },
        { id: 'e2', profiles: [] },
        { id: 'e3', profiles: ['p'] },
      ),
    );
    expect(usage.size).toBe(1);
    expect(usage.get('p')).toEqual(['e1', 'e3']);
    expect(usage.has('q')).toBe(false);
  });
});

describe('the order of specializations (sortProfiles)', () => {
  it('puts elements before relationships before the rest, each by name', () => {
    const sorted = sortProfiles([
      profile('1', 'zeta', 'FlowRelationship'),
      profile('2', 'Beta', 'BusinessActor'),
      profile('3', 'other', 'Unknown'),
      profile('4', 'alpha', 'Junction'),
      profile('5', 'Alpha', 'ServingRelationship'),
    ]);
    expect(sorted.map(({ id }) => id)).toEqual(['4', '2', '5', '1', '3']);
  });
});

describe("the Specializations Manager's rules (ProfilesManagerDialog)", () => {
  const profiles = [
    profile('1', 'Customer', 'BusinessActor'),
    profile('2', 'Specialization 1', 'BusinessActor'),
    profile('3', 'Server', 'Node'),
  ];

  it('accepts a name that is not blank and unique per type without case', () => {
    expect(isValidProfileName(profiles, 'Supplier', 'BusinessActor')).toBe(true);
    expect(isValidProfileName(profiles, 'customer', 'BusinessActor')).toBe(false);
    expect(isValidProfileName(profiles, 'Customer', 'BusinessRole')).toBe(true);
    expect(isValidProfileName(profiles, '', 'BusinessActor')).toBe(false);
    expect(isValidProfileName(profiles, ' \t ', 'BusinessActor')).toBe(false);
    // A no-break space is no white space in Java.
    expect(isValidProfileName(profiles, ' ', 'BusinessActor')).toBe(true);
  });

  it('renames to a name that differs only in case, or to a valid one', () => {
    const [customer] = profiles;
    if (customer === undefined) throw new Error('no profile');
    expect(canRenameProfile(profiles, customer, 'CUSTOMER')).toBe(true);
    expect(canRenameProfile(profiles, customer, 'Client')).toBe(true);
    expect(canRenameProfile(profiles, customer, 'specialization 1')).toBe(false);
    expect(canRenameProfile(profiles, customer, '  ')).toBe(false);
  });

  it('changes the type of a specialization that no concept has, unless its name is taken', () => {
    const [customer] = profiles;
    if (customer === undefined) throw new Error('no profile');
    expect(canChangeProfileType(profiles, customer, 'BusinessRole', false)).toBe(true);
    expect(canChangeProfileType(profiles, customer, 'BusinessRole', true)).toBe(false);
    // The same type again is no change.
    expect(canChangeProfileType(profiles, customer, 'BusinessActor', false)).toBe(false);
    const role = profile('4', 'Customer', 'BusinessRole');
    expect(canChangeProfileType([...profiles, role], role, 'BusinessActor', false)).toBe(false);
  });

  it('names a new specialization "Specialization N", the first free for the type', () => {
    expect(newProfileName(profiles, 'BusinessActor')).toBe('Specialization 2');
    expect(newProfileName(profiles, 'Node')).toBe('Specialization 1');
    expect(newProfileName([], 'FlowRelationship')).toBe('Specialization 1');
  });

  it('gives an image only to the specializations of elements other than Junction', () => {
    expect(canHaveProfileImage('BusinessActor')).toBe(true);
    expect(canHaveProfileImage('Grouping')).toBe(true);
    expect(canHaveProfileImage('Location')).toBe(true);
    expect(canHaveProfileImage('Junction')).toBe(false);
    expect(canHaveProfileImage('FlowRelationship')).toBe(false);
    expect(canHaveProfileImage('Unknown')).toBe(false);
  });

  it('offers every element and relationship type, Junction included, by name', () => {
    expect(PROFILE_CONCEPT_TYPES).toHaveLength(ELEMENT_TYPES.length + RELATIONSHIP_TYPES.length);
    expect(new Set(PROFILE_CONCEPT_TYPES)).toEqual(
      new Set([...ELEMENT_TYPES, ...RELATIONSHIP_TYPES]),
    );
    expect(PROFILE_CONCEPT_TYPES.slice(0, 4).map(defaultName)).toEqual([
      'Access relation',
      'Aggregation relation',
      'Application Collaboration',
      'Application Component',
    ]);
    const names = PROFILE_CONCEPT_TYPES.map((type) => defaultName(type).toLowerCase());
    expect(names).toEqual([...names].sort());
  });
});
