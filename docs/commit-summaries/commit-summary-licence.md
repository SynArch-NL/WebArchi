# Commit summary: WebArchi is licensed under AGPL-3.0-only

Closes #82.

## Scope

The repository had no licence. The owner chose the GNU Affero General Public License, version 3 only: nobody may make a closed product of WebArchi, while anyone may host it and sell the service around it. This workset records the decision and applies it to the repository; it changes no code, test, or behaviour.

## Changes

- **`LICENSE`:** the text of the AGPL-3.0 as the Free Software Foundation publishes it (`https://www.gnu.org/licenses/agpl-3.0.txt`), unchanged.
- **ADR-0023** (`docs/adr/0023-licence.md`) and its row in the index: the context, the seven options, why the AGPL and not the EUPL, why `-only`, how the production dependencies fit (elkjs under its `GPL-3.0-or-later` option, DOMPurify under either of its licences), the rule for a new dependency's licence, and what a publication asks beyond the licence.
- **The 16 `package.json` files** (the root, the apps, the packages, and the GUI tests): `"license": "AGPL-3.0-only"`. They stay `private`.
- **`README.md`:** the section on licences names WebArchi's licence instead of saying that none is decided.
- **`THIRD_PARTY_NOTICES.md`:** its introduction says that WebArchi is under the AGPL and that the derived parts keep their own licences.

## Validation

- `pnpm check`: green but for one web test, which fails now and then independent of this change (#521): 5776 of 5777 tests passed; run alone, the failing one passed in 24 of 25 runs, 14 of them on `main`, whose code this branch does not change (generators, typecheck, lint, format, architecture rules, and documents all green).
- `LICENSE` equals the published text byte for byte (SHA-256 `0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0`), and holds only printable ASCII.
- The licences of the production dependencies were listed with `pnpm -r licenses list --prod`; ADR-0023 names them.
- No stack test was run, so no HealthyData commit applies: no smoke test, round-trip test, GUI test, frozen drawing, runtime contract, or preview is affected, as only documents and the metadata of the packages change.

## Known limitations

- What a publication asks beyond the licence (ADR-0023, Consequences: a link to the source in the interface, a grant for contributions from others, a storage backend that others can run, and the product name of issue #81) is not part of this issue. Apart from the name, none has an issue yet; they were reported to the owner and become issues at the owner's word.
- No source file carries a licence header: `LICENSE`, the `license` fields, and the README state the licence for the whole repository.
