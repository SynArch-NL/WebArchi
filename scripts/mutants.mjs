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
// and the Archi reference source into it, and makes every change there, one at a time. An
// interrupted run leaves at most that temporary folder behind. The copy holds the tree as it is
// now, uncommitted changes included.
//
// First the tests run in the copy without a change (the baseline): a test that fails by itself
// would count every mutant as killed. Then, per mutant: the change, the tests, the file put back.
// The tests fail: killed. They pass: survived. Exits 0 when every mutant was killed, 1 when one
// survived or could not be run, 2 when the list no longer fits the code or the baseline fails.
//
// It is slow (a run of vitest per mutant) and so no part of `pnpm check`; that check holds the
// list to the code through `scripts/lib/mutants.test.mjs`. Node built-ins only.

import { spawnSync } from 'node:child_process';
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
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MUTANTS, listProblems, mutated, report, selected } from './lib/mutants.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The longest that the tests of one mutant may take; a change can make a test wait for ever. */
const TIMEOUT_MS = 15 * 60 * 1000;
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
  for (const linked of ['archi-master', 'node_modules']) {
    if (existsSync(join(ROOT, linked))) {
      symlinkSync(join(ROOT, linked), join(copy, linked), 'dir');
    }
  }
  for (const folder of packageFolders()) {
    const modules = join(ROOT, folder, 'node_modules');
    if (folder !== '.' && existsSync(modules)) {
      mkdirSync(join(copy, folder), { recursive: true });
      cpSync(modules, join(copy, folder, 'node_modules'), {
        recursive: true,
        verbatimSymlinks: true,
        // Vite's cache of a package belongs to the tree it was made in.
        filter: (source) => !source.endsWith('/.vite') && !source.endsWith('/.vite-temp'),
      });
    }
  }
  return copy;
}

/** Runs the test files or folders in the copy; answers whether they passed, failed, or did not run. */
function runTests(copy, paths) {
  const missing = paths.filter((path) => !existsSync(join(copy, path)));
  if (missing.length > 0) {
    return { outcome: 'error', detail: `no test at ${missing.join(', ')}`, failed: [] };
  }
  const resultsFile = join(copy, '.mutants-results.json');
  rmSync(resultsFile, { force: true });
  const result = spawnSync(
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
    { cwd: copy, encoding: 'utf8', timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024 },
  );
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error !== undefined && result.error.code !== 'ETIMEDOUT') {
    return { outcome: 'error', detail: result.error.message, failed: [] };
  }
  if (/No test files found/.test(output)) {
    return { outcome: 'error', detail: 'vitest found no test files', failed: [] };
  }
  if (result.status === 0) {
    return { outcome: 'passed', detail: '', failed: [] };
  }
  // A failed test, a file that no longer loads, or a test that never ends: all noticed.
  return { outcome: 'failed', detail: output, failed: failedTests(resultsFile) };
}

/** The names of the tests that failed, from vitest's JSON report; none when it wrote no report. */
function failedTests(resultsFile) {
  try {
    const { testResults } = JSON.parse(readFileSync(resultsFile, 'utf8'));
    return testResults.flatMap((file) =>
      file.assertionResults.filter((test) => test.status === 'failed').map((test) => test.fullName),
    );
  } catch {
    return [];
  }
}

let copy;
const cleanUp = () => {
  if (copy !== undefined) {
    rmSync(copy, { recursive: true, force: true });
    copy = undefined;
  }
};
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    cleanUp();
    process.exit(130);
  });
}

try {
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
    process.exit(0);
  }

  const pathsOf = (mutant) => (flags.has('--packages') ? mutant.packages : mutant.tests);
  copy = disposableCopy();
  console.log(`Running ${String(mutants.length)} mutants in a copy of the tree at ${copy}`);

  if (!flags.has('--no-baseline')) {
    const all = [...new Set(mutants.flatMap(pathsOf))];
    const started = Date.now();
    const baseline = runTests(copy, all);
    if (baseline.outcome !== 'passed') {
      console.error(baseline.detail);
      throw new Error('The tests do not pass without a change: no mutant was run');
    }
    console.log(`baseline passed (${String(Math.round((Date.now() - started) / 1000))} s)`);
  }

  const results = [];
  for (const mutant of mutants) {
    const file = join(copy, mutant.file);
    const original = readFileSync(file, 'utf8');
    const started = Date.now();
    let verdict;
    let failed = [];
    try {
      writeFileSync(file, mutated(original, mutant));
      const run = runTests(copy, pathsOf(mutant));
      verdict =
        run.outcome === 'failed' ? 'killed' : run.outcome === 'passed' ? 'survived' : 'error';
      failed = run.failed;
      if (run.outcome === 'error') {
        console.error(`${mutant.id}: ${run.detail}`);
      }
    } finally {
      writeFileSync(file, original);
    }
    const result = { mutant, verdict, seconds: Math.round((Date.now() - started) / 1000) };
    results.push(result);
    console.log(report([result])[0]);
    // The tests that noticed: the first few by name, the rest counted.
    for (const name of failed.slice(0, SHOWN_TESTS)) {
      console.log(`           by: ${name}`);
    }
    if (failed.length > SHOWN_TESTS) {
      console.log(`           and ${String(failed.length - SHOWN_TESTS)} more`);
    }
  }
  console.log('');
  for (const line of report(results)) {
    console.log(line);
  }
  process.exitCode = results.every((result) => result.verdict === 'killed') ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
} finally {
  cleanUp();
}
