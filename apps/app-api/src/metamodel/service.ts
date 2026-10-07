import { MetamodelError, type InstalledMetamodel } from './installed-metamodel.ts';

export type MetamodelState = 'idle' | 'loading' | 'loaded' | 'failed';

export interface MetamodelStatus {
  readonly status: MetamodelState;
  /** Duration of the last load, when it finished. */
  readonly durationMs?: number;
  /** Reason code of the last failure, for example `MetamodelMismatch`. */
  readonly code?: string;
  /** Reason of the last failure. */
  readonly detail?: string;
}

/**
 * Loads the installed metamodel once and shares it. The semantic installation runs before the
 * app-api starts, so the metamodel does not change while the app-api runs. A failed load is not
 * cached: the next `get` tries again, and `start` keeps retrying in the background.
 */
export interface MetamodelService {
  get(): Promise<InstalledMetamodel>;
  /** The loaded metamodel, or `undefined` while it is not loaded. Never starts a load. */
  current(): InstalledMetamodel | undefined;
  status(): MetamodelStatus;
  /** Loads in the background now and retries failures until the metamodel is loaded. */
  start(): void;
  /** Stops background retries. */
  stop(): void;
}

export interface MetamodelServiceOptions {
  readonly retryDelayMs?: number;
  readonly now?: () => number;
  /** Called after a load; an error in it does not affect the loaded metamodel. */
  readonly onLoaded?: (installed: InstalledMetamodel, durationMs: number) => void;
  /** Called after a failed load; an error in it does not affect the retries. */
  readonly onFailed?: (error: unknown) => void;
}

function notify(callback: () => void): void {
  try {
    callback();
  } catch {
    // Callbacks only log; they must never break loading or the cache.
  }
}

export function createMetamodelService(
  load: () => Promise<InstalledMetamodel>,
  options: MetamodelServiceOptions = {},
): MetamodelService {
  const now = options.now ?? (() => performance.now());
  const retryDelayMs = options.retryDelayMs ?? 5000;
  let pending: Promise<InstalledMetamodel> | undefined;
  let loaded: InstalledMetamodel | undefined;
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
          loaded = installed;
          current = { status: 'loaded', durationMs };
          notify(() => options.onLoaded?.(installed, durationMs));
          return installed;
        },
        (error: unknown) => {
          pending = undefined;
          current = {
            status: 'failed',
            durationMs: Math.round(now() - started),
            code: error instanceof MetamodelError ? error.code : 'MetamodelUnavailable',
            detail: error instanceof Error ? error.message : String(error),
          };
          notify(() => options.onFailed?.(error));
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
    current: () => loaded,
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
