// The typed client of the HealthyData API, generated from the snapshot of its OpenAPI contract
// (openapi/healthydata.openapi.json). For server-side code only: the web talks to the app-api.

export {
  ClientCertificate,
  type ClientCertificateFiles,
  type ClientCertificateOptions,
  type FetchDispatcher,
} from './client-certificate.ts';
export {
  CLIENT_ID_PATTERN,
  ClientCredential,
  ON_BEHALF_OF_MAX_LENGTH,
  credentialProblem,
  isOnBehalfOf,
} from './credential.ts';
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
export type { components, operations, paths } from './generated/healthydata-api.ts';
export type { TransactionResult, ValidationCapabilities, ValidationResult } from './untyped.ts';

import type { components } from './generated/healthydata-api.ts';

/** A stored triple as HealthyData returns it, with its values. */
export type TripleResponse = components['schemas']['TripleResponseDto'];
/** The whole graph of one subject, as the subject search returns it. */
export type SubjectGraphResponse = components['schemas']['SubjectGraphResponseDto'];
/** A pattern of the subject search: a predicate and the objects it may have. */
export type SubjectGraphPattern = components['schemas']['SubjectGraphPatternDto'];
/** A subject, predicate, or object in a request. */
export type TripleComponent = components['schemas']['TripleComponentDto'];
/** A triple to write. */
export type CreateTriple = components['schemas']['CreateTripleDto'];
