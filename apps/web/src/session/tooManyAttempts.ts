// What the web says when the app-api refuses an attempt for a while (429 TooManyAttempts; the limits
// of ADR-0017): the wait that its `Retry-After` names, from a minute to a day (#296). The sign-in
// screen and the dialog for the password, the two places of such attempts, share it.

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
