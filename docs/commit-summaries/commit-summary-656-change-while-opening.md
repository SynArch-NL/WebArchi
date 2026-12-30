# Commit summary: a change that someone else makes while a model opens shows (#656)

Closes #656.

## Scope

The first reads of a model that opens, of the model, its tree, and a view, are made beside one another. When someone else changed the model between them, the read of the model could hold that change and the others not. The `hello` of the event stream then named the change that the tab had with the model, so nothing was read again, and the view or the tree went on showing the state from before.

Now each answer says which last change it holds, and the first reads are compared by it. When they do not hold the same one, everything is read again at once, whether the stream is open yet or not. A model that nobody changes is read once, as before.

The comparable places of the issue, in both shells: a second view, a folder, or the properties, read for the first time while the stream is not open yet, begin once the tab knows a change. They hold that one at least, and the next `hello` finds what came after it, as since #586. A test holds it with a folder, after a stream that was refused.

## Main changes

- **The app-api** names in every conditional read of a model the last change that the answer holds, in the header `x-webarchi-last-change`, also with a `304`. It comes from the model's own triples that the check of each read asks for already (`one-state.ts`, `reader.ts`), so no read makes a call more. It is that of the state from which the read, or its repeat, began, so it holds also when writes interrupted both attempts. A shell on another origin may read it (CORS), and the description of the `hello` in the OpenAPI document names it.
- **`apps/web/src/api/modelEvents.ts`** hands what each answer to a read of the open model holds to whoever follows that model, with when the read began.
- **`apps/web/src/editing/knownChange.ts`** has the rule in one place: the first answer makes its change known, and a read that began before that has to hold the same one. `EditingContext.tsx` has everything read again when one does not, by the way that a `hello` with another change takes.
- ADR-0019 has the rule and its header, and one limitation less; ADR-0011 names the header beside the `ETag`; `docs/testing.md` the smoke step that reads it.

Both shells have it, as the open model around them holds the editing and the stream.

## Choices

- **A header on the conditional reads,** as nothing in the answers told it: only the model and the validation have a last change, and the `ETag` cannot be compared between two addresses. Not chosen: the last change in the body of every read, which changes the contract of seventeen routes; and the time of the last change against that of the reads, as an edit takes its time before it is stored and the clocks differ.
- **Everything is read again when the first reads differ, and at once.** Not chosen: only the reads with the older change, which needs what each query holds beside what the tab knows, for what is one read of the open workbench in a rare moment; and to wait for the `hello`, which can take minutes to come, and which can also have come before the last of the first reads.
- **The later of the two changes is known then, by their times.** Two edits stored at the same moment can have them the other way round. The next `hello` then differs, and everything is read once more; nothing is missed.

No Archi source was ported. Deviation from Archi: none; Archi has one user per model.

## Tests

- `changeWhileOpening.test.tsx` (new), in both shells over the app: the view and the tree answered before a change of someone else and the model after it; a view answered last, from before the change, with the `hello` before it and after it; a folder read for the first time after the stream was refused; and a model that nobody changes, whose reads are each made once in whatever order they are answered, also one that was never changed.
- `knownChange.test.ts`: the rule by itself, with an own edit while a first read is under way, and with two changes whose times lie the other way round. `modelEvents.test.ts`: what is told of an answer, and of which not.
- `conditional-reads.test.ts`: all eighteen reads name the last change, in full and as `304`; a read that was repeated, one that settled on no state, and one that fails. `one-state.test.ts` and `cors.test.ts` follow.
- The smoke step of the event streams reads the header through the web's address, and the small app of its own test (`scripts/lib/model-events.test.mjs`) answers it. The mutant of `one-state.ts` in `scripts/lib/mutants.mjs` names the line as it is now, and is killed.

Without the comparison in the web, or without the header handed on to it, the six tests of the first two kinds in `changeWhileOpening.test.tsx` fail. Each of these changes makes at least one test fail too: a later read compared as well; an own edit taken for a missed change; the change known always or never replaced; the reads all taken for later ones; and in the app-api the change after the read in place of the one before it, or the header left out of a `304` or a repeated read.

## Validation

- `pnpm check` passes on all but the numbers in this section: 476 test files, 9,837 tests passed and 4 skipped, and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps, and the two GUI flows of `live-updates.spec.ts`. After it only the list of mutants, the test of the smoke steps, and this summary changed.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and the comparison with Archi's images, as nothing is drawn in another way. No GUI flow stores a change between the first reads: the component tests hold it, with held answers.

## Known limitations and follow-up

- An answer to one of the first reads that holds an own edit, and arrives before the answer to that edit, has everything read again once. Nothing is missed or lost by it.
