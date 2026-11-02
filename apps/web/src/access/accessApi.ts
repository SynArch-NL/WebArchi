// The access to models (ADR-0016, the slice `model-access`): the grants on a model, the directory
// of users to give a grant to, and giving and taking a role, as TanStack queries and mutations.
// The web holds no truth of its own about access: what it shows and hides comes from `access` on
// the models and from these calls (AGENTS.md).

import { useMutation, useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import { expectData, type GrantRecord, type GrantRole } from '@webarchi/app-api-client';

import { api, queryKeys, readAgain } from '../api/queries.ts';

export const accessKeys = {
  /** Under the model's key, so that a deleted model takes its grants along. */
  grants: (modelId: string) => ['models', modelId, 'access'] as const,
  directory: (query: string) => ['users', 'directory', query] as const,
};

export const grantsQuery = (modelId: string) =>
  queryOptions({
    queryKey: accessKeys.grants(modelId),
    queryFn: ({ signal }) =>
      expectData(
        api.GET('/api/models/{modelId}/access', { params: { path: { modelId } }, signal }),
      ),
  });

export function useGrants(modelId: string) {
  return useQuery(grantsQuery(modelId));
}

/** The users whose e-mail address or name holds the query; every signed-in user may read it. */
export const directoryQuery = (query: string) =>
  queryOptions({
    queryKey: accessKeys.directory(query),
    queryFn: ({ signal }) =>
      expectData(api.GET('/api/users', { params: { query: { query } }, signal })),
  });

export function useDirectory(query: string, enabled: boolean) {
  return useQuery({ ...directoryQuery(query), enabled });
}

export interface GrantChange {
  readonly modelId: string;
  readonly userId: string;
  readonly role: GrantRole;
}

/** What a changed grant makes stale: the grants, the model's `access`, and the list's roles. */
async function changed(client: ReturnType<typeof useQueryClient>, modelId: string): Promise<void> {
  await Promise.all([
    readAgain(client, { queryKey: accessKeys.grants(modelId), exact: true }),
    readAgain(client, { queryKey: queryKeys.model(modelId), exact: true }),
    readAgain(client, { queryKey: queryKeys.models, exact: true }),
  ]);
}

/** Gives a user a role on a model, or changes it (PUT). */
export function useGiveAccess() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ modelId, userId, role }: GrantChange): Promise<GrantRecord> =>
      expectData(
        api.PUT('/api/models/{modelId}/access/{userId}', {
          params: { path: { modelId, userId } },
          body: { role },
        }),
      ),
    onSettled: (_data, _error, { modelId }) => changed(client, modelId),
  });
}

/** Takes a user's access to a model away (DELETE). */
export function useTakeAccess() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ modelId, userId }: Omit<GrantChange, 'role'>): Promise<void> => {
      const { error, response } = await api.DELETE('/api/models/{modelId}/access/{userId}', {
        params: { path: { modelId, userId } },
      });
      if (!response.ok) {
        await expectData(Promise.resolve({ error, response }));
      }
    },
    onSettled: (_data, _error, { modelId }) => changed(client, modelId),
  });
}
