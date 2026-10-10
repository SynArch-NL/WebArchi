// Responses that HealthyData's OpenAPI document leaves without a schema (`main` `a896b3c`): the
// validation capabilities, the triple transaction, and the dataset audit. Their shapes follow
// HealthyData's controllers and README; the contract check does not cover them.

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

/** The result of a SHACL validation, as the transaction and the audit report it. */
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
