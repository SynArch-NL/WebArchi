import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { FRESH_FOR_MS } from './api/queries.ts';
import { createQueryClient } from './api/queryClient.ts';
import { App } from './App.tsx';
import { leaveKeysToInputMethod } from './compositionKeys.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { startI18n } from './i18n/index.ts';
import { keepClicksToTheirPress } from './pressedClicks.ts';
import { SessionGate } from './session/SessionGate.tsx';
import './styles.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Missing #root element in index.html');
}

startI18n();
leaveKeysToInputMethod();
keepClicksToTheirPress();
// Read models change only by an import or an edit, so they stay fresh for a while.
const queryClient = createQueryClient({ staleTime: FRESH_FOR_MS, retry: 1 });

createRoot(container).render(
  <StrictMode>
    {/* Around the whole page, for the gate and the login; the screens of a session have their
        own, within the gate (ErrorBoundary.tsx). */}
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SessionGate>
          <App />
        </SessionGate>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
