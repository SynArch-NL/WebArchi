// How a caller identifies itself to HealthyData (ADR-0015; HealthyData's ADR 0001, phase 1): a
// client credential sent as `Authorization: Bearer <clientId>.<secret>`, and the optional
// `x-on-behalf-of` with the end user the call is made for. HealthyData before its phase 1 ignores
// both headers, so a caller can send them before HealthyData enforces them.

/** HealthyData's rule for a client ID: no `.`, which separates the ID from the secret. */
export const CLIENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * The characters a secret may have: those of a bearer token (RFC 6750, `b64token`), which keep
 * the header valid. A secret that HealthyData's scripts or WebArchi's stack generate is 32 random
 * bytes in base64url without padding (43 characters).
 */
const SECRET_PATTERN = /^[A-Za-z0-9\-._~+/]+=*$/;
const SECRET_MAX_LENGTH = 512;

/** HealthyData's limit of `x-on-behalf-of`: at most 256 printable characters, else `400`. */
export const ON_BEHALF_OF_MAX_LENGTH = 256;

/**
 * Why a client ID and secret cannot be used, or `undefined` when they can. The message names the
 * ID but never the secret, so that it can go into an error or a log.
 */
export function credentialProblem(clientId: string, secret: string): string | undefined {
  if (!CLIENT_ID_PATTERN.test(clientId)) {
    // An ID that fails the rule is not shown: it may be the whole `<id>.<secret>` of the header.
    return clientId.includes('.')
      ? `the client ID contains a ".", which separates the ID from the secret in the header; give the ID alone (it is not shown)`
      : `the client ID does not match ${String(CLIENT_ID_PATTERN)} (${String(clientId.length)} characters; it is not shown)`;
  }
  if (secret.length === 0) {
    return `the secret of client ${clientId} is empty`;
  }
  if (secret.length > SECRET_MAX_LENGTH || !SECRET_PATTERN.test(secret)) {
    return (
      `the secret of client ${clientId} must be at most ${String(SECRET_MAX_LENGTH)} characters ` +
      'of a bearer token (letters, digits, and - . _ ~ + /, with = only at the end); its value is not shown'
    );
  }
  return undefined;
}

/**
 * A client credential of HealthyData. The secret is held in a private field: it is never part of
 * `JSON.stringify`, `util.inspect`, or a structured log of the object, only of the header value.
 */
export class ClientCredential {
  readonly clientId: string;
  readonly #secret: string;

  /** @throws Error naming the problem, never the secret, when the ID or secret is unusable. */
  constructor(clientId: string, secret: string) {
    const problem = credentialProblem(clientId, secret);
    if (problem !== undefined) {
      throw new Error(`Unusable HealthyData client credential: ${problem}`);
    }
    this.clientId = clientId;
    this.#secret = secret;
  }

  /** The value of the `Authorization` header. */
  authorization(): string {
    return `Bearer ${this.clientId}.${this.#secret}`;
  }

  toJSON(): { readonly clientId: string } {
    return { clientId: this.clientId };
  }

  toString(): string {
    return `ClientCredential(${this.clientId})`;
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return this.toString();
  }
}

/**
 * Whether a value fits HealthyData's `x-on-behalf-of`: 1 to 256 printable characters. Printable
 * ASCII only, as a header value of `fetch` is a byte string; an IRI with other characters is
 * refused rather than sent mangled.
 */
export function isOnBehalfOf(value: string): boolean {
  return value.length <= ON_BEHALF_OF_MAX_LENGTH && /^[\x20-\x7e]+$/.test(value);
}
