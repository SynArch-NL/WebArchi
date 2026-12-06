// The client certificate a caller presents to HealthyData (ADR-0015; HealthyData's phase 1b.2): the
// certificate of the caller's own sidecar, whose CN is its client ID. The sidecar replaces the
// files at every issue and renewal (a certificate lives 24 hours), so the files are checked before
// a call, at most once a second, and new connections present the renewed certificate.
//
// Node's `fetch` takes the certificate through an undici `Agent` as its `dispatcher`. The Agent
// comes from the undici package of the same major version as the undici inside Node 24
// (`process.versions.undici`), as Node's documentation asks; a test calls a TLS server through
// Node's `fetch` with it, so a mismatch after an upgrade of Node fails there first.

import { X509Certificate } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createSecureContext } from 'node:tls';

import { Agent } from 'undici';

/** Where a caller's client certificate is. */
export interface ClientCertificateFiles {
  /** The certificate in PEM form: the leaf, followed by the intermediate as the sidecar writes it. */
  readonly certFile: string;
  /** Its private key in PEM form. */
  readonly keyFile: string;
  /**
   * The root that HealthyData's certificate must chain to, in PEM form. Without it, the process's
   * trust decides, which `NODE_EXTRA_CA_CERTS` extends in the stacks.
   */
  readonly caFile?: string;
}

/**
 * The dispatcher of Node's `fetch`, as `@types/node` types it (undici-types). An undici Agent of
 * the same major version implements it; their type declarations differ in minor versions.
 */
export type FetchDispatcher = NonNullable<RequestInit['dispatcher']>;

/** How a {@link ClientCertificate} checks its files. */
export interface ClientCertificateOptions {
  /**
   * The least time between two checks of the files, in milliseconds (default 1000): a renewal
   * comes every 16 hours, and a check is two or three synchronous `stat` calls on the path of a
   * call. 0 checks before every call.
   */
  readonly checkIntervalMs?: number;
  /**
   * Called once per kind of failure when changed files cannot be loaded while an earlier
   * certificate is kept, so that a reload that keeps failing reaches the caller's log before the
   * kept certificate expires. A key and certificate that match again a moment later (the sidecar
   * moves the key first) may report once.
   */
  readonly onReloadFailure?: (error: Error) => void;
  /** The clock, for tests. */
  readonly now?: () => number;
}

/** A certificate and key as loaded, and the Agent that presents them. */
interface Loaded {
  readonly signature: string;
  readonly agent: Agent;
  readonly dispatcher: FetchDispatcher;
  readonly subject: string;
  readonly validTo: string;
}

/** What identifies a version of a file: its inode, size, and modification time. */
function fileSignature(path: string): string {
  const stat = statSync(path);
  return `${String(stat.ino)}:${String(stat.size)}:${String(stat.mtimeMs)}`;
}

/** The value of the CN of a subject as Node shows it (`CN=webarchi-app-api`), or the subject. */
function commonName(subject: string): string {
  const match = /(?:^|\n)CN=([^\n]*)/.exec(subject);
  return match?.[1] ?? subject;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A caller's client certificate for HealthyData, read from its files. {@link dispatcher} answers
 * the Agent for the next call: the same one while the files stay as they are, a new one once a
 * file has changed, so that the next connection presents the renewed certificate. The previous
 * Agent ends once its running calls are done.
 */
export class ClientCertificate {
  readonly files: ClientCertificateFiles;
  readonly #checkIntervalMs: number;
  readonly #onReloadFailure: ((error: Error) => void) | undefined;
  readonly #now: () => number;
  #loaded: Loaded | undefined;
  #checkedAt = Number.NEGATIVE_INFINITY;
  #reportedFailure: string | undefined;

  constructor(files: ClientCertificateFiles, options: ClientCertificateOptions = {}) {
    this.files = files;
    this.#checkIntervalMs = options.checkIntervalMs ?? 1000;
    this.#onReloadFailure = options.onReloadFailure;
    this.#now = options.now ?? Date.now;
  }

  /** The CN of the certificate presented now (the client ID), once it has been loaded. */
  get subject(): string | undefined {
    return this.#loaded?.subject;
  }

  /** The end of the validity of the certificate presented now, once it has been loaded. */
  get validTo(): string | undefined {
    return this.#loaded?.validTo;
  }

  /**
   * The Agent that presents the current certificate, for `fetch(…, { dispatcher })`.
   * @throws Error naming the files when the certificate cannot be loaded and none was loaded
   *   before. When one was, a failure keeps it: the sidecar moves the new key into place before
   *   the new certificate, and the two match again a moment later.
   */
  dispatcher(): FetchDispatcher {
    const now = this.#now();
    if (this.#loaded !== undefined && now - this.#checkedAt < this.#checkIntervalMs) {
      return this.#loaded.dispatcher;
    }
    this.#checkedAt = now;
    let signature: string;
    try {
      signature = this.#signature();
    } catch (error: unknown) {
      return this.#keepOrThrow(error);
    }
    if (this.#loaded?.signature === signature) {
      return this.#loaded.dispatcher;
    }
    let next: Loaded;
    try {
      next = this.#load(signature);
    } catch (error: unknown) {
      return this.#keepOrThrow(error);
    }
    const previous = this.#loaded;
    this.#loaded = next;
    this.#reportedFailure = undefined;
    // Calls running on the previous Agent finish; its idle connections close.
    previous?.agent.close().catch(() => undefined);
    return next.dispatcher;
  }

  /** Ends the current Agent once its running calls are done. */
  async close(): Promise<void> {
    const loaded = this.#loaded;
    this.#loaded = undefined;
    await loaded?.agent.close();
  }

  toString(): string {
    return `ClientCertificate(${this.files.certFile})`;
  }

  #signature(): string {
    const { certFile, keyFile, caFile } = this.files;
    return [certFile, keyFile, ...(caFile === undefined ? [] : [caFile])]
      .map(fileSignature)
      .join('|');
  }

  #load(signature: string): Loaded {
    const { certFile, keyFile, caFile } = this.files;
    const cert = readFileSync(certFile);
    const key = readFileSync(keyFile);
    const ca = caFile === undefined ? undefined : readFileSync(caFile);
    // Refuses a key that does not belong to the certificate, and files that are no PEM.
    createSecureContext({ cert, key, ...(ca === undefined ? {} : { ca }) });
    const leaf = new X509Certificate(cert);
    const agent = new Agent({ connect: { cert, key, ...(ca === undefined ? {} : { ca }) } });
    return {
      signature,
      subject: commonName(leaf.subject),
      validTo: new Date(leaf.validTo).toISOString(),
      agent,
      dispatcher: agent as unknown as FetchDispatcher,
    };
  }

  #keepOrThrow(error: unknown): FetchDispatcher {
    const failure = new Error(
      `The client certificate ${this.files.certFile} with key ${this.files.keyFile} cannot be ` +
        `used: ${describe(error)}`,
    );
    if (this.#loaded === undefined) {
      throw failure;
    }
    if (this.#reportedFailure !== failure.message) {
      this.#reportedFailure = failure.message;
      this.#onReloadFailure?.(
        new Error(
          `${failure.message}; the certificate loaded before (valid until ${this.#loaded.validTo}) is kept`,
        ),
      );
    }
    return this.#loaded.dispatcher;
  }
}
