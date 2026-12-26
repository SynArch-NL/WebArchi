/**
 * What a failure of the storage is to the errors of the domains (the reader, the editor, the
 * catalog, the import, and the templates): Trilibre's own error, which a read meets, or the
 * model store's, which tells the reasons of a write apart (`model-store.ts`).
 */

import { HealthyDataError, type HealthyDataViolation } from '../healthydata/client.ts';
import { ModelStoreError, type ModelStoreErrorCode } from './model-store.ts';

/** A failure of the storage, as a domain's error takes it over. */
export interface StorageFailure {
  /** The store's reason; `StorageUnavailable` for a failure of a read. */
  readonly code: ModelStoreErrorCode;
  /** Internal but for the store's own words: the routes answer a fixed message for it (#308). */
  readonly message: string;
  readonly violations: readonly HealthyDataViolation[];
  /**
   * The error of Trilibre's client, for the log (#308): its stack names the call that failed and
   * what led to it, which the domain's error, made around the whole read or edit, does not. It
   * keeps ten frames, as Node does by default: enough for the read of a route or of a single
   * operation, not always for the operation within a compound.
   */
  readonly cause: unknown;
}

/**
 * The domain's error of a failure of the storage, made by `make`; any other error as it is.
 *
 * Only a failure of the storage is mapped, as for the access data (`accessFailureOf`): the client
 * throws every failure of a call as `HealthyDataError`, a network failure or a timeout included.
 * Any other error is a defect of the app-api's own code or the domain's own refusal, and is thrown
 * on as it is, so that a defect answers `500 InternalError` and not `503 StorageUnavailable`,
 * which a retry never cures (#308).
 */
export function ofStorageFailure(
  error: unknown,
  make: (failure: StorageFailure) => Error,
): unknown {
  if (error instanceof ModelStoreError) {
    const { code, message, violations, cause } = error;
    return make({ code, message, violations, cause });
  }
  if (error instanceof HealthyDataError) {
    return make({
      code: 'StorageUnavailable',
      message: error.message,
      violations: [],
      cause: error,
    });
  }
  return error;
}
