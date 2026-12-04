// The system status of the installation, below the model library of both shells: whether the
// app-api answers, whether it says that all is well, and which revision runs.

import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { messageOf } from './api/queries.ts';
import { healthQuery, stateOf } from './health.ts';

export function StatusPanel() {
  const { t } = useTranslation();
  const health = useQuery(healthQuery());
  const state = stateOf(health.data, health.isError);
  const detail =
    health.data !== undefined
      ? t('status.revision', { service: health.data.service, revision: health.data.revision })
      : health.isError
        ? messageOf(health.error)
        : undefined;
  return (
    <section className="status-panel" aria-labelledby="status-heading">
      <h2 id="status-heading">{t('status.heading')}</h2>
      <ul className="status-list">
        <li className={`status status--${state}`}>
          <span className="status__dot" aria-hidden="true" />
          <span className="status__label">{t('status.appApi')}</span>
          <span className="status__summary">{t(`status.states.${state}`)}</span>
          {detail === undefined ? null : <span className="status__detail">{detail}</span>}
        </li>
      </ul>
    </section>
  );
}
