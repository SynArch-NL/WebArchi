// The stack lock: the check of scripts/lib/stack-lock.mjs, the script scripts/stack-lock.sh, and the
// holder of a session, scripts/lib/stack-session.mjs. Every lock here is a file of the test's own.

import { spawn, spawnSync } from 'node:child_process';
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
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { STACK_LOCK_NAME, stackLockProblem } from './stack-lock.mjs';

describe('the check', () => {
  it.each([
    ['the value is none', { STACK_LOCK_DIR: 'none' }],
    ['the runner is GitHub-hosted', { RUNNER_ENVIRONMENT: 'github-hosted' }],
  ])('goes on when %s', (_, env) => {
    expect(stackLockProblem(env)).toBeNull();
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
    ['no process holds it', { STACK_LOCK_DIR: '/d', STACK_LOCK_HELD: STACK_LOCK_NAME }],
    [
      'the process named does not hold it',
      { STACK_LOCK_DIR: '/d', STACK_LOCK_HELD: STACK_LOCK_NAME, STACK_LOCK_PID: `${process.pid}` },
    ],
  ])('stops and names the session when %s', (_, env) => {
    expect(stackLockProblem(env)).toContain('pnpm stack:session');
  });
});

describe('the paths with the check', () => {
  const source = (/** @type {string} */ path) => readFileSync(join(REPO_ROOT, path), 'utf8');

  // What scripts/stack.mjs and scripts/healthydata-sync.mjs refuse is in stack-command.test.mjs.

  const measures = readdirSync(join(REPO_ROOT, 'tests/integration'))
    .filter((name) => name.startsWith('measure-'))
    .map((name) => `tests/integration/${name}`);

  it.each([
    'tests/integration/smoke-suite.mjs',
    'tests/integration/make-formatting-model.mjs',
    'scripts/record-web-fixtures.mjs',
    'tests/gui/global-setup.ts',
    ...measures,
  ])('%s loads the check first', (path) => {
    expect(/^import .*$/m.exec(source(path))?.[0]).toMatch(/require-stack-lock\.mjs';$/);
  });
});

// flock and /proc exist on the runner's Linux, not on a Windows or macOS development machine.
describe.runIf(process.platform === 'linux')('scripts/stack-lock.sh', { timeout: 30_000 }, () => {
  const SCRIPT = join(REPO_ROOT, 'scripts/stack-lock.sh');
  /** Runs the check by itself, in the environment that it was given. */
  const CHECK = `'${process.execPath}' '${join(REPO_ROOT, 'scripts/lib/require-stack-lock.mjs')}'`;
  let directory = '';
  let file = '';
  /** @type {number[]} */
  let started = [];
  const free = () => spawnSync('flock', ['-n', file, 'true']).status === 0;
  /** The environment of a command that is not itself in a session, whatever runs these tests. */
  const outside = () => {
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, STACK_LOCK_DIR: directory };
    delete env.STACK_LOCK_HELD;
    delete env.STACK_LOCK_PID;
    return env;
  };
  const run = (/** @type {string[]} */ args, env = {}) =>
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

  /**
   * Starts a command in a process group of its own, as a terminal does, without waiting for it.
   * @param {string[]} commandLine
   */
  const start = ([command = '', ...args]) => {
    const child = spawn(command, args, {
      cwd: REPO_ROOT,
      env: outside(),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const pid = Number(child.pid);
    started.push(pid);
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (text) => (output += text));
    }
    /** @type {Promise<number | null>} */
    const ended = new Promise((resolve) => child.on('close', (code) => resolve(code)));
    return {
      child,
      ended,
      output: () => output,
      says: (/** @type {string} */ text) =>
        expect.poll(() => output, { timeout: 10_000 }).toContain(text),
      interrupt: (/** @type {NodeJS.Signals} */ signal) => process.kill(-pid, signal),
    };
  };
  const session = (/** @type {string} */ commands) => ['bash', SCRIPT, 'bash', '-c', commands];
  /**
   * The script before issue #369 took the lock with this line, and other checkouts still do.
   * @param {string} commands
   */
  const olderSession = (commands) => [
    'env',
    `STACK_LOCK_HELD=${STACK_LOCK_NAME}`,
    'flock',
    '-o',
    file,
    'bash',
    '-c',
    commands,
  ];
  /** A session as the documents show it, with a teardown that says what it finds. */
  const WITH_TEARDOWN =
    `teardown() { ${CHECK} && echo "check passed"; sleep 0.5; ` +
    'flock -n "$STACK_LOCK_DIR/webarchi.lock" true || echo "still held"; echo "taken down"; }; ' +
    'trap teardown EXIT; echo ready; sleep 60';

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stack-lock-'));
    file = join(directory, STACK_LOCK_NAME);
    started = [];
  });
  afterEach(() => {
    for (const pid of started) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // The group has ended, as it should.
      }
    }
    rmSync(directory, { recursive: true, force: true });
  });

  it('a CI step holds the lock after it ends, until its holder is ended', async () => {
    writeFileSync(file, '');
    expect(ci({ STACK_LOCK_DIR: directory }).status).toBe(0);
    const holder = readFileSync(join(directory, 'repository-lock.pid'), 'utf8').trim();
    const handedOn = readFileSync(join(directory, 'env'), 'utf8');
    const env = Object.fromEntries(
      handedOn
        .trim()
        .split('\n')
        .map((line) => line.split('=')),
    );
    try {
      expect(free()).toBe(false);
      expect(env).toEqual({
        STACK_LOCK_HELD: STACK_LOCK_NAME,
        STACK_LOCK_PID: holder,
        STACK_LOCK_DIR: directory,
      });
      expect(stackLockProblem(env)).toBeNull();
    } finally {
      process.kill(Number(holder));
    }
    await expect.poll(free, { timeout: 2000 }).toBe(true);
    expect(stackLockProblem(env)).toContain('no longer holds the lock');
  });

  it('a session holds the lock while its command runs, and the check passes in it', () => {
    writeFileSync(file, '');
    const result = run(
      ['bash', '-c', `flock -n "${file}" true; echo "free=$?"; ${CHECK} && echo "check passed"`],
      { STACK_LOCK_DIR: directory },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('free=1');
    expect(result.stdout).toContain('check passed');
    expect(free()).toBe(true);
  });

  it('a folder relative to the caller holds for a command in another folder', () => {
    writeFileSync(file, '');
    const result = spawnSync('bash', [SCRIPT, 'bash', '-c', `cd / && ${CHECK}`], {
      cwd: directory,
      env: { PATH: process.env.PATH, STACK_LOCK_DIR: '.' },
      encoding: 'utf8',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    ['its exit code', ['bash', '-c', 'exit 7'], 7],
    ['the signal that ended it', ['bash', '-c', 'kill -TERM $$'], 143],
    ['that it does not exist', ['./no-such-command'], 127],
  ])('passes on of the command %s', (_, command, status) => {
    writeFileSync(file, '');
    expect(run(command, { STACK_LOCK_DIR: directory }).status).toBe(status);
  });

  it('a background process of a session does not keep the lock, nor pass the check after it', () => {
    writeFileSync(file, '');
    const result = run(['bash', '-c', 'sleep 20 >/dev/null 2>&1 & echo "pid=$!"'], {
      STACK_LOCK_DIR: directory,
    });
    const pid = Number(/pid=(\d+)/.exec(result.stdout)?.[1]);
    try {
      expect(free()).toBe(true);
      const env = Object.fromEntries(
        readFileSync(`/proc/${pid}/environ`, 'utf8')
          .split('\0')
          .map((entry) => [
            entry.slice(0, entry.indexOf('=')),
            entry.slice(entry.indexOf('=') + 1),
          ]),
      );
      expect(env.STACK_LOCK_HELD).toBe(STACK_LOCK_NAME);
      expect(stackLockProblem(env)).toContain('no longer holds the lock');
      // It starts a session of its own, which takes the lock and does not count as a nested one.
      const again = run(['bash', '-c', `flock -n "${file}" true; echo "free=$?"; ${CHECK}`], env);
      expect(again.stdout).toContain('free=1');
      expect(again.status).toBe(0);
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

  it.each([
    ['this script', 'the older one', session, olderSession],
    ['the older script', 'this one', olderSession, session],
    ['this script', 'this one', session, session],
  ])('a session of %s keeps %s waiting until it has ended', async (_, __, first, second) => {
    writeFileSync(file, '');
    const go = join(directory, 'go');
    const holding = start(first(`echo ready; until [ -e "${go}" ]; do sleep 0.05; done`));
    await holding.says('ready');
    const waiting = start(second('echo "got it"'));
    await sleep(500);
    expect(waiting.output()).not.toContain('got it');
    writeFileSync(go, '');
    expect(await holding.ended).toBe(0);
    expect(await waiting.ended).toBe(0);
    expect(waiting.output()).toContain('got it');
  });

  it('a session inside one of the older script does not wait for it, and the check says why it stops', async () => {
    writeFileSync(file, '');
    const nested = start(olderSession(`bash '${SCRIPT}' bash -c 'echo nested; ${CHECK}'`));
    expect(await nested.ended).toBe(1);
    expect(nested.output()).toContain('nested');
    expect(nested.output()).toContain('names no holder');
  });

  describe('an interrupted session (issue #369)', () => {
    const signals = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP']);
    it.each([
      ...signals.map((signal) => /** @type {const} */ ([signal, 'the script', ['bash', SCRIPT]])),
      // The key that quits: it ends pnpm at once, and pnpm then ends its script.
      /** @type {const} */ (['SIGQUIT', 'the script', ['bash', SCRIPT]]),
      ...signals.map(
        (signal) => /** @type {const} */ ([signal, 'pnpm', ['pnpm', 'stack:session']]),
      ),
    ])('by %s to the group of %s takes its stack down under the lock', async (signal, _, by) => {
      writeFileSync(file, '');
      const interrupted = start([...by, 'bash', '-c', WITH_TEARDOWN]);
      await interrupted.says('\nready\n');
      interrupted.interrupt(signal);
      await interrupted.says(`stack-lock: ${signal}: the lock stays held until`);
      await interrupted.ended;
      expect(interrupted.output()).toContain('\ncheck passed\nstill held\ntaken down\n');
      expect(free()).toBe(true);
    });

    it('by a signal to its holder alone goes on, under the lock', async () => {
      writeFileSync(file, '');
      const go = join(directory, 'go');
      const interrupted = start(
        session(`echo ready; until [ -e "${go}" ]; do sleep 0.05; done; ${CHECK} && echo done`),
      );
      await interrupted.says('ready');
      process.kill(Number(interrupted.child.pid), 'SIGTERM');
      await interrupted.says('the lock stays held until');
      expect(free()).toBe(false);
      writeFileSync(go, '');
      expect(await interrupted.ended).toBe(0);
      expect(interrupted.output()).toContain('done');
    });

    it('goes on to the end of its teardown when its caller ended and nobody reads it', async () => {
      writeFileSync(file, '');
      const log = join(directory, 'log');
      const commands = `exec >"${log}" 2>&1; ${WITH_TEARDOWN}`;
      const caller = start([
        'bash',
        '-c',
        `bash '${SCRIPT}' bash -c "$1" & echo "session=$!"; wait`,
        'caller',
        commands,
      ]);
      const said = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
      await expect.poll(said, { timeout: 10_000 }).toContain('ready');
      process.kill(Number(caller.child.pid), 'SIGKILL');
      caller.child.stdout.destroy();
      caller.child.stderr.destroy();
      await caller.ended;
      expect(free()).toBe(false);
      caller.interrupt('SIGTERM');
      await expect.poll(said, { timeout: 10_000 }).toContain('taken down');
      expect(said()).toContain('\ncheck passed\nstill held\ntaken down\n');
      await expect.poll(free, { timeout: 2000 }).toBe(true);
    });

    it('says again and again that the lock is held while its teardown hangs', async () => {
      writeFileSync(file, '');
      const holder =
        `import { runSession } from '${join(REPO_ROOT, 'scripts/lib/stack-session.mjs')}'; ` +
        `runSession(['bash', '-c', 'trap "sleep 60" EXIT; echo ready; sleep 60'], { everyMs: 50 });`;
      const hanging = start([
        'bash',
        '-c',
        'exec 9<"$1"; flock 9; exec "$2" --input-type=module --eval "$3"',
        'holder',
        file,
        process.execPath,
        holder,
      ]);
      await hanging.says('ready');
      expect(hanging.output()).not.toContain('still held');
      hanging.interrupt('SIGTERM');
      await expect
        .poll(() => hanging.output().match(/the lock is still held/g)?.length, { timeout: 10_000 })
        .toBeGreaterThan(2);
      expect(hanging.output()).toContain('pnpm stack:session pnpm stack:test:down');
      expect(free()).toBe(false);
    });
  });

  it('starts no command without the lock', () => {
    writeFileSync(file, '');
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts/stack-session.mjs'), 'echo', 'ran'],
      { env: outside(), encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('does not hold the lock');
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
