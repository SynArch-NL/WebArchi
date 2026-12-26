// The failures of the access stores (users and grants), answered by the routes with a status per
// code (route-guards.ts), and the mapping of the storage's failures onto them.

import { HealthyDataError } from '../healthydata/client.ts';
import { ModelStoreError } from '../models/model-store.ts';

export type AccessErrorCode =
  /** Another user that is not deleted has the e-mail address (ADR-0017). */
  | 'EmailTaken'
  /** No mail transport is configured, so nothing that needs mail can be done (ADR-0017). */
  | 'MailUnavailable'
  | 'UserNotFound'
  /**
   * The user's credential version is another one than a change was asked under: the session or the
   * code that asked for it ended meanwhile.
   */
  | 'CredentialsChanged'
  /** Another user that is not deleted holds the external identity (iteration 20b). */
  | 'IdentityTaken'
  /** The user has no external identity with the index. */
  | 'IdentityNotFound'
  /** The issuer of an identity to link is no URL, or not the configured provider's. */
  | 'UnknownIssuer'
  /** The change would demote, disable, or delete the last enabled admin. */
  | 'LastAdmin'
  /** The change would take the last owner of a model away (decision 5.17). */
  | 'LastOwner'
  | 'ModelNotFound'
  /** The stored triples of a user do not form one (a defect, or a write by another client). */
  | 'StoredUserInvalid'
  /**
   * The shapes refused the change, or a value is none that the store takes: a display name
   * without a visible character.
   */
  | 'ValidationFailed'
  /** Every attempt met a competing write. */
  | 'ConflictingChange'
  | 'WritesDisabled'
  | 'StorageUnavailable';

export class AccessError extends Error {
  override readonly name = 'AccessError';
  readonly code: AccessErrorCode;

  constructor(code: AccessErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** Whether the store refused a write of a user for no user or a tombstone (#385). */
export function userGone(error: unknown): boolean {
  return error instanceof AccessError && error.code === 'UserNotFound';
}

/**
 * Whether the store refused a write of the session's own user because the session ended after the
 * request was authenticated: an admin deleted the user, or the credential version was raised.
 */
export function endedMeanwhile(error: unknown): boolean {
  return userGone(error) || (error instanceof AccessError && error.code === 'CredentialsChanged');
}

/**
 * The failure of a read or a write of the access data, in the access stores' words. `topic` names
 * what a write changes in the user's terms, for the conflict that the user reads and can retry: it
 * holds no IRI or ID, unlike `what` (#234).
 *
 * Only a failure of the storage is mapped: the model store's and the HealthyData client's errors,
 * the client's network failures and timeouts included, which it throws as `HealthyDataError`. Any
 * other error is a defect of the app-api's own code (a `TypeError`, a stored value that the
 * mapping cannot read) and is thrown on as it is, so that it answers `500 InternalError` at
 * `error` and not `503 StorageUnavailable`, which a retry never cures (#308).
 */
export function accessFailureOf(
  error: unknown,
  what: string,
  topic = 'the users or their access',
): AccessError {
  if (error instanceof ModelStoreError) {
    switch (error.code) {
      case 'ValidationFailed':
        return new AccessError(
          'ValidationFailed',
          `The change of ${what} does not conform to the shapes`,
          { cause: error },
        );
      case 'ConflictingChange':
        return new AccessError(
          'ConflictingChange',
          `Another change of ${topic} came in between; try again`,
          { cause: error },
        );
      case 'WritesDisabled':
        return new AccessError('WritesDisabled', error.message, { cause: error });
      default:
        return new AccessError('StorageUnavailable', error.message, { cause: error });
    }
  }
  if (error instanceof HealthyDataError) {
    return new AccessError(
      'StorageUnavailable',
      `Trilibre could not read ${what}: ${error.message}`,
      { cause: error },
    );
  }
  if (error instanceof AccessError) {
    return error;
  }
  throw error;
}
