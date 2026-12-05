// Audits the dependencies against the known advisories (`pnpm audit:dependencies`; #320). It reads
// the lockfile and asks the package registry of the workspace, so it needs the network and installs
// nothing.
//
// An advisory against a production dependency, from the level `moderate`, ends it with 1; so does an
// audit of the production dependencies that gave no report. Advisories against development
// dependencies are printed and fail nothing: the tools of the build do not run in an installation,
// and their updates are work of their own (scripts/lib/dependency-audit.mjs). In a workflow run, an
// error or a warning becomes an annotation of the run.

import { spawnSync } from 'node:child_process';

import { REPO_ROOT } from './lib/healthydata.mjs';
import { PRODUCTION_LEVEL, judgeAudits } from './lib/dependency-audit.mjs';

/**
 * The output of `pnpm audit` for one group of dependencies. pnpm ends with 1 when it found
 * anything, so its exit code is not read: the report is.
 * @param {'--prod' | '--dev'} group
 */
function audit(group) {
  const result = spawnSync('pnpm', ['audit', group, '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    return `pnpm did not run: ${result.error.message}`;
  }
  return result.stdout.trim() === '' ? result.stderr : result.stdout;
}

const annotate = process.env.GITHUB_ACTIONS === 'true';
const judgement = judgeAudits({ production: audit('--prod'), development: audit('--dev') });

for (const note of judgement.notes) {
  console.log(note);
}
for (const warning of judgement.warnings) {
  console.log(annotate ? `::warning title=Dependency audit::${warning}` : `warning: ${warning}`);
}
for (const error of judgement.errors) {
  console.log(annotate ? `::error title=Dependency audit::${error}` : `error: ${error}`);
}
if (judgement.failed) {
  console.log(
    `\nThe audit fails: a production dependency has an advisory from ${PRODUCTION_LEVEL}, or its ` +
      'audit gave no report. Update the dependency, or decide in an issue why it stays.',
  );
  process.exitCode = 1;
} else {
  console.log(`\nNo advisory from ${PRODUCTION_LEVEL} against a production dependency.`);
}
