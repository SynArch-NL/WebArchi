#!/usr/bin/env bash
# Holds this repository's stack lock: the smoke stack and the preview publish fixed host ports and
# share the checkout of HealthyData (docs/testing.md, "CI").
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

# A session inside a session: the outer one holds the lock, a second flock would wait forever.
if [ "${STACK_LOCK_HELD:-}" = "$name" ]; then
  go_on "$@"
fi

if [ "$mode" = ci ] && { [ -z "${RUNNER_TEMP:-}" ] || [ -z "${GITHUB_ENV:-}" ]; }; then
  fail "--ci is for a CI step: RUNNER_TEMP and GITHUB_ENV are not set."
fi

echo "Waiting for the lock since $(date -u +%H:%M:%S)"
if [ "$mode" = session ]; then
  # -o: a background process of the session, such as a dev server, does not keep the lock.
  export STACK_LOCK_HELD=$name
  exec flock -o "$file" "$@"
fi

# Read-only: flock needs no more, and it can neither create nor truncate the file.
exec 9<"$file"
flock 9
echo "Lock acquired at $(date -u +%H:%M:%S)"
# The background process inherits the descriptor, so it holds the lock after this step ends.
nohup sleep infinity >/dev/null 2>&1 &
echo $! >"$RUNNER_TEMP/repository-lock.pid"
echo "STACK_LOCK_HELD=$name" >>"$GITHUB_ENV"
