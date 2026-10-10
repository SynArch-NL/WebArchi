// The system status of the installation: the app-api and HealthyData behind it.

import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { fetchHealth, toStatusItems, type HealthResult } from './health.ts';

export function StatusPanel() {
  const { t } = useTranslation();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
  });
  const result: HealthResult = health.data ?? { kind: 'loading' };
  return (
    <section className="status-panel" aria-labelledby="status-heading">
      <h2 id="status-heading">{t('status.heading')}</h2>
      <ul className="status-list">
        {toStatusItems(result).map((item) => (
          <li key={item.id} className={`status status--${item.state}`}>
            <span className="status__dot" aria-hidden="true" />
            <span className="status__label">{item.label}</span>
            <span className="status__summary">{item.summary}</span>
            {item.detail ? <span className="status__detail">{item.detail}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
