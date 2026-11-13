// The sign-ins through the provider by identities that no user holds (iteration 20b, decision
// 10.6 of the authentication plan): kept in the app-api's memory for an admin to link from, or to
// create a user from, with the claims of the verified ID token in front of them; nothing links by
// itself. An hour, at most a hundred, the oldest first out: they are a help to the admin, not
// domain data, as the one-time codes are kept (codes.ts). A restart forgets them.

export const ATTEMPT_TTL_SECONDS = 60 * 60;
export const ATTEMPTS_KEPT = 100;

export interface Attempt {
  readonly issuer: string;
  readonly subject: string;
  /** The `email` claim, or `preferred_username` when that is an address; as the token gave it. */
  readonly email?: string;
  readonly emailVerified?: boolean;
  readonly name?: string;
  /** When the identity last tried, in seconds since the epoch. */
  readonly at: number;
}

export interface AttemptStore {
  /** Keeps an attempt, replacing an earlier one of the same identity. */
  record(attempt: Omit<Attempt, 'at'>, nowSeconds: number): void;
  /** The attempts kept, the latest first. */
  list(nowSeconds: number): Attempt[];
  /**
   * The attempt of an identity, kept and not expired: for the claims a user made from it takes.
   * An attempt past its hour vouches for nothing, however long an admin kept its screen open.
   */
  peek(issuer: string, subject: string, nowSeconds: number): Attempt | undefined;
  /** Forgets the attempt of an identity, once it is linked or created. */
  take(issuer: string, subject: string): Attempt | undefined;
}

const keyOf = (issuer: string, subject: string) => `${issuer}\n${subject}`;

export function createAttemptStore(
  options: { readonly ttlSeconds?: number; readonly kept?: number } = {},
): AttemptStore {
  const ttl = options.ttlSeconds ?? ATTEMPT_TTL_SECONDS;
  const kept = options.kept ?? ATTEMPTS_KEPT;
  const attempts = new Map<string, Attempt>();

  function prune(nowSeconds: number): void {
    for (const [key, attempt] of attempts) {
      if (attempt.at + ttl <= nowSeconds) {
        attempts.delete(key);
      }
    }
    while (attempts.size > kept) {
      // Insertion order: the oldest recorded, or last re-recorded, goes first.
      const oldest = attempts.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      attempts.delete(oldest);
    }
  }

  return {
    record(attempt, nowSeconds) {
      const key = keyOf(attempt.issuer, attempt.subject);
      attempts.delete(key);
      attempts.set(key, { ...attempt, at: nowSeconds });
      prune(nowSeconds);
    },
    list(nowSeconds) {
      prune(nowSeconds);
      return [...attempts.values()].sort((a, b) => b.at - a.at);
    },
    peek(issuer, subject, nowSeconds) {
      prune(nowSeconds);
      return attempts.get(keyOf(issuer, subject));
    },
    take(issuer, subject) {
      const key = keyOf(issuer, subject);
      const attempt = attempts.get(key);
      attempts.delete(key);
      return attempt;
    },
  };
}
