// Before the GUI tests: the web of the smoke stack answers, and the demo model is stored.

import { existsSync, readFileSync } from 'node:fs';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

/**
 * Trusts the stack's root for this process's fetches, as the smoke suite does (ADR-0016): the web
 * serves TLS from the stack's own CA, whose root `pnpm stack:test:up` exports to
 * .cache/pki/smoke/root_ca.crt (or WEBARCHI_SMOKE_CA_FILE).
 */
function trustStackRoot(web: string): void {
  if (new URL(web).protocol !== 'https:') {
    return;
  }
  const caFile =
    process.env.WEBARCHI_SMOKE_CA_FILE ??
    fileURLToPath(new URL('../../.cache/pki/smoke/root_ca.crt', import.meta.url));
  if (!existsSync(caFile)) {
    throw new Error(
      `${caFile} does not exist; it is the root that ${web} is verified against. Start the smoke stack with "pnpm stack:test:up", which exports it.`,
    );
  }
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), readFileSync(caFile, 'utf8')]);
}

export default async function globalSetup(): Promise<void> {
  const web = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274';
  trustStackRoot(web);
  const response = await fetch(`${web}/api/models/demo-archisurance`, {
    signal: AbortSignal.timeout(10_000),
  }).catch((error: unknown) => {
    throw new Error(
      `The web of the smoke stack does not answer at ${web} (${String(error)}). Start it with "pnpm stack:test:up".`,
    );
  });
  if (!response.ok) {
    throw new Error(
      `The smoke stack has no demo model (${String(response.status)}). Its installation profile must be demo.`,
    );
  }
}
