# Commit summary: iteration 4, the storage decisions A, B, and E

## Scope

Workset 11 of iteration 4: decisions A (diagram storage), B (current state or history), and E (models per dataset), recorded as ADRs on the measurements of workset 10. The workset also calibrates the performance budgets in the development agreements §9.

The ADRs have the status `Proposed`. The user accepts or changes them at the iteration close. The code already works as they describe, so nothing changes in the code.

## Main changes

- **[ADR-0008](../adr/0008-diagram-storage.md), decision A: diagrams stay triples**, as ADR-0007 maps them.
  - Geometry and style as a compact literal would save about 15 % of the triples of a model, and every write would still validate the whole dataset.
  - The literal would lose SHACL checks and single-attribute changes, and would give the mapping a second format.
- **[ADR-0009](../adr/0009-current-state-with-provenance.md), decision B: the current state, with provenance as the last change.**
  - The model's last change is replaced in each transaction, instead of being appended as a log.
  - The validated dataset keeps no change log and no versions: every stored triple makes every later write slower and uses the shared capacity.
  - Model versions stay a separate feature, likely as `.archimate` exports outside that dataset.
  - The predicates of the last change are fixed with the first mutation contract and decision H.
- **[ADR-0010](../adr/0010-models-per-dataset.md), decision E: several models per dataset, within a budget of 120,000 triples.**
  - The budget leaves room below the measured memory limit of about 160,000.
  - One instance per model would not meet the mutation budget on its own (2.4 s with only the assets and Archisurance), and would cost an instance, a database, and an asset installation per model.
  - E is revisited before the editing phase, together with HealthyData's validation.
- **Development agreements:**
  - §3: the measured cost of SHACL over the whole dataset, and the SQL parameter limit that HealthyData pull request #21 removed.
  - §7: provenance as the last change, without a log in the dataset.
  - §9: calibrated budgets (reads, imports, the capacity budget). The editor mutation below 1 s is marked as not met; meeting it requires HealthyData work and is a precondition for the editing phase.
  - §12: A, B, and E proposed, with their ADRs.
- **Other documentation:**
  - `docs/development-plan.md` §5: A, B, and E proposed, E revisited before M2.
  - `docs/adr/README.md`: the three ADRs.
  - `docs/measurements/iteration04-storage.md`: links to the ADRs.
  - `docs/todo.md`: workset 11 done, the ADRs under "Waiting for the user", and the iteration close as the next step.

## Validation

- `pnpm check`: exit 0. This workset changes documentation only.
- The figures in the ADRs and budgets come from `docs/measurements/iteration04-storage.md` (HealthyData `main` `45f1402`). The triple breakdown of Archisurance (bounds 996, bendpoints 296, styles 234 of 7,082 triples) was recounted with `modelToTriples`.
- No smoke run: no code, contract, or fixture changes, and the existing smoke tests are not affected.
- No preview update: no app-api, web, or semantic data changes.

## Limitations and follow-up

- The ADRs need the user's acceptance.
- Follow-up work that the ADRs name:
  - the app-api's capacity check against the budget of 120,000 triples instead of 250,000;
  - a generic count of stored triples in HealthyData;
  - the predicates of the last change;
  - the HealthyData improvements that the editor mutation budget needs.
- The budgets come from one development machine. CI does not enforce them; the smoke suite keeps its hard limits of 10 s per read and 30 s per import.
