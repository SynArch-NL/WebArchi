# Commit summary: iteration 9, the demo model is kept

## Scope

Workset 5 of iteration 9 (the model edits API), on the branch `iteration09`. The user decided on 2026-10-11 that the demo model is installed only when it is missing, so that edits to it are kept (ADR-0014). Until now, every update of the preview under the profile `demo` restored it to its file.

## Main changes

**`packages/semantic-install/src/install.ts`:**

- **A stored demo model is kept.** It counts as stored when its model resource has its class (`mdl:Model`). The profile `demo` then keeps it as it is, edits and the last change included: nothing is missing, nothing is stale.
- **The demo model is installed from its file only when it is missing.** Resources of the demo model without its model resource are remnants: they are stale and replaced, and the file's model is installed.
- **`InstallationState.demoModelKept`** says so. The report reads "kept as stored, N triples; it is installed from its file only when it is missing".
- **Unchanged:**
  - another profile still removes a stored demo model;
  - switching to `empty` and back to `demo` therefore installs it again from its file;
  - stale assets are still replaced.

**A stored demo model is no longer migrated by an installation.** When a new mapping needs other triples, it is migrated as an imported model would be, as an explicit step (`AGENTS.md`). New shapes that an older demo model would break make the replacement of the assets fail with HealthyData's violations, as they would for an imported model.

**Documentation:**

- `AGENTS.md` and `docs/testing.md`: the install variant `demo` keeps the demo model, and how to restore it.

## Tests

`packages/semantic-install/test/install.test.ts`:

- **An older demo model is kept as stored:** its other name and a property that the mapping no longer writes stay, and only the stale triple of the assets is replaced. This replaces the test that expected the demo model to be replaced.
- **An edit of the demo model survives a repeated installation,** which writes nothing.
- **Remnants of a demo model without its model resource** are replaced, and the file's demo model is installed.

The fake of HealthyData can remove a triple, as another client would.

## Validation

- **`pnpm check`:** passed with 1066 tests and the 6 performance budgets.
- **Integration smoke:** 51/51 steps (17,114 asset triples, 7,084 of the demo model), on a smoke stack rebuilt from clean. The step "the installation profile demo is current" passes: on a clean stack the demo model is installed from its file, and kept from then on.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept. Its installer reports "demo model: kept as stored, 7084 triples", so from now on edits to the demo model of the preview survive an update.
- **HealthyData:** `main` `a323979`.
