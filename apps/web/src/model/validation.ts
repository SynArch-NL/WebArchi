// The Validator's read (iteration 16), for both shells. The app-api validates (GET .../validation)
// and answers the facts of every issue; this module asks for it when the user validates. The wording of the issues
// and the categories is `validator.ts` of `@webarchi/editing`, with the web's i18next as its
// translate function.
//
// The validation's query is not under the model's queries: an edit marks those stale and reads
// them again, and Archi validates only when asked.

import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type {
  ModelDetails,
  ValidationCheckName,
  ValidationResponse,
} from '@webarchi/app-api-client';
import { expectData, getApiModelsByModelIdValidation } from '@webarchi/app-api-client';
import type { Translate } from '@webarchi/texts';
import type { TFunction } from 'i18next';

import { api, readAgain } from '../api/queries.ts';

import type { IssueLevel } from '@webarchi/editing';

export type { IssueLevel } from '@webarchi/editing';

/** Archi's icons of the levels (IHammerImages), generated from its images. */
export const LEVEL_ICONS: Readonly<Record<IssueLevel, string>> = {
  error: 'ValidatorError',
  warning: 'ValidatorWarning',
  advice: 'ValidatorAdvice',
};

/**
 * An object whose stored ID no new object may have, as the validation names it (issue #372), with
 * the version by which the operation `changeId` gives it a new ID.
 */
export type InvalidIdObject = ValidationResponse['invalidIds'][number];

export const validationKey = (modelId: string) => ['validation', modelId] as const;

/**
 * The validation of a model, with the checks that `checks` answers when it runs: it stays until
 * the next Validate, as Archi's results do.
 */
export const validationQuery = (modelId: string, checks: () => readonly ValidationCheckName[]) =>
  queryOptions({
    queryKey: validationKey(modelId),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdValidation({
          client: api,
          path: { modelId },
          query: { checks: [...checks()] },
          signal,
        }),
      ),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });

/**
 * Validates the model again: the panel reads it now, or when it opens. A validation under way began
 * before the request, and may not see an edit or a change of the rules since, so it is cancelled
 * and started again (`readAgain`): TanStack Query would hand its answer to the new request.
 */
export function requestValidation(client: QueryClient, modelId: string): Promise<void> {
  return readAgain(client, { queryKey: validationKey(modelId) });
}

/**
 * Whether the model changed since its validation, as both shells say beside what it found (#307): the
 * last change that the validation read is not the model's now. Nothing is known until both are read.
 */
export function changedSince(
  validation: Pick<ValidationResponse, 'lastChange'> | undefined,
  model: Pick<ModelDetails, 'lastChange'> | undefined,
): boolean {
  return (
    validation !== undefined &&
    model !== undefined &&
    (validation.lastChange?.at !== model.lastChange?.at ||
      validation.lastChange?.operation !== model.lastChange?.operation)
  );
}

/**
 * The web's i18next as the translate function of the editing package: i18next types its keys as
 * the catalogue's, where the package takes any key of the same catalogue.
 */
export function translateWith(t: TFunction): Translate {
  return (key, values) => (t as unknown as Translate)(key, values);
}
