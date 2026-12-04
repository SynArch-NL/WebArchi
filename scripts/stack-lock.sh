#!/usr/bin/env bash
# Holds this repository's stack lock (docs/testing.md, "CI"). One holder at a time. It covers what
# the runs of this repository share on one machine:
#
#   - the smoke stack, from its start to its removal: its fixed host ports, which a local session
#     and a CI job publish alike, and the suites and measurements that use them;
#   - the clone of HealthyData in .cache/healthydata with its state file, which every stack of a
#     checkout is built from: its sync, by a start, update or reset of any stack or by
#     `pnpm healthydata:sync` itself, and the builds that read it;
#   - the start, update, reset and removal (`down`, `destroy`) of the smoke stack and the preview,
#     and of the production stack and the demo where a development machine runs them for a test.
#
# It does not cover: `stop`, `certificate`, `status` and `backup`, which remove nothing and sync
# nothing; the unit tests and the checks, which CI runs under the lock for their load alone; and
# other repositories, whose stacks have other ports and a lock of their own.
#
# The check that stops a path without the lock is scripts/lib/stack-lock.mjs. It takes the lock
# for held when STACK_LOCK_HELD names it and the process in STACK_LOCK_PID, which holds it, still
# runs; both are set here.
#
#   pnpm stack:session <command> [arguments]   a local session: the lock is held while <command> runs
#   bash scripts/stack-lock.sh --ci            a CI step: the lock is held until the job frees it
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

# A session inside a session: the outer one holds the lock, a second flock would wait forever. The
# variable alone does not say so: a background process keeps it after its session has ended, and
# takes the lock itself then.
if [ "${STACK_LOCK_HELD:-}" = "$name" ] && [[ "${STACK_LOCK_PID:-}" =~ ^[1-9][0-9]*$ ]] &&
  kill -0 "$STACK_LOCK_PID" 2>/dev/null; then
  go_on "$@"
fi

if [ "$mode" = ci ] && { [ -z "${RUNNER_TEMP:-}" ] || [ -z "${GITHUB_ENV:-}" ]; }; then
  fail "--ci is for a CI step: RUNNER_TEMP and GITHUB_ENV are not set."
fi

echo "Waiting for the lock since $(date -u +%H:%M:%S)"
if [ "$mode" = session ]; then
  # -o: a background process of the session, such as a dev server, does not keep the lock. flock
  # takes this shell's place and its process ID, and holds the lock until the command has ended.
  export STACK_LOCK_HELD=$name STACK_LOCK_PID=$$
  exec flock -o "$file" "$@"
fi

# Read-only: flock needs no more, and it can neither create nor truncate the file.
exec 9<"$file"
flock 9
echo "Lock acquired at $(date -u +%H:%M:%S)"
# The background process inherits the descriptor, so it holds the lock after this step ends.
nohup sleep infinity >/dev/null 2>&1 &
holder=$!
echo "$holder" >"$RUNNER_TEMP/repository-lock.pid"
{
  echo "STACK_LOCK_HELD=$name"
  echo "STACK_LOCK_PID=$holder"
} >>"$GITHUB_ENV"
