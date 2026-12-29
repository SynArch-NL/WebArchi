// Announces how the daily run of CI ended (#381): a red run opens an issue or adds its line to the
// open one, a green run closes it; the rules are in scripts/lib/daily-run.mjs. The job
// `announce-daily-run` of .github/workflows/ci.yml runs it after `CI result`, with the results of the
// jobs in NEEDS (the workflow's context `needs`) and a token that may write issues in GITHUB_TOKEN;
// GitHub sets the other variables for every step.
//
//   node scripts/announce-daily-run.mjs
//
// Node built-ins only: the job installs no dependencies, as their code has nothing to do beside
// that token.

import { announce, callsTo } from './lib/daily-run.mjs';

/** @param {string} name */
function given(name) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set: this script runs in a workflow of GitHub Actions.`);
  }
  return value;
}

try {
  const event = given('GITHUB_EVENT_NAME');
  if (event !== 'schedule') {
    throw new Error(`Only the daily run is announced, not a run of the event ${event}.`);
  }
  const repository = given('GITHUB_REPOSITORY');
  const done = await announce({
    run: {
      id: Number(given('GITHUB_RUN_ID')),
      number: Number(given('GITHUB_RUN_NUMBER')),
      attempt: Number(given('GITHUB_RUN_ATTEMPT')),
      commit: given('GITHUB_SHA'),
      repository: `${given('GITHUB_SERVER_URL')}/${repository}`,
    },
    needs: JSON.parse(given('NEEDS')),
    call: callsTo({
      fetch,
      api: `${given('GITHUB_API_URL')}/repos/${repository}`,
      token: given('GITHUB_TOKEN'),
    }),
  });
  console.log(done);
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.log(`::error title=Announcing the daily run::${reason}`);
  // With the cause, which the message of a failed connection leaves out.
  console.error(error);
  process.exitCode = 1;
}
