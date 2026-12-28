// The administration of users (ADR-0016, the slice `admin-users`): the users as an admin sees
// them, one user with the models it owns, and the changes an admin makes, as TanStack queries and
// mutations over the app-api's user routes; since iteration 20b also the external identities of a
// user and the sign-in attempts that no user holds, with the link and the unlink. The web decides
// nothing about who may: the app-api refuses with its messages (`LastAdmin`, `OwnAccount`,
// `EmailTaken`, `WeakPassword`, `IdentityTaken`), which the screen shows as they are (AGENTS.md).

import {
  useMutation,
  useQuery,
  useQueryClient,
  queryOptions,
  type QueryClient,
} from '@tanstack/react-query';
import {
  expectData,
  expectOk,
  type AttemptList,
  type CleanupResponse,
  type ExternalIdentityRecord,
  type IdentityLinkRequest,
  type IdentityList,
  type NewUserRequest,
  type PasswordSetRequest,
  type UserPatch,
  type UserRecord,
  type UserWithPassword,
  getApiUsers,
  getApiUsersByUserId,
  postApiUsers,
  patchApiUsersByUserId,
  postApiUsersByUserIdPassword,
  postApiUsersByUserIdSessionsEnd,
  deleteApiUsersByUserId,
  postApiAccessCleanup,
  getApiUsersByUserIdIdentities,
  getApiSessionOidcAttempts,
  postApiUsersByUserIdIdentities,
  deleteApiUsersByUserIdIdentitiesByIndex,
} from '@webarchi/app-api-client';

import { api, queryKeys, readAgain } from '../api/queries.ts';
import { SESSION_KEY, type SessionState } from '../session/session.ts';

export const adminKeys = {
  /** Under `users`, as the directory is, so that a changed user makes both stale. */
  users: (includeDeleted: boolean) => ['users', 'admin', includeDeleted] as const,
  user: (userId: string) => ['users', 'admin', 'one', userId] as const,
  identities: (userId: string) => ['users', 'admin', 'identities', userId] as const,
  attempts: () => ['users', 'admin', 'attempts'] as const,
};

/** The users with their level, state, and creation, and the tombstones on request. */
export const usersQuery = (includeDeleted: boolean) =>
  queryOptions({
    queryKey: adminKeys.users(includeDeleted),
    queryFn: ({ signal }) =>
      expectData(getApiUsers({ client: api, query: { includeDeleted }, signal })),
  });

export function useUsers(includeDeleted: boolean, enabled = true) {
  return useQuery({ ...usersQuery(includeDeleted), enabled });
}

export const userQuery = (userId: string) =>
  queryOptions({
    queryKey: adminKeys.user(userId),
    queryFn: ({ signal }): Promise<UserRecord> =>
      expectData(getApiUsersByUserId({ client: api, path: { userId }, signal })),
  });

/** One user with the models it owns, read for the confirmation of a delete. */
export function useUser(userId: string) {
  return useQuery(userQuery(userId));
}

/** What a changed user makes stale: every read of users, the directory included. */
function changed(client: QueryClient): Promise<void> {
  return readAgain(client, { queryKey: ['users'] });
}

/** Creates a user; the answer carries the generated password when the admin gave none. */
export function useCreateUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NewUserRequest): Promise<UserWithPassword> =>
      expectData(postApiUsers({ client: api, body })),
    onSettled: () => changed(client),
  });
}

export interface UserChange {
  readonly userId: string;
  readonly patch: UserPatch;
}

/**
 * Changes the names, the address, the level, or the state of a user. After a new address of one's own
 * the session goes on as another one (ADR-0017), which is read again: it names the address, and
 * whether a change of the password asks for the current one.
 */
export function useChangeUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, patch }: UserChange): Promise<UserRecord> =>
      expectData(patchApiUsersByUserId({ client: api, path: { userId }, body: patch })),
    onSuccess: async (_user, { userId, patch }) => {
      const session = client.getQueryData<SessionState>(SESSION_KEY);
      if (patch.email !== undefined && session?.kind === 'signedIn' && session.user.id === userId) {
        await readAgain(client, { queryKey: SESSION_KEY, exact: true });
      }
    },
    onSettled: () => changed(client),
  });
}

export interface PasswordSet {
  readonly userId: string;
  readonly request: PasswordSetRequest;
}

/** Sets a user's password, given or generated; the user's sessions end. */
export function useSetPassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, request }: PasswordSet): Promise<UserWithPassword> =>
      expectData(postApiUsersByUserIdPassword({ client: api, path: { userId }, body: request })),
    onSettled: () => changed(client),
  });
}

/** Ends every session of a user; the user signs in again. */
export function useEndSessions() {
  return useMutation({
    mutationFn: ({ userId }: { readonly userId: string }) =>
      expectOk(postApiUsersByUserIdSessionsEnd({ client: api, path: { userId } })),
  });
}

/** Deletes a user as a tombstone; the admin takes over the models the user owned alone. */
export function useDeleteUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId }: { readonly userId: string }) =>
      expectOk(deleteApiUsersByUserId({ client: api, path: { userId } })),
    // The takeover changes the roles the library shows.
    onSettled: async () => {
      await Promise.all([changed(client), readAgain(client, { queryKey: queryKeys.models })]);
    },
  });
}

/** Removes the grants whose model or user is gone; answers their count. */
export function useCleanupGrants() {
  return useMutation({
    mutationFn: (): Promise<CleanupResponse> => expectData(postApiAccessCleanup({ client: api })),
  });
}

/** The external identities of a user at the provider (iteration 20b). */
export const identitiesQuery = (userId: string) =>
  queryOptions({
    queryKey: adminKeys.identities(userId),
    queryFn: ({ signal }): Promise<IdentityList> =>
      expectData(getApiUsersByUserIdIdentities({ client: api, path: { userId }, signal })),
  });

export function useIdentities(userId: string) {
  return useQuery(identitiesQuery(userId));
}

/** The sign-ins through the provider that no user holds, kept an hour for an admin. */
export const attemptsQuery = () =>
  queryOptions({
    queryKey: adminKeys.attempts(),
    queryFn: ({ signal }): Promise<AttemptList> =>
      expectData(getApiSessionOidcAttempts({ client: api, signal })),
  });

export function useAttempts(enabled: boolean) {
  return useQuery({ ...attemptsQuery(), enabled });
}

export interface IdentityLink {
  readonly userId: string;
  readonly identity: IdentityLinkRequest;
}

/** Links an identity to a user; its sign-in attempt leaves the list (the app-api takes it). */
export function useLinkIdentity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, identity }: IdentityLink): Promise<ExternalIdentityRecord> =>
      expectData(postApiUsersByUserIdIdentities({ client: api, path: { userId }, body: identity })),
    onSettled: () => changed(client),
  });
}

export interface IdentityUnlink {
  readonly userId: string;
  readonly index: number;
}

/** Unlinks an identity; the account no longer signs the user in. */
export function useUnlinkIdentity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, index }: IdentityUnlink) =>
      expectOk(deleteApiUsersByUserIdIdentitiesByIndex({ client: api, path: { userId, index } })),
    onSettled: () => changed(client),
  });
}
