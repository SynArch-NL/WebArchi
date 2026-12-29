// The sign-in (ADR-0016 and ADR-0017; the slice `session`): the e-mail address and the password,
// sent to POST /api/session, which sets the cookie; or a one-time code mailed to the address
// (POST /api/session/code, then POST /api/session/code/verify). A password sign-in with an address
// that is not verified yet answers EmailNotVerified, and the app-api has then mailed a code: the
// screen goes to the code step, whose code signs in and verifies the address. The hash route stays
// as it is, so the screen the link named opens after the sign-in. The refusals of the app-api each
// have their own text; after too many attempts it tells the wait that the app-api named.
//
// Since iteration 20b the screen shows what GET /api/session/methods offers: the provider's button,
// a plain navigation to the start route with the hash route to return to, beside the password and
// the code, or alone when the local login is off (then "Sign in with a password instead" shows the
// form for the first admin, the break-glass); the code only where mail is sent; and the reason of a
// sign-in through the provider that returned (`#/?sso=…`), shown once and taken off the route.
// Until the methods are read nothing is offered, and when they cannot be read the screen says so
// with "Try again": the web guesses no way to sign in (AGENTS.md).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { messageOf } from '../api/queries.ts';
import screenStyles from '../Screen.module.css';
import {
  methodsOptions,
  providerStartHref,
  requestCode,
  signIn,
  signInWithCode,
  ssoReasonOf,
  withoutSsoReason,
  type CodeCredentials,
  type Credentials,
  type SsoReason,
} from './session.ts';
import { tooManyMessage } from './tooManyAttempts.ts';
import styles from './Session.module.css';

/** What was entered as a code is none, as a code has eight digits: not sent, so it costs no try. */
class NoCodeError extends Error {}

/** The code as it is sent, however its digits were grouped. */
function codeOf(entered: string): string {
  const code = entered.replace(/\s+/g, '');
  if (!/^\d{8}$/.test(code)) {
    throw new NoCodeError('A code has eight digits');
  }
  return code;
}

function loginMessage(error: unknown, t: TFunction, provider: string): string {
  if (error instanceof NoCodeError) {
    return t('session.code.form');
  }
  const tooMany = tooManyMessage(error, t);
  if (tooMany !== undefined) {
    return tooMany;
  }
  if (error instanceof AppApiError) {
    if (error.code === 'InvalidCredentials') {
      return t('session.login.invalid');
    }
    if (error.code === 'InvalidCode') {
      return t('session.code.invalid');
    }
    if (error.code === 'NoUsers') {
      return t('session.login.noUsers');
    }
    if (error.code === 'MailUnavailable') {
      return t('session.code.mailUnavailable');
    }
    if (error.code === 'LocalLoginOff') {
      return t('session.login.localLoginOff', { name: provider });
    }
  }
  return t('session.login.failed', {
    message: error instanceof Error ? error.message : String(error),
  });
}

/** Why the code step shows: the user asked for a code, or the address needs its verification. */
type CodeReason = 'asked' | 'unverified';

export function LoginScreen({
  ended,
  editLost,
}: {
  readonly ended: boolean;
  /** Whether an edit of the session that ended may not be stored (`editMayBeLost`). */
  readonly editLost: boolean;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const headingId = useId();
  const emailField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'password' | { readonly reason: CodeReason }>('password');
  const [resent, setResent] = useState(false);
  /** The form shown where the local login is off: the first admin's break-glass. */
  const [passwordForm, setPasswordForm] = useState(false);
  const methods = useQuery(methodsOptions());
  const offered = methods.data;
  // The reason of a sign-in through the provider that returned, read once at the mount.
  const [reason] = useState<SsoReason | undefined>(() => ssoReasonOf(window.location.hash));
  const login = useMutation({
    mutationFn: (credentials: Credentials) => signIn(client, credentials),
    onError: (error) => {
      if (error instanceof AppApiError && error.code === 'EmailNotVerified') {
        setStep({ reason: 'unverified' });
        setCode('');
      }
    },
  });
  const ask = useMutation({
    mutationFn: (address: string) => requestCode(address),
  });
  const verify = useMutation({
    mutationFn: async ({ email: address, code: entered }: CodeCredentials) =>
      signInWithCode(client, { email: address, code: codeOf(entered) }),
  });

  useEffect(() => {
    // Shown once: the route is clean again, and the provider's button returns to it.
    if (reason !== undefined) {
      const clean = withoutSsoReason(window.location.hash);
      window.history.replaceState(null, '', clean === '' || clean === '#' ? '#/' : clean);
    }
  }, [reason]);

  useEffect(() => {
    if (step === 'password') {
      emailField.current?.focus();
    } else {
      codeField.current?.focus();
    }
  }, [step, offered, passwordForm]);

  const askForCode = (codeReason: CodeReason) => {
    setResent(false);
    // What the code step says of a code entered before is over: the answer to this request shows.
    verify.reset();
    ask.mutate(email.trim(), {
      onSuccess: () => {
        if (step === 'password') {
          setStep({ reason: codeReason });
          setCode('');
        } else {
          setResent(true);
        }
      },
    });
  };

  const brand = (
    <header className={styles.brand}>
      <div className={screenStyles.layers} aria-hidden="true">
        <span className={screenStyles.business} />
        <span className={screenStyles.application} />
        <span className={screenStyles.technology} />
      </div>
      <h1>{t('app.title')}</h1>
      <p className={screenStyles.tagline}>{t('app.tagline')}</p>
    </header>
  );

  if (offered === undefined) {
    return (
      <main className={styles.login}>
        {brand}
        {methods.isError ? (
          <div role="alert" className={styles.form}>
            <p className={styles.error}>
              {t('session.login.methodsFailed', { message: messageOf(methods.error) })}
            </p>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                void methods.refetch();
              }}
            >
              {t('session.retry')}
            </button>
          </div>
        ) : (
          <p role="status" className={styles.notice}>
            {t('session.login.methodsChecking')}
          </p>
        )}
      </main>
    );
  }
  const provider = offered.provider?.name;
  const providerName = provider ?? t('session.login.providerFallback');

  const lost = editLost ? (
    <p role="alert" className={styles.error}>
      {t('session.editLost')}
    </p>
  ) : null;

  if (step !== 'password') {
    const failure = verify.error ?? ask.error;
    return (
      <main className={styles.login}>
        {brand}
        <form
          className={styles.form}
          aria-labelledby={headingId}
          onSubmit={(event) => {
            event.preventDefault();
            verify.mutate({ email: email.trim(), code });
          }}
        >
          <h2 id={headingId} className={styles.heading}>
            {t('session.code.heading')}
          </h2>
          {lost}
          <p role="status" className={styles.notice}>
            {step.reason === 'unverified'
              ? t('session.code.unverified', { email: email.trim() })
              : t('session.code.sent', { email: email.trim() })}
          </p>
          <label className={styles.field}>
            <span>{t('session.code.field')}</span>
            <input
              ref={codeField}
              type="text"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
          </label>
          {resent ? <p className={styles.hint}>{t('session.code.resent')}</p> : null}
          {failure === null ? null : (
            <p role="alert" className={styles.error}>
              {loginMessage(failure, t, providerName)}
            </p>
          )}
          <button type="submit" className={styles.primary} disabled={verify.isPending}>
            {verify.isPending ? t('session.login.signingIn') : t('session.code.submit')}
          </button>
          <div className={styles.links}>
            <button
              type="button"
              className={styles.secondary}
              disabled={ask.isPending}
              onClick={() => {
                askForCode(step.reason);
              }}
            >
              {t('session.code.again')}
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setStep('password');
                verify.reset();
                ask.reset();
                login.reset();
              }}
            >
              {t('session.code.back')}
            </button>
          </div>
        </form>
      </main>
    );
  }

  // The local login: on, or shown for the break-glass, or the only way without a provider.
  const localLogin = offered.password || passwordForm || provider === undefined;
  const heading = (
    <h2 id={headingId} className={styles.heading}>
      {t('session.login.heading')}
    </h2>
  );
  const notices = (
    <>
      {ended ? (
        <p role="status" className={styles.notice}>
          {t('session.expired')}
        </p>
      ) : null}
      {lost}
      {reason === undefined || provider === undefined ? null : (
        <p role="alert" className={styles.error}>
          {t(`session.login.sso.${reason}`, { name: provider })}
        </p>
      )}
    </>
  );
  const providerLink =
    provider === undefined ? null : (
      <a
        className={styles.providerLink}
        href={providerStartHref(withoutSsoReason(window.location.hash) || '#/')}
      >
        {t('session.login.provider', { name: provider })}
      </a>
    );

  if (!localLogin) {
    return (
      <main className={styles.login}>
        {brand}
        <section className={styles.form} aria-labelledby={headingId}>
          {heading}
          <p className={styles.intro}>{t('session.login.providerOnly', { name: providerName })}</p>
          {notices}
          {providerLink}
          {offered.breakGlass ? (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setPasswordForm(true);
              }}
            >
              {t('session.login.passwordInstead')}
            </button>
          ) : null}
        </section>
      </main>
    );
  }

  const failure = login.error ?? ask.error;
  return (
    <main className={styles.login}>
      {brand}
      <form
        className={styles.form}
        aria-labelledby={headingId}
        onSubmit={(event) => {
          event.preventDefault();
          ask.reset();
          login.mutate({ email: email.trim(), password });
        }}
      >
        {heading}
        <p className={styles.intro}>
          {offered.code ? t('session.login.intro') : t('session.login.introPassword')}
        </p>
        {notices}
        {providerLink}
        {provider === undefined ? null : <p className={styles.hint}>{t('session.login.or')}</p>}
        <label className={styles.field}>
          <span>{t('session.login.email')}</span>
          <input
            ref={emailField}
            type="email"
            name="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
          />
        </label>
        <label className={styles.field}>
          <span>{t('session.login.password')}</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        {failure === null ? null : (
          <p role="alert" className={styles.error}>
            {loginMessage(failure, t, providerName)}
          </p>
        )}
        <button
          type="submit"
          className={styles.primary}
          disabled={login.isPending || password === ''}
        >
          {login.isPending ? t('session.login.signingIn') : t('session.login.submit')}
        </button>
        {offered.code ? (
          <button
            type="button"
            className={styles.secondary}
            disabled={ask.isPending || !/^[^@\s]+@[^@\s]+$/.test(email.trim())}
            onClick={() => {
              login.reset();
              askForCode('asked');
            }}
          >
            {ask.isPending ? t('session.code.sending') : t('session.code.instead')}
          </button>
        ) : null}
      </form>
    </main>
  );
}
