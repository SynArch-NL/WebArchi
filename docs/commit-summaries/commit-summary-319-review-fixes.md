# Commit summary: the review fixes of the limits on the containers (#319)

## Scope

The fixes of the agent's own review of pull request #670, the first of issue #319, on `feat/319-limits-of-the-containers`. Thirteen findings were left after the refutation (four P2, nine P3). All thirteen are fixed.

## Changes

- **The heap of a main process did not follow the memory** (a-1). Node takes 2 GiB of heap under every limit from 4 GiB to under 15 GiB, so a higher `MEMORY_APP_API` or `MEMORY_HEALTHYDATA_API` changed nothing, and the margin of Trilibre's main process was 1.25 times what it had been measured to take. `mainHeapMb` (`scripts/lib/container-limits.mjs`) now derives the heap from the memory: what the heaps of the container's other processes and 1 GiB leave of it, and at least half. The scripts hand it to Compose beside the memory, and the four compose files give it as `NODE_OPTIONS`. Trilibre's default memory is 6 GiB, not 5. The heaps are 2,560 MiB (app-api) and 3,072 MiB (Trilibre), 1.9 and 1.8 times the most measured. The ADR, the README, and the measurement have the rule, the margin per process, and what changes on a host with 15 GiB or more.
- **No test held that the limits of production and the demo reach Compose** (a-2). `stack-command.test.mjs` runs an update of the preview, production, and the demo with a settings file, and compares every limit and heap that Compose is handed. A stand-in for `git status` gives production and the demo the clean checkout that they ask for.
- **The least memory was 64 MiB for every service** (a-3). Each setting has its own: 1 GiB for the app-api and for Trilibre, 512 MiB for the installer, and 256 MiB for PostgreSQL and for the others, with what each took to start and install in the measurement.
- **The decision was not in the index** (a-4). It has a row in `docs/adr/README.md`.
- **The host's own log driver** (a-5). The README and the ADR say that the driver and options of the compose files take its place, and that no setting changes the driver.
- **The limits from which the kernel may end a process first** (a-6) were too low. With the rule above that is every value below the default, which the README says instead of the two numbers.
- **The text to look for in the log** (a-7). The README has a table: the main processes, the reading of files and the layout, and the validation each have their own.
- **A slip of the unit was taken** (a-8). A memory is at most 128 GiB and the size of a log file 1 GiB, so `5000g` is refused. The message names the setting, the value, and the bounds.
- **What follows at a limit** (a-9). The README's table has PostgreSQL's main process, with its certificate sidecar, and the mailed codes and the counts of the limits on signing in, which go with the app-api.
- **The smoke stack does start its certificate sidecars again** (a-10). Corrected in the README, in the measurement, and in `commit-summary-319-limits-of-the-containers.md`, which held the same wrong sentence.
- **A rollback to a commit without the limits** (a-11). `docs/testing.md`, "Production stack", says that their lines come out of the settings file first.
- **No test held which service a setting is for** (a-12). `container-limits.test.mjs` ties each variable of a memory and a heap to its service in all four files.
- **Where the defaults are** (a-13). The README says that the four services with a memory of their own have it at the service.

`layout.test.ts` of the app-api now runs its layout beyond the memory with a larger heap in `NODE_OPTIONS`, as the stacks have it: the process of a layout or a reading keeps its own limit.

No part of Archi is ported.

## Validation

- **Node in a cgroup with a limit**, 24.24.0 as in the app-api's image and 22.24.0 as in Trilibre's: the heap by itself under eleven limits, with the option at the values of the rule, and of a process with a flag of its own under the option. The numbers are in the measurement.
- **The app-api in a cgroup** of 5 GiB, 1 GiB, 512 MiB, and 256 MiB, without a Trilibre to read from: it started, read the demo model, and laid out a view in all but the last.
- **`pnpm check`:** passed, with 9,108 tests in 462 files and the 32 of the performance budgets.
- **The tests themselves:** 12 changes that undo a part of this one, each of which failed at least one test: the limits of production and the demo not handed on, the memory or the heap of two services exchanged in all four files, the option left out, another default for a heap or for a memory, the heap not handed on, no lower bound of half, no most, the old least, a larger heap for the reading of files, and no flag for the processes that the app-api starts.
- **Not run:** the smoke suite and the GUI suite, which run in the pull request's CI, with Trilibre at the `main` of that moment. The load of the measurement was not repeated with the larger heaps, and neither the preview, production, nor the demo was started with the new files.

## Known limitations and follow-up

- The 1 GiB beside the heaps is reasoned from what single processes took outside theirs. No load was measured that fills every heap of a container at once.
- The heap of the validation, a value of the compose files, and the two constants of the app-api are repeated in `container-limits.mjs`; a test fails when one of them changes.
- Issue #319 stays open for the rights of the containers and the versions of the base images.
