// Find/Replace in a model (Archi: TreeModelViewerFindReplaceProvider), for both shells: the app-api
// reads the matches of the model in the order of the tree (the find read), and the shell selects and
// shows them. Replace renames the selected object when its name matches, and otherwise finds the
// next one; Replace All renames every match as one "Rename". A replace has its place in the line from when
// the user asks for it (#567), and finds and reads in its turn: it renames from the names that the versions
// it expects are read with (`readCurrent`), so that it never overwrites a rename made by someone else
// meanwhile. Find All shows at most the find read's maximum of matches, and says so
// when there are more. The classic shell's model tree (`workbench/tree/treeFind.ts`) and the touch
// shell's model each give the selection and what showing a match is.

import type { Operation } from '@webarchi/app-api-client';
import { matchesInTree, replacedText, type TreeFindCandidate } from '@webarchi/core';
import { together, type EditInTurn } from '@webarchi/editing';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { findInModel } from '../api/queries.ts';
import { useEditingActions } from '../editing/EditingContext.tsx';
import { readCurrent } from '../editing/operations.ts';
import {
  MAX_REPLACE_ALL,
  replaceInTurn,
  setFindProvider,
  type FindParameters,
  type FindProvider,
} from './findReplace.ts';

/** A match of the find read. */
export type FindMatch = Awaited<ReturnType<typeof findInModel>>['matches'][number];

/** The most matches that the find read answers (`MAX_SEARCH_LIMIT` of the app-api), for Find All. */
const READ_ALL = 5000;

const optionsOf = (parameters: FindParameters) => ({
  caseSensitive: parameters.caseSensitive,
  wholeWord: parameters.wholeWord,
  includeFolders: parameters.includeFolders,
  includeRelations: parameters.includeRelations,
});

export interface ModelFindInput {
  readonly modelId: string;
  /** The first selected object as the find sees it, the model by the model's ID; none for none. */
  readonly first: () => TreeFindCandidate | undefined;
  /** Selects and shows matches, the first of them first. */
  readonly show: (matches: readonly FindMatch[]) => void;
}

/** Registers the provider of a model under `owner`, for the Find/Replace dialog. */
export function useModelFind(owner: string, input: ModelFindInput): void {
  const { t } = useTranslation();
  const { modelId, first, show } = input;
  const { run } = useEditingActions();
  const client = useQueryClient();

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
  const rename = (make: EditInTurn) =>
    replaceInTurn((refused) => run(t('editing.labels.rename'), make, undefined, refused));

  const provider: FindProvider = {
    scope: 'tree',
    find: async (parameters) => {
      const { next } = await findInModel(modelId, parameters, first()?.id);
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
      const candidate = first();
      if (
        candidate === undefined ||
        !matchesInTree(candidate, parameters.text, optionsOf(parameters))
      ) {
        return provider.find(parameters);
      }
      let left: number | undefined;
      await rename(async () => {
        const { operations, matching } = await renames(parameters, [candidate]);
        left = matching;
        return together(operations);
      });
      // Its name no longer matches, as someone else changed it: on to the next match.
      return left === 0 ? provider.find(parameters) : true;
    },
    replaceAll: async (parameters) => {
      let found: readonly FindMatch[] = [];
      await rename(async () => {
        const { matches, total } = await findInModel(modelId, parameters, null);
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
        found = matches;
        return together(operations);
      });
      if (found.length > 0) {
        show(found);
      }
      return found.length > 0;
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
