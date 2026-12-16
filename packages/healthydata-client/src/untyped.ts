// Responses that HealthyData's OpenAPI document leaves without a schema (`main` `10a60e6`): the
// validation capabilities and the triple transaction. Their shapes follow HealthyData's controllers
// and README; the contract check does not cover them. The dataset audit's report has a schema since
// HealthyData's pull request #207 (`ShapeValidationResponseDto`, #533), and the transaction's
// report is that same report.

import type { ShapeValidationResponseDto } from './generated/index.ts';

/** `GET /validation/capabilities`. */
export interface ValidationCapabilities {
  readonly engine: string;
  readonly engineVersion: string;
  readonly profile: string;
  readonly incrementalValidation?: boolean;
  readonly limits: {
    readonly maxDataTriples: number;
    readonly mutationTimeoutMs: number;
    readonly auditTimeoutMs?: number;
    /** The most results a validation report holds before it is cut (`truncated`). */
    readonly maxReportResults?: number;
    readonly workerMaxOldGenerationMb?: number;
  };
}

/**
 * The result of a SHACL validation, as the transaction reports it: HealthyData's
 * `ShapeValidationResponseDto` (#533). Its `appliedShapeIds` are typed here, as HealthyData's
 * controller fills them with the shapes' IRIs, since its OpenAPI document leaves out their item type.
 */
export type ValidationResult = Readonly<
  Pick<ShapeValidationResponseDto, 'valid' | 'conforms' | 'truncated'>
> & {
  readonly appliedShapeIds: readonly string[];
  readonly errors: readonly unknown[];
  readonly warnings?: readonly unknown[];
};

/** `POST /triples/transaction`. */
export interface TransactionResult {
  readonly dryRun: boolean;
  /** The hash of the touched subject graphs, which a commit has to send back. */
  readonly expectedStateHash: string;
  readonly deletedCount: number;
  readonly insertedCount: number;
  readonly validation: ValidationResult;
}
