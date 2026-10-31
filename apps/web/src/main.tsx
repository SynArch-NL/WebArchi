import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { FRESH_FOR_MS } from './api/queries.ts';
import { App } from './App.tsx';
import { startI18n } from './i18n/index.ts';
import { SessionGate } from './session/SessionGate.tsx';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Missing #root element in index.html');
}

startI18n();
// Read models change only by an import or an edit, so they stay fresh for a while.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: FRESH_FOR_MS, retry: 1 } },
});

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionGate>
        <App />
      </SessionGate>
    </QueryClientProvider>
  </StrictMode>,
);
