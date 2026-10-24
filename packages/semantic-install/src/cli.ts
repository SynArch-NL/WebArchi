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
//   HEALTHYDATA_INSTALL_CLIENT_CERT_FILE, HEALTHYDATA_INSTALL_CLIENT_KEY_FILE
//                                the installer's client certificate (HealthyData's phase 1b.2),
//                                whose CN is its client ID; both or neither. Presented on every
//                                connection, and read again when its sidecar renews it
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
const { command, profile, baseUrl, credential, clientCertificate, semanticBaseIri } = parsed;
const client = new HealthyDataClient(baseUrl, {
  ...(credential === undefined ? {} : { credential }),
  ...(clientCertificate === undefined ? {} : { clientCertificate }),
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
