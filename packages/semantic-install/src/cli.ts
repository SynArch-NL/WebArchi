// Installs or checks the semantic assets in HealthyData.
//
//   node packages/semantic-install/src/cli.ts install [--profile empty|demo]
//   node packages/semantic-install/src/cli.ts check [--profile empty|demo]
//
// Environment:
//   HEALTHYDATA_API_BASE_URL     HealthyData API, for example
//                                https://healthydata.webarchi-smoke.test:3000 (required); trust the
//                                stack's root with NODE_EXTRA_CA_CERTS
//   HEALTHYDATA_INSTALL_CLIENT_ID, HEALTHYDATA_INSTALL_CLIENT_SECRET
//                                the installer's client credential (ADR-0015), sent as
//                                `Authorization: Bearer <id>.<secret>`; both or neither. HealthyData
//                                answers 401 without it; replacing or removing stale triples (of
//                                older assets, of an older demo model, or of a demo model that the
//                                profile does not have) needs its triples:transaction and
//                                shapes:write
//   HEALTHYDATA_MUTATION_TOKEN   deprecated, unused by the stacks: HealthyData's mutation token,
//                                sent with a replacement while it is configured
//   WEBARCHI_INSTALL_PROFILE     default profile when --profile is not given (default: empty)
//   WEBARCHI_SEMANTIC_BASE_IRI   base of instance IRIs, as for the app-api (default: https://synarch.nl/id/)

import { USAGE, parseCliArguments } from './cli-args.ts';
import { HealthyDataClient } from './healthydata.ts';
import {
  checkCapabilities,
  describeState,
  expectedTriples,
  installProfile,
  isCurrent,
  readInstallationState,
} from './install.ts';

const parsed = parseCliArguments(process.argv.slice(2), process.env);
if ('error' in parsed) {
  console.error(parsed.error);
  console.error(USAGE);
  process.exit(2);
}
const { command, profile, baseUrl, mutationToken, credential, semanticBaseIri } = parsed;
const client = new HealthyDataClient(baseUrl, {
  mutationToken,
  ...(credential === undefined ? {} : { credential }),
});

try {
  if (command === 'install') {
    const result = await installProfile(client, profile, {
      semanticBaseIri,
      log: (message) => {
        console.log(message);
      },
    });
    console.log(
      `Semantic assets ${result.outcome}: profile ${result.profile}, ${result.triples} triples ` +
        `(${result.inserted} inserted, ${result.deleted} deleted).`,
    );
  } else {
    const state = await readInstallationState(client, profile, { semanticBaseIri });
    checkCapabilities(await client.capabilities(), expectedTriples(state));
    for (const line of describeState(state)) {
      console.log(line);
    }
    process.exitCode = isCurrent(state) ? 0 : 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
