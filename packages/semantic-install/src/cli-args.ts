// Command-line arguments of cli.ts, kept apart so that they can be tested.

import { DEFAULT_SEMANTIC_BASE_IRI, isSemanticBaseIri } from '@webarchi/core';
import {
  ClientCredential,
  credentialProblem,
  type ClientCertificateFiles,
} from '@webarchi/healthydata-client';

import { isInstallProfile, type InstallProfile } from './triples.ts';

export interface CliArguments {
  readonly command: 'install' | 'check';
  readonly profile: InstallProfile;
  readonly baseUrl: string;
  /**
   * The installer's client credential of HealthyData (`HEALTHYDATA_INSTALL_CLIENT_ID`,
   * `HEALTHYDATA_INSTALL_CLIENT_SECRET`; ADR-0015), with every scope, as it writes and deletes
   * shapes. HealthyData answers every call but `/health` without it with 401.
   */
  readonly credential: ClientCredential | undefined;
  /**
   * The installer's client certificate (`HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`,
   * `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE`; HealthyData's phase 1b.2, plan W5): the files of its
   * sidecar, whose CN is the installer's client ID, presented on every connection.
   */
  readonly clientCertificate: ClientCertificateFiles | undefined;
  /** The base of instance IRIs, under which the profile `demo` stores its demo model. */
  readonly semanticBaseIri: string;
}

export const USAGE =
  'Usage: node packages/semantic-install/src/cli.ts <install|check> [--profile empty|demo]\n' +
  'Environment: HEALTHYDATA_API_BASE_URL (required), HEALTHYDATA_INSTALL_CLIENT_ID and ' +
  'HEALTHYDATA_INSTALL_CLIENT_SECRET, HEALTHYDATA_INSTALL_CLIENT_CERT_FILE and ' +
  'HEALTHYDATA_INSTALL_CLIENT_KEY_FILE, WEBARCHI_INSTALL_PROFILE, ' +
  'WEBARCHI_SEMANTIC_BASE_IRI';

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
  const clientId = env.HEALTHYDATA_INSTALL_CLIENT_ID?.trim() ?? '';
  const secret = env.HEALTHYDATA_INSTALL_CLIENT_SECRET?.trim() ?? '';
  if ((clientId === '') !== (secret === '')) {
    return {
      error:
        'HEALTHYDATA_INSTALL_CLIENT_ID and HEALTHYDATA_INSTALL_CLIENT_SECRET must be set together, or neither',
    };
  }
  // The message names the client ID, never the secret.
  const problem = clientId === '' ? undefined : credentialProblem(clientId, secret);
  if (problem !== undefined) {
    return { error: `HEALTHYDATA_INSTALL_CLIENT_ID/HEALTHYDATA_INSTALL_CLIENT_SECRET: ${problem}` };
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
    credential: clientId === '' ? undefined : new ClientCredential(clientId, secret),
    clientCertificate: certFile === '' ? undefined : { certFile, keyFile },
    semanticBaseIri,
  };
}
