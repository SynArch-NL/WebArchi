// A session of the stack lock (docs/testing.md, "CI"): runs its command and holds the lock until that
// command has ended, also when the session is interrupted. scripts/stack-lock.sh takes the lock on
// its descriptor 9 and becomes this process; the command does not inherit that descriptor, so a
// background process of the session, such as a dev server, does not keep the lock.

import { spawn } from 'node:child_process';
import { constants } from 'node:os';

import { STACK_LOCK_NAME, stackLockProblem } from './stack-lock.mjs';

/** The signals that end a process by default and that a terminal or a caller sends to a session. */
const INTERRUPTIONS = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']);

const say = (/** @type {string} */ message) => console.error(`stack-lock: ${message}`);

/**
 * Runs the command and ends with its exit code (128 and the signal's number when a signal ended it).
 *
 * A signal that interrupts the session, which the command gets as well when the whole process group
 * does, does not end this process: the command's EXIT trap takes the stack down under the lock. It is
 * not passed on, as the command would then get it twice, and bash ends at a second SIGTERM or SIGHUP
 * before its EXIT trap is done. A command that does not end, such as a teardown that hangs, is not
 * cut off either: what it removes may go on without it, and would hit the run that got the lock
 * next. This says so at once and then every `everyMs`, until it ends.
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
  for (const signal of INTERRUPTIONS) {
    process.on(signal, () => {
      if (interrupted) {
        return;
      }
      interrupted = true;
      const since = new Date().toISOString().slice(11, 19);
      say(
        `${signal}: the lock stays held until the command (process ${child.pid}) has ended, with its teardown.`,
      );
      setInterval(() => {
        say(
          `interrupted at ${since}, and process ${child.pid} still runs, so the lock is still held. ` +
            'If its teardown hangs, end it (a second interruption of pnpm ends all of the session), ' +
            'then remove what is left: pnpm stack:session pnpm stack:test:down',
        );
      }, everyMs);
    });
  }
  const child = spawn(command, args, { stdio: 'inherit', env });
  child.on('error', (error) => {
    say(`"${command}" could not be started: ${error.message}`);
    process.exit('code' in error && error.code === 'ENOENT' ? 127 : 126);
  });
  child.on('exit', (code, signal) => {
    process.exit(signal === null ? (code ?? 1) : 128 + constants.signals[signal]);
  });
}
