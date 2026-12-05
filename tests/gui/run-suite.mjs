// The GUI suite (#232, `pnpm test:gui`): first the parallel projects, then the projects that run
// alone (`playwright.config.ts`), with one worker, also when the first part failed, so that a
// failure in one part hides nothing of the other. The arguments go to both parts, such as a spec's
// name or `--trace off`; a part that has no test of them passes. With a `--project` of its own, a
// run is one part, as the arguments say.

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const args = process.argv.slice(2);
const PARALLEL = ['desktop', 'touch-phone', 'touch-tablet', 'touch-pc'];
const ALONE = ['desktop-alone', 'desktop-alone-tests', 'touch-phone-alone'];

/** Runs Playwright with these arguments in a part of the suite; answers its exit status. */
function playwright(part, extra) {
  const result = spawnSync(process.execPath, [cli, 'test', ...extra, ...args], {
    stdio: 'inherit',
    env: { ...process.env, WEBARCHI_GUI_PART: part },
  });
  return result.status ?? 1;
}

const projects = (names) => names.flatMap((name) => ['--project', name]);

if (args.some((arg) => arg === '--project' || arg.startsWith('--project='))) {
  process.exit(playwright('parallel', []));
}
const parallel = playwright('parallel', [...projects(PARALLEL), '--pass-with-no-tests']);
const alone = playwright('alone', [...projects(ALONE), '--workers', '1', '--pass-with-no-tests']);
process.exit(parallel === 0 ? alone : parallel);
