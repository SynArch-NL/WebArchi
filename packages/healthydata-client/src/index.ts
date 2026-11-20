// The typed client of the HealthyData API, generated from the snapshot of its OpenAPI contract
// (openapi/healthydata.openapi.json). For server-side code only: the web talks to the app-api.

export {
  ClientCertificate,
  type ClientCertificateFiles,
  type ClientCertificateOptions,
  type FetchDispatcher,
} from './client-certificate.ts';
export { ON_BEHALF_OF_MAX_LENGTH, isOnBehalfOf } from './on-behalf-of.ts';
export {
  FORBIDDEN,
  HealthyDataError,
  MAX_PAGE_SIZE,
  UNAUTHORIZED,
  allPages,
  createHealthyDataApi,
  describeError,
  send,
  toViolations,
  type HealthyDataApi,
  type HealthyDataApiOptions,
  type HealthyDataErrorDetails,
  type HealthyDataViolation,
  type Page,
} from './api.ts';
// The contract: one function per operation, such as `triplesControllerFindTriples`, each called with
// the caller's client, and the types of its requests and answers.
export * from './generated/index.ts';
export type { TransactionResult, ValidationCapabilities, ValidationResult } from './untyped.ts';

import type {
  CreateTripleDto,
  SubjectGraphPatternDto,
  SubjectGraphResponseDto,
  TripleComponentDto,
  TripleResponseDto,
} from './generated/index.ts';

/** A stored triple as HealthyData returns it, with its values. */
export type TripleResponse = TripleResponseDto;
/** The whole graph of one subject, as the subject search returns it. */
export type SubjectGraphResponse = SubjectGraphResponseDto;
/** A pattern of the subject search: a predicate and the objects it may have. */
export type SubjectGraphPattern = SubjectGraphPatternDto;
/** A subject, predicate, or object in a request. */
export type TripleComponent = TripleComponentDto;
/** A triple to write. */
export type CreateTriple = CreateTripleDto;
