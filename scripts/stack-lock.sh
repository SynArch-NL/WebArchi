#!/usr/bin/env bash
# Holds this repository's stack lock (docs/testing.md, "CI"). One holder at a time. It covers what
# the runs of this repository share on one machine:
#
#   - the smoke stack's fixed host ports, which a local session and a CI job publish alike: the
#     start and the removal of the smoke stack, and the suites and measurements that reach its ports;
#   - the clone of Trilibre in .cache/healthydata, which every stack of a checkout is built from:
#     its sync by itself (`pnpm healthydata:sync`), and the start, update and reset of the smoke
#     stack and the preview, which sync it, and of the production stack and the demo where a
#     development machine runs them for a test;
#   - the containers of the preview, which a `down` or `destroy` would remove under an update.
#
# The check that stops these paths without the lock is scripts/lib/stack-lock.mjs. The holder is one
# process that keeps the lock file open as its descriptor 9 for as long as it lives, and
# STACK_LOCK_PID names it: the check looks at that descriptor, so it needs Linux's /proc, and a
# process that outlived its session no longer passes. STACK_LOCK_HELD, the lock's name, is what the
# versions of this script before issue #369 read.
#
# It does not cover: `stop`, `certificate`, `status`, `backup` and `clear-limits`, which remove
# nothing and sync nothing; the unit tests and the checks, which CI runs under the lock for their
# load alone; and other repositories, whose stacks have other ports and a lock of their own.
#
#   pnpm stack:session <command> [arguments]   a local session: the lock is held until <command> ended
#   bash scripts/stack-lock.sh --ci            a CI step: the lock is held until the job frees it
#
# The holder of a session is scripts/stack-session.mjs, which this script becomes: an interrupted
# session holds the lock until its command, with the teardown in its EXIT trap, has ended, and every
# process that they started.
#
# STACK_LOCK_DIR names the folder with the lock file. `none` means no lock: nothing else uses these
# ports. Without a value the script stops, unless the job has a GitHub-hosted runner to itself.
set -euo pipefail

name=webarchi.lock

fail() {
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::error::$1"
  else
    echo "stack-lock: $1" >&2
  fi
  exit 1
}

mode=session
if [ "${1:-}" = --ci ]; then
  mode=ci
  shift
fi
if [ "${1:-}" = -- ]; then
  shift
fi
if [ "$mode" = session ] && [ $# -eq 0 ]; then
  fail "usage: pnpm stack:session <command> [arguments]"
fi

# Goes on without taking the lock.
go_on() {
  if [ "$mode" = session ]; then
    exec "$@"
  fi
  exit 0
}

directory=${STACK_LOCK_DIR:-}
if [ -z "$directory" ]; then
  if [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ]; then
    go_on "$@"
  fi
  fail "STACK_LOCK_DIR is not set. Set it to the folder with $name, or to none if nothing else uses this repository's ports."
fi
if [ "$directory" = none ]; then
  go_on "$@"
fi

file=$directory/$name
if [ ! -f "$file" ] || [ ! -r "$file" ]; then
  fail "$file is missing or not readable. It is provided for this script, which never creates it."
fi

# The commands of a session may run in another folder than this one.
directory=$(CDPATH='' cd -- "$directory" && pwd)
file=$directory/$name
export STACK_LOCK_DIR=$directory

# A session inside a session: the outer one holds the lock, and waiting for it would last for ever.
# An outer session of a version before issue #369 names no holder; the check then refuses what needs
# the lock. When the holder has ended, this takes the lock anew.
if [ "${STACK_LOCK_HELD:-}" = "$name" ] &&
  { [ -z "${STACK_LOCK_PID:-}" ] || [ "/proc/$STACK_LOCK_PID/fd/9" -ef "$file" ]; }; then
  go_on "$@"
fi

if [ "$mode" = ci ] && { [ -z "${RUNNER_TEMP:-}" ] || [ -z "${GITHUB_ENV:-}" ]; }; then
  fail "--ci is for a CI step: RUNNER_TEMP and GITHUB_ENV are not set."
fi

echo "Waiting for the lock since $(date -u +%H:%M:%S)"
# Read-only: flock needs no more, and it can neither create nor truncate the file.
exec 9<"$file"
flock 9
if [ "$mode" = session ]; then
  # The same process, so the lock stays held.
  exec node "$(dirname "$0")/stack-session.mjs" "$@"
fi
echo "Lock acquired at $(date -u +%H:%M:%S)"
# The background process inherits the descriptor, so it holds the lock after this step ends.
nohup sleep infinity >/dev/null 2>&1 &
holder=$!
echo "$holder" >"$RUNNER_TEMP/repository-lock.pid"
{
  echo "STACK_LOCK_HELD=$name"
  echo "STACK_LOCK_PID=$holder"
  echo "STACK_LOCK_DIR=$directory"
} >>"$GITHUB_ENV"
