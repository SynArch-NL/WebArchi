// The open model of either shell (ADR-0020): its details with the user's access, read again
// whenever the window regains focus, and its editing, whose command stack and event stream stay
// while the user switches between the shells. Losing the access while the model is open
// (ADR-0016) sends the user back to the library, whichever shell shows it: a 403 or 404 on the
// model's own read does so at once, with a message, and drops the model's queries; a 403 on one of
// the model's other reads reads the model again first, so that the editing and the way out follow
// a demotion or a taken grant.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';

import { READ_AGAIN_MS, readFailedAgain, useAnsweredAgain } from '../api/answeredAgain.ts';
import { modelQuery, queryKeys } from '../api/queries.ts';
import { EditingFor } from '../editing/EditingContext.tsx';
import { ToldByShell } from '../KeptContent.tsx';
import { navigate } from '../routing.ts';
import { canEditWith } from './access.ts';
import { markLostAccess } from './lostAccess.ts';

/** The model that the nearest open model is about. */
const OpenModelContext = createContext<string | undefined>(undefined);

/**
 * The open model around a shell: once per model, so that a shell rendered inside the open model
 * of the app adds nothing, and a shell rendered alone, as in a test, gets one of its own.
 */
export function OpenModel({ modelId, children }: { modelId: string; children: ReactNode }) {
  const outer = useContext(OpenModelContext);
  return outer === modelId ? (
    children
  ) : (
    <OpenModelProvider key={modelId} modelId={modelId}>
      {children}
    </OpenModelProvider>
  );
}

function OpenModelProvider({ modelId, children }: { modelId: string; children: ReactNode }) {
  const client = useQueryClient();
  // The model with the user's `access`, read again whenever the window regains focus (ADR-0016),
  // and by itself while a later read of it fails: its answer tells that the app-api is back, also
  // when the session was not read meanwhile, and has what else failed read again (#580).
  const model = useQuery({
    ...modelQuery(modelId),
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }) =>
      state.status === 'error' && state.data !== undefined ? READ_AGAIN_MS : false,
  });
  useAnsweredAgain(model.isRefetchError, () => {
    readFailedAgain(client);
  });
  const lostName = model.data?.name ?? modelId;
  // Once: the queries dropped here are read again by whoever still shows them, which fails again,
  // without the model's name, while the route leaves the model.
  const lost = useRef(false);
  useEffect(() => {
    if (model.isError && lostAccess(model.error, true) && !lost.current) {
      lost.current = true;
      markLostAccess(lostName, modelId);
      client.removeQueries({ queryKey: queryKeys.model(modelId) });
      navigate({ screen: 'library' }, true);
    }
  }, [model.isError, model.error, lostName, client, modelId]);
  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        const key = event.query.queryKey as readonly unknown[];
        if (
          event.type === 'updated' &&
          event.action.type === 'error' &&
          key[0] === 'models' &&
          key[1] === modelId &&
          key.length > 2 &&
          lostAccess(event.action.error, false)
        ) {
          void client.refetchQueries({ queryKey: queryKeys.model(modelId), exact: true });
        }
      }),
    [client, modelId],
  );
  const canEdit = canEditWith(model.data?.access);
  return (
    <OpenModelContext.Provider value={modelId}>
      <EditingFor modelId={modelId} canEdit={canEdit}>
        {/* Each shell says above its screens that the model could not be read again. */}
        <ToldByShell error={model.isRefetchError ? model.error : undefined}>{children}</ToldByShell>
      </EditingFor>
    </OpenModelContext.Provider>
  );
}

/** Whether a failed read says the user may not reach the model (403), or that it is gone (404). */
function lostAccess(error: unknown, gone: boolean): boolean {
  return error instanceof AppApiError && (error.status === 403 || (gone && error.status === 404));
}
