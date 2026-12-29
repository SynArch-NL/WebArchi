// A session of the stack lock (docs/testing.md, "CI"): runs its command and holds the lock until that
// command has ended; an interrupted session holds it until every process that it started has ended,
// and then removes the smoke stack that it started. scripts/stack-lock.sh takes the lock on its
// descriptor 9 and becomes this process; the command does not inherit that descriptor, so a
// background process, such as a dev server, does not keep the lock of a session that ended by itself.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from './healthydata.mjs';
import { SMOKE_NOTE_VARIABLE, STACK_LOCK_NAME, stackLockProblem } from './stack-lock.mjs';

/** The signals that end a process by default and that a terminal or a caller sends to a session. */
const INTERRUPTIONS = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']);

/** Not `console.error`: it ends this process at the second message to a terminal that is gone. */
function say(/** @type {string} */ message) {
  try {
    writeSync(2, `stack-lock: ${message}\n`);
  } catch {
    // Nobody reads it any more.
  }
}

/**
 * The processes of this session that still run, each as its ID with its command line: those that
 * were started with this process as STACK_LOCK_PID. Their process group does not tell, as pnpm gives
 * a script a group of its own where it has no terminal. One that ends meanwhile is left out.
 */
function processesOfSession() {
  const ours = `STACK_LOCK_PID=${process.pid}`;
  const read = (/** @type {string} */ path) => readFileSync(`/proc/${path}`, 'utf8').split('\0');
  return readdirSync('/proc').flatMap((id) => {
    try {
      if (!/^\d+$/.test(id) || !read(`${id}/environ`).includes(ours)) {
        return [];
      }
      const commandLine = read(`${id}/cmdline`)
        .join(' ')
        .replace(/^\S*\//, '');
      return [`${id} (${commandLine.trim().slice(0, 80)})`];
    } catch {
      return [];
    }
  });
}

/**
 * Runs the command and ends with its exit code (128 and the signal's number when a signal ended it).
 *
 * A signal that interrupts the session, which the command gets as well when the whole process group
 * does, does not end this process. The command's EXIT trap cannot be left to take the stack down:
 * pnpm passes a signal on that the command got already, and bash ends at a second SIGTERM or SIGHUP
 * before the trap is done, or before it begins. So this process does it, once no process of the
 * session is left, a start that is slow to stop and a removal of the trap among them, and whatever
 * the trap did: a removal of nothing changes nothing, and nobody else starts a smoke stack while
 * this holds the lock. It does so only when the session started the smoke stack, which the start
 * noted (`noteSmokeStart` in stack-lock.mjs).
 *
 * A process that does not end is not cut off: what it starts or removes may go on without it, and
 * would hit the run that got the lock next. This says so at once and then every `everyMs`.
 * @param {string[]} commandLine
 * @param {{ everyMs?: number }} [options]
 */
export function runSession([command = '', ...args], { everyMs = 60_000 } = {}) {
  // A name of this session's own, so that the note of a session that was killed means nothing here.
  const smokeNote = join(tmpdir(), `webarchi-smoke-started-${randomUUID()}`);
  process.on('exit', () => rmSync(smokeNote, { force: true }));
  const env = {
    ...process.env,
    STACK_LOCK_HELD: STACK_LOCK_NAME,
    STACK_LOCK_PID: String(process.pid),
    [SMOKE_NOTE_VARIABLE]: smokeNote,
  };
  const problem = stackLockProblem(env);
  if (problem !== null) {
    say(`the session does not hold the lock, so its command was not started. ${problem}`);
    process.exitCode = 1;
    return;
  }

  let interrupted = false;
  const interrupt = (/** @type {NodeJS.Signals} */ signal) => {
    if (interrupted) {
      return;
    }
    interrupted = true;
    const since = new Date().toISOString().slice(11, 19);
    say(
      `${signal}: the lock stays held until every process of this session has ended and the ` +
        'smoke stack is removed, if the session started it.',
    );
    setInterval(() => {
      say(
        `interrupted at ${since}; the lock is still held, as these processes of the session still ` +
          `run: ${processesOfSession().join(', ')}. End those that hang.`,
      );
    }, everyMs);
  };
  for (const signal of INTERRUPTIONS) {
    process.on(signal, interrupt);
  }

  // A further signal can cut a removal off, so it is tried again.
  let removals = 3;
  const removeSmokeStack = (/** @type {() => void} */ next) => {
    removals -= 1;
    say('removes what is left of the smoke stack that this session started.');
    // In a process group of its own, which a signal to the session does not reach, without this
    // process's output, which nobody may read any more, and with the lock's descriptor, so that the
    // lock stays held over the removal also when this process is killed.
    const removal = spawn(
      process.execPath,
      [join(REPO_ROOT, 'scripts', 'stack.mjs'), 'test', 'down'],
      { env, detached: true, stdio: ['ignore', 'ignore', 'ignore', 9] },
    );
    const ended = (/** @type {boolean} */ removed) => {
      if (removed) {
        rmSync(smokeNote, { force: true });
      } else if (removals === 0) {
        say('could not remove the smoke stack. Run: pnpm stack:session pnpm stack:test:down');
      }
      next();
    };
    removal.on('error', () => ended(false));
    removal.on('exit', (code) => ended(code === 0));
  };
  const end = (/** @type {number} */ exitCode) => {
    if (interrupted && processesOfSession().length > 0) {
      setTimeout(end, 500, exitCode);
    } else if (interrupted && removals > 0 && existsSync(smokeNote)) {
      removeSmokeStack(() => end(exitCode));
    } else {
      process.exit(exitCode);
    }
  };

  const child = spawn(command, args, { stdio: 'inherit', env });
  child.on('error', (error) => {
    say(`"${command}" could not be started: ${error.message}`);
    process.exit('code' in error && error.code === 'ENOENT' ? 127 : 126);
  });
  child.on('exit', (code, signal) => {
    if (signal !== null) {
      // It may have reached the command alone, and its end may be seen here before the signal is.
      interrupt(signal);
    }
    end(signal === null ? (code ?? 1) : 128 + constants.signals[signal]);
  });
}
