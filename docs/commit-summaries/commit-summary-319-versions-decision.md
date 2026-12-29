# Commit summary: the owner's choices on the versions of the base images (#319)

Records the owner's answers of 2026-12-29 to the two questions that pull request #673 raised. Documents only: the pull request built what the owner chose.

## Decisions

1. **How one learns that the base images need an update.** Chosen: as built, the daily run of CI fails when a pin is behind and the last update of the pins was four weeks ago or longer. A newer build of the same version counts as behind. Not chosen: a longer time, or the commands alone.
2. **Trilibre's own image.** Chosen: it is pinned in Trilibre's repository, by a request there (SynArch-NL/Trilibre#352), and this pull request goes on meanwhile. Not chosen: a pin from this repository, or none.

## Changes

- ADR-0018, the section "On which images a stack stands": both decisions with what was not chosen.
- `docs/adr/README.md`: the row of the versions of the images.
- `infra/docker/README.md`, "The base images": what the pins do not hold.

## Validation

- `pnpm docs:check` and Prettier. No code, test, or configuration changed since the full check and the smoke run that `commit-summary-319-versions-review-fixes.md` names.

## Known limitations

- Until the request is done, Trilibre's image is built on a base image that follows a tag.
