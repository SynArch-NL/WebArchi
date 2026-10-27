// Command-line arguments of cli.ts, kept apart so that they can be tested.

import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri } from '@webarchi/core';
import type { ClientCertificateFiles } from '@webarchi/healthydata-client';

import { isInstallProfile, type InstallProfile } from './triples.ts';

export interface CliArguments {
  readonly command: 'install' | 'check';
  readonly profile: InstallProfile;
  readonly baseUrl: string;
  /**
   * The installer's client certificate (`HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`,
   * `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE`; HealthyData's phase 1b.2, plan W5): the files of its
   * sidecar, whose CN is the installer's client ID, presented on every connection. Its only
   * credential since W5d (HealthyData's `TLS_CLIENT_CERT=required`; ADR-0015), with every scope,
   * as it writes and deletes shapes. HealthyData answers every call but `/health` without it
   * with 401.
   */
  readonly clientCertificate: ClientCertificateFiles | undefined;
  /** The base of instance IRIs, under which the profile `demo` stores its demo model. */
  readonly semanticBaseIri: string;
}

export const USAGE =
  'Usage: node packages/semantic-install/src/cli.ts <install|check> [--profile empty|demo]\n' +
  'Environment: HEALTHYDATA_API_BASE_URL (required), HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and ' +
  'HEALTHYDATA_INSTALL_CLIENT_KEY_FILE, WEBARCHI_INSTALL_PROFILE, ' +
  'WEBARCHI_SEMANTIC_BASE_IRI';

/**
 * Variables that the installer no longer reads, with the reason. A value left set would otherwise
 * be ignored silently; its value is never shown.
 */
const REMOVED_VARIABLES: Readonly<Record<string, string>> = {
  HEALTHYDATA_INSTALL_CLIENT_ID:
    'removed in W5d: HealthyData authenticates the installer by its client certificate only ' +
    '(TLS_CLIENT_CERT=required); unset it and set HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and ' +
    'HEALTHYDATA_INSTALL_CLIENT_KEY_FILE',
  HEALTHYDATA_INSTALL_CLIENT_SECRET:
    'removed in W5d: HealthyData authenticates the installer by its client certificate only ' +
    '(TLS_CLIENT_CERT=required) and takes no secret; unset it and set ' +
    'HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and HEALTHYDATA_INSTALL_CLIENT_KEY_FILE',
};

/** The arguments, or the reason they are not usable. */
export function parseCliArguments(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): CliArguments | { readonly error: string } {
  const [command, ...rest] = argv;
  if (command !== 'install' && command !== 'check') {
    return { error: `Unknown command "${command ?? ''}"` };
  }
  let profile = env.WEBARCHI_INSTALL_PROFILE ?? 'empty';
  for (let index = 0; index < rest.length; index++) {
    const argument = rest[index];
    if (argument !== '--profile') {
      return { error: `Unknown argument "${argument ?? ''}"` };
    }
    const value = rest[index + 1];
    if (value === undefined || value.startsWith('--')) {
      return { error: '--profile needs a value' };
    }
    profile = value;
    index++;
  }
  if (!isInstallProfile(profile)) {
    return { error: `Unknown profile "${profile}"` };
  }
  const baseUrl = env.HEALTHYDATA_API_BASE_URL?.trim();
  if (!baseUrl) {
    return { error: 'HEALTHYDATA_API_BASE_URL must be set' };
  }
  // The rule of the app-api's configuration: both must find the demo model at the same IRI.
  const configuredBaseIri = env.WEBARCHI_SEMANTIC_BASE_IRI?.trim() ?? '';
  const semanticBaseIri = configuredBaseIri === '' ? DEFAULT_SEMANTIC_BASE_IRI : configuredBaseIri;
  if (!isSemanticBaseIri(semanticBaseIri)) {
    return {
      error: `WEBARCHI_SEMANTIC_BASE_IRI must be an absolute IRI that ends with a slash, got "${semanticBaseIri}"`,
    };
  }
  for (const [name, reason] of Object.entries(REMOVED_VARIABLES)) {
    if ((env[name]?.trim() ?? '') !== '') {
      return { error: `${name} is set, but was ${reason}` };
    }
  }
  const certFile = env.HEALTHYDATA_INSTALL_CLIENT_CERT_FILE?.trim() ?? '';
  const keyFile = env.HEALTHYDATA_INSTALL_CLIENT_KEY_FILE?.trim() ?? '';
  if ((certFile === '') !== (keyFile === '')) {
    return {
      error:
        'HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and HEALTHYDATA_INSTALL_CLIENT_KEY_FILE must be set together, or neither',
    };
  }
  return {
    command,
    profile,
    baseUrl,
    clientCertificate: certFile === '' ? undefined : { certFile, keyFile },
    semanticBaseIri,
  };
}
