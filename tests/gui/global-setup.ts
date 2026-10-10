// Before the GUI tests: the web of the smoke stack answers, and the demo model is stored.

export default async function globalSetup(): Promise<void> {
  const web = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'http://localhost:5274';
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
