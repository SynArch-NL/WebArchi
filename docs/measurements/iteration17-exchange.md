# Iteration 17: the exchange format at the export and the import

The export with `format=exchange` (`GET /api/models/:modelId/export`) reads the whole model as the `.archimate` export does, writes it in the Open Group Exchange Format, and validates it against the format's XSDs before it answers ([ADR-0011](../adr/0011-read-models-over-healthydata.md)). The import of an exchange file (`POST /api/models/import`) validates the file, reads it, and stores the model as an `.archimate` import does. The budgets are the export's for the export (within 0.5 s for a model of Archisurance size, within the hard limit of 10 s at the capacity budget) and the import's for the import (within 5 s for a model of Archisurance size; [development agreements](../development-agreements.md) §9).

## Setup

- **Stack:** a clean `webarchi-smoke` stack (`pnpm stack:test:down && pnpm stack:test:up`), HealthyData `main` `a7c0f3a`, on the development machine, 2026-10-18; the import into a model in a second run on a clean stack the same day, whose exports took 0.17 s (Archisurance, validated) and 4.8 s (the large model).
- **Script:** `pnpm measure:exchange` (`tests/integration/measure-exchange.mjs`): the `.archimate` export, the exchange export, and the exchange export with `validate=false`, five times each, one after the other, for the demo model and for the largest generated model within the capacity budget, which it imports first and deletes afterwards; and the import of Archisurance's exchange file, five times, each into a new model that it deletes again.

## Results

| Model | `.archimate` export | Exchange export, validated | Exchange export, `validate=false` | HealthyData calls |
| --- | --- | --- | --- | --- |
| Archisurance (the demo model) | 0.17 / 0.19 / 0.32 s | 0.19 / 0.23 / 0.35 s | 0.14 / 0.18 / 0.27 s | 3 |
| The large model (197,051 triples) | 3.34 / 4.18 / 4.65 s | 5.42 / 5.66 / 6.90 s | 3.42 / 4.39 / 5.41 s | 27 |

The durations are the minimum, the median, and the maximum of five. The exchange file of Archisurance has 223,493 bytes, that of the large model 6,369,012.

| Import | min / median / max |
| --- | --- |
| Archisurance's exchange file (223,493 bytes) | 2.33 / 2.88 / 3.00 s |

## The import into a model (workset 6)

| Import into a model | min / median / max |
| --- | --- |
| Archisurance into an empty model | 6.00 / 6.16 / 7.44 s |
| Archisurance into the model it gave, with update (nothing changes) | 0.19 / 0.21 / 0.24 s |

- **Above the import budget of 5 s:** the import into a model writes its about 7,000 new triples through HealthyData's transaction, a dry run and a commit, each with the validation of the change, where the import of a new model writes them once (2.35 s on the same stack, the exchange file of Archisurance). It is the cost of the other large writes of a transaction (the duplicate of a view, the restore of a large delete, a paste of a whole view), which the user accepted above the mutation budget. The reading, the import in memory, and the model checker take about 0.2 s, as the import into itself shows.

## Notes on the export and the new import

- **The budgets are met:** Archisurance exports as an exchange file within 0.35 s of the 0.5 s, the large model within 6.9 s of the 10 s, and Archisurance's exchange file imports within 3.0 s of the 5 s.
- **The validation** takes about 0.04 s for Archisurance and about 1.3 s for the large model, with the schema compiled once in the app-api (`libxml2-wasm`). A first measurement with `xmllint-wasm`, which starts a worker and compiles the schema for every file, took 0.27 s for Archisurance and put its export at 0.55 s, above the budget; the app-api now uses `libxml2-wasm` (commit summary of workset 3).
- **The calls** are those of the `.archimate` export: the model's own triples, its subjects in pages of 1000, and its own triples again, within the bound of ADR-0011.
- **The import** is HealthyData's write and validation of the model's 7,000 triples, as for an `.archimate` file of the same model (1.6 to 2.0 s in iteration 4, with incremental validation); the validation and reading of the file take about 0.1 s.
- **The import of the large model** as `.archimate` took 74 s, as in earlier iterations ([#94](https://github.com/SynArch-NL/WebArchi/issues/94)); its exchange file is not imported here, as that import is the same write.

## The acceptance (workset 13)

A clean smoke stack, HealthyData `main` `a7c0f3a`, 2026-10-18, after the smoke suite and the GUI suite had run on another clean stack; `pnpm measure:exchange` now also measures the CSV export and the templates of worksets 9 to 11.

| Model | `.archimate` export | Exchange export, validated | Exchange export, `validate=false` | CSV export (zip) | HealthyData calls |
| --- | --- | --- | --- | --- | --- |
| Archisurance (the demo model) | 0.11 / 0.14 / 0.20 s | 0.16 / 0.18 / 0.33 s | 0.14 / 0.17 / 0.19 s | 0.12 / 0.13 / 0.15 s | 3 |
| The large model (197,051 triples) | 3.28 / 3.59 / 4.22 s | 4.24 / 4.89 / 5.03 s | 3.30 / 3.60 / 4.11 s | 3.07 / 3.73 / 3.96 s | 27 |

| Write | min / median / max |
| --- | --- |
| Archisurance's exchange file imported as a new model | 2.25 / 2.31 / 2.44 s |
| Archisurance into an empty model | 6.10 / 6.16 / 7.49 s |
| Archisurance into the model it gave, with update | 0.17 / 0.19 / 0.24 s |
| Save As Template of Archisurance, without thumbnails | 2.47 / 2.48 / 2.53 s |
| Save As Template of Archisurance, with 17 thumbnails | 2.46 / 2.56 / 2.58 s |
| A new model from that template | 2.51 / 2.54 / 2.55 s |

| Read | min / median / max |
| --- | --- |
| The download of the template with 17 thumbnails (`.architemplate`) | 0.13 / 0.16 / 0.17 s |

- **Within the budgets:** every export of Archisurance within 0.33 s of the 0.5 s, every export of the large model within 5.1 s of the 10 s, and every write but one within 2.6 s of the 5 s: the import of an exchange file, Save As Template, and a new model from a template each write a whole model once, as an `.archimate` import does.
- **Above the budget:** the import of Archisurance into an empty model, 6.1 to 7.5 s, as in workset 6; accepted by the user on 2026-10-18, as the other large writes of a transaction were (the [ADR index](../adr/README.md#other-decisions), "The import of a model into a model").
- **The thumbnails cost nothing measurable** in the write: 17 PNGs of a few bytes here; the key thumbnail of Archisurance that the web drew in the Playwright flow (453 by 512 pixels) has 33 KB, so a template of its 17 views holds well under 1 MB of thumbnails.

## What follows

- A model at the capacity budget exports as an exchange file within the hard limit, with about 3 s to spare. The validation blocks the app-api's event loop for up to about 1.3 s at the capacity budget; with one user, that stays unnoticed. Should it matter with more users (iteration 20), the validation can run in a worker thread.
