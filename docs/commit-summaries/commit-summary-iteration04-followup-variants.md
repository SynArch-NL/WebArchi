# Commit summary: follow-up of iteration 4, accepted ADRs and install variants

## Scope

Workset F1 of the follow-up of iteration 4 records the user's answers at the iteration close (2026-10-09):

- ADR-0008, ADR-0009, and ADR-0010 are accepted.
- The measurement script may use the smoke stack's fixed mutation token, for now.
- `empty` and `demo` become install variants that the user can ask for per stack.

## Main changes

- **ADRs:**
  - ADR-0008 (A), ADR-0009 (B), and ADR-0010 (E) have the status Accepted;
  - the ADR index, development agreements §7 and §12, the development plan (§5 and the result of iteration 4), and the decisions in `docs/todo.md` follow.
- **Mutation token:** `AGENTS.md` and development agreements §2 name the storage measurements (`tests/integration/measure-storage.mjs`) as a user of the smoke stack's fixed test token. The script reads the token from the compose definition and uses it against the smoke stack only. This closes review finding 11 of pull request #5.
- **Install variants:**
  - `scripts/lib/install-profile.mjs` (new) chooses the profile of a stack:
    - `--profile empty|demo`, also written as `--profile=…` or after a literal `--`;
    - the preview keeps the chosen profile in `.cache/preview-install-profile` for later updates, and installs `empty` until one is chosen;
    - the smoke stack always installs `demo`, which its suite needs, and refuses `--profile empty`.
  - `scripts/stack.mjs` passes the profile as `WEBARCHI_INSTALL_PROFILE` and reports which one it installs and why ("flag", "kept", or "default").
  - `infra/docker/docker-compose.preview.yml` takes `WEBARCHI_INSTALL_PROFILE` from that environment, with `empty` as the default.
- **Installer** (`packages/semantic-install/src/install.ts`):
  - the demo model belongs to the installation, through its fixed ID, so under a profile without it a stored demo model is stale;
  - installing `empty` after `demo` therefore removes the demo model in one transaction, with the mutation token;
  - imported models are never part of a profile and stay;
  - the asset state and the demo model are now read at the same time.
- **Tests:**
  - `scripts/lib/install-profile.test.mjs`: the flag forms, the kept and the default profile, a kept file with an unknown profile, and the fixed profile of the smoke stack;
  - `packages/semantic-install/test/install.test.ts`: `empty` removes the demo model only with the token and keeps an imported model, and `demo` brings it back. This replaces the earlier test in which `empty` left the demo model alone.
- **Documentation:**
  - `AGENTS.md`: how to install a variant on the preview;
  - `docs/testing.md`: the install variants;
  - development agreements §4: the profiles as install variants.

## Validation

- `pnpm check`: exit 0 (608 unit and contract tests, plus the performance budgets).
- **Smoke stack**, rebuilt clean at HealthyData `main` `45f1402`:
  - the installation reports "install profile demo (default)";
  - the installer CLI with `--profile empty` and the smoke token removed the demo model, all 7,084 triples, and left the assets;
  - `GET /api/models` was then empty, and `check --profile empty` was current;
  - `pnpm stack:test:up` installed `demo` again (7,084 triples inserted);
  - `pnpm smoke:integration` passes all 22 steps;
  - `node scripts/stack.mjs test up --profile empty` is refused.
- **Preview:** `pnpm stack:preview:update` installs "profile empty (default)" and is current. The data is kept, and the preview now has the new installer.

## Limitations and follow-up

- On the preview, the user asks for a variant, and the agent runs `pnpm stack:preview:update -- --profile demo` or `-- --profile empty`.
- Removing the demo model removes changes made to it. There is no editing yet; once there is, that has to be weighed again.
- Follow-up worksets F2 to F4: the HealthyData improvements, the capacity check of ADR-0010, and the measurements again.
