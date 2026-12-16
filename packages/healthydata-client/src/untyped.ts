// Responses that HealthyData's OpenAPI document leaves without a schema (`main` `10a60e6`): the
// validation capabilities and the triple transaction. Their shapes follow HealthyData's controllers
// and README; the contract check does not cover them. The dataset audit's report has a schema since
// HealthyData's pull request #207 (`ShapeValidationResponseDto`, #533).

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
    readonly workerMaxOldGenerationMb?: number;
  };
}

/** The result of a SHACL validation, as the transaction reports it. */
export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly unknown[];
}

/** `POST /triples/transaction`. */
export interface TransactionResult {
  readonly dryRun: boolean;
  /** The hash of the touched subject graphs, which a commit has to send back. */
  readonly expectedStateHash: string;
  readonly deletedCount: number;
  readonly insertedCount: number;
  readonly validation: ValidationResult;
}
