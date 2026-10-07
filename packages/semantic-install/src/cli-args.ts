// Command-line arguments of cli.ts, kept apart so that they can be tested.

import { isInstallProfile, type InstallProfile } from './triples.ts';

export interface CliArguments {
  readonly command: 'install' | 'check';
  readonly profile: InstallProfile;
  readonly baseUrl: string;
  readonly mutationToken: string | undefined;
}

export const USAGE =
  'Usage: node packages/semantic-install/src/cli.ts <install|check> [--profile empty|demo]\n' +
  'Environment: HEALTHYDATA_API_BASE_URL (required), HEALTHYDATA_MUTATION_TOKEN, WEBARCHI_INSTALL_PROFILE';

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
  const token = env.HEALTHYDATA_MUTATION_TOKEN?.trim();
  return { command, profile, baseUrl, mutationToken: token === '' ? undefined : token };
}
