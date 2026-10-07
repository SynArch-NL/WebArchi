import type { InstalledMetamodel } from './installed-metamodel.ts';

export type MetamodelState = 'idle' | 'loading' | 'loaded' | 'failed';

export interface MetamodelStatus {
  readonly status: MetamodelState;
  /** Duration of the last load, when it finished. */
  readonly durationMs?: number;
  /** Reason of the last failure. */
  readonly detail?: string;
}

/**
 * Loads the installed metamodel once and shares it. The semantic installation runs before the
 * app-api starts, so the metamodel does not change while the app-api runs. A failed load is not
 * cached: the next request tries again, and `start` keeps retrying in the background.
 */
export interface MetamodelService {
  get(): Promise<InstalledMetamodel>;
  status(): MetamodelStatus;
  /** Loads in the background now and retries failures until the metamodel is loaded. */
  start(): void;
  /** Stops background retries. */
  stop(): void;
}

export interface MetamodelServiceOptions {
  readonly retryDelayMs?: number;
  readonly now?: () => number;
  readonly onLoaded?: (installed: InstalledMetamodel, durationMs: number) => void;
  readonly onFailed?: (error: unknown) => void;
}

export function createMetamodelService(
  load: () => Promise<InstalledMetamodel>,
  options: MetamodelServiceOptions = {},
): MetamodelService {
  const now = options.now ?? (() => performance.now());
  const retryDelayMs = options.retryDelayMs ?? 5000;
  let pending: Promise<InstalledMetamodel> | undefined;
  let current: MetamodelStatus = { status: 'idle' };
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function get(): Promise<InstalledMetamodel> {
    if (pending === undefined) {
      const started = now();
      current = { status: 'loading' };
      pending = load().then(
        (installed) => {
          const durationMs = Math.round(now() - started);
          current = { status: 'loaded', durationMs };
          options.onLoaded?.(installed, durationMs);
          return installed;
        },
        (error: unknown) => {
          pending = undefined;
          current = {
            status: 'failed',
            durationMs: Math.round(now() - started),
            detail: error instanceof Error ? error.message : String(error),
          };
          options.onFailed?.(error);
          throw error;
        },
      );
    }
    return pending;
  }

  function attempt(): void {
    retry = undefined;
    if (stopped) {
      return;
    }
    get().catch(() => {
      if (!stopped) {
        retry = setTimeout(attempt, retryDelayMs);
      }
    });
  }

  return {
    get,
    status: () => current,
    start() {
      stopped = false;
      attempt();
    },
    stop() {
      stopped = true;
      if (retry !== undefined) {
        clearTimeout(retry);
        retry = undefined;
      }
    },
  };
}
