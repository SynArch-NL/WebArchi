# Commit summary: the own review of the error log filter's test wait (#519)

## Scope

The own review of pull request #520 at its first commit. It records the review and changes no code.

## Review and outcome

No finding. All six candidates were refuted.

- **The diagnosis is right, and the race was reproduced.** The reviewer used a standalone harness. It ran the real `infra/docker/web-error-log.sh` on a pipe, in 8 copies beside 32 busy loops. Each round killed the awk and then wrote `/c`.
  - Without the wait, `/c` was lost in 158 of 160 rounds.
  - With the wait for the killed awk, it was lost in none of 160.
  - The cause: a reader that waits in a pipe's read finds the data before it notices its pending signal.
- **No other way loses `/c`.** The loop's shell keeps the pipe open as its reader, so the line stays in the pipe's buffer for the next awk.
- **The state field of `/proc/<pid>/stat` is read correctly.** The pattern runs to the last `) `, which closes the command's name, so names with spaces or parentheses are handled.
- **A zombie reads nothing.** A process closes its files before it becomes one.
- **The test's other steps do not race in the same way.**

## Validation

- The changed test passed 6 of 6 in three runs.
- HealthyData: no stack ran.

## Known limitations

None.
