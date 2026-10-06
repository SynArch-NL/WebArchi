# 0001. Archi-broncode als git-submodule op een vaste upstream-commit

- Status: Aanvaard
- Datum: 2026-10-06
- Lost op: open beslissing J uit [ontwikkelafspraken.md](../ontwikkelafspraken.md) §12

## Context

WebArchi port Archi naar het web. De Archi-broncode dient als read-only referentie voor model, gedrag en notatie. Generatoren lezen ook direct uit de Archi-bronbestanden (`archimate.ecore`, `relationships.xml`, `viewpoints.xml`). Daarom moet vastliggen welke Archi-versie de referentie is, en moet die versie in CI beschikbaar zijn.

De bron was aangeleverd als zip-download (`archi-master/`, 2.857 bestanden, ±50 MB met 43 jars) zonder commit-hash. Een vergelijking per blob-hash liet zien dat alle 2.857 bestanden identiek zijn aan upstream-commit [`fbfa447`](https://github.com/archimatetool/archi/commit/fbfa4474c414477ce88257c956999fb9efdf9e69) van `archimatetool/archi` (2026-10-02, "Set default image upscale preference to true and rename helper method", versie `5.10.0-SNAPSHOT`). Alleen bestandsrechten verschilden.

## Opties

1. **De zip-kopie in de repo opnemen.** Eenvoudig, maar 50 MB inclusief jars in de eigen historie, en de upstream-versie blijft impliciet.
2. **Buiten versiebeheer houden** (`.gitignore`) met een downloadscript. Geen bloat, maar de pin staat dan in een script in plaats van in git.
3. **Git-submodule op een vaste upstream-commit.** Standaard git-mechanisme: de pin staat zichtbaar in de boom, en clones en CI halen exact die versie op.

## Besluit

Optie 3. `archi-master/` is een shallow submodule op `https://github.com/archimatetool/archi.git`, vastgezet op `fbfa4474c414477ce88257c956999fb9efdf9e69`. De mapnaam blijft `archi-master`, zodat alle verwijzingen in de documentatie geldig blijven.

## Gevolgen

- Een nieuwe clone gebruikt `git clone --recurse-submodules` of daarna `git submodule update --init`.
- Een andere Archi-versie kiezen is een bewuste wijziging: submodule-commit bijwerken, generatoren opnieuw draaien, en de verschillen in de commit-samenvatting benoemen.
- De Archi-code wordt nooit binnen de submodule aangepast. dependency-cruiser verbiedt imports uit `archi-master/`.
- CI-jobs die Archi-bronbestanden nodig hebben (vanaf iteratie 1), checken de submodule mee uit.
- De oorspronkelijke zip-kopie is niet meer nodig; de inhoud is identiek aan de submodule.
