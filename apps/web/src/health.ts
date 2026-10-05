/**
 * Client side of the app-api health contract (`GET /api/health`).
 *
 * The response type mirrors the app-api OpenAPI schema by hand for now; it will be
 * generated from the published contract once more endpoints exist.
 */

export interface DependencyStatus {
  readonly status: 'up' | 'down';
  readonly durationMs: number;
  readonly detail?: string;
}

export interface HealthResponse {
  readonly status: 'ok' | 'degraded';
  readonly service: string;
  readonly revision: string;
  readonly dependencies: { readonly healthyData: DependencyStatus };
}

export type HealthResult =
  | { readonly kind: 'loading' }
  | { readonly kind: 'loaded'; readonly health: HealthResponse }
  | { readonly kind: 'error'; readonly message: string };

export type StatusState = 'pending' | 'ok' | 'warning' | 'error';

export interface StatusItem {
  readonly id: 'app-api' | 'healthydata';
  readonly label: string;
  readonly state: StatusState;
  readonly summary: string;
  readonly detail?: string;
}

export async function fetchHealth(
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<HealthResult> {
  try {
    const response = await fetchImpl('/api/health', {
      headers: { accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) {
      return { kind: 'error', message: `App API answered HTTP ${response.status}` };
    }
    const body: unknown = await response.json();
    return isHealthResponse(body)
      ? { kind: 'loaded', health: body }
      : { kind: 'error', message: 'App API returned an unexpected health response' };
  } catch (error: unknown) {
    return {
      kind: 'error',
      message: error instanceof Error ? error.message : 'App API is unreachable',
    };
  }
}

export function toStatusItems(result: HealthResult): StatusItem[] {
  switch (result.kind) {
    case 'loading':
      return [
        { id: 'app-api', label: 'App API', state: 'pending', summary: 'Checking…' },
        { id: 'healthydata', label: 'HealthyData', state: 'pending', summary: 'Checking…' },
      ];
    case 'error':
      return [
        {
          id: 'app-api',
          label: 'App API',
          state: 'error',
          summary: 'Unavailable',
          detail: result.message,
        },
        {
          id: 'healthydata',
          label: 'HealthyData',
          state: 'pending',
          summary: 'Unknown while the App API is unavailable',
        },
      ];
    case 'loaded': {
      const { health } = result;
      const healthyData = health.dependencies.healthyData;
      return [
        {
          id: 'app-api',
          label: 'App API',
          state: health.status === 'ok' ? 'ok' : 'warning',
          summary: health.status === 'ok' ? 'Running' : 'Running with degraded dependencies',
          detail: `Revision ${health.revision}`,
        },
        {
          id: 'healthydata',
          label: 'HealthyData',
          state: healthyData.status === 'up' ? 'ok' : 'error',
          summary:
            healthyData.status === 'up'
              ? `Reachable in ${healthyData.durationMs} ms`
              : 'Unreachable from the App API',
          ...(healthyData.detail ? { detail: healthyData.detail } : {}),
        },
      ];
    }
  }
}

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof HealthResponse, unknown>>;
  const dependencies = candidate.dependencies as
    { healthyData?: Partial<DependencyStatus> } | undefined;
  const healthyData = dependencies?.healthyData;
  return (
    (candidate.status === 'ok' || candidate.status === 'degraded') &&
    typeof candidate.revision === 'string' &&
    (healthyData?.status === 'up' || healthyData?.status === 'down') &&
    typeof healthyData.durationMs === 'number'
  );
}
