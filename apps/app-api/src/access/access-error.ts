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

/** The failure of a read or a write of the access data, in the access stores' words. */
export function accessFailureOf(error: unknown, what: string): AccessError {
  if (error instanceof ModelStoreError) {
    switch (error.code) {
      case 'ValidationFailed':
        return new AccessError(
          'ValidationFailed',
          `The change of ${what} does not conform to the shapes`,
          { cause: error },
        );
      case 'ConflictingChange':
        return new AccessError('ConflictingChange', `Another change of ${what} came in between`, {
          cause: error,
        });
      case 'WritesDisabled':
        return new AccessError('WritesDisabled', error.message, { cause: error });
      default:
        return new AccessError('StorageUnavailable', error.message, { cause: error });
    }
  }
  if (error instanceof HealthyDataError) {
    return new AccessError(
      'StorageUnavailable',
      `HealthyData could not read ${what}: ${error.message}`,
      { cause: error },
    );
  }
  return error instanceof AccessError
    ? error
    : new AccessError('StorageUnavailable', `${what}: ${String(error)}`, { cause: error });
}
