# 0009. Current state with provenance, no history in the dataset

- Status: Accepted (by the user on 2026-10-09)
- Date: 2026-10-09
- Decides: development agreements §12-B, on the measurements of iteration 4 ([measurements/iteration04-storage.md](../measurements/iteration04-storage.md))
- Builds on: [ADR-0007](0007-rdf-mapping-of-models.md) (provenance of a stored model)

## Context

Decision B asked whether the dataset holds the current state of a model, changed through `POST /triples/transaction` with a provenance log, or append-only versions per change. The recommendation was the current state for diagram geometry, with explicit model versions or snapshots as a separate feature.

Workset 10 measured on HealthyData `main` `45f1402`:

- **Every write validates the whole dataset**, so every stored triple makes every later write of every model slower. The audit takes 0.8 s at 31,000 triples and 7.8 s at 147,000, and the cost grows faster than the dataset.
- **The practical capacity is about 160,000 triples per dataset.**
- **A small change costs three validations of the whole dataset:** 2.4 s next to the profile and one model.

An editing session produces hundreds to thousands of changes. Each version or log entry adds resources and triples: at least an activity with its actor and time, and for versions also the changed values.

## Options

1. **Mutable current state**, changed through `/triples/transaction`, with provenance.
2. **Append-only versions per change.**

## Decision

Option 1, with provenance that is replaced rather than appended. The dataset holds no history.

- **The current state only.** A process action deletes and inserts the triples it changes in one transaction, and the dataset holds the model as it is now.
- **Provenance as the last change, not as a log.**
  - The model resource keeps its import provenance (ADR-0007): `prov:wasAttributedTo`, `prov:generatedAtTime`, and `dcterms:source`.
  - Every mutation also records who changed the model and when, as the model's last change. The same transaction replaces that record, so it does not grow.
  - The predicates of the last change are fixed with the first mutation contract (the editing iterations), together with decision H (the actor).
- **No change log or versions in the validated dataset.** Either one would grow with every edit, slow every later write down, and use up the shared capacity. A full change log, if one is needed, belongs in a store outside the validated dataset, and is decided with H.
- **Model versions or snapshots** stay a separate, explicit feature (as recommended for B). Their likely form is an `.archimate` export per version, stored outside the dataset that is validated on every write. That is decided when the feature is planned.

## Consequences

- Undo and redo stay a client-side command stack whose undo is a new, inverse process action (development agreements §7). The dataset cannot be rolled back to an earlier version.
- Concurrent changes are detected by HealthyData's `expectedStateHash` over the touched subjects. The app-api reports a stale hash as 409.
- The size of a dataset depends only on the models in it, not on how often they were changed. The capacity budget (development agreements §9) can therefore be expressed in model triples.
