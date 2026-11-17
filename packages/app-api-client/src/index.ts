// The typed client of the WebArchi app-api (openapi-fetch over the types generated from the
// app-api's OpenAPI contract, scripts/generate-app-api-client.mjs), and the response types that
// the web app and its fixtures share.

import createClient, { type Client } from 'openapi-fetch';

import type { paths } from './generated/app-api.ts';

export type { paths } from './generated/app-api.ts';

export type AppApi = Client<paths>;

export interface AppApiOptions {
  /** The base URL of the app-api; by default the origin of the page, as the web app is served. */
  readonly baseUrl?: string;
  readonly fetch?: typeof globalThis.fetch;
}

export function createAppApi(options: AppApiOptions = {}): AppApi {
  const doFetch = options.fetch;
  // Without a base URL, the origin of the page: the web app reaches the app-api through /api.
  // Read without the DOM's types, as the app-api's tests import this module too.
  const pageOrigin = (globalThis as { location?: { origin?: string } }).location?.origin ?? '';
  return createClient<paths>({
    baseUrl: (options.baseUrl ?? pageOrigin).replace(/\/+$/, ''),
    // Late binding, so that a test or a mock can replace globalThis.fetch after the client exists.
    fetch: (request) => (doFetch ?? globalThis.fetch)(request),
  });
}

type Json<Response> = Response extends { content: { 'application/json': infer Body } }
  ? Body
  : never;

/** The JSON body of the successful answer to a GET of a path. */
export type GetResponse<Path extends keyof paths> = paths[Path] extends {
  get: { responses: { 200: infer Response } };
}
  ? Json<Response>
  : never;

/** The query of a GET of a path. */
export type GetQuery<Path extends keyof paths> = paths[Path] extends {
  get: { parameters: { query?: infer Query } };
}
  ? NonNullable<Query>
  : never;

export type ModelList = GetResponse<'/api/models'>;
export type ModelSummary = ModelList['items'][number];
export type ModelDetails = GetResponse<'/api/models/{modelId}'>;
export type TreeResponse = GetResponse<'/api/models/{modelId}/tree'>;
export type TreeNode = TreeResponse['items'][number];
export type FolderResponse = GetResponse<'/api/models/{modelId}/tree/{folderId}'>;
export type ConceptDetails = GetResponse<'/api/models/{modelId}/concepts/{conceptId}'>;
export type RelationsResponse = GetResponse<'/api/models/{modelId}/concepts/{conceptId}/relations'>;
export type ConceptViewsResponse = GetResponse<'/api/models/{modelId}/concepts/{conceptId}/views'>;
export type ViewContent = GetResponse<'/api/models/{modelId}/views/{viewId}'>;
/** The last change of a model: who, when, and which operation. */
export type LastChange = NonNullable<ModelDetails['lastChange']>;
/** One message of a model's event stream (ADR-0019): the event's name and its data. */
export type ModelEventMessage =
  paths['/api/models/{modelId}/events']['get']['responses'][200]['content']['text/event-stream'];
export type SearchQuery = GetQuery<'/api/models/{modelId}/search'>;
export type SearchResponse = GetResponse<'/api/models/{modelId}/search'>;
/** A node of the filtered tree: a match or a folder, with the folders above it. */
export type SearchNode = SearchResponse['matches'][number];
/** The matches of Find/Replace in the model tree, with the next one. */
export type FindResponse = GetResponse<'/api/models/{modelId}/find'>;
export type PropertyKeysResponse = GetResponse<'/api/models/{modelId}/property-keys'>;
export type PropertyValuesResponse = GetResponse<'/api/models/{modelId}/property-values'>;
export type VersionsResponse = GetResponse<'/api/models/{modelId}/versions'>;
/** The version of a folder, concept, or view, as an operation expects it. */
export type ObjectVersion = VersionsResponse['items'][number];
export type TreePathResponse = GetResponse<'/api/models/{modelId}/tree-path/{objectId}'>;
export type LabelPreviewResponse =
  GetResponse<'/api/models/{modelId}/views/{viewId}/label-preview'>;
export type ImagesResponse = GetResponse<'/api/models/{modelId}/images'>;
/** The specializations of a model with their usage and versions (the Specializations Manager). */
export type ProfilesResponse = GetResponse<'/api/models/{modelId}/profiles'>;
/** The keys of the user properties with their usage (the Properties Manager). */
export type PropertyKeyUsageResponse = GetResponse<'/api/models/{modelId}/property-key-usage'>;
/** The issues of Archi's Validator in a model (iteration 16). */
export type ValidationResponse = GetResponse<'/api/models/{modelId}/validation'>;
export type ValidationIssue = ValidationResponse['issues'][number];
export type IssueObject = ValidationIssue['object'];
export type ValidationCheckName = ValidationResponse['checks'][number];
/** The snapshot of a copy (Archi: CopySnapshot), as the snapshot read answers it. */
export type CopySnapshot = Json<
  paths['/api/models/{modelId}/views/{viewId}/snapshot']['post']['responses'][200]
>;
/** A relationship of "Model Relations", with its ends. */
export type Relation = RelationsResponse['items'][number];
export type ViewRef = ConceptViewsResponse['items'][number];
export type HealthResponse = GetResponse<'/api/health'>;
/** The session of the signed-in user, as `GET /api/session` and the login answer it (ADR-0016). */
export type SessionResponse = GetResponse<'/api/session'>;
export type SessionUser = SessionResponse['user'];
/** The ways to sign in that an installation offers, as `GET /api/session/methods` answers them (iteration 20b). */
export type SignInMethods = GetResponse<'/api/session/methods'>;
/** The external identities of a user, as an admin lists them (iteration 20b). */
export type IdentityList = GetResponse<'/api/users/{userId}/identities'>;
export type ExternalIdentityRecord = IdentityList['items'][number];
/** An identity to link to a user: the issuer and the subject. */
export type IdentityLinkRequest = NonNullable<
  paths['/api/users/{userId}/identities']['post']['requestBody']
>['content']['application/json'];
/** The sign-ins through the provider that no user holds, kept for an admin (iteration 20b). */
export type AttemptList = GetResponse<'/api/session/oidc/attempts'>;
export type AttemptRecord = AttemptList['items'][number];
/** The grants on a model, as `GET /api/models/{modelId}/access` answers them (ADR-0016). */
export type AccessList = GetResponse<'/api/models/{modelId}/access'>;
export type GrantRecord = AccessList['items'][number];
export type GrantRole = GrantRecord['role'];
/** The directory of users, as `GET /api/users` answers it to every signed-in user. */
export type Directory = GetResponse<'/api/users'>;
export type DirectoryEntry = Directory['items'][number];

type UsersRoute = paths['/api/users']['post'];
type UserRoute = paths['/api/users/{userId}'];

/** A user as an admin sees it (ADR-0016), with the models it owns on `GET /api/users/{userId}`. */
export type UserRecord = GetResponse<'/api/users/{userId}'>;
export type UserLevel = UserRecord['level'];
/** A new user: the username, the names, the level, and a password or none (then one is generated). */
export type NewUserRequest = NonNullable<UsersRoute['requestBody']>['content']['application/json'];
/** A created user, or one with a password set, with the generated password when there is one. */
export type UserWithPassword = Json<UsersRoute['responses'][201]>;
export type UserPatch = NonNullable<
  UserRoute['patch']['requestBody']
>['content']['application/json'];
export type PasswordSetRequest = NonNullable<
  paths['/api/users/{userId}/password']['post']['requestBody']
>['content']['application/json'];
/** The count of orphan grants that `POST /api/access/cleanup` removed. */
export type CleanupResponse = Json<paths['/api/access/cleanup']['post']['responses'][200]>;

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

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'AppApiError';
    this.status = status;
    this.code = code;
  }
}

/** The data of a call, or an `AppApiError` with the app-api's reason. */
export async function expectData<Data>(
  call: Promise<{ data?: Data; error?: unknown; response: Response }>,
): Promise<Data> {
  const { data, error, response } = await call;
  if (data !== undefined && response.ok) {
    return data;
  }
  const body = (error ?? {}) as Partial<ErrorBody>;
  throw new AppApiError(
    response.status,
    typeof body.message === 'string'
      ? body.message
      : `${String(response.status)} ${response.statusText}`,
    typeof body.code === 'string' ? body.code : undefined,
  );
}

type OperationsRoute = paths['/api/models/{modelId}/operations']['post'];

/** A request to the operations route: an edit of a model, or its dry run (ADR-0014). */
export type OperationRequest = NonNullable<
  OperationsRoute['requestBody']
>['content']['application/json'];
/** An edit of a model: one operation of the contract, or a compound of several. */
export type Operation = OperationRequest['operation'];
/** What an operation changed, the versions after it, and its inverse for an undo. */
export type OperationResult = Json<OperationsRoute['responses'][200]>;
/** A refused operation, with the objects that changed since they were read (409). */
export type OperationErrorResponse = Json<OperationsRoute['responses'][409]>;
/** A conflict of a refused operation: an object, the version expected, and the one it has. */
export type OperationConflict = NonNullable<OperationErrorResponse['conflicts']>[number];
/** What a delete takes along, from its dry run. */
export type DeleteImpact = NonNullable<OperationResult['impact']>;

type ImportOperation = paths['/api/models/import']['post'];

/** The answer to an import: the stored model with its counts and warnings. */
export type ImportResponse = Json<ImportOperation['responses'][201]>;

/** A refused import, with the problems of the file or the model when there are any. */
export type ImportErrorResponse = Json<ImportOperation['responses'][400]>;

/** A stored template, as the list of templates gives it. */
export type TemplateList = GetResponse<'/api/templates'>;
export type TemplateSummary = TemplateList['items'][number];
