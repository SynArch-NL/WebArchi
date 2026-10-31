// The session cookie (ADR-0016): one name per stack, HttpOnly, SameSite=Strict, Path=/api, Secure
// unless a development server asks otherwise. Read from the Cookie header and written as a
// Set-Cookie header; small enough to need no dependency.

export interface CookieSettings {
  readonly name: string;
  readonly secure: boolean;
}

/** The value of the named cookie in a Cookie header, or `undefined`. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return undefined;
}

/** A Set-Cookie header that stores the token until `maxAgeSeconds` from now. */
export function sessionCookie(
  settings: CookieSettings,
  token: string,
  maxAgeSeconds: number,
): string {
  return (
    `${settings.name}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${String(maxAgeSeconds)}` +
    (settings.secure ? '; Secure' : '')
  );
}

/** A Set-Cookie header that removes the cookie. */
export function clearedSessionCookie(settings: CookieSettings): string {
  return `${settings.name}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${settings.secure ? '; Secure' : ''}`;
}

/** The name of the stack's cookie, so that two stacks on one host do not share one. */
export function sessionCookieName(stackName: string): string {
  return `webarchi_session_${stackName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}`;
}
