# The first edit after the app-api starts (#76, #112)

The analysis of the performance plan saw the first edit after an import take about 0.75 s on the smoke stack, against 0.12 s for the edits after it (`docs/performance-plan.md`, section 2, F10; #76). The preview's baseline saw the first write of a session take 788 ms in the app-api, against 102 ms in HealthyData (`performance-preview-baseline.md`; #112). This report names the cause, which both share, and measures its removal.

## How it was measured

- **The stack:** `webarchi-smoke`, rebuilt from clean for each run, with HealthyData `main` `f6071c6`. Before: the app-api of `main` at `9e5e9fc`. After: the same with the change of #76 and #112.
- **A probe outside Git,** against the app-api, as the smoke stack's admin with a bearer token. It ran in two parts:
  1. It imports a copy of Archisurance and moves one object of its Layered View four times (`setBounds`). After 35 s, past the 30-second cache of the user, it moves the object twice more. It then signs in anew and moves it twice in that new session.
  2. It imports two copies, A and B, and moves an object of A, then one of B. It then imports a third copy, C, and moves one of its objects.
- Each answer's time was taken at the client, beside its `Server-Timing`: the HealthyData calls and their time, and the request's total in the app-api.

## Where the time went

| The edit | Total in the app-api | In HealthyData (calls) |
| --- | ---: | ---: |
| The first after the import | 768 ms | 136 ms (6) |
| The second, third, and fourth | 118 to 134 ms | 116 to 131 ms (6) |
| After 35 s, the same session | 175 ms | 172 ms (8) |
| The first of a new session | 138 ms | 136 ms (6) |
| The first `setBounds` of the app-api, in the second part (on A) | 619 ms | 133 ms (6) |
| The first of model B, then the first after importing C | 110 and 126 ms | 108 and 124 ms (6) |

Neither the import, nor a model's first edit, nor a new session, nor the user's cache makes an edit slow: only the first edit that the app-api answers since it started does. About 0.5 to 0.6 s of it is spent in the app-api, not in HealthyData.

## The cause

The answer of an applied operation (`OperationResult`) carries the inverse operation, typed as the union of every operation of the contract, compound operations with their own union inside. Fastify writes an answer with its response schema's serializer, fast-json-stringify. For a union, that serializer picks the branch by validating the value with ajv, and ajv compiles each of those validators at its first use.

Serializing one `OperationResult` with the contract's schema, outside the stack:
- building the serializer: 33 ms;
- the first answer: 613 ms;
- the second and third: 0 ms.

Making the serializer try every branch at start does not cover the unions inside the branches. After such a warm-up, a `setBounds` still took 120 ms, and a compound 138 ms.

## The change

The two routes that answer with an operation's result, `POST /api/models/:modelId/operations` and `POST /api/models/:modelId/import`, write it with `JSON.stringify`, past the schema's serializer. The schema still describes the answer, for the OpenAPI document and the generated client. The schema's serializer also left out what the schema does not name, so the tests hold every answer of an operation to the contract with no property beyond it: a compiled check of `OperationResult` whose objects allow no other property (`expectExactResult`), at every operation of the app-api's tests. A property that a client adds to its own operation may come back to that client in the inverse.

The first refusal of a conflict (`409`) still goes through the schema's serializer, whose union of targets costs 19 ms at its first use and nothing after it.

## After the change

| The edit | Total in the app-api | In HealthyData (calls) |
| --- | ---: | ---: |
| The first after the import | 202 ms | 142 ms (6) |
| The second, third, and fourth | 110 to 121 ms | 108 to 119 ms (6) |
| The first of a new session | 128 ms | 126 ms (6) |

The first edit takes 202 ms against a median of 115 ms for the next ones, within twice that median (#112's criterion). The 60 ms that the first still costs in the app-api is its first run of the operation's code.
