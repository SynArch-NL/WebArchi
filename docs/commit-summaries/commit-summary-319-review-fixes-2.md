# Commit summary: the second review of the limits on the containers (#319)

Refs #319.

## Scope

The findings of the second review of pull request #670, which looked at what the first fixes changed: three P3, all fixed. No limit, setting, or stack changes.

## The findings

1. **The preview refuses the settings of the limits on an older commit too.** `docs/testing.md` named production and the demo alone.
2. **A comment said that no engine option of the app-api reaches the processes that it starts** (`apps/app-api/src/work-process.ts`). Its `NODE_OPTIONS` does, as the environment is passed on; the memory limit that such a process is started with wins from it.
3. **The test held the setting of a limit for the memory and the heap alone.** `container-limits.test.mjs` now ties the log and the number of processes to their variables too, for every service of the four files.

No part of Archi is ported.

## Validation

- A number of processes by the variable of the log files, at a service that only the preview has, passed the test before and fails it now.
- `pnpm check` runs on the merged tree before the pull request is marked ready.
- The smoke suite and the GUI suite run in the pull request's CI, with Trilibre at the `main` of that moment.
