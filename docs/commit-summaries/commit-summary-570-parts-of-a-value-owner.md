# Commit summary: the owner's answers on the versions of whole values (#570)

The owner answered the three questions of issue #570 on 2026-12-29, all as built:

- A default colour that is chosen while someone else changes the model itself is a conflict.
- An edit right after the user's own Undo or Redo of the model, a concept, or a folder is stored.
- An object that someone else gave back exactly what it held gets the user's next edit of it refused once.

[ADR-0014](../adr/0014-operations-api.md) names the owner's decision at each of the three. No code changed.

## Validation

- `pnpm docs:check` and the format check pass. No test, smoke test, or GUI flow reads these texts.

## Known limitations

Those of the commit summaries of issue #570 before this one stand.
