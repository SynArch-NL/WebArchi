// Installs or checks the semantic assets in HealthyData.
//
//   node packages/semantic-install/src/cli.ts install [--profile empty|demo]
//   node packages/semantic-install/src/cli.ts check [--profile empty|demo]
//
// Environment:
//   HEALTHYDATA_API_BASE_URL     HealthyData API, for example http://healthydata-api:3000 (required)
//   HEALTHYDATA_MUTATION_TOKEN   needed only to replace stale triples of older assets
//   WEBARCHI_INSTALL_PROFILE     default profile when --profile is not given (default: empty)

import { HealthyDataClient } from './healthydata.ts';
import { checkCapabilities, installProfile, isCurrent, readInstallationState } from './install.ts';
import { isInstallProfile } from './triples.ts';

const [command, ...args] = process.argv.slice(2);
const profileIndex = args.indexOf('--profile');
const profile =
  (profileIndex >= 0 ? args[profileIndex + 1] : undefined) ??
  process.env.WEBARCHI_INSTALL_PROFILE ??
  'empty';
const baseUrl = process.env.HEALTHYDATA_API_BASE_URL;

if ((command !== 'install' && command !== 'check') || !isInstallProfile(profile) || !baseUrl) {
  console.error(
    'Usage: node packages/semantic-install/src/cli.ts <install|check> [--profile empty|demo]',
  );
  console.error('HEALTHYDATA_API_BASE_URL must be set.');
  process.exit(2);
}

const client = new HealthyDataClient(baseUrl, {
  mutationToken: process.env.HEALTHYDATA_MUTATION_TOKEN,
});

try {
  if (command === 'install') {
    const result = await installProfile(client, profile, (message) => {
      console.log(message);
    });
    console.log(
      `Semantic assets ${result.outcome}: profile ${result.profile}, ${result.triples} triples ` +
        `(${result.inserted} inserted, ${result.deleted} deleted).`,
    );
  } else {
    const state = await readInstallationState(client, profile);
    checkCapabilities(await client.capabilities(), state.expected);
    console.log(
      `Profile ${profile}: ${state.expected} triples expected, ${state.installed} installed, ` +
        `${state.missing.length} missing, ${state.stale.length} stale.`,
    );
    process.exitCode = isCurrent(state) ? 0 : 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
