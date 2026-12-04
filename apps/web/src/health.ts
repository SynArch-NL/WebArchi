// The system status as the web reads it: `GET /api/health` through the generated client, as every
// other read (api/queries.ts). The web reads the three fields that say what answers and how it
// is: the status, the service, and the revision. What the answer says of the app-api's
// dependencies is the operator's, and the web shows none of it (#328).

import { queryOptions } from '@tanstack/react-query';
import { expectData, getApiHealth, type HealthResponse } from '@webarchi/app-api-client';

import { api } from './api/queries.ts';

/** What the web reads of the health answer. */
export type ServiceHealth = Pick<HealthResponse, 'status' | 'service' | 'revision'>;

export const healthQuery = () =>
  queryOptions({
    queryKey: ['health'],
    queryFn: async ({ signal }): Promise<ServiceHealth> => {
      const { status, service, revision } = await expectData(getApiHealth({ client: api, signal }));
      return { status, service, revision };
    },
  });

/** How the status panel marks the service: not read yet, as it should be, degraded, or no answer. */
export type StatusState = 'pending' | 'ok' | 'warning' | 'error';

export function stateOf(health: ServiceHealth | undefined, failed: boolean): StatusState {
  if (health === undefined) {
    return failed ? 'error' : 'pending';
  }
  return health.status === 'ok' ? 'ok' : 'warning';
}
