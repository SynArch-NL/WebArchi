// The filter of the search over a model as both shells offer it (#305), after Archi's SearchWidget
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/): its
// options in the order of the drop-down menu, each with its text, whether it is chosen, and what
// choosing it does; the property keys, read when their group opens; the specializations; Archi's
// reset; and the delay after which a typed text applies. The filter itself, whether it filters, and
// the query it gives are `@webarchi/editing`'s (`tree-filter.ts`). Each shell draws the options with
// its own markup: the classic shell's drop-down menu (`workbench/tree/SearchBar.tsx`) and the touch
// shell's rows for a finger (`touch/ModelSearch.tsx`).

import { useQuery } from '@tanstack/react-query';
import { compareLabels, isRelationshipType } from '@webarchi/core';
import { toggled, TYPE_MENUS, typeName, type TreeFilter } from '@webarchi/editing';
import type { TFunction } from 'i18next';
import { useEffect, useState } from 'react';

import { propertyKeysQuery, useModel } from '../api/queries.ts';

/** Archi filters a short time after the last key press (`TIMER_DELAY` of SearchWidget). */
const TEXT_DELAY_MS = 600;

/**
 * The text that a filter applies while another is typed: the one typed once typing rests, or the
 * one given to `apply`, as Enter does, at once.
 */
export function useRestedText(typed: string): {
  readonly text: string;
  readonly apply: (text: string) => void;
} {
  const [text, setText] = useState('');
  useEffect(() => {
    if (typed === text) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setText(typed);
    }, TEXT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [typed, text]);
  return { text, apply: setText };
}

/** A filter with what changes it. */
export interface FilterProps {
  readonly filter: TreeFilter;
  readonly onChange: (filter: TreeFilter) => void;
}

/** An option of the filter, which is chosen or not. */
export interface FilterOption {
  readonly id: string;
  readonly label: string;
  /** The class whose icon shows with the option; none for an option without one. */
  readonly icon?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

/** The options of the filter that need no read of the model. */
export interface FilterOptions {
  /** Where the text is found: the name, the documentation, and the property values. */
  readonly fields: readonly FilterOption[];
  /** The concept types, in Archi's submenus and the groups that it separates in each. */
  readonly types: readonly {
    readonly id: string;
    readonly title: string;
    readonly groups: readonly (readonly FilterOption[])[];
  }[];
  readonly views: FilterOption;
  /** How the filter shows and matches: every folder, the case, and regular expressions. */
  readonly ways: readonly FilterOption[];
  readonly reset: () => void;
}

/** The options that are switched on or off. */
type FlagKey =
  'name' | 'documentation' | 'propertyValues' | 'views' | 'allFolders' | 'matchCase' | 'regex';

/** Archi's reset: the name only, and no keys, types, specializations, or views. */
export function resetFilter(filter: TreeFilter): TreeFilter {
  return {
    ...filter,
    name: true,
    documentation: false,
    propertyValues: false,
    propertyKeys: [],
    types: [],
    specializations: [],
    views: false,
  };
}

/** How many choices of the filter narrow the search beyond the text in the name. */
export function filtersChosen(filter: TreeFilter): number {
  return (
    (filter.name ? 0 : 1) +
    (filter.documentation ? 1 : 0) +
    (filter.propertyValues ? 1 : 0) +
    filter.propertyKeys.length +
    filter.types.length +
    filter.specializations.length +
    (filter.views ? 1 : 0) +
    (filter.allFolders ? 1 : 0) +
    (filter.matchCase ? 1 : 0) +
    (filter.regex ? 1 : 0)
  );
}

/** The options of a filter that need no read of the model, with their texts. */
export function filterOptions({ filter, onChange }: FilterProps, t: TFunction): FilterOptions {
  const flag = (key: FlagKey): FilterOption => ({
    id: key,
    label: t(`workbench.search.${key}`),
    checked: filter[key],
    onChange: (checked) => {
      onChange({ ...filter, [key]: checked });
    },
  });
  return {
    fields: [flag('name'), flag('documentation'), flag('propertyValues')],
    types: TYPE_MENUS.map((menu) => ({
      id: menu.id,
      title: t(`workbench.search.menus.${menu.id}` as 'workbench.search.menus.strategy'),
      groups: menu.groups.map((types) =>
        types.map((type) => ({
          id: type,
          label: typeName(type),
          icon: type,
          checked: filter.types.includes(type),
          onChange: () => {
            onChange({ ...filter, types: toggled(filter.types, type) });
          },
        })),
      ),
    })),
    views: flag('views'),
    ways: [flag('allFolders'), flag('matchCase'), flag('regex')],
    reset: () => {
      onChange(resetFilter(filter));
    },
  };
}

/**
 * What the model has as options, such as its property keys, and what their read says; neither while it
 * reads, so that a group does not say that the model has none before it is known (#562).
 */
export interface ReadOptions {
  /** The options read last; none before the first read. */
  readonly options: readonly FilterOption[] | undefined;
  /** Why the last read failed, which a group shows above the options that it has. */
  readonly error: string | undefined;
}

/**
 * "Properties...": the keys of the model's properties, read once their group is `open`. A read that
 * failed says why, so that the group does not wait for ever; the keys read before it stay, so that a
 * chosen one, which still filters the search, can be taken away.
 */
export function usePropertyKeyOptions(
  modelId: string,
  { filter, onChange }: FilterProps,
  open: boolean,
): ReadOptions {
  const keys = useQuery({ ...propertyKeysQuery(modelId), enabled: open });
  return {
    error: keys.error?.message,
    options: keys.data?.keys.map((key) => ({
      id: key,
      label: key,
      checked: filter.propertyKeys.includes(key),
      onChange: () => {
        onChange({ ...filter, propertyKeys: toggled(filter.propertyKeys, key) });
      },
    })),
  };
}

/**
 * The specializations of the model as options: those of elements first, then those of relationships,
 * each by name, as Archi lists them. They come with the open model, of which a later read that fails is
 * told above the panels and the view, and not here again.
 */
export function useSpecializationOptions(
  modelId: string,
  { filter, onChange }: FilterProps,
): ReadOptions {
  const { data, error } = useModel(modelId);
  if (data === undefined) {
    return { options: undefined, error: error?.message };
  }
  const options = [...data.profiles]
    .sort(
      (a, b) =>
        Number(isRelationshipType(a.conceptType)) - Number(isRelationshipType(b.conceptType)) ||
        compareLabels(a.name, b.name),
    )
    .map((profile) => ({
      id: profile.id,
      label: profile.name,
      icon: profile.conceptType,
      checked: filter.specializations.includes(profile.id),
      onChange: () => {
        onChange({ ...filter, specializations: toggled(filter.specializations, profile.id) });
      },
    }));
  return { options, error: undefined };
}
