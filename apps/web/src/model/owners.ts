// The objects of the selection whose user properties both shells' Properties tab edits (ADR-0020),
// as Archi's UserPropertiesSection edits them: the model, folders, concepts, views, and the diagram
// components with properties of their own (a group, a note, an image, a plain connection), each
// read with its version as an owner of properties (`property-rows.ts` of `@webarchi/editing`).

import { queryOptions, useQueries, type UseQueryOptions } from '@tanstack/react-query';
import { componentIn, targetOf, type Owner } from '@webarchi/editing';
import { useRef } from 'react';

import { distinctObjects } from '../editing/deletes.ts';
import { panelReads } from '../api/panelReads.ts';
import { conceptQuery, folderQuery, modelQuery, viewQuery } from '../api/queries.ts';
import { sameTarget } from './propertyEdits.ts';
import type { SelectedObject } from './selected.ts';

const textOf = (object: Record<string, unknown>, key: string): string => {
  const value = object[key];
  return typeof value === 'string' ? value : '';
};

/** The read of a selected object, as the table's owner of properties. */
export function ownerQuery(modelId: string, selected: SelectedObject): OwnerQuery {
  const target = targetOf(selected);
  switch (target?.kind) {
    case 'model':
      return queryOptions({
        ...modelQuery(modelId),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'folder':
      return queryOptions({
        ...folderQuery(modelId, target.id),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'concept':
      return queryOptions({
        ...conceptQuery(modelId, target.id),
        select: (data): Owner => ({ target, version: data.version, properties: data.properties }),
      }) as unknown as OwnerQuery;
    case 'view':
      return queryOptions({
        ...viewQuery(modelId, target.id),
        select: (data): Owner => ({
          target,
          version: data.version,
          properties: (Array.isArray(data.view.properties)
            ? (data.view.properties as Record<string, unknown>[])
            : []
          ).map((property) => ({ key: textOf(property, 'key'), value: textOf(property, 'value') })),
        }),
      }) as unknown as OwnerQuery;
    case 'component': {
      // A diagram component without a concept (a group, a note): its properties come with its
      // view, and its version with the view's versions (iteration 11).
      const viewId = selected.component?.viewId ?? '';
      return queryOptions({
        ...viewQuery(modelId, viewId),
        select: (data): Owner => {
          const found = componentIn(data.view, target.id);
          return {
            target,
            version: data.versions[target.id] ?? '',
            properties: (Array.isArray(found?.properties)
              ? (found.properties as Record<string, unknown>[])
              : []
            ).map((property) => ({
              key: textOf(property, 'key'),
              value: textOf(property, 'value'),
            })),
          };
        },
      }) as unknown as OwnerQuery;
    }
    default:
      throw new Error(`No properties for ${selected.kind} ${selected.id}`);
  }
}

/** The reads of the owners, of different read models, as one kind of query. */
export type OwnerQuery = UseQueryOptions<unknown, Error, Owner>;

/** What `useOwners` reads, as the shell gives it. */
export interface OwnersInput {
  readonly modelId: string;
  /** What is selected, in the order of the panel that selected it. */
  readonly selection: readonly SelectedObject[];
}

/**
 * The owners as they were read, with why a later read of some got no answer; or the failure in
 * their place; or pending.
 */
export type Owners =
  | { readonly status: 'pending' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'success';
      readonly owners: readonly Owner[];
      readonly unanswered: readonly Error[];
    };

/**
 * The objects of the selection whose properties the table shows, as they were read, each once: two figures
 * of one concept have its properties, and no edit names an object twice. Several are read
 * again one after the other: until the last of them is, the table stays as it was, and does not show
 * between them what they have in common for a moment, as without a name that an edit gave them all (#623).
 */
export function useOwners(input: OwnersInput): Owners {
  const { modelId, selection } = input;
  const objects = distinctObjects(selection.filter((each) => targetOf(each) !== undefined));
  const results = useQueries({ queries: objects.map((each) => ownerQuery(modelId, each)) });
  const together = useRef<readonly Owner[]>([]);
  const { failed, unanswered } = panelReads(...results);
  if (failed !== undefined) {
    return { status: 'error', message: failed.message };
  }
  const owners = results.flatMap((result) => (result.data === undefined ? [] : [result.data]));
  if (owners.length !== objects.length || owners.length === 0) {
    return { status: 'pending' };
  }
  const { current: before } = together;
  const shown =
    results.some(({ isFetching }) => isFetching) &&
    before.length === owners.length &&
    owners.every(({ target }, index) => sameTarget(before[index]?.target, target))
      ? before
      : owners;
  together.current = shown;
  return { status: 'success', owners: shown, unanswered };
}
