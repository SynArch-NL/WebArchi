import { useEffect, useState } from 'react';

import { fetchHealth, toStatusItems, type HealthResult } from './health.ts';

export function App() {
  const [result, setResult] = useState<HealthResult>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((next) => {
      if (!controller.signal.aborted) {
        setResult(next);
      }
    });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <div className="shell">
      <header className="shell__header">
        <div className="layer-strip" aria-hidden="true">
          <span className="layer-strip__business" />
          <span className="layer-strip__application" />
          <span className="layer-strip__technology" />
        </div>
        <h1>WebArchi</h1>
        <p className="shell__tagline">ArchiMate modelling in the browser</p>
      </header>

      <main className="shell__main">
        <section className="panel" aria-labelledby="status-heading">
          <h2 id="status-heading">System status</h2>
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
        <p className="shell__note">
          Iteration 0 provides the technical foundation. The model tree, properties and diagram
          editor follow in later iterations.
        </p>
      </main>
    </div>
  );
}
