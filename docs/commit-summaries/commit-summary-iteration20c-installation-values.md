# Commit summary: iteration 20c, the installation's own values out of Git

## Scope

The user's request of 2026-11-02, after reading pull request #48: no information specific to the user's installation in the repository, the variables of the installation in files outside Git, and no such information in pull request texts. On `email-login` in pull request #48, in one commit with the review fixes of that pull request, whose files it shares.

## Changes

- `scripts/lib/preview-settings.mjs` (new) and its test: the preview's own settings in `.cache/preview-settings` (git-ignored): `WEB_NAME`, the preview's DNS name, which an update requires, and `WEB_TRUSTED_PROXY`, the proxies in front of its web (empty: none); `WEBARCHI_PREVIEW_WEB_NAME` and `WEBARCHI_WEB_TRUSTED_PROXY` in the environment win; every key once, unknown keys refused; without a name, an action that does not start the preview (stop, down) takes `preview.invalid`.
- `scripts/lib/preview-web.mjs`: no default name any more (it named one installation); `previewWebName` reads the settings. `scripts/stack.mjs`: the settings once per action, the name for the web and the mail, the proxies for the web. `infra/docker/docker-compose.preview.yml`: `WEBARCHI_WEB_TRUSTED_PROXY` from the variable instead of a fixed address.
- The living documents with placeholders instead of the installation's values: `AGENTS.md` (with the rule "The installation's own values stay out of Git"), `README.md`, `docs/testing.md` (the settings file, the publication behind a proxy, the certificate's delegation, the Microsoft 365 steps), `infra/docker/README.md`, `docs/development-agreements.md`, `docs/end-user-authentication-plan.md`, `docs/development-plan.md`, ADR-0016 and ADR-0017 (their notes), `docs/todo.md`, the rollout's summary, and comments of the compose file and the ACME script. The installation's own steps and values are in `.cache/preview-notes.md` (git-ignored) on the host.
- Test data with the names of RFC 2606 (`example.org`, `preview.example.org`) and documentation addresses (`192.0.2.0/24`) instead of the installation's: `scripts/lib/preview-mail.test.mjs`, `scripts/lib/web-config.test.mjs`, `apps/app-api/test/trust-proxy.test.ts`; `scripts/lib/preview-web.test.mjs` for the name without a default.
- On the host, outside Git: `.cache/preview-settings` with the installation's name and proxy, so that the preview's next update keeps them, and `.cache/preview-notes.md`.

Kept, as no installation's values: the RDF namespace `https://synarch.nl/…` (ADR-0005), the compose networks and their addresses, the smoke stack's documented non-secrets, and deSEC as the ACME sidecar's supported DNS provider. Not changed: the commit summaries of earlier worksets, which are records (`AGENTS.md`), and the merged history; the pull request asks for a squash merge, so that this branch's first commit, which still holds values of the installation, stays out of `main`.

## Archi sources

None.

## Validation

- `pnpm check` (generation, typecheck, lint, format, depcruise, 2658 unit tests in 235 files, 10 performance tests): clean, with the review fixes of #48.
- `pnpm stack:preview:update` on HealthyData `7a96e79`: the preview took its name and its proxy from `.cache/preview-settings` and serves as before (the web `200` with its certificate verified for the name, the session `401` without one, nginx's `real-ip.conf` and HSTS host as before, the app-api ready); its data kept.
- A search of the tracked files outside the commit summaries for the installation's names, addresses, tenant, application, and the host's paths under `~/ops`: none left but the RDF namespace and the compose networks' own addresses. (Corrected after the review of this commit: the search missed the development checkout's paths in `AGENTS.md` and the agreements, which `commit-summary-iteration20c-installation-values-review-fixes.md` removes.)
- Not run: the smoke suite and the GUI tests locally, as the smoke stack's compose file and environment are unchanged; CI runs them.

## Known limitations and follow-up

- The history of `main` and the texts of merged pull requests still hold values of the installation from before this request; GitHub keeps the earlier versions of an edited text visible to the repository's members.
- The ACME sidecar supports deSEC only; another DNS provider of lego would be a setting of its own.
