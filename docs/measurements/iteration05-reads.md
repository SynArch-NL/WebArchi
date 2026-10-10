# Read measurements, iteration 5

The read routes of [ADR-0011](../adr/0011-read-models-over-healthydata.md), measured with `pnpm measure:reads` (`tests/integration/measure-reads.mjs`, `docs/testing.md`) on a clean `webarchi-smoke` stack.

## Setup

- **The stack:** HealthyData `main` `a896b3c`, with incremental validation and a worker heap of 2048 MB.
- **The models:**
  - the demo model (Archisurance: 26 folders, 296 concepts, 17 views);
  - the largest generated model within the capacity budget of ADR-0010, which has 197,051 triples (189 folders, 9,900 concepts, 132 views of 40 objects) and imported in 90.5 s next to the demo model.
- **The development machine:** the same as in the measurements of iteration 4.
- **The reads:**
  - one route at a time;
  - the duration as the client sees it;
  - the HealthyData calls as `Server-Timing` reports them.
- **The sample of concepts:** 60 concepts, the 30 with the most relations and every k-th of the rest.

Two runs: the first with the read layer of workset 5, the second after the change below.

## Results

**Archisurance** (second run):

| Route | Reads | Median | 95th percentile | Maximum | Calls |
| --- | ---: | ---: | ---: | ---: | --- |
| a folder of the tree | 26 | 51 ms | 112 ms | 124 ms | 2–7 |
| a concept | 60 | 16 ms | 39 ms | 43 ms | 2–3 |
| its relations | 60 | 18 ms | 32 ms | 52 ms | 3 |
| the views that use it | 60 | 26 ms | 41 ms | 46 ms | 3–5 |
| a view | 17 | 63 ms | 99 ms | 99 ms | 5–8 |
| search on names (143 matches) | 1 | | | 337 ms | 26 |
| search on documentation and properties | 1 | | | 203 ms | 25 |
| search on one concept type | 1 | | | 78 ms | 4 |

**The large model, 197,051 triples** (second run):

| Route | Reads | Median | 95th percentile | Maximum | Calls |
| --- | ---: | ---: | ---: | ---: | --- |
| a folder of the tree | 189 | 67 ms | 621 ms | 1,163 ms | 2–35 |
| the largest folder (360 relationships) | 1 | | | 692 ms | 16 |
| a concept | 60 | 19 ms | 37 ms | 46 ms | 2–3 |
| its relations | 60 | 29 ms | 46 ms | 50 ms | 3 |
| the views that use it | 60 | 24 ms | 40 ms | 42 ms | 3–4 |
| a view (85 components at most) | 132 | 99 ms | 183 ms | 296 ms | 6–7 |
| search on names (3,646 matches) | 1 | | | 4,419 ms | 173 |
| search on documentation and properties (2,134 matches) | 1 | | | 3,954 ms | 187 |
| search on one concept type | 1 | | | 128 ms | 6 |

## What the first run showed, and the change

In the first run, the search on the large model took 21.4 s on names and 15.6 s on documentation and properties, above the hard limit of 10 s for a read. A folder of 360 relationships took 1.7 s.

The cause was paging. HealthyData pages a subject search one page of 100 subjects at a time, so a search over many subjects is a chain of calls:

- the class group of all 6,600 relationships took 66 pages in a row;
- the lookups of the relationship ends by Archi ID and of the use in views sent one set of thousands of objects, and paged that in a row too.

The change, in `apps/app-api/src/models/reader.ts`:

- a set of objects is searched in chunks of 200, in parallel;
- the search reads the relationships per type;
- at most 12 searches of one read run at the same time.

| Large model | First run | Second run |
| --- | ---: | ---: |
| search on names | 21,377 ms | 4,419 ms |
| search on documentation and properties | 15,560 ms | 3,954 ms |
| the largest folder | 1,701 ms | 692 ms |
| folders, 95th percentile | 1,310 ms | 621 ms |

For Archisurance the search makes more calls (26 instead of 17) and takes 337 ms instead of 217 ms; the other routes did not change.

## Conclusions

- **Reads that do not depend on the size of the model:** a concept, its relations, and the views that use it take at most about 50 ms, at both sizes.
- **The opening of a view:** at most 0.3 s, well within the budget of 2 s, also with 85 components in a model of 197,051 triples.
- **The model tree:** a folder takes a median of about 0.07 s at both sizes. In the large model, a folder with hundreds of relationships or with 20 subfolders takes up to about 1.2 s.
- **The search:** below 0.4 s for Archisurance, and about 4 s for a model at the capacity budget. That is within the hard limit, but slow next to Archi's local filter. An index of names in the app-api or a text search in HealthyData would make it fast; both are follow-up work.
- **Budgets:** the development agreements §9 hold the budgets calibrated on these numbers.
