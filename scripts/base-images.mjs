// The base images of the stacks, which the Dockerfiles and the compose files pin by version and
// digest (#319; infra/docker/README.md, "The base images").
//
//   node scripts/base-images.mjs check    says which pins are behind (pnpm images:check)
//   node scripts/base-images.mjs update   writes the newest ones (pnpm images:update)
//
// Both ask Docker Hub, without a login and without Docker. The check ends with 1 when a pin is behind
// and the last update is four weeks ago; the daily run of CI runs it, where an error or a warning
// becomes an annotation of the run (scripts/lib/base-images.mjs has the rules).

import { checkImages, updateImages } from './lib/base-images.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const [action, ...others] = process.argv.slice(2);
if ((action !== 'check' && action !== 'update') || others.length > 0) {
  console.error('Usage: node scripts/base-images.mjs <check|update>');
  process.exit(2);
}

const annotate = process.env.GITHUB_ACTIONS === 'true';
/**
 * @param {'error' | 'warning'} level
 * @param {string} text
 */
function say(level, text) {
  console.log(annotate ? `::${level} title=Base images::${text}` : `${level}: ${text}`);
}

const options = { root: REPO_ROOT, fetch, today: new Date().toISOString().slice(0, 10) };
try {
  if (action === 'update') {
    console.log((await updateImages(options)).join('\n'));
    console.log(
      '\nWhat to look at and to run before the pull request: infra/docker/README.md, "The base images".',
    );
  } else {
    const { errors, warnings, notes } = await checkImages(options);
    notes.forEach((note) => console.log(note));
    warnings.forEach((warning) => say('warning', warning));
    errors.forEach((error) => say('error', error));
    if (errors.length > 0) {
      say('error', 'Run "pnpm images:update", and open a pull request with what it writes');
      process.exitCode = 1;
    }
  }
} catch (error) {
  say('error', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
