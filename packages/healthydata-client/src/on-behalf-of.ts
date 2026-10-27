// The end user a call to HealthyData is made for (ADR-0015; HealthyData's ADR 0001): the optional
// `x-on-behalf-of` header, which HealthyData logs and keeps as a session setting of its
// transaction. Who the caller is, HealthyData learns from its client certificate alone since W5d
// (`TLS_CLIENT_CERT=required`, `client-certificate.ts`); the bearer secrets are gone.

/** HealthyData's limit of `x-on-behalf-of`: at most 256 printable characters, else `400`. */
export const ON_BEHALF_OF_MAX_LENGTH = 256;

/**
 * Whether a value fits HealthyData's `x-on-behalf-of`: 1 to 256 printable characters. Printable
 * ASCII only, as a header value of `fetch` is a byte string; an IRI with other characters is
 * refused rather than sent mangled.
 */
export function isOnBehalfOf(value: string): boolean {
  return value.length <= ON_BEHALF_OF_MAX_LENGTH && /^[\x20-\x7e]+$/.test(value);
}
