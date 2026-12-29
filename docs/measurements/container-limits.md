# What the containers of a stack take

The measurement behind the default limits of the containers (#319, [ADR-0018](../adr/0018-production-stack.md); the settings are in `infra/docker/README.md`, "What a container may take"). A limit that is too tight stops a container, so every default is chosen above the most that a container took under the largest load that the capacity of a dataset allows.

## Setup

- **Stack:** a clean `webarchi-smoke` stack, Trilibre `main` `fd524bf`, WebArchi `main` `0719439d`, 2026-12-29, without any limit ("With the limits" below has the session with them), on a machine with 16 processors and 46 GiB of memory, in a rootless Docker with cgroup v2.
- **At rest:** a preview that had run for hours to weeks with light use: its containers' own peaks since their start.
- **What is read:** the kernel's own counters of each container's cgroup, four times a second from the host, so that the services that run once are caught too. `memory.peak` is the most that a container took, with the page cache; "held" is the part that the kernel could not give back (process memory, shared memory, and its own structures); `pids.peak` counts processes and threads.
- **The load,** one step after the other: the smoke suite; then the largest generated model within the capacity budget (197,051 triples), imported; the audit of the whole dataset; the exports as `.archimate` and as the exchange format, validated; the validation of the model; four of those exchange exports at once; a generated view of the element with the most relationships, with every connection; an import into the large model, its undo, and its redo, which each replace the whole model; the import of a model of 593,000 triples, which is read and then refused, once and nine times at once; a dump of the database as production's backup makes it; and the delete of the large model.

A long-running container answers the same numbers itself:

```bash
docker exec webarchi-smoke-app-api-1 cat /sys/fs/cgroup/memory.peak /sys/fs/cgroup/pids.peak
```

## Memory

In MiB. The defaults of the last column are what the measurement led to.

| Service | At rest, `memory.peak` | Smoke suite, held | Whole load, held | Whole load, `memory.peak` | Default |
| --- | --- | --- | --- | --- | --- |
| `app-api` | 368 | 753 | 1,894 | 1,969 | 5 GiB, 2.6 times |
| `healthydata-api` (Trilibre) | 144 | 1,135 | 2,130 | 2,149 | 5 GiB, 2.4 times |
| `healthydata-postgres` | 195 | 134 | 221 | 639 | 2 GiB, 3.2 times |
| `semantic-install` (a first installation, with the demo model) | – | 219 | 219 | 220 | 1 GiB, 4.7 times |
| `ca` | 88 | 107 | 116 | 121 | 512 MiB, 4.2 times |
| `web` | 21 | 21 | 23 | 28 | 512 MiB, 18 times |
| A certificate sidecar, the largest | 38 | 19 | 19 | 25 | 512 MiB, 13 times |
| `web-acme` (the preview alone) | 51 | – | – | – | 512 MiB, 10 times |
| `mailpit`, `oidc-mock` (the smoke stack alone) | – | 29, 49 | 29, 49 | 35, 54 | 512 MiB, 9 times |

`ca-fingerprint` and `healthydata-schema` ended before a reading could catch them; they run one command of the images of `ca` and `healthydata-postgres` each.

- **The app-api's peak** came with the undo and the redo of the import into the large model, whose content travels in the request. Its main process took 1,333 MiB, the process that reads files 717 MiB, and the one that lays out views 707 MiB, not all at the same moment. Four exports at once took 1,329 MiB together.
- **Trilibre's peak** came with the reads of the large model after its import: 1,683 MiB for its main process and 831 MiB for the process that validates.
- **PostgreSQL** held 221 MiB; the rest of its peak is the page cache.
- **Nothing was swapped,** and no container was near the memory of the machine.

## Node's heap

A container's limit that is lower than what Node allows its heap ends the process without a word. Node reads the limit itself, so no option has to follow it. Measured with Node 24.22 and 22.24 in a cgroup with the limit:

| Limit | 512 MiB | 1 GiB | 2 GiB | 4 GiB | 8 GiB | 20 GiB | none, 46 GiB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Heap that Node 24 allows (MiB) | 259 | 560 | 1,120 | 2,240 | 2,240 | 4,288 | 4,288 |
| Heap that Node 22 allows (MiB) | 259 | 524 | 1,048 | 2,096 | – | – | 4,144 |

The other processes get their heap from the code or a setting: 1,024 MiB for the reading of files (`READ_MEMORY_MB`), 512 MiB for the layout of a view (`LAYOUT_MEMORY_MB`), and 2,048 MiB for Trilibre's validation (`SHACL_WORKER_MAX_OLD_GENERATION_MB`). Together with the main process that is 3,776 MiB in the app-api's container and at most 4,288 MiB in Trilibre's. A limit of 5 GiB holds each sum, so the process that needs too much ends at its own heap, which it says in the log.

## Processes and threads

The most in one container was 40, in a certificate sidecar of the preview; under the load the app-api had 33 and PostgreSQL 28. nginx starts a worker per processor, and the CA and the sidecars grow with the processors too. The default of 512 is some twelve times the most measured.

## Logs

The log files of the same preview, whose driver kept everything:

| Container | Size | Since | A day |
| --- | --- | --- | --- |
| `ca` | 176.5 MB | 26 days | 6.8 MB |
| `app-api` | 1.8 MB | 4 hours | 10 MB |
| All others | at most 33 kB each | hours to 26 days | – |

Both come from the health checks, which ask every five seconds. With five files of 20 MB the app-api's log reaches back some ten days without use, and the CA's two weeks.

## With the limits

The same session again, on a clean `webarchi-smoke` stack with the default limits (WebArchi `5824f922`, Trilibre `fd524bf`). All 174 smoke steps passed, every step of the load gave the same answers in about the same time (the import of the large model in 32.9 s, against 36.6 s before), and no container met a limit. The most that a container took, in MiB:

| Service | `memory.peak` | Held | Limit |
| --- | --- | --- | --- |
| `app-api` | 1,958 | 1,926 | 5,120 |
| `healthydata-api` (Trilibre) | 2,003 | 1,993 | 5,120 |
| `healthydata-postgres` | 591 | 219 | 2,048 |
| `semantic-install` | 162 | 160 | 1,024 |
| Each of the others | at most 52 | at most 50 | 512 |

Node allowed its heap 2,240 MiB in the app-api's container and 2,096 MiB in Trilibre's.

After the load, the limits were met on purpose, in the web's container:

- **Memory:** a second process that took all it could was ended by the kernel at 512 MiB. The web went on and answered, `memory.events` counted `oom_kill 1`, and `docker inspect` gave `OOMKilled` as true, although the container had not stopped.
- **Processes:** at 512 the next one did not start (`can't fork: Resource temporarily unavailable`), and the web answered all the while.
- **The log:** after 900,000 lines, some 230 MB, there were five files, four of 20 MB and the current one, and `docker logs` showed the last 351,000 lines, those of all five.
- **Not measured:** a main process that the kernel ends, and Docker starting its container again. The smoke stack restarts nothing.
