// The login (ADR-0016; the slice `session`): a username and a password, sent to POST /api/session,
// which sets the cookie. The hash route stays as it is, so the screen the link named opens after
// the login. The refusals of the app-api each have their own text: wrong credentials, too many
// attempts, and an installation without users.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import libraryStyles from '../library/ModelLibrary.module.css';
import { signIn, type Credentials } from './session.ts';
import styles from './Session.module.css';

function loginMessage(error: unknown, t: TFunction): string {
  if (error instanceof AppApiError) {
    if (error.code === 'InvalidCredentials') {
      return t('session.login.invalid');
    }
    if (error.code === 'TooManyAttempts') {
      return t('session.login.tooMany');
    }
    if (error.code === 'NoUsers') {
      return t('session.login.noUsers');
    }
  }
  return t('session.login.failed', {
    message: error instanceof Error ? error.message : String(error),
  });
}

export function LoginScreen({ ended }: { readonly ended: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const headingId = useId();
  const usernameField = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: (credentials: Credentials) => signIn(client, credentials),
  });

  useEffect(() => {
    usernameField.current?.focus();
  }, []);

  return (
    <main className={styles.login}>
      <header className={styles.brand}>
        <div className={libraryStyles.layers} aria-hidden="true">
          <span className={libraryStyles.business} />
          <span className={libraryStyles.application} />
          <span className={libraryStyles.technology} />
        </div>
        <h1>{t('app.title')}</h1>
        <p className={libraryStyles.tagline}>{t('app.tagline')}</p>
      </header>
      <form
        className={styles.form}
        aria-labelledby={headingId}
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate({ username, password });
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
          <span>{t('session.login.username')}</span>
          <input
            ref={usernameField}
            type="text"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={username}
            onChange={(event) => {
              setUsername(event.target.value);
            }}
          />
        </label>
        <label className={styles.field}>
          <span>{t('session.login.password')}</span>
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        {login.isError ? (
          <p role="alert" className={styles.error}>
            {loginMessage(login.error, t)}
          </p>
        ) : null}
        <button type="submit" className={styles.primary} disabled={login.isPending}>
          {login.isPending ? t('session.login.signingIn') : t('session.login.submit')}
        </button>
      </form>
    </main>
  );
}
