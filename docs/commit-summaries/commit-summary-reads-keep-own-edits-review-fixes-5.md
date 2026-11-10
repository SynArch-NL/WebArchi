# Commit summary: the fourth round of the second review on the reads that keep the user's own edits

## Scope

The one finding of the second, independent review of pull request #110 (issue #69) on its head `0eaf020`, the reviewer's fourth and last review of this pull request, and the agent's own review of the commit after it, as the agreements ask once a pull request has had its reviews. Checked against the code before it was kept; not refuted; fixed here.

## The review and its outcome

1. **A dropped gesture behind a failed edit without a scene stayed on the screen** (`ViewEditor.tsx`). When an edit without a scene of its own, such as a menu's action, was refused while a later drag waited behind it, the drag was dropped but its movement stayed visible until the next read, and a gesture could start from it meanwhile. The first dropped gesture behind such a failure now takes the engine back to where it started; after a refused gesture, which went back itself, or an outcome that is not known, where nothing goes back, the dropped gestures leave the engine as it is.
2. **The agent's own review of this commit:** read against the paths of `send` (a refused gesture, a refused action, an outcome that is not known, the dropped edits behind each) and the order in which the stack rejects the dropped edits (in the queue's order, before any new gesture of the user). No further finding.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb`: the six flows of `quick-edits.spec.ts`, `diagram-editing.spec.ts`, and `connections.spec.ts`, 25 of 25. The unit tests of the web's views pass, as do `pnpm lint`, `pnpm format:check`, and the typecheck. The other suites ran on the commits before; this one changes what happens to a dropped gesture's scene.

## Limitations and follow-up

- A flow of a refused action with a drag behind it is for issue #107, with the other refusal flows.
