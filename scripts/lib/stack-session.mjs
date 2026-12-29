// A session of the stack lock (docs/testing.md, "CI"): runs its command and holds the lock until that
// command has ended; an interrupted session holds it until every process that it started has ended.
// scripts/stack-lock.sh takes the lock on its descriptor 9 and becomes this process; the command does
// not inherit that descriptor, so a background process, such as a dev server, does not keep the lock
// of a session that ended by itself.

import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { constants } from 'node:os';

import { STACK_LOCK_NAME, stackLockProblem } from './stack-lock.mjs';

/** The signals that end a process by default and that a terminal or a caller sends to a session. */
const INTERRUPTIONS = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']);

const say = (/** @type {string} */ message) => console.error(`stack-lock: ${message}`);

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
 * does, does not end this process: the command's EXIT trap takes the stack down under the lock. It is
 * not passed on, as the command would then get it twice, and bash ends at a second SIGTERM or SIGHUP
 * before its EXIT trap is done, or at the first one while the trap runs. The removal that the trap
 * started then goes on without bash, so an interrupted session ends when none of its processes is
 * left. A process that does not end, such as a teardown that hangs, is not cut off either: what it
 * removes may go on without it, and would hit the run that got the lock next. This says so at once
 * and then every `everyMs`.
 * @param {string[]} commandLine
 * @param {{ everyMs?: number }} [options]
 */
export function runSession([command = '', ...args], { everyMs = 60_000 } = {}) {
  const env = {
    ...process.env,
    STACK_LOCK_HELD: STACK_LOCK_NAME,
    STACK_LOCK_PID: String(process.pid),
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
      `${signal}: the lock stays held until the command (process ${child.pid}) and its teardown ` +
        'have ended, with every process that they started.',
    );
    setInterval(() => {
      say(
        `interrupted at ${since}; the lock is still held, as these processes of the session still ` +
          `run: ${processesOfSession().join(', ')}. If the teardown hangs, end them, then remove ` +
          'what is left: pnpm stack:session pnpm stack:test:down',
      );
    }, everyMs);
  };
  for (const signal of INTERRUPTIONS) {
    process.on(signal, interrupt);
  }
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
    const end = () => {
      if (interrupted && processesOfSession().length > 0) {
        setTimeout(end, 500);
      } else {
        process.exit(signal === null ? (code ?? 1) : 128 + constants.signals[signal]);
      }
    };
    end();
  });
}
