// Whether the local login, the password and the code, takes a user (iteration 20b, decision 10.2
// of the authentication plan): everyone's when it is on; when it is off, the first admin's address
// alone, the break-glass, and only while an enabled admin holds it. Shared by the session routes
// (their refusals and the session's answer) and the authentication: a required password change
// binds only a user whom the password takes, so that a user it does not take is not held before a
// dialog whose only way out is refused.

import type { User } from './store.ts';

export interface SignInMethodsConfig {
  readonly localLogin: boolean;
  readonly provider: { readonly name: string } | undefined;
  /**
   * The first admin's address (`WEBARCHI_BOOTSTRAP_ADMIN_EMAIL`), which signs in locally also
   * when the local login is off: the break-glass (decision 10.2).
   */
  readonly breakGlassEmail: string | undefined;
}

/**
 * Whether the local login takes the address: everyone's when it is on, the first admin's when it
 * is off. Decided on the address alone, before any lookup, so that a refusal tells nothing of who
 * exists.
 */
export function localLoginTakes(methods: SignInMethodsConfig, email: string): boolean {
  return methods.localLogin || email === methods.breakGlassEmail?.toLowerCase();
}

/**
 * With the local login off, the break-glass holds for the first admin's address only while an
 * enabled admin holds it: the bootstrap leaves the address on a user it did not make an admin,
 * and an admin can demote the account, after which the address opens no door.
 */
export function breakGlassHolds(methods: SignInMethodsConfig, found: User | undefined): boolean {
  return methods.localLogin || (found !== undefined && found.enabled && found.level === 'admin');
}

/** Whether the password and the code take this user. */
export function localLoginOf(methods: SignInMethodsConfig, user: User): boolean {
  return (
    localLoginTakes(methods, user.email?.toLowerCase() ?? '') && breakGlassHolds(methods, user)
  );
}
