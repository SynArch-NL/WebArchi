// Makes each one-line change of `scripts/lib/mutants.mjs` and runs the tests that must notice it
// (issue #325): a first step toward a mutation run of the core modules.
//
//   pnpm mutants                      every mutant, against the test files named with it
//   pnpm mutants <id> [<id> ...]      only these
//   pnpm mutants --packages [<id>…]   against all tests of the packages that use the rule
//   pnpm mutants --list               the list, without running anything
//   pnpm mutants --no-baseline        skip the run of the tests without a change
//
// The working tree is never changed: the script copies the tracked and untracked files of the
// repository (what Git does not ignore) to a temporary folder, links the installed dependencies
// and the Archi reference source into it, and makes every change there, one at a time. The test
// runner's caches are in the copy too: the copy has a `node_modules` folder of its own that links
// each installed dependency and leaves the caches out. The copy holds the tree as it is now,
// uncommitted changes included.
//
// First the tests run in the copy without a change (the baseline): a test that fails by itself
// would count every mutant as killed. Then, per mutant: the change, the tests, the file put back.
// `judged` of `scripts/lib/mutants.mjs` gives the verdict: killed only when tests ran and at least
// one failed, survived when they ran and all passed, and anything else (no test ran, the command
// did not start, was ended, took too long, or failed without a failed test) is an error of the
// run, never a kill.
//
// An interrupt (SIGINT, SIGTERM, SIGHUP) stops the whole run: the tests of the mutant that was
// running are ended, that mutant is reported as interrupted, no further mutant runs, and the
// temporary folder is removed.
//
// Exits 0 when every mutant was killed, 1 when one survived or could not be run, 2 when the list
// no longer fits the code or the baseline fails, and 130 when the run was interrupted.
//
// It is slow (a run of vitest per mutant) and so no part of `pnpm check`; that check holds the
// list to the code through `scripts/lib/mutants.test.mjs`. Node built-ins only.

import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MUTANTS, judged, listProblems, mutated, report, selected } from './lib/mutants.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/**
 * The longest that the tests of one mutant may take. A test that never ends fails by its own time
 * limit long before this; a run that reaches it is an error of the run, not a kill.
 */
const TIMEOUT_MS = 15 * 60 * 1000;
/** How long the tests get to end after an interrupt, before they are ended by force. */
const GRACE_MS = 5000;
/** The exit code of an interrupted run. */
const INTERRUPTED = 130;
/** How many of the tests that failed under a mutant the report names. */
const SHOWN_TESTS = 3;

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const ids = args.filter((arg) => !arg.startsWith('--'));
for (const flag of flags) {
  if (!['--packages', '--list', '--no-baseline'].includes(flag)) {
    console.error(`Unknown option ${flag}`);
    process.exit(2);
  }
}

/** The files of the repository that Git tracks or would add, relative to it. */
function repositoryFiles() {
  const result = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`git ls-files failed: ${result.error?.message ?? result.stderr}`);
  }
  return result.stdout.split('\0').filter((file) => file !== '');
}

/** The folders that hold a workspace package: the root, and each folder under apps/ and packages/. */
function packageFolders() {
  const folders = ['.', 'tests/gui'];
  for (const parent of ['apps', 'packages']) {
    for (const name of readdirSync(join(ROOT, parent))) {
      folders.push(`${parent}/${name}`);
    }
  }
  return folders.filter((folder) => existsSync(join(ROOT, folder, 'package.json')));
}

/**
 * Whether a name in a `node_modules` folder is a cache of Vite or vitest: `.vite`, `.vitest-cache`, …
 * @param {string} name
 */
const isCache = (name) => name.startsWith('.vite');

/**
 * A copy of the tree in a new temporary folder: the files of the repository without the Archi
 * reference source, which is linked, as the root's installed dependencies are. The dependencies
 * of each package are links already and are copied as links, so that a package of the workspace
 * resolves to its copy.
 */
function disposableCopy() {
  const copy = mkdtempSync(join(tmpdir(), 'webarchi-mutants-'));
  for (const file of repositoryFiles()) {
    if (file.startsWith('archi-master/') || !existsSync(join(ROOT, file))) {
      continue;
    }
    const stat = lstatSync(join(ROOT, file));
    if (!stat.isFile()) {
      // A submodule's folder, or a link: nothing that a test of the list reads.
      continue;
    }
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(ROOT, file), join(copy, file));
  }
  if (existsSync(join(ROOT, 'archi-master'))) {
    symlinkSync(join(ROOT, 'archi-master'), join(copy, 'archi-master'), 'dir');
  }
  // A folder of its own with a link per installed dependency, and not one link to the whole
  // folder: the test runner keeps its caches (the results of the last run, the transformed
  // modules) under the `node_modules` of its root, and those of this run belong in the copy.
  const installed = join(ROOT, 'node_modules');
  if (existsSync(installed)) {
    mkdirSync(join(copy, 'node_modules'));
    for (const name of readdirSync(installed)) {
      if (!isCache(name)) {
        symlinkSync(join(installed, name), join(copy, 'node_modules', name));
      }
    }
  }
  for (const folder of packageFolders()) {
    const modules = join(ROOT, folder, 'node_modules');
    if (folder !== '.' && existsSync(modules)) {
      mkdirSync(join(copy, folder), { recursive: true });
      cpSync(modules, join(copy, folder, 'node_modules'), {
        recursive: true,
        verbatimSymlinks: true,
        // The caches of a package belong to the tree they were made in.
        filter: (source) => !isCache(basename(source)),
      });
    }
  }
  return copy;
}

/**
 * How one run of the tests ended, as `judged` reads it, with what the run printed.
 * @typedef {import('./lib/mutants.mjs').TestRun & { output?: string }} Run
 */

/**
 * The test run that an interrupt has to end, and the signal that interrupted this run.
 * @type {import('node:child_process').ChildProcess | undefined}
 */
let running;
/** @type {NodeJS.Signals | undefined} */
let interrupted;

/** @param {NodeJS.Signals} signal */
function endTests(signal) {
  if (running?.pid !== undefined) {
    try {
      // The tests run in a process group of their own: the runner and its workers end together.
      process.kill(-running.pid, signal);
    } catch {
      // Ended already.
    }
  }
}

for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
  process.on(signal, () => {
    interrupted ??= signal;
    endTests('SIGTERM');
    setTimeout(() => {
      endTests('SIGKILL');
    }, GRACE_MS).unref();
  });
}

/**
 * Runs the test files or folders in the copy and answers how the run ended, in the form that
 * `judged` reads. Never synchronous: an interrupt has to get its turn while the tests run.
 * @param {string} copy
 * @param {readonly string[]} paths
 * @returns {Promise<Run>}
 */
function runTests(copy, paths) {
  const missing = paths.filter((path) => !existsSync(join(copy, path)));
  if (missing.length > 0) {
    return Promise.resolve({ startError: `no test at ${missing.join(', ')}` });
  }
  const resultsFile = join(copy, '.mutants-results.json');
  rmSync(resultsFile, { force: true });
  return new Promise((done) => {
    let output = '';
    let timedOut = false;
    const child = spawn(
      process.execPath,
      [
        join(ROOT, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--maxWorkers=50%',
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${resultsFile}`,
        ...paths,
      ],
      { cwd: copy, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    running = child;
    const timer = setTimeout(() => {
      timedOut = true;
      endTests('SIGKILL');
    }, TIMEOUT_MS);
    /** @param {Run} result */
    const ended = (result) => {
      clearTimeout(timer);
      running = undefined;
      done({ ...result, output, timedOut, interrupted: interrupted !== undefined });
    };
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (text) => {
        output += text;
      });
    }
    child.on('error', (error) => {
      ended({ startError: error.message });
    });
    child.on('close', (status, signal) => {
      ended({ status, signal, ...testsOf(resultsFile) });
    });
  });
}

/**
 * From vitest's JSON report: how many tests ran (passed or failed) and the names of those that
 * failed; nothing when the run wrote no report.
 * @param {string} resultsFile
 * @returns {{ tests?: number, failed?: string[] }}
 */
function testsOf(resultsFile) {
  try {
    /** @type {{ testResults: { assertionResults: { status: string, fullName: string }[] }[] }} */
    const { testResults } = JSON.parse(readFileSync(resultsFile, 'utf8'));
    const tests = testResults.flatMap((file) => file.assertionResults);
    return {
      tests: tests.filter((test) => test.status === 'passed' || test.status === 'failed').length,
      failed: tests.filter((test) => test.status === 'failed').map((test) => test.fullName),
    };
  } catch {
    return {};
  }
}

/** @type {string | undefined} */
let copy;
const cleanUp = () => {
  if (copy !== undefined) {
    rmSync(copy, { recursive: true, force: true });
    copy = undefined;
  }
};

/** The whole run; answers the exit code. */
async function main() {
  const problems = listProblems(MUTANTS);
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  const mutants = selected(MUTANTS, ids);
  // Every mutant of the list is held to the code before anything runs, also those not selected.
  for (const mutant of MUTANTS) {
    mutated(readFileSync(join(ROOT, mutant.file), 'utf8'), mutant);
  }
  if (flags.has('--list')) {
    for (const mutant of mutants) {
      console.log(`${mutant.id}\n  ${mutant.rule}\n  ${mutant.file}: ${mutant.tests.join(', ')}`);
    }
    return 0;
  }
  if (process.platform === 'win32') {
    // The tests of a mutant run in a process group of their own, which an interrupt or the time
    // limit ends as a whole; Windows has no such group, so neither would end anything there.
    console.error('pnpm mutants runs on Linux and macOS only: Windows cannot end its tests.');
    return 2;
  }

  /** @param {import('./lib/mutants.mjs').Mutant} mutant */
  const pathsOf = (mutant) => (flags.has('--packages') ? mutant.packages : mutant.tests);
  const tree = disposableCopy();
  copy = tree;
  console.log(`Running ${String(mutants.length)} mutants in a copy of the tree at ${tree}`);

  if (!flags.has('--no-baseline') && interrupted === undefined) {
    const all = [...new Set(mutants.flatMap(pathsOf))];
    const started = Date.now();
    const run = await runTests(tree, all);
    const baseline = judged(run);
    if (baseline.verdict === 'interrupted') {
      console.error(`Interrupted (${String(interrupted)}) in the baseline: no mutant was run`);
      return INTERRUPTED;
    }
    if (baseline.verdict !== 'survived') {
      console.error(run.output ?? '');
      throw new Error(
        `The tests do not pass without a change (${baseline.detail}): no mutant was run`,
      );
    }
    console.log(`baseline passed (${String(Math.round((Date.now() - started) / 1000))} s)`);
  }

  const results = [];
  for (const mutant of mutants) {
    if (interrupted !== undefined) {
      break;
    }
    const file = join(tree, mutant.file);
    const original = readFileSync(file, 'utf8');
    const started = Date.now();
    let run;
    try {
      writeFileSync(file, mutated(original, mutant));
      run = await runTests(tree, pathsOf(mutant));
    } finally {
      writeFileSync(file, original);
    }
    const { verdict, detail } = judged(run);
    const result = { mutant, verdict, seconds: Math.round((Date.now() - started) / 1000) };
    results.push(result);
    console.log(report([result])[0]);
    if (verdict === 'error') {
      console.error(`           ${detail}`);
    }
    if (verdict === 'killed') {
      // The tests that noticed: the first few by name, the rest counted.
      const failed = run.failed ?? [];
      for (const name of failed.slice(0, SHOWN_TESTS)) {
        console.log(`           by: ${name}`);
      }
      if (failed.length > SHOWN_TESTS) {
        console.log(`           and ${String(failed.length - SHOWN_TESTS)} more`);
      }
    }
  }
  console.log('');
  for (const line of report(results)) {
    console.log(line);
  }
  if (interrupted !== undefined) {
    const judgedCount = results.filter((result) => result.verdict !== 'interrupted').length;
    console.error(
      `Interrupted (${String(interrupted)}): ${String(mutants.length - judgedCount)} of ` +
        `${String(mutants.length)} mutants have no verdict`,
    );
    return INTERRUPTED;
  }
  return results.every((result) => result.verdict === 'killed') ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = interrupted === undefined ? 2 : INTERRUPTED;
} finally {
  cleanUp();
}
