# Commit summary: iteration 1, English repository documentation and todo file

## Scope

A change in the way of working, requested by the user: all repository content is in English (the conversation with the user may stay in Dutch). All existing documentation, code comments, and descriptions were translated. A `docs/todo.md` file was introduced as the single resume point after interruptions.

## Main changes

### Language rule

- `AGENTS.md` (new section "Language") and `docs/development-agreements.md` §5: all repository content is in English, including documentation, code, comments, identifiers, API fields and descriptions, commit messages, commit summaries, ADRs, and `docs/todo.md`. Conversation with the user may be in Dutch.
- The previous rule ("documentation in Dutch") is replaced.

### Progress file

- `docs/todo.md` (new): current iteration and branch, worksets with status, open decisions and actions for the user, the next step, and a backlog of known follow-up work.
- `AGENTS.md` (new section "Progress and resuming work") and `docs/development-agreements.md` §11: update `docs/todo.md` at the start and end of every workset, commit it with that workset, and when resuming read it first and check `git status`.
- `docs/development-agreements.md` §14 now contains the short per-iteration prompt and the resume prompt.

### Translated and renamed documents

| Before | After |
| --- | --- |
| `docs/ontwikkelafspraken.md` | `docs/development-agreements.md` |
| `docs/technologiekeuze.md` | `docs/technology-choices.md` |
| `docs/archi-analyse.md` | `docs/archi-analysis.md` |
| `docs/ontwikkelplan.md` | `docs/development-plan.md` |
| `docs/adr/0001-archi-bron-als-submodule.md` | `docs/adr/0001-archi-source-as-submodule.md` |
| `docs/commit-summary-iteration00-repo-opzet.md` | `docs/commit-summary-iteration00-repo-setup.md` |
| `docs/commit-summary-iteration01-ontwikkelplan.md` | `docs/commit-summary-iteration01-development-plan.md` |

Translated in place: `AGENTS.md`, `README.md`, `docs/testing.md`, `docs/adr/README.md`, `docs/adr/0002-pnpm-workspaces.md`, `docs/commit-summary-iteration00-app-api-env-namespace.md`, and `docs/commit-summary-iteration01-health-test-cold-start.md`.

The earlier commit summaries were translated on the user's explicit instruction. Their content is unchanged apart from the language and the file references, which now point to the new names.

The Dutch strategy codes in the Archi analysis (G/P/H/V/U/N) are replaced by the English words generate, port, rebuild, improve, defer, and drop. The reading guide of the analysis is now numbered §0, so the reference from the development plan resolves.

### Factual corrections made during translation

- `docs/technology-choices.md` §3 still said the draw2d router and anchors would be ported directly. Since the analysis in this iteration, that is no longer correct: draw2d is EPL-2.0 and its behaviour is reimplemented, not copied. The table and text now say so.
- `docs/development-agreements.md` §9 said the performance budgets are calibrated in iteration 2. In the development plan, that happens in iteration 4 (storage spike); the reference is corrected.
- `README.md` said shared packages start in iteration 1; in the development plan they start in iteration 2.

### Code and configuration comments

Translated to English, without functional change:

- the header comments of `scripts/stack.mjs`, `scripts/lib/healthydata.mjs`, `scripts/healthydata-sync.mjs`, `scripts/healthydata-check.mjs`, and `tests/integration/smoke-suite.mjs`;
- the comments in both compose files, `infra/docker/healthydata.Dockerfile`, `apps/web/Dockerfile`, `.github/workflows/ci.yml`, `.gitignore`, `.gitattributes`, and `.prettierignore`;
- the rule comments in `.dependency-cruiser.cjs`;
- the `description` of the root, `app-api`, and `web` package manifests, and the OpenAPI description of the app-api.

References to the renamed documents in code comments were updated.

## Affected Archi sources

None.

## Validation

- A search for Dutch words in all tracked files (documentation, code, and configuration) finds no Dutch text.
- All relative links in the Markdown files point to existing files.
- `git diff --check`: no whitespace errors.
- `pnpm check` (typecheck, lint, formatting, depcruise, test 34/34): passed.
- **Smoke tests:** not affected. Only comments, descriptions, and documentation changed; the smoke suite does not check the OpenAPI description.
- **Preview:** updated with `pnpm stack:preview:update`, because the OpenAPI description of the app-api changed. HealthyData commit `e4bbfa1` (`origin/main`).

## Limitations and follow-up

- The GitHub repository description and the descriptions of pull requests #1 and #2 are still in Dutch. They live outside the repository and have not been changed.
