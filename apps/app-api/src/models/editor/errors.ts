/**
 * The errors of the editor of stored models (ADR-0014): why an edit was refused or failed, what a
 * failure of the storage and of the metamodel is to it, and what a message calls a target.
 */

import { METAMODEL_UNAVAILABLE_MESSAGE } from '../../errors.ts';
import type { HealthyDataViolation } from '../../healthydata/client.ts';
import type { ImportProblem } from '../model-import.ts';
import type { ModelStoreErrorCode } from '../model-store.ts';
import type { Conflict, VersionedTarget } from '../operations-contract.ts';
import { ofStorageFailure } from '../storage-failure.ts';

export type OperationErrorCode =
  /** No model with the ID is stored. */
  | 'ModelNotFound'
  /** The model has no object of the kind with the ID. */
  | 'ObjectNotFound'
  /** A top-level folder keeps its name (Archi: RenameCommandHandler). */
  | 'FixedFolder'
  /** The text holds characters that an .archimate file (XML 1.0) cannot hold. */
  | 'InvalidText'
  /** A restored object is not one that the model can hold. */
  | 'InvalidObject'
  /** An object to restore or create is stored already. */
  | 'ObjectExists'
  /** A folder that cannot hold the object: not of the top-level folder of its class. */
  | 'WrongFolder'
  /** A class that the operation cannot create, such as a relationship for createElement. */
  | 'UnknownType'
  /** A place in a list that the list does not have. */
  | 'InvalidIndex'
  /** A folder that would move into itself or into a folder below it. */
  | 'IntoOwnSubtree'
  /**
   * An object that the edit would leave deeper in the model's file than an object may lie
   * (`MAX_OBJECT_DEPTH`, issue #360), so that the export would not open again.
   */
  | 'NestingTooDeep'
  /** A container that cannot hold a diagram object: a note, a junction, a reference, an image, or another view. */
  | 'WrongContainer'
  /** A relationship that the installed relationship rules do not allow. */
  | 'InvalidRelationship'
  /** A plain connection without a note, a group, or a view reference at one of its ends. */
  | 'InvalidConnection'
  /**
   * An attribute or a profile that does not apply to the class of the object, such as the
   * strength of a serving or a profile of another concept type.
   */
  | 'NotApplicable'
  /** A viewpoint that is not installed in OneDB. */
  | 'UnknownViewpoint'
  /** generateView: the layout of the view did not finish within its budget (issue #294). */
  | 'LayoutTimeout'
  /** generateView: the layout of the view took more memory than it may (issue #294). */
  | 'LayoutOutOfMemory'
  /** generateView: the graph of the view is too deep for the stack of its layout (issue #294). */
  | 'LayoutTooDeep'
  /**
   * generateView: the layout of the view was not begun in time behind other layouts, or was refused
   * at once because as many layouts as may wait already wait (issue #451).
   */
  | 'LayoutBusy'
  /** A value that a format does not take, such as a colour that is not #rrggbb. */
  | 'InvalidFormat'
  /** The relationship rules or the viewpoints are not loaded from OneDB yet. */
  | 'MetamodelUnavailable'
  /** The stored model is not one Archi would save, such as a folder outside the top folders. */
  | 'StoredModelInvalid'
  /** An image of more than {@link MAX_IMAGE_BYTES} (decision K). */
  | 'ImageTooLarge'
  /** A file that is no image that Archi shows: PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG. */
  | 'UnsupportedImage'
  /** An image that a diagram object or a specialization of the model shows. */
  | 'ImageInUse'
  /**
   * A specialization's name that is blank, or that another specialization of its concept type
   * has, compared without case (ProfilesManagerDialog.isValidProfileNameAndType).
   */
  | 'InvalidName'
  /** A change of the concept type of a specialization that a concept has. */
  | 'ProfileInUse'
  /** importModel: the file is no model that Archi opens; importCsv: a file that Archi refuses. */
  | 'InvalidFile'
  /**
   * importModel and importCsv: the file, or the CSV texts, were not read within the limits of
   * their reading (issues #358 and #446); replaceModel: its content was not checked within them
   * (issue #470).
   */
  | 'FileReadTimeout'
  | 'FileReadOutOfMemory'
  | 'FileReadBusy'
  /** importModel: Archi's importer refuses it, as for an object of another class with an ID. */
  | 'ImportConflict'
  /** importModel and replaceModel: the model has problems of Archi's model checker. */
  | 'ModelCheckFailed'
  | ModelStoreErrorCode;

export class OperationError extends Error {
  override readonly name = 'OperationError';
  readonly code: OperationErrorCode;
  /** The objects that changed since the client read them (ConflictingChange). */
  readonly conflicts: readonly Conflict[];
  /** HealthyData's SHACL violations (ValidationFailed). */
  readonly violations: readonly HealthyDataViolation[];
  /** The problems of an imported file or of the model it gives. */
  readonly issues: readonly ImportProblem[];

  constructor(
    code: OperationErrorCode,
    message: string,
    details: {
      readonly conflicts?: readonly Conflict[];
      readonly violations?: readonly HealthyDataViolation[];
      readonly issues?: readonly ImportProblem[];
      /** The error behind this one, for the log (#308). */
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.conflicts = details.conflicts ?? [];
    this.violations = details.violations ?? [];
    this.issues = details.issues ?? [];
  }
}

/**
 * The error of an edit that needs the metamodel while it could not be loaded. The failed load's
 * own text is internal (HealthyData's answer or the network error, #308): it is the cause, for the
 * log, and the client reads a fixed message.
 */
export function metamodelUnavailable(cause: unknown): OperationError {
  return new OperationError('MetamodelUnavailable', METAMODEL_UNAVAILABLE_MESSAGE, { cause });
}

/**
 * Runs an edit with a failure of the storage as the editor's error: of a read of its build, which
 * the client throws, and of its dry run or commit, which the store throws. Any other error stays
 * as it is.
 */
export async function withStorageFailures<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error: unknown) {
    throw ofStorageFailure(
      error,
      ({ code, message, violations, cause }) =>
        new OperationError(code, message, { violations, cause }),
    );
  }
}

/** What a message calls a target. */
export function describe(target: VersionedTarget): string {
  return target.kind === 'model' ? 'the model' : `${target.kind} ${target.id}`;
}
