// Find/Replace in the model tree (Archi: TreeModelViewerFindReplaceProvider): the app-api reads the
// matches of the model in the order of the tree (the find read), and the tree selects and shows
// them. Replace renames the selected object when its name matches, and otherwise finds the next
// one; Replace All renames every match as one "Rename". A workbench holds one model, so the
// search is that model's (refinement of iteration 14). A replace renames from the names that the
// versions it expects are read with (`readCurrent`), so that it never overwrites a rename made by
// someone else meanwhile. Find All selects at most the find read's maximum of matches, and says so
// when there are more.

import type { Operation } from '@webarchi/app-api-client';
import { matchesInTree, replacedText, type TreeFindCandidate } from '@webarchi/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { findInModel } from '../../api/queries.ts';
import { useEditing } from '../../editing/EditingContext.tsx';
import { readCurrent } from '../../editing/operations.ts';
import {
  MAX_REPLACE_ALL,
  setFindProvider,
  type FindParameters,
  type FindProvider,
} from '../findReplace.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { MODEL_ITEM, type TreeItem } from '../../model/treeItems.ts';

type Match = Awaited<ReturnType<typeof findInModel>>['matches'][number];

/** The most matches that the find read answers (`MAX_SEARCH_LIMIT` of the app-api), for Find All. */
const READ_ALL = 5000;

/** What the find sees of an item of the tree: its kind, folder type, and stored name. */
function candidateOf(item: TreeItem): TreeFindCandidate | undefined {
  switch (item.kind) {
    case 'loading':
      return undefined;
    case 'model':
      return { id: item.id, kind: 'model', name: item.text };
    default:
      return {
        id: item.id,
        kind: item.kind,
        name: item.name,
        ...(item.folderType === undefined ? {} : { folderType: item.folderType }),
      };
  }
}

const optionsOf = (parameters: FindParameters) => ({
  caseSensitive: parameters.caseSensitive,
  wholeWord: parameters.wholeWord,
  includeFolders: parameters.includeFolders,
  includeRelations: parameters.includeRelations,
});

/**
 * Registers the provider of a tree under `owner`, over its selection (`selected`), for the
 * Find/Replace dialog.
 */
export function useTreeFind(owner: string, selected: () => readonly TreeItem[]): void {
  const { t } = useTranslation();
  const { modelId, reveal } = useWorkbench();
  const { run } = useEditing();
  const client = useQueryClient();

  /** Selects and shows matches: the model as the top item, the rest at their folders. */
  const show = (matches: readonly Match[]) => {
    const [first, ...others] = matches.map((match) => ({
      id: match.kind === 'model' ? MODEL_ITEM : match.id,
      path: match.path,
    }));
    if (first !== undefined) {
      reveal(first.id, first.path, others);
    }
  };
  /** Where Find goes on from: the first selected item; the find read names the model by its ID. */
  const fromSelection = (): string | undefined => {
    const [first] = selected();
    return first === undefined || first.kind === 'loading'
      ? undefined
      : first.kind === 'model'
        ? modelId
        : first.id;
  };
  /**
   * The renames that a replace makes of candidates that still match, from their names as they are
   * now, each read with the version that its rename expects: a rename by someone else after that
   * read makes the edit conflict (409) instead of being overwritten. `matching` counts the
   * candidates that still match, also those whose name a replace leaves as it is.
   */
  const renames = async (
    parameters: FindParameters,
    candidates: readonly TreeFindCandidate[],
  ): Promise<{
    readonly operations: Extract<Operation, { type: 'rename' }>[];
    readonly matching: number;
  }> => {
    const current = await readCurrent(modelId, client, candidates);
    let matching = 0;
    const operations = candidates.flatMap((candidate) => {
      const now = current.get(candidate.id);
      if (
        now === undefined ||
        !matchesInTree({ ...candidate, name: now.name }, parameters.text, optionsOf(parameters))
      ) {
        return [];
      }
      matching += 1;
      const name = replacedText(
        now.name,
        parameters.text,
        parameters.replace,
        optionsOf(parameters),
      );
      return name === now.name
        ? []
        : [{ type: 'rename' as const, target: now.target, name, expected: now.expected }];
    });
    return { operations, matching };
  };
  const renameAll = async (operations: Extract<Operation, { type: 'rename' }>[]) => {
    const [only] = operations;
    if (operations.length === 1 && only !== undefined) {
      await run(t('editing.labels.rename'), only);
    } else if (operations.length > 1) {
      await run(t('editing.labels.rename'), { type: 'compound', operations });
    }
  };

  const provider: FindProvider = {
    scope: 'tree',
    find: async (parameters) => {
      const { next } = await findInModel(modelId, parameters, fromSelection());
      if (next === undefined) {
        return false;
      }
      show([next]);
      return true;
    },
    findAll: async (parameters) => {
      const { matches, total } = await findInModel(modelId, parameters, null, READ_ALL);
      show(matches);
      return total > matches.length
        ? { note: t('findReplace.truncated', { shown: matches.length, total }) }
        : matches.length > 0;
    },
    replace: async (parameters) => {
      const [first] = selected();
      const candidate = first === undefined ? undefined : candidateOf(first);
      if (
        candidate === undefined ||
        !matchesInTree(candidate, parameters.text, optionsOf(parameters))
      ) {
        return provider.find(parameters);
      }
      const { operations, matching } = await renames(parameters, [
        { ...candidate, id: candidate.kind === 'model' ? modelId : candidate.id },
      ]);
      if (matching === 0) {
        // Its name no longer matches, as someone else changed it: on to the next match.
        return provider.find(parameters);
      }
      await renameAll(operations);
      return true;
    },
    replaceAll: async (parameters) => {
      const { matches, total } = await findInModel(modelId, parameters, null);
      if (matches.length === 0) {
        return false;
      }
      if (total > MAX_REPLACE_ALL || total > matches.length) {
        throw new Error(t('findReplace.tooMany', { limit: MAX_REPLACE_ALL, total }));
      }
      const { operations } = await renames(
        parameters,
        matches.map((match) => ({
          id: match.id,
          kind: match.kind,
          name: match.name,
          ...(match.folderType === undefined ? {} : { folderType: match.folderType }),
        })),
      );
      await renameAll(operations);
      show(matches);
      return true;
    },
  };
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    setFindProvider(owner, {
      scope: 'tree',
      find: (parameters) => latest.current.find(parameters),
      findAll: (parameters) => latest.current.findAll(parameters),
      replace: (parameters) => latest.current.replace(parameters),
      replaceAll: (parameters) => latest.current.replaceAll(parameters),
    });
    return () => {
      setFindProvider(owner, undefined);
    };
  }, [owner]);
}
