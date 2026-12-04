// The system status as the web reads it: `GET /api/health` through the generated client, as every
// other read (api/queries.ts). The web reads what says who answers and how it is: the status, the
// service, the revision, and of HealthyData behind the app-api its state and how long its answer
// took. It reads no `detail` of a dependency: why one fails is the operator's (#328).
//
// The generated client checks no answer, and this read is the one that says whether the app-api
// is what answers at all. So the answer is read field by field here: one that is no health answer
// (another service on the same path) is told apart from one that is, and an answer without the
// dependency leaves HealthyData's state unknown.

import { queryOptions } from '@tanstack/react-query';
import { expectData, getApiHealth, type HealthResponse } from '@webarchi/app-api-client';

import { api } from './api/queries.ts';

type HealthyDataStatus = HealthResponse['dependencies']['healthyData'];

/** What the web reads of the health answer. */
export interface ServiceHealth {
  readonly status: HealthResponse['status'];
  readonly service: string;
  readonly revision: string;
  /** HealthyData as the app-api saw it; absent when the answer does not say. */
  readonly healthyData?: {
    readonly status: HealthyDataStatus['status'];
    readonly durationMs: number;
  };
}

/** The health in an answer, or `undefined` for an answer that is no health answer. */
export function healthOf(answer: unknown): ServiceHealth | undefined {
  if (typeof answer !== 'object' || answer === null) {
    return undefined;
  }
  const { status, service, revision, dependencies } = answer as {
    readonly [Key in keyof HealthResponse]?: unknown;
  };
  if (
    (status !== 'ok' && status !== 'degraded') ||
    typeof service !== 'string' ||
    typeof revision !== 'string'
  ) {
    return undefined;
  }
  const healthyData =
    typeof dependencies === 'object' && dependencies !== null
      ? (dependencies as { readonly healthyData?: unknown }).healthyData
      : undefined;
  const dependency =
    typeof healthyData === 'object' && healthyData !== null
      ? (healthyData as { readonly [Key in keyof HealthyDataStatus]?: unknown })
      : {};
  return {
    status,
    service,
    revision,
    ...((dependency.status === 'up' || dependency.status === 'down') &&
    typeof dependency.durationMs === 'number'
      ? { healthyData: { status: dependency.status, durationMs: dependency.durationMs } }
      : {}),
  };
}

/** What a read of the health gave: the health, or the mark of an answer that is none. */
export type HealthRead = ServiceHealth | 'unexpected';

export const healthQuery = () =>
  queryOptions({
    queryKey: ['health'],
    queryFn: async ({ signal }): Promise<HealthRead> =>
      healthOf(await expectData(getApiHealth({ client: api, signal }))) ?? 'unexpected',
    // A read that fails is the answer here: the panel says so at once.
    retry: false,
  });

/** How the status panel marks a row: not known (yet), as it should be, degraded, or failing. */
export type StatusState = 'pending' | 'ok' | 'warning' | 'error';

/** What a row of the panel says: its mark, and which text of the catalogue with which values. */
export type StatusRow =
  | {
      readonly state: StatusState;
      readonly summary:
        | 'checking'
        | 'running'
        | 'degraded'
        | 'unavailable'
        | 'unreachable'
        | 'unknown'
        | 'unknownWithoutAppApi';
    }
  | { readonly state: StatusState; readonly summary: 'reachable'; readonly durationMs: number };

/**
 * The two rows from the last read. A read that failed says "unavailable", whatever an earlier
 * read answered: the answer that is kept beside the error describes a service that no longer
 * answers, and the panel shows nothing of it.
 */
export function rowsOf(
  read: HealthRead | undefined,
  failed: boolean,
): { readonly appApi: StatusRow; readonly healthyData: StatusRow } {
  if (failed || read === 'unexpected') {
    return {
      appApi: { state: 'error', summary: 'unavailable' },
      healthyData: { state: 'pending', summary: 'unknownWithoutAppApi' },
    };
  }
  if (read === undefined) {
    return {
      appApi: { state: 'pending', summary: 'checking' },
      healthyData: { state: 'pending', summary: 'checking' },
    };
  }
  const { healthyData } = read;
  return {
    appApi:
      read.status === 'ok'
        ? { state: 'ok', summary: 'running' }
        : { state: 'warning', summary: 'degraded' },
    healthyData:
      healthyData === undefined
        ? { state: 'pending', summary: 'unknown' }
        : healthyData.status === 'up'
          ? { state: 'ok', summary: 'reachable', durationMs: healthyData.durationMs }
          : { state: 'error', summary: 'unreachable' },
  };
}
