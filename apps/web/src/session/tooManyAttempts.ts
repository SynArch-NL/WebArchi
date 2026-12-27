// What the web says when an attempt is refused for a while (429 TooManyAttempts), by the limits of
// the app-api or by the rate of the web's nginx before them (ADR-0017, "The limits on signing in"):
// the wait that its `Retry-After` names, up to a day (#296), and a minute for anything shorter. The
// sign-in screen and every dialog that asks for the current password (`CurrentPassword.tsx`) share it.

import { AppApiError } from '@webarchi/app-api-client';
import type { TFunction } from 'i18next';

/** The text for a refusal after too many attempts, with its wait; undefined for any other error. */
export function tooManyMessage(error: unknown, t: TFunction): string | undefined {
  if (!(error instanceof AppApiError) || error.code !== 'TooManyAttempts') {
    return undefined;
  }
  const minutes = Math.ceil((error.retryAfterSeconds ?? 60) / 60);
  if (minutes <= 1) {
    return t('session.login.tooMany');
  }
  return minutes < 120
    ? t('session.login.tooManyMinutes', { minutes })
    : t('session.login.tooManyHours', { hours: Math.ceil(minutes / 60) });
}
