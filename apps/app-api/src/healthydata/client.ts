/**
 * Internal HTTP client for the HealthyData OneDB Core API.
 *
 * The app-api reaches storage exclusively through this client. Iteration 0 only probes
 * availability; typed triple and validation calls follow once the client is generated
 * from the HealthyData OpenAPI contract.
 */

export interface HealthyDataProbe {
  readonly status: 'up' | 'down';
  readonly durationMs: number;
  readonly detail?: string;
}

export interface HealthyDataClient {
  probeHealth(): Promise<HealthyDataProbe>;
}

export interface HealthyDataClientOptions {
  readonly baseUrl: URL;
  readonly timeoutMs: number;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
}

export function createHealthyDataClient(options: HealthyDataClientOptions): HealthyDataClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());
  const baseUrl = withTrailingSlash(options.baseUrl);

  return {
    async probeHealth() {
      const started = now();
      const elapsed = () => roundMs(now() - started);
      try {
        const response = await doFetch(new URL('health', baseUrl), {
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        await response.body?.cancel();
        return response.ok
          ? { status: 'up', durationMs: elapsed() }
          : { status: 'down', durationMs: elapsed(), detail: `HTTP ${response.status}` };
      } catch (error: unknown) {
        return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
      }
    },
  };
}

function withTrailingSlash(url: URL): URL {
  const copy = new URL(url);
  if (!copy.pathname.endsWith('/')) {
    copy.pathname = `${copy.pathname}/`;
  }
  return copy;
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

function describeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'timeout';
  }
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
    return `${error.message}${cause}`;
  }
  return 'unknown error';
}
