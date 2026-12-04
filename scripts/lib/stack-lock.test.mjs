// The stack lock: the check of scripts/lib/stack-lock.mjs and the script scripts/stack-lock.sh.

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { STACK_LOCK_NAME, stackLockProblem } from './stack-lock.mjs';

describe('the check', () => {
  it.each([
    [
      'the lock of this repository is held by a process that runs',
      {
        STACK_LOCK_DIR: '/d',
        STACK_LOCK_HELD: STACK_LOCK_NAME,
        STACK_LOCK_PID: String(process.pid),
      },
    ],
    ['the value is none', { STACK_LOCK_DIR: 'none' }],
    ['the runner is GitHub-hosted', { RUNNER_ENVIRONMENT: 'github-hosted' }],
  ])('goes on when %s', (_, env) => {
    expect(stackLockProblem(env)).toBeNull();
  });

  it('stops a process that kept the variable after its session ended (#321)', () => {
    // A process that has ended: its ID names no running process any more.
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    const env = { STACK_LOCK_DIR: '/d', STACK_LOCK_HELD: STACK_LOCK_NAME };
    expect(stackLockProblem({ ...env, STACK_LOCK_PID: String(ended) })).toMatch(
      new RegExp(`the process that held the lock \\(${ended}\\) has ended.*pnpm stack:session`),
    );
    const asked = [];
    const runs = (pid) => {
      asked.push(pid);
      return false;
    };
    expect(stackLockProblem({ ...env, STACK_LOCK_PID: '4242' }, { runs })).toContain('has ended');
    expect(asked).toEqual([4242]);
  });

  it.each([
    ['is missing', undefined],
    ['is empty', ''],
    ['is no process ID', 'flock'],
    ['is zero, which would ask the whole process group', '0'],
    ['is negative', '-1'],
  ])('stops when the variable is set and the process ID %s', (_, pid) => {
    const runs = () => {
      throw new Error('asked');
    };
    expect(
      stackLockProblem(
        { STACK_LOCK_DIR: '/d', STACK_LOCK_HELD: STACK_LOCK_NAME, STACK_LOCK_PID: pid },
        { runs },
      ),
    ).toContain('STACK_LOCK_PID names no process that holds the lock');
  });

  it.each([
    ['nothing is set', {}],
    ['the runner is self-hosted', { RUNNER_ENVIRONMENT: 'self-hosted' }],
  ])('stops and names the variable when %s', (_, env) => {
    expect(stackLockProblem(env)).toContain('STACK_LOCK_DIR is not set');
  });

  it.each([
    ['no lock is held', { STACK_LOCK_DIR: '/d' }],
    ["another repository's lock is held", { STACK_LOCK_DIR: '/d', STACK_LOCK_HELD: 'other.lock' }],
  ])('stops and names the session when %s', (_, env) => {
    expect(stackLockProblem(env)).toContain('pnpm stack:session');
  });
});

describe('the paths with the check', () => {
  const source = (path) => readFileSync(join(REPO_ROOT, path), 'utf8');

  it('stack.mjs checks up, update, reset, down and destroy, of the production stack and the demo where the machine has the lock', () => {
    const text = source('scripts/stack.mjs');
    expect(text.match(/requireStackLock\(\)/g)).toHaveLength(1);
    // The production stack and the demo run on a host without the development stacks, where
    // STACK_LOCK_DIR is not set; on a machine with the lock, a test run takes it too (issues #137
    // and #286).
    expect(text).toMatch(/^const hosted = isHostedStack\(stackName\);$/m);
    expect(text).toMatch(
      /const needsLock = !hosted \|\| \(process\.env\.STACK_LOCK_DIR \?\? ''\) !== '';\s+if \(needsLock && \['up', 'update', 'reset', 'down', 'destroy'\]\.includes\(action\)\) \{\s+requireStackLock\(\);/,
    );
  });

  it('stack.mjs stops a removal without the lock before it asks anything else (#321)', () => {
    // Without --confirm, so that a check that did not come would still remove nothing.
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/stack.mjs'), 'preview', 'destroy'],
      { encoding: 'utf8', env: { PATH: process.env.PATH, STACK_LOCK_DIR: '/nonexistent' } },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pnpm stack:session');
    expect(result.stderr).not.toContain('--confirm');
  });

  it('the sync of the HealthyData clone by itself stops without the lock (#321)', () => {
    const result = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts/healthydata-sync.mjs')], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, STACK_LOCK_DIR: '/nonexistent' },
      timeout: 20_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pnpm stack:session');
    expect(result.stdout).not.toMatch(/Fetching|Cloning/);
  });

  const measures = readdirSync(join(REPO_ROOT, 'tests/integration'))
    .filter((name) => name.startsWith('measure-'))
    .map((name) => `tests/integration/${name}`);

  it.each([
    // The sync of the HealthyData clone by itself, which the lock covers (#321).
    'scripts/healthydata-sync.mjs',
    'tests/integration/smoke-suite.mjs',
    'tests/integration/make-formatting-model.mjs',
    'scripts/record-web-fixtures.mjs',
    'tests/gui/global-setup.ts',
    ...measures,
  ])('%s loads the check first', (path) => {
    expect(/^import .*$/m.exec(source(path))?.[0]).toMatch(/require-stack-lock\.mjs';$/);
  });
});

// flock exists on the runner's Linux, not on a Windows or macOS development machine.
describe.runIf(process.platform === 'linux')('scripts/stack-lock.sh', () => {
  const SCRIPT = join(REPO_ROOT, 'scripts/stack-lock.sh');
  let directory = '';
  let file = '';
  const free = () => spawnSync('flock', ['-n', file, 'true']).status === 0;
  const run = (args, env = {}) =>
    spawnSync('bash', [SCRIPT, ...args], {
      env: { PATH: process.env.PATH, ...env },
      encoding: 'utf8',
      timeout: 10_000,
    });
  const ci = (env = {}) =>
    run(['--ci'], {
      RUNNER_TEMP: directory,
      GITHUB_ENV: join(directory, 'env'),
      GITHUB_ACTIONS: 'true',
      ...env,
    });

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stack-lock-'));
    file = join(directory, STACK_LOCK_NAME);
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('a CI step holds the lock after it ends, until its holder is ended', async () => {
    writeFileSync(file, '');
    expect(ci({ STACK_LOCK_DIR: directory }).status).toBe(0);
    const holder = readFileSync(join(directory, 'repository-lock.pid'), 'utf8').trim();
    try {
      expect(free()).toBe(false);
      // The later steps of the job get the lock's name and its holder, which the check asks for.
      expect(readFileSync(join(directory, 'env'), 'utf8')).toBe(
        `STACK_LOCK_HELD=${STACK_LOCK_NAME}\nSTACK_LOCK_PID=${holder}\n`,
      );
      expect(
        stackLockProblem({
          STACK_LOCK_DIR: directory,
          STACK_LOCK_HELD: STACK_LOCK_NAME,
          STACK_LOCK_PID: holder,
        }),
      ).toBeNull();
    } finally {
      process.kill(Number(holder));
    }
    await expect.poll(free, { timeout: 2000 }).toBe(true);
  });

  it('a session holds the lock while its command runs, and says so', () => {
    writeFileSync(file, '');
    const result = run(
      [
        'bash',
        '-c',
        `flock -n "${file}" true; echo "free=$?"; echo "held=$STACK_LOCK_HELD"; ` +
          'echo "holder=$(cat /proc/$STACK_LOCK_PID/comm)"',
      ],
      { STACK_LOCK_DIR: directory },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('free=1');
    expect(result.stdout).toContain(`held=${STACK_LOCK_NAME}`);
    // The process that the check asks for is the one that holds the lock.
    expect(result.stdout).toContain('holder=flock');
    expect(free()).toBe(true);
  });

  it('the check passes inside a session and stops in a process that outlived it (#321)', () => {
    writeFileSync(file, '');
    const check =
      "import('./scripts/lib/stack-lock.mjs').then((lock) => console.log('problem=' + lock.stackLockProblem()))";
    const inside = spawnSync('bash', [SCRIPT, process.execPath, '-e', check], {
      cwd: REPO_ROOT,
      env: { PATH: process.env.PATH, STACK_LOCK_DIR: directory },
      encoding: 'utf8',
      timeout: 10_000,
    });
    expect(inside.stdout).toContain('problem=null');
    // What a background process of that session still has in its environment afterwards.
    const kept = run(['bash', '-c', 'echo "pid=$STACK_LOCK_PID"'], { STACK_LOCK_DIR: directory });
    const pid = /pid=(\d+)/.exec(kept.stdout)?.[1];
    const left = {
      STACK_LOCK_DIR: directory,
      STACK_LOCK_HELD: STACK_LOCK_NAME,
      STACK_LOCK_PID: pid,
    };
    expect(free()).toBe(true);
    expect(stackLockProblem(left)).toContain('has ended');
    // A session that it starts takes the lock itself, instead of going on as one inside a session.
    const again = run(['bash', '-c', `flock -n "${file}" true; echo "free=$?"`], left);
    expect(again.stdout).toContain('free=1');
    expect(again.stderr + again.stdout).toContain('Waiting for the lock');
  });

  it('passes on the exit code of the command', () => {
    writeFileSync(file, '');
    expect(run(['bash', '-c', 'exit 7'], { STACK_LOCK_DIR: directory }).status).toBe(7);
  });

  it('a background process of a session does not keep the lock', () => {
    writeFileSync(file, '');
    const result = run(['bash', '-c', 'sleep 20 >/dev/null 2>&1 & echo "pid=$!"'], {
      STACK_LOCK_DIR: directory,
    });
    const pid = Number(/pid=(\d+)/.exec(result.stdout)?.[1]);
    try {
      expect(free()).toBe(true);
    } finally {
      process.kill(pid);
    }
  });

  it('a session inside a session does not wait for itself', () => {
    writeFileSync(file, '');
    const result = run(['bash', SCRIPT, 'echo', 'nested'], { STACK_LOCK_DIR: directory });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('nested');
  });

  it('--ci outside a CI step stops before it takes the lock', () => {
    writeFileSync(file, '');
    const result = run(['--ci'], { STACK_LOCK_DIR: directory });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--ci is for a CI step');
    expect(free()).toBe(true);
  });

  it('accepts the separator of a package script', () => {
    expect(run(['--', 'echo', 'after'], { STACK_LOCK_DIR: 'none' }).stdout).toBe('after\n');
  });

  it('stops when the file is missing, and does not create it', () => {
    const result = ci({ STACK_LOCK_DIR: directory });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(`::error::${file} is missing`);
    expect(existsSync(file)).toBe(false);
  });

  it.runIf(process.getuid?.() !== 0)('stops when the file cannot be read', () => {
    writeFileSync(file, '');
    chmodSync(file, 0o000);
    const result = run(['echo', 'ran'], { STACK_LOCK_DIR: directory });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is missing or not readable');
    expect(result.stdout).not.toContain('ran');
  });

  it('stops without a value, and goes on when the runner is GitHub-hosted or the value is none', () => {
    const stopped = run(['echo', 'ran']);
    expect(stopped.status).toBe(1);
    expect(stopped.stderr).toContain('STACK_LOCK_DIR is not set');
    expect(run(['echo', 'ran'], { RUNNER_ENVIRONMENT: 'github-hosted' }).stdout).toBe('ran\n');
    expect(run(['echo', 'ran'], { STACK_LOCK_DIR: 'none' }).stdout).toBe('ran\n');
    expect(ci({ STACK_LOCK_DIR: 'none' }).status).toBe(0);
    expect(existsSync(join(directory, 'repository-lock.pid'))).toBe(false);
  });
});
