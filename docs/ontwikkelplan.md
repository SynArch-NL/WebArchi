# Ontwikkelplan WebArchi

Status: voorstel van 2026-10-06 (iteratie 1). Het plan wordt bijgewerkt aan het eind van iedere iteratie, en bij ieder genomen besluit uit §5.

Dit plan beschrijft hoe WebArchi van technische basis (iteratie 0) uitgroeit tot een webversie van Archi met centrale opslag in HealthyData. Het bouwt op:

- [archi-analyse.md](archi-analyse.md): wat Archi doet, hoe, en per onderdeel de overnamestrategie (G/P/H/V/U/N);
- [ontwikkelafspraken.md](ontwikkelafspraken.md): architectuur, werkwijze, testen en omgevingen;
- [technologiekeuze.md](technologiekeuze.md): taal en tools.

## 1. Uitgangspunten van het plan

1. **Archi is de functionele referentie, niet het technische sjabloon.** Per functie bekijken we de Archi-code: wat doet het, waarom, en welke randgevallen worden afgevangen. Daarna kiezen we bewust tussen genereren, porten, herbouwen of verbeteren (archi-analyse §0). Een port gebeurt alleen bij pure, goed testbare logica: relatieregels, labelexpressies, geometrie, importcompatibiliteit en validatiecontroles.
2. **Compatibiliteit eerst.** Elk model dat Archi 5.x kan openen, moet WebArchi kunnen importeren en ongewijzigd terug exporteren. Dat wordt vanaf iteratie 3 met round-trip-tests bewaakt en geldt daarna als regressie-eis voor iedere iteratie.
3. **Data-first.** Iedere functie volgt de volgorde semantiek → app-api-contract → tests → GUI-slice (ontwikkelafspraken §4).
4. **Waardevolle tussenresultaten.** Het plan levert eerst een *viewer* op (Archi-modellen bekijken en delen in de browser), daarna een *editor*, daarna *pariteit* met Archi, en tot slot *samenwerken*.
5. **Spikes vóór vastleggen.** De onzekerste keuzes (opslaggranulariteit, diagram-engine) worden vroeg met metingen beslist, vóórdat er veel code op leunt.

## 2. Mijlpalen

| Mijlpaal | Na iteratie | Wat een gebruiker kan |
| --- | --- | --- |
| **M1: Viewer** | 8 | Een `.archimate`-model importeren, de modelboom en eigenschappen doorbladeren, alle views getrouw bekijken in ArchiMate-notatie, views als SVG/PNG exporteren, en het model ongewijzigd terug exporteren naar `.archimate` |
| **M2: Editor-MVP** | 14 | Modellen en views volledig bewerken in de browser: elementen, relaties volgens de regels, opmaak, labelexpressies, kopiëren/plakken en undo/redo. Gelijktijdige wijzigingen worden als conflict herkend. |
| **M3: Archi-pariteit** | 19 | Specialisaties, validator, Open Group Exchange Format, CSV, model importeren, templates en visualiser. Sketch en Canvas na een expliciet besluit. |
| **M4: Samenwerken en productie** | 22 | Gebruikers en rechten, gelijktijdig werken met historie, prestaties bij grote modellen, toegankelijkheid en meertaligheid, productiehosting |

## 3. Overzicht van iteraties

```mermaid
flowchart LR
  i2["2 Semantische basis<br/>en regels"] --> i3["3 .archimate-I/O<br/>en referentiemodellen"]
  i3 --> i4["4 RDF-mapping en<br/>opslagspike (A, B, E)"]
  i4 --> i5["5 Readmodels en<br/>modelbibliotheek"]
  i3 --> i6["6 Spike diagram-engine<br/>en notatie (C)"]
  i5 --> i7["7 Werkplek, modelboom,<br/>eigenschappen"]
  i6 --> i8["8 View-rendering<br/>volledig"]
  i7 --> i8
  i8 --> M1(("M1 Viewer"))
  i5 --> i9["9 Modelbewerkingen-API"]
  i9 --> i10["10 Bewerken in boom<br/>en eigenschappen"]
  M1 --> i11["11 Diagrambewerking"]
  i10 --> i11
  i11 --> i12["12 Verbindingen<br/>en ARM"]
  i12 --> i13["13 Opmaak en<br/>presentatie"]
  i13 --> i14["14 Kopiëren, plakken,<br/>genereren, zoeken"]
  i14 --> M2(("M2 Editor-MVP"))
  M2 --> i15["15 Specialisaties<br/>en afbeeldingen"]
  M2 --> i16["16 Validator"]
  M2 --> i17["17 Uitwisseling"]
  M2 --> i18["18 Visualiser<br/>en delen"]
  i15 --> i19["19 Sketch en Canvas<br/>(besluit)"]
  i16 --> M3(("M3 Pariteit"))
  i17 --> M3
  i18 --> M3
  i19 --> M3
  M3 --> i20["20 Gebruikers en rechten"]
  i20 --> i21["21 Gelijktijdig werken<br/>en historie"]
  i21 --> i22["22 Productierijp"]
  i22 --> M4(("M4 Samenwerken"))
```

**Omvang per iteratie**, in werksets (een werkset = één commit met commit-samenvatting):

| Maat | Werksets |
| --- | --- |
| S | 1–3 |
| M | 4–8 |
| L | 9–15 |
| XL | meer dan 15; wordt opgesplitst zodra het detailontwerp er is |

Iteraties op parallelle takken van het schema (bijvoorbeeld 6 naast 4–5) kunnen tegelijk lopen als er capaciteit is.

## 4. Iteraties

Elke iteratie hieronder volgt hetzelfde stramien:

- **Doel**
- **Inhoud**
- **Archi-bronnen** die bestudeerd worden; de strategie per onderdeel staat in archi-analyse §10
- **Acceptatie**
- **Tests**
- **Afhankelijk van**
- **Omvang**

Aan het begin van een iteratie wordt de inhoud verfijnd tot werksets. Voor schermen gebeurt dat volgens het GUI-sliceprotocol (ontwikkelafspraken §11).

### Fase A: Fundament

#### Iteratie 2: Semantische basis en ArchiMate-regels

- **Doel:** het ArchiMate-metamodel, de relatieregels en de viewpoints als data en als isomorfe TypeScript-code, gegenereerd uit Archi.
- **Inhoud:**
  - **Generator** (`scripts/`) die uit de Archi-bronbestanden afleidt:
    - de concepttypen en hun indeling in lagen en categorieën, met de volgorde uit `ArchimateModelUtils.get*Classes()`;
    - de attributen per klasse (bron: `archimate.ecore`);
    - de relatiematrix en de viewpoints (bronnen: `relationships.xml`, `relationships-keys.xml`, `viewpoints.xml`).

    De uitvoer is tweeledig: gegenereerde TS-tabellen in `packages/core`, en TTL-assets in `packages/semantic-install`. Een CI-check controleert dat de gegenereerde uitvoer actueel is.
  - **`packages/core`:**
    - geport: `isValidRelationship` en `isValidRelationshipStart` met de junction-regels, `getValidRelationships`, `hasDirectRelationship`, `ViewpointManager.isAllowedConcept` en de recursieve controle op verbindingen;
    - ID-generatie in Archi-stijl.
  - **RDF-vocabulaire:** namespaces en klassenstructuur (ontwerp in §6), met SHACL-shapes voor de structurele regels: verplichte velden, cardinaliteit, datatypen en toegestane enumeraties.
  - **Installatie:** profielen `empty` en `demo` (`demo` krijgt pas inhoud in iteratie 4), plus de capabilitycheck `SHACL Core 1.0`.
  - **Contractcatalogus:** route `GET /api/metamodel` met concepttypen, relatieregels en viewpoints, gelezen uit OneDB.
- **Archi-bronnen:** `model/archimate.ecore`, `model/relationships.xml`, `model/relationships-keys.xml`, `model/viewpoints.xml`, `util/RelationshipsMatrix.java`, `util/ArchimateModelUtils.java`, `viewpoints/*.java`, `util/UUIDFactory.java`.
- **Acceptatie:**
  - Alle 3.844 bron/doel-combinaties uit `relationships.xml`, samen 11.569 toegestane relaties, zijn via `core` opvraagbaar en gelijk aan de bron.
  - De junction-gevallen uit `ArchimateModelUtilsTests` slagen.
  - Alle 25 viewpoints, met hun collecties, zijn gelijk aan de bron.
  - `pnpm stack:test:up` installeert het profiel `empty`, waarna `POST /validation/dataset` conform is.
  - Een smoke-test controleert `GET /api/metamodel`.
- **Tests:**
  - unit: tabelgedreven tests tegen de XML-bronnen en de vertaalde testgevallen van Archi;
  - property-based: iedere geldige relatie uit de matrix wordt geaccepteerd, ieder ongeldig type geweigerd;
  - smoke: installatie en metamodel-route.
- **Afhankelijk van:** iteratie 0.
- **Omvang:** M.
- **Besluiten bij start:** D (relatieregels als data, afgedwongen in de app-api) en de RDF-namespaces (§6), elk als ADR.

#### Iteratie 3: `.archimate`-import/export en referentiemodellen

- **Doel:** Archi-bestanden verliesvrij inlezen en terugschrijven, volledig los van de opslag (puur en isomorf, in `packages/archimate-io`).
- **Inhoud:**
  - **In-memory modeltypen** in `core`: model, map, concept, view, diagramobject, verbinding, bendpoint, profiel, property en feature. Onbekende features worden generiek bewaard.
  - **Parser** voor `.archimate`:
    - streaming XML (saxes);
    - `xsi:type`-mapping;
    - `targetConnections`;
    - archief-zip met `images/`.
  - **Compatibiliteit en integriteit bij het inlezen:**
    - port van de vijf compatibiliteitsregels (oudere modelversies naar 5.0.0);
    - port van de `ModelChecker`, waarvan het rapport bij de import wordt teruggegeven.
  - **Deterministische serializer:** vaste attribuut- en elementvolgorde, zodat diffs stabiel zijn.
  - **Canonieke vergelijking** van twee modellen, als semantische gelijkheid in plaats van XML-tekstgelijkheid.
  - **Referentiemodellen (fixtures):**
    - de testmodellen uit `archi-master/tests` (Archisurance, `compatibility_test1..3`, `testmodel1`, `model_zipped`, `testCopySnapshot`, `testDeleteHandler`, `testFindReplace`);
    - een nieuw "alles-erin"-model met specialisaties en afbeeldingen, alle figuurtypen, features, legenda's, groepen, notities, view-referenties, junctions, verbindingen naar verbindingen, bendpoints, Manhattan-routing, viewpoints en labelexpressies. Gemaakt met Archi 5.x (vraagt Archi desktop; zie §5, besluitpunt R).
  - **Gegenereerd groot model** voor prestatietests.
- **Archi-bronnen:** `ArchimateResourceFactory`, `ArchimateXMLProcessor`, `ArchiveManager`, `model/compatibility/**`, `ModelChecker`, `ModelVersion`; tests `ArchiveManagerTests`, `ModelCompatibilityTests`, `ModelCheckerTests` en de compatibiliteitsmodellen.
- **Acceptatie:**
  - Voor alle referentiemodellen geldt: importeren → exporteren → importeren levert een canoniek gelijk model op.
  - Exporteren van een ongewijzigd, actueel model geeft XML die Archi zonder melding opent. Dit wordt eenmalig handmatig gecontroleerd in Archi desktop; daarna dient de bevroren uitvoer als referentie.
  - Oudere modellen worden gemigreerd met dezelfde uitkomst als de Archi-handlers.
- **Tests:**
  - unit;
  - round-trip;
  - property-based: willekeurig gegenereerde modellen doorstaan de round-trip;
  - prestatie: import van het grote model binnen een budget dat in deze iteratie wordt vastgesteld.
- **Afhankelijk van:** 2.
- **Omvang:** L.

#### Iteratie 4: RDF-mapping en opslagspike (besluiten A, B en E)

- **Doel:** het in-memory model verliesvrij naar triples in OneDB en terug, en op basis van metingen de opslagbesluiten nemen.
- **Inhoud:**
  - Mapping model ↔ triples volgens §6:
    - IRI's met modelscope;
    - geordende lijsten via een expliciete volgorde;
    - relaties als resources;
    - features generiek;
    - geen blank nodes.
  - **App-api-importoperatie** `POST /api/models/import`:
    - parse → mapping → `POST /triples/batch` in chunks;
    - provenance;
    - het ModelChecker-rapport als resultaat.
  - **Teruglezen:** een model uit OneDB opbouwen en als `.archimate` exporteren (`GET /api/models/:id/export`).
  - **Metingen** met Archisurance, het "alles-erin"-model en het grote model:
    - aantal triples;
    - duur van de import;
    - duur van één kleine mutatie via `/triples/transaction` bij oplopende datasetgrootte (0, 50k, 150k en 250k triples);
    - gedrag bij de SHACL-limiet.
  - **ADR's** op basis van de metingen:
    - A: diagramopslag alles als triples, of geometrie compact;
    - B: actuele staat met provenance-log;
    - E: meerdere modellen per dataset.
  - Installatieprofiel `demo` (Archisurance).
- **Acceptatie:**
  - De round-trip `.archimate` → OneDB → `.archimate` is canoniek gelijk voor alle referentiemodellen.
  - Metingen en besluiten zijn vastgelegd als ADR, met concrete prestatiebudgetten (ontwikkelafspraken §9).
  - Een smoke-test doet de import, export en round-trip op `webarchi-smoke`.
- **Afhankelijk van:** 3.
- **Omvang:** L.
- **Risico:** blijkt SHACL-validatie per mutatie te traag voor interactief bewerken, dan volgt in deze iteratie een uitwerking van alternatieven:
  - compactere opslag van geometrie;
  - meer validatie in de app-api en minder in SHACL;
  - een generiek voorstel voor HealthyData (alleen met akkoord).

#### Iteratie 5: Readmodels en modelbibliotheek

- **Doel:** applicatiecontracten waarmee een client een model efficiënt kan doorbladeren.
- **Inhoud:**
  - **HealthyData-client:** gegenereerd uit de HealthyData-OpenAPI, plus de contractcheck in CI tegen de actuele `main`.
  - **Routes:**

    | Route | Inhoud |
    | --- | --- |
    | `GET /api/models` | modelbibliotheek |
    | `GET /api/models/:id` | modeleigenschappen, metadata en profielen |
    | `GET /api/models/:id/tree` | mappen en concepten; lazy per map bij grote modellen |
    | `GET /api/concepts/:id` | eigenschappen, properties en specialisatie |
    | `GET /api/concepts/:id/relations` | analysetab "Model Relations" |
    | `GET /api/concepts/:id/views` | "Used in Views" |
    | `GET /api/views/:id` | volledige viewinhoud in één antwoord, geschikt voor rendering |
    | `GET /api/models/:id/search` | het zoekfilter uit de modelboom |
  - **`Server-Timing`** en begrensde HealthyData-calls per readmodel.
- **Archi-bronnen:** `views/tree/**` (structuur en sortering), `views/tree/search/SearchFilter`, `propertysections/UsedIn*Section`, `ArchimateModelUtils.getAllRelationshipsForConcept`, `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`.
- **Acceptatie:**
  - Alle routes staan in de OpenAPI.
  - De prestatiebudgetten uit iteratie 4 worden gehaald voor Archisurance en het grote model.
  - Een database-fingerprint vóór en na de lees-smoke bewijst dat lezen niets schrijft.
- **Afhankelijk van:** 4.
- **Omvang:** M.

### Fase B: Lezen in de browser (mijlpaal M1)

#### Iteratie 6: Spike diagram-engine en notatiebasis (besluit C)

- **Doel:** de diagram-engine kiezen op basis van een werkend prototype, en de notatie-architectuur vastleggen.
- **Inhoud:**
  - Twee prototypes, een **eigen SVG-engine** en **JointJS core** (technologiekeuze §3), die elk drie Archisurance-views renderen. Ze implementeren twee interacties: een genest element verplaatsen met de verbindingen erbij, en een relatie naar een relatie leggen.
  - **`packages/notation`:** geometrie als pure functies (bounds + stijl → SVG) voor een eerste set figuren: rechthoek, afgeronde rechthoek, proces, service, junction, groep en notitie. Daarnaast de port van de bendpointformule en van `OrthogonalAnchor`/`LineConnectionAnchor`.
  - **ADR C** met de meetresultaten: trouw, prestaties bij 500 objecten, complexiteit en licentie.
- **Archi-bronnen:** `diagram/figures/**` (delegates), `diagram/editparts/OrthogonalAnchor`, `LineConnectionAnchor`, `DiagramModelUtils` (§4.3), `AbstractDiagramModelObjectFigure`.
- **Acceptatie:**
  - Het ADR is genomen.
  - De gekozen engine rendert de drie views geometrisch gelijk aan de bounds en bendpoints uit het model, met een tolerantie van 1 px.
- **Afhankelijk van:** 3 (in-memory model); kan parallel aan 4–5.
- **Omvang:** M.

#### Iteratie 7: Werkplek, modelboom en eigenschappen (alleen lezen)

- **Doel:** de bekende Archi-werkplek in de browser, eerst alleen lezend.
- **Inhoud:**
  - **Shell:** dockbare panelen (modelboom, editorgebied met tabs, eigenschappen, outline, hints) en een modelbibliotheek als startscherm.
  - **Modelboom:**
    - vaste mappen en submappen, met iconen per concepttype;
    - virtualisatie;
    - zoekfilter op naam, documentatie, property en specialisatie;
    - viewpointfilter.
  - **Eigenschappenpaneel** met de tabs Main, Properties en Analysis:
    - Markdown-weergave van documentatie;
    - "Used in Views" en "Model Relations" klikbaar.
  - **Hints-paneel:** gegenereerd uit de 110 hint-pagina's van Archi (MIT, met vermelding).
  - **Import en export** in de UI: `.archimate` uploaden en downloaden.
  - **UI-taal:** besluit G (voorstel: Engels met i18n-structuur).
- **Archi-bronnen:** `views/tree/**`, `propertysections/{ArchimateConceptSection,UserPropertiesSection,UsedIn*}`, `com.archimatetool.help/hints/*`, `ui/ArchiLabelProvider`.
- **Acceptatie:**
  - GUI-slices volgens het protocol.
  - Boom en eigenschappen tonen Archisurance volledig.
  - De zoekresultaten zijn gelijk aan die van Archi voor dezelfde zoekopdrachten.
  - Visuele controle en Playwright-tests op desktop.
- **Afhankelijk van:** 5.
- **Omvang:** L.

#### Iteratie 8: View-rendering volledig (mijlpaal M1)

- **Doel:** iedere view uit een Archi-model getrouw weergeven.
- **Inhoud:**
  - **Figuren:** alle 61 elementtypen in figuurtype 0 én 1.
  - **Verbindingen:** decoraties per relatietype, lijnstijlen en pijlen (bitmask), access-typen, de richting van associaties en junction-pijlen.
  - **Overige objecten:** groepen (randtypen), notities (randtypen, Markdown-achtige tekst), view-referenties, afbeeldingen en legenda's.
  - **Opmaak:** kleuren, transparantie (vulling en outline), verloop, fonts, tekstuitlijning en -positie, en lijnkleur afgeleid van de vulkleur.
  - **Labelexpressies:** volledige port van de grammatica (archi-analyse §4.5).
  - **Verborgen geneste verbindingen** (§4.4) en dimmen volgens het viewpoint.
  - **Routing:** handmatig en Manhattan, als eigen implementatie (EPL-grens, archi-analyse §4.13).
  - **Navigatie:** zoom, pan, outline-minimap en selectie (alleen lezen) gekoppeld aan boom en eigenschappen.
  - **Export** van een view als SVG en PNG.
  - **Referentiebeelden:** via de Archi-CLI (`--html.createReport`), eenmalig gemaakt, als bevroren fixture.
- **Archi-bronnen:** `diagram/figures/**` (104 klassen), `ui/textrender/**`, `ui/ColorFactory`, `ui/FontFactory`, `diagram/editparts/*Filter*`, `ViewpointManager`, `preferences/PreferenceInitializer` (standaardwaarden).
- **Acceptatie:**
  - Voor alle views van alle referentiemodellen geldt:
    - de geometrie (bounds van objecten, labelposities en verbindingspunten) is gelijk aan het model;
    - pixelvergelijking met de Archi-referentiebeelden valt binnen een vastgestelde tolerantie;
    - de labelexpressie-tests van Archi slagen.
  - Een view met 500 objecten opent binnen het budget.
- **Afhankelijk van:** 6, 7.
- **Omvang:** XL; wordt opgesplitst per figuurgroep en per opmaakaspect.
- **Mijlpaal M1:** WebArchi is bruikbaar als viewer en deelomgeving voor Archi-modellen.

### Fase C: Bewerken (mijlpaal M2)

#### Iteratie 9: Modelbewerkingen-API

- **Doel:** alle bewerkingen op modelniveau als procesacties: atomisch, gevalideerd, met provenance en conflictdetectie.
- **Inhoud:**
  - **Operaties:**
    - concept aanmaken, hernoemen, documentatie wijzigen;
    - properties toevoegen, wijzigen, verwijderen en ordenen;
    - specialisatie toewijzen;
    - concept verplaatsen naar een andere map;
    - map aanmaken, hernoemen, verplaatsen en verwijderen;
    - view aanmaken en dupliceren;
    - relatie aanmaken (regels uit `core`);
    - relatie-attributen wijzigen (access type, directed, strength, junction type);
    - verwijderen uit het model met impact-dry-run;
    - modeleigenschappen en metadata wijzigen.
  - **Optimistische concurrency:** `expectedStateHash` per operatie, met 409 en context bij een conflict.
  - **Undo-protocol:** iedere operatie levert de gegevens voor de inverse operatie; de client voert undo/redo uit als nieuwe operaties.
  - **Provenance:** wie, wanneer, welke operatie.
- **Archi-bronnen:** `views/tree/commands/**` (`DeleteCommandHandler`, `DuplicateCommandHandler`, `MoveObjectCommand`, `NewElementCommand` …), `model/commands/**`, `ArchimateModelUtils`, `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`.
- **Acceptatie:**
  - Iedere operatie heeft een OpenAPI-contract, 400/404/409-paden, een smoke-test en een round-trip-controle (export na bewerken is valide).
  - De verwijderimpact komt overeen met `DeleteCommandHandlerTests`.
  - Twee gelijktijdige bewerkingen van hetzelfde concept leveren een voorspelbaar conflict op.
- **Afhankelijk van:** 5.
- **Omvang:** L.

#### Iteratie 10: Bewerken in modelboom en eigenschappen

- **Doel:** de lezende werkplek uit iteratie 7 wordt bewerkbaar.
- **Inhoud:**
  - **Modelboom:** nieuw element, map of view via contextmenu, inline hernoemen, slepen naar een andere map, verwijderen met impactdialoog, dupliceren en sorteren.
  - **Eigenschappen:** bewerkbare Main-tab, de properties-tabel (sleutelsuggesties uit het model, ordenen, multi-select) en relatie-attributen.
  - **Undo/redo** met de client-commandstack, sneltoetsen en conflictmeldingen.
- **Archi-bronnen:** `views/tree/actions/**`, `TreeModelViewerDragDropHandler`, `propertysections/{UserPropertiesSection,AccessRelationshipSection,…}`, `ui/dialog/UserPropertiesKeySelectionDialog`.
- **Acceptatie:**
  - GUI-slices met Playwright-flows (aanmaken → hernoemen → verplaatsen → undo → redo → verwijderen).
  - Conflict-UX getest met twee browsersessies.
- **Afhankelijk van:** 9.
- **Omvang:** L.

#### Iteratie 11: Diagrambewerking basis

- **Doel:** views bewerken op objectniveau.
- **Inhoud:**
  - selectie en marquee;
  - verplaatsen en resizen (met de min/max-regels per figuur);
  - nesten en ontnesten, met herberekening van relatieve bounds;
  - toevoegen vanuit de palette (groepering en volgorde zoals Archi) en vanuit de modelboom (slepen);
  - "Delete from view" en "Delete from model", "Delete from view (keep children)";
  - z-volgorde, raster en snap, uitlijnen en dezelfde grootte;
  - vergrendelen, standaardgrootte, aspectratio herstellen;
  - direct edit van labels;
  - toetsenbordbediening;
  - groepen, notities en view-referenties toevoegen.
  - **Viewoperaties** in de app-api: diagramobjecten toevoegen, verplaatsen, nesten en verwijderen als atomische operaties, in de granulariteit die in iteratie 4 is besloten.
- **Archi-bronnen:** `diagram/editparts/**`, `diagram/policies/**` (`ArchimateDiagramLayoutPolicy`, `ArchimateContainerLayoutPolicy`, `ConstrainedResizableEditPolicy`), `diagram/commands/**`, `diagram/actions/**`, `ArchimateDiagramEditorPalette`, `diagram/dnd/**`.
- **Acceptatie:**
  - Playwright-flows per interactie.
  - Na iedere flow levert de export via de round-trip een model op dat Archi correct toont (gecontroleerd met een export-fixture).
  - Een mutatie haalt het mutatiebudget.
- **Afhankelijk van:** M1, 10.
- **Omvang:** XL; wordt opgesplitst.

#### Iteratie 12: Verbindingen, magic connector en ARM

- **Doel:** relaties en verbindingen tekenen zoals in Archi, inclusief de hulpmiddelen die Archi productief maken.
- **Inhoud:**
  - verbinding maken vanuit de palette, met directe feedback over geldigheid uit `core`;
  - **magic connector:** vanaf een element naar een bestaand element of naar lege ruimte, met een menu van alleen geldige typen;
  - verbinding naar verbinding en junctions;
  - bendpoints toevoegen, verplaatsen en verwijderen, met de relatieve semantiek;
  - opnieuw verbinden, richting omdraaien;
  - router per view (handmatig of Manhattan);
  - **ARM:** de dialoog bij nesten (nieuwe relatie of ontbrekende verbinding) en de modelbrede ARM-instellingen.
- **Archi-bronnen:** `diagram/tools/MagicConnectionCreationTool`, `MagicConnectionModelFactory`, `diagram/policies/ArchimateDiagramConnectionPolicy`, `diagram/commands/{CreateDiagramArchimateConnectionWithDialogCommand,CreateNestedArchimateConnectionsWithDialogCommand,ReconnectDiagramConnectionCommand,InvertConnectionCommand,*Bendpoint*}`, `preferences/ConnectionsARMPreferencePage`, `DiagramModelUtils` (nested-functies).
- **Acceptatie:**
  - De gevallen uit `ArchimateDiagramConnectionPolicyTests`, `DiagramModelUtilsNestedRelationsTests` en `CreateDiagramArchimateConnectionWithDialogCommandTests` zijn vertaald en slagen.
  - Ongeldige relaties zijn in de UI niet aan te maken en worden ook door de app-api geweigerd.
- **Afhankelijk van:** 11.
- **Omvang:** L.

#### Iteratie 13: Opmaak en presentatie

- **Doel:** volledige controle over de weergave, gelijk aan Archi.
- **Inhoud:**
  - **Appearance-tab:** vulling, lijn, font, kleur, transparantie, verloop, tekstuitlijning en -positie, randtype, icoonkleur en -zichtbaarheid;
  - **Label-tab:** labelexpressie-editor met voorbeeldweergave;
  - **Figure-tab:** figuurtype 0 of 1;
  - **Image-tab:** basis zonder upload; uploaden volgt in iteratie 15;
  - **Legenda** maken en configureren;
  - **format painter**;
  - **standaardinstellingen:** standaardfiguren per elementtype en kleuren, als gebruikers- of modelinstelling volgens het besluit in deze iteratie.
- **Archi-bronnen:** `propertysections/**` (46 secties), `diagram/actions/{FillColor,LineColor,Font,…}Action`, `diagram/commands/*Command` (opmaak), `diagram/tools/FormatPainter*`, `preferences/{Appearance,Colours,Fonts,DiagramFigures,Legend}PreferencePage`, `figures/diagram/Legend*`.
- **Acceptatie:**
  - Iedere opmaakeigenschap overleeft de round-trip naar `.archimate` en wordt door Archi gelijk weergegeven.
  - Visuele regressie op het "alles-erin"-model.
- **Afhankelijk van:** 12.
- **Omvang:** L.

#### Iteratie 14: Kopiëren, plakken, view genereren en zoeken (mijlpaal M2)

- **Doel:** de productiviteitsfuncties die een editor compleet maken.
- **Inhoud:**
  - **Kopiëren, knippen en plakken** binnen een view, tussen views en tussen modellen, met de snapshot-semantiek van Archi (archi-analyse §4.6) als één app-api-operatie;
  - **Paste Special**;
  - **View genereren** met automatische layout (V: ELK in plaats van Archi's raster);
  - **find/replace** in model en view;
  - **select-acties:** "Select in Model Tree" en "Select Objects of Same Type";
  - **quick add**;
  - **kopiëren als afbeelding** naar het klembord.
- **Archi-bronnen:** `diagram/actions/CopySnapshot`, `PasteAction`, `PasteSpecialAction`, `tools/GenerateView*`, `ui/findreplace/**`, `*FindReplaceProvider`, `diagram/actions/Select*`, `NewElementHandler`.
- **Acceptatie:**
  - De gevallen uit `CopySnapshotTests` slagen.
  - Plakken in een ander model maakt kopieën met nieuwe ID's.
  - Gegenereerde views hebben geen overlappende elementen.
- **Afhankelijk van:** 13.
- **Omvang:** L.
- **Mijlpaal M2:** Editor-MVP.

### Fase D: Pariteit met Archi (mijlpaal M3)

#### Iteratie 15: Specialisaties, Properties Manager en afbeeldingen (besluit K)

- **Inhoud:**
  - **Specialisaties beheren:** naam, concepttype en afbeelding; specialisaties in de palette.
  - **Properties Manager:** property-sleutels modelbreed hernoemen en verwijderen.
  - **Afbeeldingen** uploaden en beheren (image manager), ook voor views en specialisaties. De opslag van afbeeldingen wordt besloten volgens ADR K.
  - **Images** in `.archimate`-archieven, round-trip.
- **Archi-bronnen:** `tools/ProfilesManagerDialog`, `propertysections/{SpecializationSection,ImageChooserSection,ImageManagerDialog,UserPropertiesManagerDialog}`, `ArchiveManager`.
- **Omvang:** M.

#### Iteratie 16: Validator

- **Inhoud:**
  - port van de acht controles;
  - het validatorpaneel met de niveaus Error, Warning en Advice, klikbaar naar boom en view;
  - instellingen per controle;
  - de `ModelChecker`-resultaten bij import zichtbaar maken.
- **Archi-bronnen:** `com.archimatetool.hammer/**` en de 19 testklassen.
- **Acceptatie:** de vertaalde hammer-tests slagen.
- **Omvang:** M.

#### Iteratie 17: Uitwisseling

- **Inhoud:**
  - **Open Group Exchange Format 3.1:** import en export, met omrekening tussen absolute en relatieve coördinaten, XSD-validatie (xmllint-wasm), `organizations`, `propertyDefinitions`, stijlen en taal;
  - **CSV:** import en export, met dezelfde bestanden en opties;
  - **Model importeren** in een bestaand model (update en update-all);
  - **Templates:** nieuw model uit een template, model opslaan als template (in OneDB), plus import van `.architemplate`.
- **Archi-bronnen:** `org.opengroup.archimate.xmlexchange/**`, `com.archimatetool.csv/**`, `com.archimatetool.modelimporter/**`, `com.archimatetool.templates/**` en de bijbehorende tests en fixtures.
- **Acceptatie:**
  - Exports zijn gelijk aan de referentie-uitvoer van de Archi-CLI, voor dezelfde referentiemodellen.
  - De vertaalde importer- en exporter-tests slagen.
- **Omvang:** L.

#### Iteratie 18: Visualiser, navigator en delen

- **Inhoud:**
  - **Visualiser:** een relatiegraaf rond een element met diepte, richting en een viewpoint- en relatiefilter, met eigen layout (V);
  - **Navigator:** inkomende en uitgaande relaties als boom;
  - **Alleen-lezen deellinks** als vervanging van het statische HTML-rapport (V). Een statische export volgt eventueel later.
- **Archi-bronnen:** `com.archimatetool.zest/**`, `views/navigator/**`, `com.archimatetool.reports/**` (als inspiratie voor de inhoud).
- **Omvang:** M.

#### Iteratie 19: Sketch en Canvas (besluitpunt)

- **Inhoud:** aan het begin van deze iteratie besluiten of Sketch- en Canvas-views nodig zijn.
  - **Zo ja:** modeltypen, rendering, palette en round-trip.
  - **Zo nee:** bij import behouden en verliesvrij terug exporteren, maar niet bewerkbaar.
- **Archi-bronnen:** `diagram/sketch/**`, `com.archimatetool.canvas/**` (8.928 regels).
- **Omvang:** M tot L, afhankelijk van het besluit.
- **Mijlpaal M3:** pariteit met Archi voor de functies die in iteratie 19 relevant zijn verklaard.

### Fase E: Samenwerken en productie (mijlpaal M4)

#### Iteratie 20: Gebruikers en rechten (besluit H)

- **Inhoud:**
  - authenticatie via OIDC;
  - gebruikers en rollen per model (lezer, bewerker, beheerder);
  - de autorisatie afgedwongen in de app-api;
  - de actor in de provenance;
  - deellinks met rechten.
- **Omvang:** L.

#### Iteratie 21: Gelijktijdig werken en historie

- **Inhoud:**
  - wijzigingsmeldingen naar open sessies (SSE) en zichtbaarheid van wie er werkt;
  - het oplossen van conflicten in de UI;
  - modelhistorie, benoemde versies of snapshots en terugzetten, volgens ADR B;
  - een vergelijking tussen versies.
- **Omvang:** L.

#### Iteratie 22: Productierijp

- **Inhoud:**
  - prestaties bij grote modellen (lazy loading, virtualisatie, caching);
  - toegankelijkheid (WCAG 2.2 AA voor de werkplek);
  - meertaligheid volgens besluit G;
  - productiehosting, back-up en herstel van OneDB, monitoring;
  - documentatie voor gebruikers;
  - de productnaam volgens besluit F.
- **Omvang:** L.
- **Mijlpaal M4.**

## 5. Beslismomenten

| Besluit | Onderwerp (ontwikkelafspraken §12) | Wanneer | Basis |
| --- | --- | --- | --- |
| D | Relatieregels als data plus afdwinging in de app-api | Start iteratie 2 | Archi-analyse §4.1. Voorstel: aanvaarden. |
| NS | RDF-namespaces en basisvocabulaire | Start iteratie 2 | §6 |
| R | Wie maakt het "alles-erin"-referentiemodel in Archi desktop | Start iteratie 3 | Vraagt een Archi 5.x-installatie bij de gebruiker |
| A, B, E | Diagramopslag, staat of historie, modellen per dataset | Eind iteratie 4 | Metingen |
| C | Diagram-engine | Eind iteratie 6 | Prototypes |
| G | UI-taal | Start iteratie 7 | |
| F | Productnaam | Vóór enige publicatie buiten de eigen organisatie, uiterlijk M1 | |
| K | Opslag van afbeeldingen | Start iteratie 15 | Metingen uit iteratie 4 |
| S | Sketch en Canvas | Start iteratie 19 | Gebruiksbehoefte |
| H | Authenticatie en rollen | Start iteratie 20 | Eerder als WebArchi buiten de eigen omgeving wordt ingezet |
| I | Locatie van commit-samenvattingen | Bij de eerstvolgende iteratie | Aantal werksets neemt toe |

## 6. Ontwerprichting voor het domeinmodel in RDF

Dit is een startpunt voor iteraties 2 en 4. De definitieve vorm wordt vastgelegd in ADR's.

- **Twee vocabulaires:**
  - een ArchiMate-vocabulaire voor de concepttypen en hun attributen (gegenereerd uit `archimate.ecore`);
  - een WebArchi-vocabulaire voor model, map, view, diagramobject, verbinding, bendpoint, profiel, property en feature.

  Bestaande vocabulaires worden hergebruikt waar dat past: `rdfs:label`/`dcterms:title` voor namen, `dcterms:description` voor documentatie, `prov:` voor provenance. Er bestaat geen officiële RDF-vocabulaire voor ArchiMate van The Open Group. In iteratie 2 wordt onderzocht of een bestaande community-ontologie bruikbaar is, voordat we een eigen vocabulaire definiëren.
- **IRI's met modelscope:** `<SEMANTIC_BASE_IRI>model/<modelId>/<soort>/<archiId>`. De Archi-ID blijft als literal bewaard (ontwikkelafspraken §6).
- **Relaties als resources:** met `source`/`target` naar concepten of naar andere relaties. Relatietypen zijn klassen en geen predicaten, zodat relaties eigen eigenschappen en specialisaties kunnen hebben.
- **Volgorde expliciet:** properties, mapinhoud, de z-volgorde van kinderen en bendpoints krijgen een volgnummer. Duplicaatsleutels in properties blijven mogelijk.
- **Features generiek:** naam/waarde per object, zodat onbekende features uit nieuwere Archi-versies behouden blijven.
- **Viewpoints, concepttypen en enumeraties als SKOS-concepten of klassen** in het geïnstalleerde metamodel. Daardoor kan de app-api ze uit OneDB lezen en hoeft de code ze niet te dupliceren.
- **SHACL voor structuur:** verplichte velden, cardinaliteit, datatypen en enumeraties. De ArchiMate-relatieregels worden afgedwongen in de app-api (besluit D), omdat ze als SHACL per write te zwaar zijn.

## 7. Teststrategie over het hele plan

| Laag | Vanaf | Bron van testgevallen |
| --- | --- | --- |
| Unit en property-based (`core`, `archimate-io`, `notation`) | 2 | Vertaalde Archi-tests (archi-analyse §7); gegenereerde modellen (fast-check) |
| Round-trip (bestand ↔ geheugen ↔ OneDB) | 3, 4 | Referentiemodellen; vanaf iteratie 3 verplicht bij iedere wijziging die het model raakt |
| Contract (OpenAPI, HealthyData-client) | 5 | OpenAPI-documenten; dagelijkse run tegen HealthyData-`main` |
| Smoke (`webarchi-smoke`) | 2 | Per procesactie en per readmodel; de lees-smoke met database-fingerprint |
| GUI (Playwright) | 7 | Flows per GUI-slice |
| Visuele regressie | 8 | Referentiebeelden uit de Archi-CLI (bevroren, reviewplichtig) en eigen golden images |
| Uitwisseling | 17 | Referentie-uitvoer van de Archi-CLI voor CSV en het exchange format |
| Prestaties | 4 | Budgetten uit de ADR van iteratie 4; meting per readmodel en mutatie in de smoke |

Iedere iteratie eindigt met de volledige relevante smoke-suite op een schone smoke-stack, met HealthyData op de actuele `main`, en met een bijgewerkte preview (`AGENTS.md`).

## 8. Werkwijze per iteratie

1. Branch `iterationNN`; het detailontwerp en de verfijning in werksets staan in de eerste werkset van de iteratie.
2. Per functie: de Archi-bronnen lezen, het gedrag en de randgevallen vastleggen, de strategie bevestigen (G/P/H/V), en bij afwijkingen de reden in de commit-samenvatting zetten.
3. Bij porten: eerst de Archi-testgevallen vertalen, dan de implementatie. De bronbestanden staan in een headercommentaar en in `THIRD_PARTY_NOTICES.md`.
4. GUI volgens het sliceprotocol, met het Archi-referentiegedrag in de schermintentie.
5. Bij iedere werkset een commit-samenvatting. Aan het eind van de iteratie: dit plan bijwerken met afwijkingen, nieuwe inzichten, genomen besluiten en de volgende iteratie.

## 9. Risico's

| Risico | Impact | Beheersing |
| --- | --- | --- |
| SHACL-validatie per mutatie is te traag voor interactief bewerken | Hoog | Meten in iteratie 4, vóór de editor. Alternatieven: compactere geometrieopslag, minder SHACL-scope, of een generiek HealthyData-voorstel (met akkoord). |
| Visuele trouw van 104 figuren en de routing | Hoog | Pure geometriefuncties, referentiebeelden uit de Archi-CLI en splitsing per figuurgroep. Routing zelf implementeren (EPL-grens). |
| Verlies van gegevens bij de round-trip (features, nieuwere modelversies) | Hoog | Features generiek bewaren, het "alles-erin"-model, en round-trip als permanente regressie-eis |
| Gekozen diagram-engine voldoet later niet | Middel | Prototypes met de moeilijkste gevallen in iteratie 6; de engine framework-onafhankelijk houden |
| Wijzigingen in HealthyData-`main` breken WebArchi | Middel | Dagelijkse CI-run, contractcheck, en de procedure in `AGENTS.md` |
| Archi upstream ontwikkelt verder (nieuwe features, ArchiMate-versie) | Middel | De submodule bewust bijwerken, generatoren opnieuw draaien, en verschillen in de commit-samenvatting zetten. Features generiek houden. |
| Licenties (EPL draw2d, XSD's van The Open Group, merknamen) | Middel | Archi-analyse §9: geen EPL-code kopiëren, voorwaarden controleren vóór herdistributie, besluit F |
| Omvang (ruim 20 iteraties) | Middel | Mijlpalen met zelfstandige waarde; per iteratie het plan herijken |

## 10. Bewust buiten scope (nu)

- Jasper-rapporten, het Eclipse-pluginbeheer (p2/dropins), de browser-editor, de Eclipse-help en cheat sheets, update-checks en netwerkvoorkeuren.
- Een scripting-API à la jArchi. Die wordt na M3 als eigen ontwerpvraag opgepakt; de isomorfe kern maakt het technisch mogelijk.
- Real-time co-editing op tekenniveau (CRDT). Gelijktijdig werken gaat via operaties met conflictdetectie (iteratie 21).
