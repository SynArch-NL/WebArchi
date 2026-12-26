// The typed client of the WebArchi app-api (the fetch client and the functions per operation that
// @hey-api/openapi-ts generates from the app-api's OpenAPI contract,
// scripts/generate-app-api-client.mjs), and the response types that the web app and its fixtures
// share.

import { createClient, type Client } from './generated/client/index.ts';
import { type DescribeUnaddressable, refuseDotSegments } from './path-segments.ts';
import { rejectWithoutAnswer } from './reject-without-answer.ts';
import type {
  GetApiHealthResponses,
  GetApiMetamodelResponses,
  GetApiModelsByModelIdAccessResponses,
  GetApiModelsByModelIdConceptsByConceptIdRelationsResponses,
  GetApiModelsByModelIdConceptsByConceptIdResponses,
  GetApiModelsByModelIdConceptsByConceptIdViewsResponses,
  GetApiModelsByModelIdEventsResponses,
  GetApiModelsByModelIdFindResponses,
  GetApiModelsByModelIdProfilesResponses,
  GetApiModelsByModelIdPropertyKeysResponses,
  GetApiModelsByModelIdPropertyKeyUsageResponses,
  GetApiModelsByModelIdResponses,
  GetApiModelsByModelIdSearchResponses,
  GetApiModelsByModelIdTreeByFolderIdResponses,
  GetApiModelsByModelIdTreePathByObjectIdResponses,
  GetApiModelsByModelIdTreeResponses,
  GetApiModelsByModelIdValidationResponses,
  GetApiModelsByModelIdVersionsResponses,
  GetApiModelsByModelIdViewsByViewIdResponses,
  GetApiModelsResponses,
  GetApiSessionMethodsResponses,
  GetApiSessionOidcAttemptsResponses,
  GetApiSessionResponses,
  GetApiTemplatesResponses,
  GetApiUsersByUserIdIdentitiesResponses,
  GetApiUsersByUserIdResponses,
  GetApiUsersResponses,
  PatchApiUsersByUserIdData,
  PostApiAccessCleanupResponses,
  PostApiModelsByModelIdOperationsData,
  PostApiModelsByModelIdOperationsErrors,
  PostApiModelsByModelIdOperationsResponses,
  PostApiModelsByModelIdViewsByViewIdSnapshotResponses,
  PostApiModelsImportErrors,
  PostApiModelsImportResponses,
  PostApiUsersByUserIdIdentitiesData,
  PostApiUsersByUserIdPasswordData,
  PostApiUsersData,
  PostApiUsersResponses,
} from './generated/index.ts';

// The contract: one function per operation, such as `getApiModelsByModelId`, each called with the
// caller's client, and the types of its requests and answers.
export * from './generated/index.ts';
// An ID that no address can name, `.` or `..`, is never put into a path (issue #489).
export {
  type DescribeUnaddressable,
  isDotSegment,
  pathSegment,
  UnaddressableIdError,
} from './path-segments.ts';

/**
 * The client of the app-api, which every generated function of the contract takes as its
 * `client`, such as `getApiModels({ client: api })`.
 */
export type AppApi = Client;

export interface AppApiOptions {
  /** The base URL of the app-api; by default the origin of the page, as the web app is served. */
  readonly baseUrl?: string;
  readonly fetch?: typeof globalThis.fetch;
  /**
   * The message of the refusal of an ID that no address can name (`UnaddressableIdError`, issue
   * #489); by default an English one.
   */
  readonly describeUnaddressable?: DescribeUnaddressable;
  /** Told of every call as it is sent, with its answer to come. */
  readonly onCall?: (request: Request, answer: Promise<Response>) => void;
}

export function createAppApi(options: AppApiOptions = {}): AppApi {
  const doFetch = options.fetch;
  // Without a base URL, the origin of the page: the web app reaches the app-api through /api.
  // Read without the DOM's types, as the app-api's tests import this module too.
  const pageOrigin = (globalThis as { location?: { origin?: string } }).location?.origin ?? '';
  const client = createClient({
    // The slashes at the end, from the first of them only: one pass over the text.
    baseUrl: (options.baseUrl ?? pageOrigin).replace(/(?<!\/)\/+$/, ''),
    // The app-api answers JSON; anything else fails as a SyntaxError (see expectData), where the
    // client's default would take the response's content type at its word.
    parseAs: 'json',
    // Late binding, so that a test or a mock can replace globalThis.fetch after the client exists.
    fetch: (input, init) => {
      const answer = (doFetch ?? globalThis.fetch)(input, init);
      // The generated client hands every call over as a `Request`.
      if (input instanceof Request) {
        options.onCall?.(input, answer);
      }
      return answer;
    },
  });
  rejectWithoutAnswer(client);
  // A call with `.` or `..` as a parameter of its path would ask for another resource (issue #489).
  refuseDotSegments(client, options.describeUnaddressable);
  return client;
}

export type ModelList = GetApiModelsResponses[200];
export type ModelSummary = ModelList['items'][number];
export type ModelDetails = GetApiModelsByModelIdResponses[200];
export type TreeResponse = GetApiModelsByModelIdTreeResponses[200];
export type TreeNode = TreeResponse['items'][number];
export type FolderResponse = GetApiModelsByModelIdTreeByFolderIdResponses[200];
export type ConceptDetails = GetApiModelsByModelIdConceptsByConceptIdResponses[200];
export type RelationsResponse = GetApiModelsByModelIdConceptsByConceptIdRelationsResponses[200];
export type ConceptViewsResponse = GetApiModelsByModelIdConceptsByConceptIdViewsResponses[200];
export type ViewContent = GetApiModelsByModelIdViewsByViewIdResponses[200];
/** The last change of a model: who, when, and which operation. */
export type LastChange = NonNullable<ModelDetails['lastChange']>;
/** One message of a model's event stream (ADR-0019): the event's name and its data. */
export type ModelEventMessage = GetApiModelsByModelIdEventsResponses[200];
export type SearchResponse = GetApiModelsByModelIdSearchResponses[200];
/** A node of the filtered tree: a match or a folder, with the folders above it. */
export type SearchNode = SearchResponse['matches'][number];
/** The matches of Find/Replace in the model tree, with the next one. */
export type FindResponse = GetApiModelsByModelIdFindResponses[200];
export type PropertyKeysResponse = GetApiModelsByModelIdPropertyKeysResponses[200];
export type VersionsResponse = GetApiModelsByModelIdVersionsResponses[200];
/** The version of a folder, concept, or view, as an operation expects it. */
export type ObjectVersion = VersionsResponse['items'][number];
export type TreePathResponse = GetApiModelsByModelIdTreePathByObjectIdResponses[200];
/** The specializations of a model with their usage and versions (the Specializations Manager). */
export type ProfilesResponse = GetApiModelsByModelIdProfilesResponses[200];
/** The keys of the user properties with their usage (the Properties Manager). */
export type PropertyKeyUsageResponse = GetApiModelsByModelIdPropertyKeyUsageResponses[200];
/** The issues of Archi's Validator in a model (iteration 16). */
export type ValidationResponse = GetApiModelsByModelIdValidationResponses[200];
export type ValidationIssue = ValidationResponse['issues'][number];
export type IssueObject = ValidationIssue['object'];
export type ValidationCheckName = ValidationResponse['checks'][number];
/** The snapshot of a copy (Archi: CopySnapshot), as the snapshot read answers it. */
export type CopySnapshot = PostApiModelsByModelIdViewsByViewIdSnapshotResponses[200];
/** A relationship of "Model Relations", with its ends. */
export type Relation = RelationsResponse['items'][number];
/** The installed metamodel: the concept types, the relationship rules, and the viewpoints. */
export type MetamodelResponse = GetApiMetamodelResponses[200];
export type HealthResponse = GetApiHealthResponses[200];
/** The session of the signed-in user, as `GET /api/session` and the login answer it (ADR-0016). */
export type SessionResponse = GetApiSessionResponses[200];
export type SessionUser = SessionResponse['user'];
/** The ways to sign in that an installation offers, as `GET /api/session/methods` answers them (iteration 20b). */
export type SignInMethods = GetApiSessionMethodsResponses[200];
/** The external identities of a user, as an admin lists them (iteration 20b). */
export type IdentityList = GetApiUsersByUserIdIdentitiesResponses[200];
export type ExternalIdentityRecord = IdentityList['items'][number];
/** An identity to link to a user: the issuer and the subject. */
export type IdentityLinkRequest = NonNullable<PostApiUsersByUserIdIdentitiesData['body']>;
/** The sign-ins through the provider that no user holds, kept for an admin (iteration 20b). */
export type AttemptList = GetApiSessionOidcAttemptsResponses[200];
export type AttemptRecord = AttemptList['items'][number];
/** The grants on a model, as `GET /api/models/{modelId}/access` answers them (ADR-0016). */
export type AccessList = GetApiModelsByModelIdAccessResponses[200];
export type GrantRecord = AccessList['items'][number];
export type GrantRole = GrantRecord['role'];
/** The directory of users, as `GET /api/users` answers it to every signed-in user. */
export type Directory = GetApiUsersResponses[200];
export type DirectoryEntry = Directory['items'][number];

/** A user as an admin sees it (ADR-0016), with the models it owns on `GET /api/users/{userId}`. */
export type UserRecord = GetApiUsersByUserIdResponses[200];
export type UserLevel = UserRecord['level'];
/** A new user: the username, the names, the level, and a password or none (then one is generated). */
export type NewUserRequest = NonNullable<PostApiUsersData['body']>;
/** A created user, or one with a password set, with the generated password when there is one. */
export type UserWithPassword = PostApiUsersResponses[201];
export type UserPatch = NonNullable<PatchApiUsersByUserIdData['body']>;
export type PasswordSetRequest = NonNullable<PostApiUsersByUserIdPasswordData['body']>;
/** The count of orphan grants that `POST /api/access/cleanup` removed. */
export type CleanupResponse = PostApiAccessCleanupResponses[200];

/** The error shape of the app-api (development agreements §7). */
export interface ErrorBody {
  readonly statusCode: number;
  readonly error?: string;
  readonly message: string;
  readonly code?: string;
}

/** A failed call: the status and the app-api's reason, such as `ModelNotFound`. */
export class AppApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** The seconds to wait before the call is tried again, when the answer names them (`Retry-After`). */
  readonly retryAfterSeconds: number | undefined;

  constructor(status: number, message: string, code?: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'AppApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * The result of a call with its response. A call without an answer (a network failure, an abort
 * such as React Query's, a failed read of the body, or a successful response that is not JSON)
 * rejects with the client's own error, as a plain `fetch` would (reject-without-answer.ts); this
 * only makes the response's presence known to the type, and throws the error should it be missing.
 */
export function answered<
  Result extends { readonly error?: unknown; readonly response?: Response | undefined },
>(result: Result): Result & { readonly response: Response } {
  const { response } = result;
  if (response === undefined) {
    throw result.error;
  }
  return { ...result, response };
}

/** A call of a generated function: its data, its error, and the response when there is one. */
export interface CallResult {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response?: Response | undefined;
}

/** The `AppApiError` of a refused call, with the app-api's message and reason. */
function refusal(error: unknown, response: Response): AppApiError {
  const body = (error ?? {}) as Partial<ErrorBody>;
  const retryAfter = Number(response.headers.get('retry-after') ?? Number.NaN);
  return new AppApiError(
    response.status,
    typeof body.message === 'string'
      ? body.message
      : `${String(response.status)} ${response.statusText}`,
    typeof body.code === 'string' ? body.code : undefined,
    retryAfter > 0 ? retryAfter : undefined,
  );
}

/**
 * The data of a call, or an `AppApiError` with the app-api's reason; a call without an answer
 * throws as {@link answered} does.
 */
export async function expectData<Result extends CallResult>(
  call: Promise<Result>,
): Promise<Exclude<Result['data'], undefined>> {
  const { data, error, response } = answered(await call);
  if (data !== undefined && response.ok) {
    return data as Exclude<Result['data'], undefined>;
  }
  throw refusal(error, response);
}

/**
 * Nothing for a call that succeeded, whatever it answered, or an `AppApiError` with the app-api's
 * reason; a call without an answer throws as {@link answered} does.
 */
export async function expectOk(call: Promise<CallResult>): Promise<void> {
  const { error, response } = answered(await call);
  if (!response.ok) {
    throw refusal(error, response);
  }
}

/** A request to the operations route: an edit of a model, or its dry run (ADR-0014). */
export type OperationRequest = NonNullable<PostApiModelsByModelIdOperationsData['body']>;
/** An edit of a model: one operation of the contract, or a compound of several. */
export type Operation = OperationRequest['operation'];
/** What an operation changed, the versions after it, and its inverse for an undo. */
export type OperationResult = PostApiModelsByModelIdOperationsResponses[200];
/** A refused operation, with the objects that changed since they were read (409). */
export type OperationErrorResponse = PostApiModelsByModelIdOperationsErrors[409];
/** A conflict of a refused operation: an object, the version expected, and the one it has. */
export type OperationConflict = NonNullable<OperationErrorResponse['conflicts']>[number];
/** What a delete takes along, from its dry run. */
export type DeleteImpact = NonNullable<OperationResult['impact']>;

/** The answer to an import: the stored model with its counts and warnings. */
export type ImportResponse = PostApiModelsImportResponses[201];

/** A refused import, with the problems of the file or the model when there are any. */
export type ImportErrorResponse = PostApiModelsImportErrors[400];

/** A stored template, as the list of templates gives it. */
export type TemplateList = GetApiTemplatesResponses[200];
export type TemplateSummary = TemplateList['items'][number];
