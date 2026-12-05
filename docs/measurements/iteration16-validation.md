# Iteration 16: the validation read

The validation read of iteration 16 (`GET /api/models/:modelId/validation`) reads the whole model as the export does and runs the eight checks of `core` on it ([ADR-0011](../adr/0011-read-models-over-healthydata.md)). Its budget is the export's: within 1 s for a model of Archisurance size, and within the hard limit of 10 s of a read at the capacity budget ([development agreements](../development-agreements.md) §9).

## Setup

- **Stack:** a clean `webarchi-smoke` stack (`pnpm stack:test:down && pnpm stack:test:up`), HealthyData `main` `a7c0f3a`, on the development machine, 2026-10-17.
- **Script:** `pnpm measure:validation` (`tests/integration/measure-validation.mjs`): the validation and the export, five times each, one after the other, for the demo model and for the largest generated model within the capacity budget, which it imports first and deletes afterwards.

## Results

| Model | Issues | Validation (min / median / max) | Export (min / median / max) | HealthyData calls |
| --- | --- | --- | --- | --- |
| Archisurance (the demo model) | 72 | 0.20 / 0.23 / 0.50 s | 0.25 / 0.28 / 0.39 s | 3 |
| The large model (197,051 triples) | 4,915 | 4.18 / 4.41 / 5.19 s | 4.22 / 4.59 / 4.74 s | 27 |

- **The budgets are met:** Archisurance validates within 0.5 s of the 1 s, and the large model within 5.2 s of the 10 s.
- **The read dominates:** the validation takes as long as the export, which reads the model the same way and writes the file instead; the checks take 0.3 s on the larger generated model of `core` (`packages/core/test/validator.performance.ts`).
- **The calls:** the model's own triples, its subjects in pages of 1000 (one for Archisurance, 25 for the large model), and its own triples again, within the bound of ADR-0011.
- **The import of the large model** took 83 s, as in earlier iterations ([#94](https://github.com/SynArch-NL/WebArchi/issues/94)).

## What follows

- A model at the capacity budget validates within the hard limit, with about 5 s to spare; a larger dataset is bounded by the capacity budget. A faster read of a whole model (a cache, or a read without the mapping back) is not needed for now.
