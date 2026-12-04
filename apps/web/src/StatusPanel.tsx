// The system status of the installation, below the model library of both shells: whether the
// app-api answers, whether it says that all is well, and which revision runs; and whether
// HealthyData behind it answers, and in how long.

import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { messageOf } from './api/queries.ts';
import { healthQuery, rowsOf, type StatusRow } from './health.ts';

export function StatusPanel() {
  const { t } = useTranslation();
  const health = useQuery(healthQuery());
  // A later read that fails keeps the answer before it beside the error: the error counts.
  const read = health.isError ? undefined : health.data;
  const rows = rowsOf(read, health.isError);
  const detail = health.isError
    ? messageOf(health.error)
    : read === 'unexpected'
      ? t('status.unexpected')
      : read === undefined
        ? undefined
        : t('status.revision', { service: read.service, revision: read.revision });
  const row = (label: string, shown: StatusRow, more?: string) => (
    <li className={`status status--${shown.state}`}>
      <span className="status__dot" aria-hidden="true" />
      <span className="status__label">{label}</span>
      <span className="status__summary">
        {shown.summary === 'reachable'
          ? t('status.states.reachable', { durationMs: shown.durationMs })
          : t(`status.states.${shown.summary}`)}
      </span>
      {more === undefined ? null : <span className="status__detail">{more}</span>}
    </li>
  );
  return (
    <section className="status-panel" aria-labelledby="status-heading">
      <h2 id="status-heading">{t('status.heading')}</h2>
      <ul className="status-list">
        {row(t('status.appApi'), rows.appApi, detail)}
        {row(t('status.healthyData'), rows.healthyData)}
      </ul>
    </section>
  );
}
