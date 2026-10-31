// The "Access..." dialog of a model (ADR-0016, the slice `model-access`): who has which role, with
// who gave it and when; a role changed in place or taken away; and a user found in the directory
// and given a role. The last owner cannot be lowered or removed: the app-api answers 400 LastOwner,
// which the dialog shows. Archi has no counterpart; the texts are the web's own.

import { AppApiError, type GrantRole } from '@webarchi/app-api-client';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import dialogStyles from '../dialog/ConfirmDialog.module.css';
import styles from './Access.module.css';
import { useDirectory, useGiveAccess, useGrants, useTakeAccess } from './accessApi.ts';

export interface AccessDialogProps {
  readonly modelId: string;
  readonly name: string;
  readonly onClose: () => void;
}

const ROLES: readonly GrantRole[] = ['reader', 'editor', 'owner'];

function messageOf(error: unknown): string {
  return error instanceof AppApiError || error instanceof Error ? error.message : String(error);
}

export function AccessDialog({ modelId, name, onClose }: AccessDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const findId = useId();
  const grants = useGrants(modelId);
  const give = useGiveAccess();
  const take = useTakeAccess();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<
    { readonly id: string; readonly name: string } | undefined
  >();
  const [role, setRole] = useState<GrantRole>('reader');
  const query = search.trim();
  const directory = useDirectory(query, query.length > 0);
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    const opener = document.activeElement;
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  const granted = new Set(grants.data?.items.map((item) => item.user.id) ?? []);
  const matches = (directory.data?.items ?? []).filter((user) => !granted.has(user.id));
  const failure = give.error ?? take.error;

  return (
    <dialog
      ref={dialog}
      className={`${dialogStyles.dialog} ${styles.dialog}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <h2 id={titleId} className={dialogStyles.title}>
        {t('access.title', { name })}
      </h2>
      <p className={dialogStyles.question}>{t('access.intro')}</p>
      {grants.isPending ? <p role="status">{t('access.loading')}</p> : null}
      {grants.isError ? (
        <p role="alert" className={styles.error}>
          {t('access.failed', { message: messageOf(grants.error) })}
        </p>
      ) : null}
      {grants.isSuccess && grants.data.items.length === 0 ? <p>{t('access.empty')}</p> : null}
      {grants.isSuccess && grants.data.items.length > 0 ? (
        <table className={styles.table} aria-label={t('access.title', { name })}>
          <thead>
            <tr>
              <th scope="col">{t('access.columns.user')}</th>
              <th scope="col">{t('access.columns.role')}</th>
              <th scope="col">{t('access.columns.since')}</th>
              <th scope="col">
                <span className={styles.hidden}>{t('access.remove')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {grants.data.items.map((grant) => (
              <tr key={grant.user.id}>
                <th scope="row">
                  {grant.user.displayName}
                  {grant.user.username === undefined ? null : (
                    <span className={styles.username}> ({grant.user.username})</span>
                  )}
                </th>
                <td>
                  <select
                    aria-label={t('access.roleOf', { name: grant.user.displayName })}
                    value={grant.role}
                    disabled={give.isPending || take.isPending}
                    onChange={(event) => {
                      give.mutate({
                        modelId,
                        userId: grant.user.id,
                        role: event.currentTarget.value as GrantRole,
                      });
                    }}
                  >
                    {ROLES.map((each) => (
                      <option key={each} value={each}>
                        {t(`access.roles.${each}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{dateFormat.format(new Date(grant.grantedAt))}</td>
                <td>
                  <button
                    type="button"
                    className={dialogStyles.button}
                    aria-label={t('access.removeFrom', { name: grant.user.displayName })}
                    disabled={give.isPending || take.isPending}
                    onClick={() => {
                      take.mutate({ modelId, userId: grant.user.id });
                    }}
                  >
                    {t('access.remove')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <div className={styles.find}>
        <label htmlFor={findId}>{t('access.find')}</label>
        <input
          id={findId}
          type="search"
          value={search}
          placeholder={t('access.findHint')}
          autoComplete="off"
          onChange={(event) => {
            setSearch(event.currentTarget.value);
            setChosen(undefined);
          }}
        />
        {query.length > 0 && directory.isSuccess ? (
          matches.length === 0 ? (
            <p className={styles.muted}>{t('access.noMatches')}</p>
          ) : (
            <ul className={styles.matches} role="listbox" aria-label={t('access.matches')}>
              {matches.map((user) => (
                <li
                  key={user.id}
                  role="option"
                  tabIndex={0}
                  aria-selected={chosen?.id === user.id}
                  aria-label={t('access.choose', { name: user.displayName })}
                  className={chosen?.id === user.id ? styles.chosen : undefined}
                  onClick={() => {
                    setChosen({ id: user.id, name: user.displayName });
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setChosen({ id: user.id, name: user.displayName });
                    }
                  }}
                >
                  {user.displayName}
                  {user.username === undefined ? null : (
                    <span className={styles.username}> ({user.username})</span>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : null}
        {chosen === undefined ? null : (
          <div className={styles.give}>
            <select
              aria-label={t('access.giveTo', { name: chosen.name })}
              value={role}
              onChange={(event) => {
                setRole(event.currentTarget.value as GrantRole);
              }}
            >
              {ROLES.map((each) => (
                <option key={each} value={each}>
                  {t(`access.roles.${each}`)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={dialogStyles.button}
              disabled={give.isPending}
              onClick={() => {
                give.mutate(
                  { modelId, userId: chosen.id, role },
                  {
                    onSuccess: () => {
                      setChosen(undefined);
                      setSearch('');
                    },
                  },
                );
              }}
            >
              {t('access.give')}
            </button>
          </div>
        )}
      </div>

      {failure === null ? null : (
        <p role="alert" className={styles.error}>
          {t('access.changeFailed', { message: messageOf(failure) })}
        </p>
      )}
      <div className={dialogStyles.buttons}>
        <button type="button" className={dialogStyles.button} onClick={onClose}>
          {t('access.close')}
        </button>
      </div>
    </dialog>
  );
}
