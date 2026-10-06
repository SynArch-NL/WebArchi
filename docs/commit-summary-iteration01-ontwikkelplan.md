# Commit-samenvatting: iteratie 1, analyse van Archi en ontwikkelplan

## Scope

Een gedetailleerd ontwikkelplan voor WebArchi, gebaseerd op een analyse van de Archi-broncode. Uitgangspunt: Archi is de functionele referentie. Per functie is beoordeeld of de code (data, algoritme of gedrag) wordt overgenomen of dat WebArchi het bewust anders implementeert. Er is geen code gewijzigd.

## Werkwijze van de analyse

Bestudeerd in de submodule `archi-master/` (upstream `fbfa447`):

- **Omvang per plug-in:** 23 plug-ins, ±155.000 niet-lege regels Java.
- **Functionele oppervlakte:** de bijdragen in alle `plugin.xml`-bestanden (views, editors, commando's, voorkeurenpagina's, eigenschappen-tabs, extension points). Daarnaast de klasseninventaris per package van de editor en het model, de 96 help-onderwerpen en de 110 hint-pagina's.
- **Het domeinmodel uit `archimate.ecore`:** klassen, attributen, referenties en standaardwaarden, de feature-sleutels en de enumeraties (access type, tekstpositie en -uitlijning, de lijn- en pijl-bitmask).
- **Kernalgoritmes, in de bron gelezen:**
  - `RelationshipsMatrix` en `ArchimateModelUtils` (relatieregels inclusief junctions);
  - `ViewpointManager`/`Viewpoint`;
  - `DiagramModelUtils` (bounds, de bendpointformule, verborgen geneste verbindingen);
  - `ui/textrender` (de grammatica van labelexpressies);
  - `CopySnapshot` (plak-semantiek), `GenerateViewCommand`, `DeleteCommandHandler`;
  - `ModelChecker` en de compatibiliteitsregels;
  - `UUIDFactory` en `ArchiveManager`.
- **Uitwisselingsformaten:** `.archimate`-serialisatie, het archief, het exchange format, CSV, templates en het HTML-rapport.
- **Tests en testdata** per testplug-in, als bron van testgevallen.
- **De Archi-command-line** als mogelijk testorakel.
- **Licenties:** Archi (MIT), draw2d/GEF (EPL-2.0, externe afhankelijkheid) en de Open Group-XSD's.

## Belangrijkste wijzigingen

- **`docs/archi-analyse.md` (nieuw):**
  - de architectuur van Archi en de vertaling naar WebArchi;
  - het domeinmodel en de standaardwaarden;
  - kernalgoritmes met verdict;
  - bestandsformaten;
  - de UI-inventaris;
  - de tests van Archi;
  - Archi als testorakel;
  - licenties en herkomst;
  - de overnamestrategie per onderdeel: G(enereren), P(orten), H(erbouwen), V(erbeteren), U(itstellen), N(iet), gekoppeld aan iteraties.
- **`docs/ontwikkelplan.md` (nieuw):**
  - uitgangspunten;
  - vier mijlpalen: Viewer na iteratie 8, Editor-MVP na 14, Archi-pariteit na 19, Samenwerken na 22;
  - een afhankelijkheidsschema;
  - iteraties 2 tot en met 22, elk met doel, inhoud, Archi-bronnen, acceptatie, tests, afhankelijkheden en omvang;
  - beslismomenten voor alle open besluiten;
  - de ontwerprichting voor het domeinmodel in RDF;
  - teststrategie, werkwijze per iteratie, risico's, en wat buiten scope valt.
- **`docs/ontwikkelafspraken.md`:**
  - §13 verwijst nu naar het ontwikkelplan in plaats van naar een eigen, verouderde iteratielijst;
  - §12 verwijst naar de beslismomenten in het plan;
  - het aantal relatieregels is gecorrigeerd naar de werkelijke 11.569 toegestane combinaties.
- **`AGENTS.md`:**
  - werkregel dat Archi de functionele referentie is en dat per functie bewust een overnamestrategie wordt gekozen;
  - verbod op het kopiëren of vertalen van EPL-code (draw2d/GEF);
  - verwijzingen naar het plan en de analyse.
- **`README.md`:** status bijgewerkt naar iteratie 1, roadmap op basis van de mijlpalen, en de nieuwe documenten in het documentatieoverzicht.

## Geraakte Archi-bronnen

Alleen bestudeerd, niets geporteerd. De belangrijkste bronnen staan per onderwerp in `docs/archi-analyse.md`.

## Validatie

- `git diff --check`: geen whitespacefouten.
- `pnpm check` (typecheck, lint, formattering, depcruise, test): de eerste run had één time-out in `apps/app-api/test/health.test.ts`, terwijl de machine zwaar belast was. Twee herhalingen waren volledig groen (34/34). Deze werkset raakt geen code; de oorzaak in de testopzet is in een aparte werkset opgelost (`commit-summary-iteration01-health-test-cold-start.md`).
- De getallen in de documenten zijn rechtstreeks uit de bron geteld:
  - regels per plug-in;
  - 61 elementtypen en 11 relatietypen;
  - 62 bronconcepten, 3.844 bron/doel-combinaties en 11.569 toegestane relaties;
  - 25 viewpoints;
  - 104 figuurklassen;
  - 110 hint-pagina's.
- **Smoke-tests:** niet geraakt; dit is een documentatiewijziging zonder gedragsimpact. **Preview:** geen update nodig, want app-api, web, contracten en data zijn ongewijzigd.

## Beperkingen en vervolgwerk

- Het plan is een voorstel. De besluiten D (relatieregels als data plus afdwinging in de app-api) en NS (RDF-namespaces) vallen bij de start van iteratie 2.
- Het "alles-erin"-referentiemodel (iteratie 3) vraagt een Archi 5.x-desktopinstallatie (besluit R). Hetzelfde geldt voor de referentie-uitvoer via de Archi-command-line (iteraties 8 en 17).
- De omvang per iteratie is uitgedrukt in werksets, niet in tijd. Na iteratie 2 kan de schatting worden gekalibreerd.
- De licentievoorwaarden van de Open Group-XSD's moeten worden gecontroleerd vóór herdistributie (iteratie 17).
