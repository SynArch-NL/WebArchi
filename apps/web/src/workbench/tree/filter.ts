// The search filter of the model tree, as Archi's SearchFilter and SearchWidget hold it
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/). The
// app-api applies it (`GET /api/models/{modelId}/search`); this only holds the choices, says
// whether they filter, and turns them into the query of the search.

import {
  DEFAULT_NAMES,
  ELEMENT_CATEGORIES,
  RELATIONSHIP_TYPES,
  type ConceptType,
} from '@webarchi/core';

export interface TreeFilter {
  readonly text: string;
  readonly name: boolean;
  readonly documentation: boolean;
  readonly propertyValues: boolean;
  readonly propertyKeys: readonly string[];
  /** Concept types, by class name. */
  readonly types: readonly string[];
  /** Specializations, by ID. */
  readonly specializations: readonly string[];
  readonly views: boolean;
  readonly allFolders: boolean;
  readonly matchCase: boolean;
  readonly regex: boolean;
}

/** Archi's filter after `reset()`: on the name, nothing else. */
export const NO_FILTER: TreeFilter = {
  text: '',
  name: true,
  documentation: false,
  propertyValues: false,
  propertyKeys: [],
  types: [],
  specializations: [],
  views: false,
  allFolders: false,
  matchCase: false,
  regex: false,
};

/**
 * Archi's `isFiltering`: a text with a field to find it in, or chosen property keys, concept
 * types, specializations, or views. "Show all folders", "match case", and regular expressions only
 * change a filter.
 */
export function isFiltering(filter: TreeFilter): boolean {
  const hasText = filter.text.length > 0;
  return (
    (hasText && (filter.name || filter.documentation || filter.propertyValues)) ||
    filter.propertyKeys.length > 0 ||
    filter.types.length > 0 ||
    filter.specializations.length > 0 ||
    filter.views
  );
}

/** The query of the search for a filter that filters, with its parts in a fixed order. */
export function searchParams(filter: TreeFilter): string {
  const params = new URLSearchParams();
  const fields = [
    ...(filter.name ? ['name'] : []),
    ...(filter.documentation ? ['documentation'] : []),
    ...(filter.propertyValues ? ['properties'] : []),
  ];
  // A text without a field to find it in does not filter, as in Archi.
  if (filter.text.length > 0 && fields.length > 0) {
    params.set('text', filter.text);
    if (fields.length !== 1 || fields[0] !== 'name') {
      params.set('in', fields.join(','));
    }
  }
  const list = (key: string, values: readonly string[]) => {
    if (values.length > 0) {
      params.set(key, [...values].sort().join(','));
    }
  };
  list('propertyKeys', filter.propertyKeys);
  list('types', filter.types);
  list('specializations', filter.specializations);
  if (filter.views) {
    params.set('views', 'true');
  }
  if (params.has('text')) {
    if (filter.matchCase) {
      params.set('matchCase', 'true');
    }
    if (filter.regex) {
      params.set('regex', 'true');
    }
  }
  if (filter.allFolders) {
    params.set('allFolders', 'true');
  }
  return params.toString();
}

/** Adds the value to the list, or takes it out. */
export function toggled(values: readonly string[], value: string): readonly string[] {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
}

/** A submenu of concept types, with groups that Archi separates. */
export interface TypeMenu {
  readonly id: string;
  readonly groups: readonly (readonly ConceptType[])[];
}

const category = (id: string): readonly ConceptType[] =>
  ELEMENT_CATEGORIES.find((each) => each.id === id)?.elementTypes ?? [];

/** The submenus of concept types in the order of Archi's SearchWidget. */
export const TYPE_MENUS: readonly TypeMenu[] = [
  { id: 'strategy', groups: [category('strategy')] },
  { id: 'business', groups: [category('business')] },
  { id: 'application', groups: [category('application')] },
  { id: 'technologyPhysical', groups: [category('technology'), category('physical')] },
  { id: 'motivation', groups: [category('motivation')] },
  { id: 'implementationMigration', groups: [category('implementationMigration')] },
  { id: 'other', groups: [category('other'), category('connector')] },
  { id: 'relations', groups: [RELATIONSHIP_TYPES] },
];

/** The name of a concept type, as Archi's menu shows it. */
export function typeName(type: ConceptType): string {
  return DEFAULT_NAMES[type];
}
