// Find/Replace in the model tree (Archi: TreeModelViewerFindReplaceProvider): the app-api reads the
// matches of the model in the order of the tree (the find read), and the tree selects and shows
// them. Replace renames the selected object when its name matches, and otherwise finds the next
// one; Replace All renames every match as one "Rename". A workbench holds one model, so the
// search is that model's (refinement of iteration 14).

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
  /** The renames of the matches whose name a replace changes, with the versions as they are. */
  const renames = async (
    parameters: FindParameters,
    matches: readonly { readonly id: string; readonly kind: string; readonly name: string }[],
  ): Promise<Extract<Operation, { type: 'rename' }>[]> => {
    const changed = matches.flatMap((match) => {
      const name = replacedText(
        match.name,
        parameters.text,
        parameters.replace,
        optionsOf(parameters),
      );
      return name === match.name ? [] : [{ match, name }];
    });
    if (changed.length === 0) {
      return [];
    }
    const expected = await readExpected(
      modelId,
      client,
      changed.map(({ match }) => match),
    );
    return changed.flatMap(({ name }, index) => {
      const target = expected[index];
      return target === undefined
        ? []
        : [{ type: 'rename' as const, target: target.target, name, expected: target.expected }];
    });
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
      const operations = await renames(parameters, [
        { id: candidate.id, kind: candidate.kind, name: candidate.name ?? '' },
      ]);
      const [operation] = operations;
      if (operation !== undefined) {
        await run(t('editing.labels.rename'), operation);
      }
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
      const operations = await renames(parameters, matches);
      const [only] = operations;
      if (operations.length === 1 && only !== undefined) {
        await run(t('editing.labels.rename'), only);
      } else if (operations.length > 1) {
        await run(t('editing.labels.rename'), { type: 'compound', operations });
      }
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
