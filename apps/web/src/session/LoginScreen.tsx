// The sign-in (ADR-0016 and ADR-0017; the slice `session`): the e-mail address and the password,
// sent to POST /api/session, which sets the cookie; or a one-time code mailed to the address
// (POST /api/session/code, then POST /api/session/code/verify). A password sign-in with an address
// that is not verified yet answers EmailNotVerified, and the app-api has then mailed a code: the
// screen goes to the code step, whose code signs in and verifies the address. The hash route stays
// as it is, so the screen the link named opens after the sign-in. The refusals of the app-api each
// have their own text.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import libraryStyles from '../library/ModelLibrary.module.css';
import {
  requestCode,
  signIn,
  signInWithCode,
  type CodeCredentials,
  type Credentials,
} from './session.ts';
import styles from './Session.module.css';

function loginMessage(error: unknown, t: TFunction): string {
  if (error instanceof AppApiError) {
    if (error.code === 'InvalidCredentials') {
      return t('session.login.invalid');
    }
    if (error.code === 'InvalidCode') {
      return t('session.code.invalid');
    }
    if (error.code === 'TooManyAttempts') {
      return t('session.login.tooMany');
    }
    if (error.code === 'NoUsers') {
      return t('session.login.noUsers');
    }
    if (error.code === 'MailUnavailable') {
      return t('session.code.mailUnavailable');
    }
  }
  return t('session.login.failed', {
    message: error instanceof Error ? error.message : String(error),
  });
}

/** Why the code step shows: the user asked for a code, or the address needs its verification. */
type CodeReason = 'asked' | 'unverified';

export function LoginScreen({ ended }: { readonly ended: boolean }) {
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
    mutationFn: (credentials: CodeCredentials) => signInWithCode(client, credentials),
  });

  useEffect(() => {
    if (step === 'password') {
      emailField.current?.focus();
    } else {
      codeField.current?.focus();
    }
  }, [step]);

  const askForCode = (reason: CodeReason) => {
    setResent(false);
    ask.mutate(email.trim(), {
      onSuccess: () => {
        if (step === 'password') {
          setStep({ reason });
          setCode('');
        } else {
          setResent(true);
        }
      },
    });
  };

  const brand = (
    <header className={styles.brand}>
      <div className={libraryStyles.layers} aria-hidden="true">
        <span className={libraryStyles.business} />
        <span className={libraryStyles.application} />
        <span className={libraryStyles.technology} />
      </div>
      <h1>{t('app.title')}</h1>
      <p className={libraryStyles.tagline}>{t('app.tagline')}</p>
    </header>
  );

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
            verify.mutate({ email: email.trim(), code: code.trim() });
          }}
        >
          <h2 id={headingId} className={styles.heading}>
            {t('session.code.heading')}
          </h2>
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
              pattern="\s*\d{6}\s*"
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
              {loginMessage(failure, t)}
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
        <h2 id={headingId} className={styles.heading}>
          {t('session.login.heading')}
        </h2>
        <p className={styles.intro}>{t('session.login.intro')}</p>
        {ended ? (
          <p role="status" className={styles.notice}>
            {t('session.expired')}
          </p>
        ) : null}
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
            {loginMessage(failure, t)}
          </p>
        )}
        <button
          type="submit"
          className={styles.primary}
          disabled={login.isPending || password === ''}
        >
          {login.isPending ? t('session.login.signingIn') : t('session.login.submit')}
        </button>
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
      </form>
    </main>
  );
}
