// Find/Replace in the model tree (Archi: TreeModelViewerFindReplaceProvider): the app-api reads the
// matches of the model in the order of the tree (the find read), and the tree selects and shows
// them. Replace renames the selected object when its name matches, and otherwise finds the next
// one; Replace All renames every match as one "Rename". A workbench holds one model, so the
// search is that model's (refinement of iteration 14). A replace reads the versions before the
// names, so that it never overwrites a rename made by someone else meanwhile.

import type { Operation } from '@webarchi/app-api-client';
import { matchesInTree, replacedText, type TreeFindCandidate } from '@webarchi/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { findInModel } from '../../api/queries.ts';
import { useEditing } from '../../editing/EditingContext.tsx';
import { readExpected } from '../../editing/operations.ts';
import {
  MAX_REPLACE_ALL,
  setFindProvider,
  type FindParameters,
  type FindProvider,
} from '../findReplace.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { MODEL_ITEM, type TreeItem } from './items.ts';

type Match = Awaited<ReturnType<typeof findInModel>>['matches'][number];

/**
 * The most matches that the find read answers (`MAX_SEARCH_LIMIT` of the app-api): a replace
 * reads the names again with it, so that a match far down the tree is among them.
 */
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
   * The renames of the matches among `ids` whose name a replace changes. The versions are read
   * first and the names after them (the find read), so that a rename by someone else in between
   * makes the edit conflict (409) instead of being overwritten from a name read before it. A match
   * that was not among `ids` is left out: its version was not read first.
   */
  const renames = async (
    parameters: FindParameters,
    ids: readonly { readonly id: string; readonly kind: string }[],
  ): Promise<{
    readonly operations: Extract<Operation, { type: 'rename' }>[];
    readonly matches: readonly Match[];
  }> => {
    const expected = await readExpected(modelId, client, ids);
    const versionOf = new Map(
      expected.map((each) => [each.target.kind === 'model' ? modelId : each.target.id, each]),
    );
    const { matches } = await findInModel(modelId, parameters, null, READ_ALL);
    const operations = matches.flatMap((match) => {
      const target = versionOf.get(match.id);
      const name = replacedText(
        match.name,
        parameters.text,
        parameters.replace,
        optionsOf(parameters),
      );
      return target === undefined || name === match.name
        ? []
        : [{ type: 'rename' as const, target: target.target, name, expected: target.expected }];
    });
    return { operations, matches: matches.filter((match) => versionOf.has(match.id)) };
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
      const { matches } = await findInModel(modelId, parameters, null);
      show(matches);
      return matches.length > 0;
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
      const id = candidate.kind === 'model' ? modelId : candidate.id;
      const { operations, matches } = await renames(parameters, [{ id, kind: candidate.kind }]);
      if (matches.length === 0) {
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
      const changed = await renames(parameters, matches);
      await renameAll(changed.operations);
      show(changed.matches);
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
