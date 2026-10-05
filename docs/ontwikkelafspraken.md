# Ontwikkelafspraken WebArchi

Status: voorstel van 2026-10-05, herzien 2026-10-06. §1 t/m §11 gelden als uitgangspunt. De punten in §12 zijn nog open en worden per beslissing vastgelegd als ADR in `docs/adr/`.

## Doel

WebArchi wordt een webversie van Archi, de ArchiMate-modelleertool. De broncode van Archi staat als referentie in `archi-master/`. Voor opslag gebruikt WebArchi de HealthyData OneDB Core API: een generieke triple-opslag op PostgreSQL met SHACL Core-validatie.

Dit document legt de afspraken vast voor architectuur, ontwikkelvolgorde, testen, omgevingen en werkwijze. De onderbouwing van taal en tools staat in [technologiekeuze.md](technologiekeuze.md).

### Bronnen

| Bron | Rol | Leidende documenten |
| --- | --- | --- |
| HealthyData — `https://github.com/SynArch-NL/HealthyData`, branch `main` | opslag- en validatiekern waar WebArchi van afhangt | `README.md`, `docs/architecture/core-api-boundaries.md`, `docs/api/api-layer.md`, OpenAPI op `/docs/openapi.json` |
| Archi — `archi-master/` (`5.10.0-SNAPSHOT`, MIT) | referentie voor model, gedrag en notatie | `archimate.ecore`, `relationships.xml` (ArchiMate 3.2-regels), `viewpoints.xml`, testmodellen (o.a. `Archisurance.archimate`) |

Wat dit document over HealthyData zegt, beschrijft de stand van `main` op het moment van schrijven. Wijkt de actuele HealthyData-documentatie op `main` daarvan af, dan is die leidend en wordt dit document bijgewerkt.

## 1. Kern van de afspraken

- Er zijn drie lagen: HealthyData (generiek), de WebArchi-app-api (ArchiMate-semantiek en procesacties) en de WebArchi-webapp (de editor) (§2).
- De HealthyData-installatie volgt altijd de actuele `main` van de online repository (§10).
- We werken data-first: eerst model en contracten, daarna de GUI per scherm-slice (§4, §11).
- Bestandscompatibiliteit met Archi is een harde acceptatie-eis: een `.archimate`-bestand importeren en weer exporteren levert hetzelfde model op (§8, §9).
- De Archi-broncode is een read-only referentie, en ieder geporteerd onderdeel is herleidbaar naar zijn bron (§8).
- Iedere gebruikershandeling is één atomische, auditbare operatie met optimistische concurrency (§7).
- Lezen schrijft nooit en rekent niet zwaar (§2).
- Unit-, contract-, smoke- en GUI-tests staan in de repo. De smoke- en preview-omgeving zijn gescheiden (§9, §10).
- Iedere werkset krijgt een commit-samenvatting in `docs/` (§11).

## 2. Architectuurlagen

| Laag | Verantwoordelijk voor | Niet |
| --- | --- | --- |
| HealthyData kern-API | generieke triples, typed values, SHACL Core-validatie, transacties, subject-graph-retrieval | geen ArchiMate- of WebArchi-specifieke endpoints, tabellen, uitzonderingen of standaardinhoud |
| WebArchi `app-api` | ArchiMate-semantiek, modelbewerkingen als procesacties, afdwingen van relatieregels, verwijderimpact, import/export, readmodels (modelboom, viewinhoud, eigenschappen), audit/provenance | geen databaseverbinding, SQL of kennis van OneDB-tabellen; geen publieke proxy van `/triples` of `/validation` |
| WebArchi `web` | modelboom, eigenschappenpaneel, diagrameditor, palette, rendering van de ArchiMate-notatie, client-side commandstack | geen eigen waarheid over relatieregels, validatie of verwijderimpact; schrijft nooit rechtstreeks triples |
| Gedeelde packages | metamodel, regels, commands, notatie, `.archimate`- en exchange-format-I/O; isomorf, dus bruikbaar in browser en app-api | geen HTTP-calls naar HealthyData buiten de app-api of de install-tooling |

Aanvullende regels:

- **HealthyData blijft generiek.** Deze kern heeft ook andere afnemers. Een tekort wordt alleen in HealthyData opgelost als de oplossing generiek en breed herbruikbaar is, en er expliciet akkoord voor is (zie `AGENTS.md`). Al het ArchiMate-specifieke hoort in WebArchi.
- **De mutatietoken blijft op de server.** De `TRIPLE_MUTATION_TOKEN` staat alleen in de configuratie van de app-api, nooit in de webbundle of in Git. Uitzondering: een vaste testtoken in de compose-definitie van de smoke-stack.
- **GET-routes hebben geen bijwerkingen en doen geen zware berekeningen.** Een model of view openen en door de boom navigeren levert uitsluitend GET-aanvragen op. Een berekening is een expliciete actie. Leesroutes die schrijven of rekenen maken navigatie traag en onvoorspelbaar, en vervuilen de audit trail.
- **Readmodels hebben een begrensd en gemeten aantal HealthyData-calls.** Elk readmodel geeft zijn duur en aantal calls terug via `Server-Timing`. Iedere call naar de generieke API kost een netwerkronde, en de paginering is maximaal 100 per pagina.

## 3. HealthyData als opslag

### Routes en gebruik

| Behoefte | HealthyData-route | Afspraak |
| --- | --- | --- |
| Installatie en import (bulk) | `POST /triples/batch` | `all-or-nothing`, `includeItems: false` bij grote imports, chunken binnen `HTTP_BODY_LIMIT_BYTES` (standaard 8 MiB) |
| Wijzigen en verwijderen | `POST /triples/transaction` | eerst `dryRun: true`, dan committen met de teruggegeven `expectedStateHash`; een 409 (verouderde hash of ontbrekend triple-ID) vertaalt de app-api naar een conflictmelding ("het model is intussen gewijzigd") |
| Readmodels | `POST /triples/subjects/search`, `GET /triples/subjects/:id`, `GET /triples` | patroonzoekacties met cursorpaginatie (maximaal 100 per pagina) |
| Installatiecheck | `GET /validation/capabilities` | profiel `SHACL Core 1.0` is verplicht, anders wordt de installatie geweigerd |
| Audit | `POST /validation/dataset` | volledige, niet-muterende datasetvalidatie, gebruikt in smoke en CI |

### Opslaggrenzen en wat ze voor het Archi-model betekenen

| HealthyData-grens | Gevolg voor WebArchi |
| --- | --- |
| Geen native blank nodes | Bounds, bendpoints, properties en features worden eigen resources met stabiele (geskolemiseerde) IRI's. |
| Geen taal-tags | Namen en documentatie worden opgeslagen als `xsd:string`. |
| Een beperkte set literal-datatypes | De Archi-attributen (strings, integers, booleans, kleurcodes) passen hierin; dit wordt per attribuut bevestigd in de datalaag-iteratie. |
| RDF kent geen volgorde | Volgorde wordt expliciet vastgelegd: properties (geordend, met mogelijk dubbele keys), folderinhoud, z-volgorde in diagrammen, bendpoints. |
| Geen named graphs (`Triples` heeft alleen subject/predicate/object) | Modellen worden gescheiden via de IRI-namespace plus een expliciete modelrelatie per resource. |
| SHACL valideert per write de volledige eindgraph; standaard 30 s per mutatie en `SHACL_MAX_DATA_TRIPLES=250000` | De editor doet veel kleine writes en grote modellen worden groot. Daarom vroeg meten wat dit kost (§12-A, §13). |
| Requestbody standaard maximaal 8 MiB, en `xsd:hexBinary` verdubbelt de omvang | Afbeeldingen (`DiagramModelImage`, profielafbeeldingen) vragen een aparte beslissing (§12-K). |
| SQL-writes buiten de API omzeilen de validatie en de transactielock | Verboden, ook in tests: testdata gaat via de app-api of de HealthyData API. |

Ter indicatie: het voorbeeldmodel Archisurance bevat 313 concepten (inclusief relaties), 17 views, 249 diagramobjecten en 199 diagramverbindingen. Dat zijn naar schatting enkele duizenden triples. Productiemodellen kunnen tientallen keren groter zijn.

## 4. Ontwikkelvolgorde (data-first)

WebArchi wordt van de datalaag naar boven opgebouwd. Zo bepaalt het model de schermen, en niet andersom. Schermen zijn afnemers van contracten en bevatten zelf geen domeinlogica.

1. **Semantische basis:** een ArchiMate-metamodel (concepttypen, relatietypen, attributen), termen voor model, folder, view en diagramobject, SHACL-shapes, waardelijsten (SKOS), relatieregels en viewpoints.
2. **App-api als vertaal- en orchestratielaag:** triples vertalen naar businessobjecten zoals `Model`, `Folder`, `Element`, `Relationship`, `View`, `DiagramObject` en `Connection`.
3. **Readmodels:** modelboom, viewinhoud, eigenschappen, "gebruikt in views" en analyse van modelrelaties.
4. **Procesacties:** aanmaken, hernoemen, verplaatsen, verwijderen met impact, relatie leggen volgens de regels, view-object plaatsen of verplaatsen, import en export.
5. **Validatie, audit en tests**, inclusief round-trip en smoke.
6. **GUI** op basis van deze contracten, per scherm-slice (§11).

Werkafspraak per feature, in deze volgorde:

1. Bepaal de benodigde concepten, relaties en shapes.
2. Pas de assets of de generator aan.
3. Ontwerp de app-api-contracten (OpenAPI).
4. Implementeer de mapping van triples naar businessobjecten.
5. Implementeer de procesactie met validatie, transactie en audit.
6. Voeg unit-, contract- en smoke-tests toe.
7. Werk de scherm-slice uit.
8. Bouw de GUI.
9. Controleer het resultaat visueel tegen de Archi-referentie.

Een frontend-prototype mag, maar wordt daarna teruggebracht naar contracten en semantiek.

### Semantische assets en installatie

- Het metamodel, de shapes, de waardelijsten, de relatieregels en de viewpoints staan als Turtle-bestanden in de repo. Waar ze uit Archi-bronbestanden zijn afgeleid, worden ze gegenereerd (§8).
- De installatie leest Turtle, skolemiseert blank nodes naar stabiele IRI's onder `SEMANTIC_BASE_IRI` en schrijft in chunks via `POST /triples/batch`.
- Volgorde: eerst het metamodel en de vaste concepten, daarna eventuele profieldata, en de complete SHACL-shapeset atomair als laatste stap. De installatie is pas gereed na een geslaagde datasetvalidatie.
- Installatieprofielen:
  - `empty`: metamodel, shapes, relatieregels en viewpoints;
  - `demo`: daarbovenop het Archisurance-voorbeeldmodel.
- De contractcatalogus (concepttypen, attributen, regels) wordt uit de assets afgeleid. Er bestaat geen tweede, handmatig bijgehouden lijst in TypeScript.

## 5. Monorepo en stack

De onderbouwing staat in [technologiekeuze.md](technologiekeuze.md). Samengevat:

- TypeScript (strict, ESM) in de hele stack. Runtime: Node.js 26 LTS, met Node 24 LTS als terugval tot de LTS-promotie.
- Workspaces met pnpm ([ADR-0002](adr/0002-pnpm-workspaces.md)). TypeScript project references voor incrementele typechecks.
- `apps/app-api`: Fastify, schema-first met TypeBox, waaruit OpenAPI wordt gegenereerd. De HealthyData-client wordt gegenereerd uit de OpenAPI van HealthyData.
- `apps/web`: React en Vite. De diagram-engine is framework-onafhankelijk; welke het wordt, bepaalt een spike (§12-C).
- Testen: Vitest, Playwright, fast-check en MSW. Kwaliteit: ESLint (type-aware), Prettier, dependency-cruiser en knip.

Voorgestelde indeling:

```text
apps/
  app-api/              WebArchi-orchestratie boven HealthyData
  web/                  React-editor: modelboom, diagram, eigenschappen
packages/
  core/                 isomorf: metamodel, relatieregels, viewpoints, commands (deels gegenereerd uit Archi)
  archimate-io/         isomorf: .archimate- en Open Group exchange-format parse/serialize
  notation/             isomorf: ArchiMate-figuren als SVG-geometrie (port van de draw2d-figuren)
  diagram-engine/       browser: rendering en interactie, framework-onafhankelijk
  semantic-install/     Node: TTL-assets, skolemisering, installatieprofielen, batch-writes
infra/docker/           preview- en smoke-stack
scripts/                generators (ecore/relationships/viewpoints → TTL), HealthyData-sync en -check, fixturebeheer
tests/                  integration, e2e, fixtures
docs/                   afspraken, ADR's, commit-samenvattingen
archi-master/           read-only Archi-referentiebron (zie §8)
```

Taal: documentatie in het Nederlands; code, identifiers, API-velden en commitberichten in het Engels. Commitberichten volgen conventional commits (`feat:`, `fix:`, `docs:`, `test:`).

## 6. Identiteit

Iedere semantische resource heeft in de API drie velden met een vaste rol:

- `iri` is de persistente identiteit in OneDB en de identiteit in de audit;
- `id` is de route-identiteit van de app-api, stabiel binnen het API-contract en bedoeld voor URL's, filters en UI-state;
- `label` is uitsluitend presentatie.

Beslissingen worden nooit op labels of vrije tekst genomen.

Specifiek voor Archi:

- Archi-ID's zijn alleen uniek binnen één model (Archisurance gebruikt bijvoorbeeld `650`). Een IRI bevat daarom altijd de modelscope, bijvoorbeeld `<SEMANTIC_BASE_IRI>model/<modelId>/concept/<archiId>`.
- De oorspronkelijke Archi-ID blijft bewaard als literal, zodat een export weer een geldig en herkenbaar `.archimate`-bestand oplevert.
- Nieuwe objecten krijgen een ID in Archi-stijl (`id-<uuid>`).
- De app-api kent één gedeelde identity-helper voor IRI-normalisatie en de vertaling tussen IRI en `id`. Services doen geen eigen string-slicing op IRI's.

## 7. Mutaties, audit en undo

- Iedere gebruikershandeling is één app-api-operatie en één atomische HealthyData-transactie. Voorbeeld: "element uit model verwijderen" verwijdert ook de bijbehorende relaties en view-referenties.
- Destructieve acties tonen eerst de impact via een dry-run. Dat sluit aan op het bestaande Archi-gedrag ("element wordt gebruikt in views").
- Iedere mutatie legt provenance vast met `prov:wasAttributedTo` en `prov:generatedAtTime`. Of daarnaast volledige versiehistorie wordt bewaard, is nog open (§12-B).
- Undo/redo loopt via een client-side commandstack. Een undo is een nieuwe, inverse app-api-operatie, geen rollback in de database. Bij een conflict (409) wordt dat aan de gebruiker getoond.
- Relaties zijn eigen resources, geen kale triples. ArchiMate-relaties hebben namelijk een ID, naam, documentatie en properties, kunnen in views voorkomen en kunnen zelf bron of doel van een relatie zijn (bijvoorbeeld een associatie naar een relatie, of via een junction).
- Fouten zijn voorspelbaar: 400 voor ongeldige invoer, 404 voor onbekende resources en 409 voor conflicten en niet-toegestane overgangen. De foutvorm sluit aan op die van HealthyData (`statusCode`, `message`, `method`, `path`, `timestamp`, optioneel `errors`).

## 8. Archi als referentiebron

- `archi-master/` is read-only. De broncode wordt nooit aangepast en maakt geen deel uit van de build.
- De bronversie ligt vast als git-submodule op upstream-commit `fbfa447` (`5.10.0-SNAPSHOT`, 2026-10-02). Zie [ADR-0001](adr/0001-archi-bron-als-submodule.md).
- Traceerbaarheid: ieder geporteerd onderdeel noemt de Archi-bronbestanden of -klassen in een headercommentaar en in de commit-samenvatting.
- Gegenereerde assets: `archimate.ecore`, `relationships.xml` en `viewpoints.xml` worden met een generator in `scripts/` omgezet naar Turtle. Regeneratie is reproduceerbaar, en de gegenereerde uitvoer wordt niet handmatig bewerkt.
- Gedragsreferentie: iedere GUI-slice beschrijft het Archi-referentiegedrag en de bewuste afwijkingen daarvan.
- Licentie: Archi valt onder de MIT-licentie (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group). Geporteerde code en assets, zoals iconen en figuurgeometrie, behouden de copyright- en licentievermelding via `THIRD_PARTY_NOTICES.md`.
- Merknamen: volgens `archi-master/com.archimatetool.help/help/Text/intro.html` is "Archi®" een geregistreerd merk van Phillip Beauvoir, en zijn "ArchiMate®" en "TOGAF®" geregistreerde merken van The Open Group. Zie §12-F voor de productnaam.
- Scope van de eerste fase: model, modelboom, eigenschappen, ArchiMate-views, `.archimate`-import en -export. Later volgen het Open Group exchange format, CSV, validator (`hammer`), navigator (`zest`), specialisaties/profielen, afbeeldingen, sketch en canvas. Niet porten: `jasperreports`, `commandline`, `p2`/updates, `help` en de Eclipse-specifieke UI-infrastructuur.

## 9. Testen

Alle tests, fixtures en scripts staan in de repo. Lokale randvoorwaarden (Docker-volumes, `node_modules`, `.env`, secrets) blijven buiten de repo, maar zijn gedocumenteerd en reproduceerbaar te starten.

| Laag | Inhoud | Omgeving |
| --- | --- | --- |
| Unit | metamodel, relatieregels, XML↔RDF-mapping, view-models, commandstack; property-based tests (willekeurige modellen, willekeurige command-reeksen met undo) | geen Docker |
| Contract / round-trip | `.archimate` importeren → RDF → exporteren en canoniek vergelijken; fixtures: Archisurance, `compatibility_test1..3`, `testmodel1` en `model_zipped` uit `archi-master/tests` | geen Docker voor de pure mapping; smoke voor de opslag-round-trip |
| Contract HealthyData | client-types opnieuw genereren uit de OpenAPI van de actuele HealthyData-`main`; assets valideren met dezelfde SHACL-engine-versie als HealthyData | CI |
| Integratie / smoke | installatie, Archisurance-import, readmodels, mutaties met 400/404/409-paden, concurrency-conflict, verwijderimpact, `POST /validation/dataset` | `webarchi-smoke` |
| E2E / GUI | Playwright op desktop; views visueel vergelijken met referentie-exports uit Archi desktop (golden images) | `webarchi-smoke` |
| Performance | triples per model, duur van één mutatie bij oplopende datasetgrootte, openingstijd van views, aantal HealthyData-calls per readmodel (via `Server-Timing`) | `webarchi-smoke` |

Verder:

- **Bevroren fixtures:** een Archisurance-baseline en een gegenereerd groot model. Een fixture-update is bewust en moet worden gereviewd; datzelfde geldt voor de golden images.
- **Lezen schrijft niets:** een database-fingerprint vóór en na de navigatiegroep bewijst dat openen en navigeren geen writes doen.
- **Minimale checks per wijziging:**
  - documentatie: `git diff --check`;
  - code: typecheck, lint en unittests;
  - app-api, install of opslag: daarnaast de relevante smoke-test;
  - zichtbare UI: daarnaast een visuele controle op desktop.
- **Startwaarden voor prestatiebudgetten**, te kalibreren in iteratie 2:
  - een view van Archisurance-formaat opent binnen 2 s;
  - één editor-mutatie duurt korter dan 1 s;
  - een API-leesaanvraag heeft een harde grens van 10 s.

## 10. Omgevingen

| Stack | Web | App-api | HealthyData | PostgreSQL | Compose |
| --- | --- | --- | --- | --- | --- |
| `webarchi-preview` | 5273 | 3200 | 3010 | 5442 | `infra/docker/docker-compose.preview.yml` |
| `webarchi-smoke` | 5274 | 3201 | 3011 | 5443 | `infra/docker/docker-compose.test.yml` |

- De poorten wijken af van de HealthyData-standaard (3000, 5432), zodat de stacks naast andere lokale Docker-omgevingen kunnen draaien. Ze luisteren alleen op `127.0.0.1`.
- **Lokale ontwikkelservers** (`pnpm dev`: app-api 3202, web 5272) gebruiken de HealthyData van de smoke-stack, nooit die van de preview: ontwikkeling kan testdata schrijven.
- **Eigen HealthyData en PostgreSQL per stack.** Deel nooit een HealthyData-database met een andere applicatie: SHACL valideert de volledige graph, dus shapes van andere applicaties zouden op WebArchi-writes gelden (en andersom), en de triple-limiet zou gedeeld worden.
- **Preview:** handmatige beoordeling en demo's, met persistente data. `stack:preview:update` behoudt de data; `destroy` en `reset` worden alleen op expliciet verzoek gebruikt.
- **Smoke:** uitsluitend voor smoke-tests en reproduceerbare testscenario's. Deze stack mag opnieuw opgebouwd en vervuild worden.

### HealthyData volgt altijd de actuele `main`

Uitgangspunt: iedere WebArchi-omgeving draait HealthyData op de actuele `main` van `https://github.com/SynArch-NL/HealthyData`. Dat geldt voor preview, smoke en CI.

- **Bron.** De stacks bouwen HealthyData niet vanuit een ontwikkel-checkout, die op een feature-branch kan staan, maar vanuit een door scripts beheerde clone in `.cache/healthydata/` (staat in `.gitignore`). Bestanden in die clone worden nooit handmatig gewijzigd.
- **Synchronisatie.** `scripts/healthydata-sync.mjs` (`pnpm healthydata:sync`) haalt `origin/main` op en zet de clone daar detached op, vóór iedere `stack:*:up` en `stack:preview:update`. De preview-update herbouwt daarom ook de HealthyData-API, met behoud van het PostgreSQL-volume.
- **Herleidbaarheid.** Het HealthyData-image krijgt de commit-hash als label `org.opencontainers.image.revision`. De commit-samenvatting van iedere werkset noemt de HealthyData-commit waarmee is getest.
- **Controle.** `scripts/healthydata-check.mjs` (`pnpm healthydata:check`) vergelijkt de revisie van de draaiende HealthyData-container met `git ls-remote origin refs/heads/main`:
  - de smoke-suite stopt bij een verschil;
  - `stack:preview:update` meldt een verschil;
  - CI checkt HealthyData uit op `main` en logt de commit.
- **Dagelijkse CI-run.** Een geplande CI-run draait de smoke-suite dagelijks tegen de nieuwste `main`. Zo valt een brekende HealthyData-wijziging ook op zonder WebArchi-commit.
- **Schemawijzigingen.** Bij iedere start past een eenmalige service (`healthydata-schema`) het idempotente `sql/OneDB Postgres.sql` van HealthyData-`main` toe. Schemawijzigingen komen zo ook op een gevulde preview mee, zonder reset. Datamigraties buiten dat schema, en een major-upgrade van PostgreSQL (vastgezet op 16), zijn expliciete, gedocumenteerde stappen. Een reset van de previewdata is daarvoor geen optie.
- **Uitzondering.** Breekt een nieuwe HealthyData-`main` WebArchi, dan mag een stack alleen met een expliciet besluit tijdelijk op een eerdere commit worden vastgezet. Reden en hersteltaak staan in de commit-samenvatting. Het herstel loopt via een aanpassing in WebArchi of een PR naar HealthyData (met akkoord, zie `AGENTS.md`), waarna de koppeling weer `main` volgt.

## 11. Git, documentatie, GUI-slices en CI

### Git en commits

- Werk altijd op een feature- of iteratiebranch; nooit rechtstreeks op `main`. Nieuwe branches maak je alleen op verzoek.
- Iedere werkset bevat in dezelfde commit een `docs/commit-summary-<iteratie-of-onderwerp>.md`. Die beschrijft:
  - scope;
  - belangrijkste wijzigingen;
  - geraakte Archi-bronnen;
  - validatie, inclusief niet-uitgevoerde checks en de gebruikte HealthyData-commit;
  - beperkingen en vervolgwerk.
- Wijzigingen in HealthyData alleen na expliciet akkoord, via een eigen branch en een PR naar `main` (details in `AGENTS.md`).

### Beslissingen

Architectuurbeslissingen worden vastgelegd als ADR in `docs/adr/` (licht MADR-formaat), met context, opties, besluit en gevolgen.

### GUI-slices

Zichtbare GUI wordt per scherm of schermonderdeel als verticale slice uitgewerkt, in deze volgorde:

1. **Schermintentie:** doelgroep, doel, primaire acties, wat het scherm bewust niet doet, en het Archi-referentiegedrag (bronklassen) met de bewuste afwijkingen.
2. **Informatiearchitectuur:** wat initieel zichtbaar is en wat lazy laadt, filters en groepering, en de states loading, empty, error en blocked.
3. **Contractmatrix:** per behoefte het bestaande of nieuwe app-api-contract, validatie en foutpaden, audit/provenance en de prestatieverwachting.
4. **App-api-slice:** ontbrekende contracten, met tests en de relevante smoke.
5. **Mock/fixture-slice:** realistische states in dezelfde responsevorm als de app-api (MSW).
6. **GUI-slice:** view-model, componenten, de states uit stap 2, en de visuele controle tegen de Archi-referentie.
7. **Validatie en commit-samenvatting.**

Mutatieknoppen komen er pas als er een app-api-contract voor bestaat. React-componenten bevatten geen domeinberekeningen.

Voorbeelden van passende slices: `model-tree`, `properties-panel`, `view-render-readonly`, `view-move-resize`, `palette`, `relationship-create`, `viewpoint-filter`, `import-archimate`, `export-archimate`. Te groot als slice: "diagrameditor bouwen".

### CI en contracten

- **CI-jobs:**
  - `checks`: typecheck, lint, unittests, generatorcontrole (de gegenereerde assets zijn actueel) en de HealthyData-contractcheck;
  - `integration-smoke`: HealthyData uitchecken op `main` (secret `HEALTHYDATA_REPO_TOKEN`), de smoke-stack starten, de smoke-suite draaien en `test-results/` als artifact bewaren;
  - een geplande dagelijkse run van `integration-smoke` (§10).
- **OpenAPI:** de app-api publiceert een OpenAPI-contract. Contractwijzigingen zijn daardoor zichtbaar in de diff, en de webclient en mocks worden ervan afgeleid.

## 12. Open beslissingen

| # | Beslissing | Opties | Aanbeveling |
| --- | --- | --- | --- |
| A | Granulariteit van diagramopslag | (1) alles als triples; (2) concept- en viewreferenties als triples en geometrie/stijl als compacte literal per view of object | Beslissen op basis van een spike die Archisurance en een groot model meet tegen de SHACL-limiet en de mutatieduur. Voorkeur voor (1) zolang de budgetten dat toelaten. |
| B | Actuele staat of versiehistorie | (1) muteerbare actuele staat via `/triples/transaction` plus een provenance-log; (2) append-only versies per wijziging | (1) voor diagramgeometrie; voor modelinhoud expliciete "modelversies" of snapshots als aparte feature. |
| C | Diagram-engine | eigen SVG-engine; JointJS core; maxGraph; React Flow; Eclipse GLSP/Sprotty | Een spike: eigen SVG-engine (voorkeur) tegen JointJS core. Zie [technologiekeuze.md](technologiekeuze.md) §3. |
| D | Afdwingen van relatieregels | regels als data, gehandhaafd in de app-api; of als SHACL-shapes | Regels als data in OneDB, uitgevoerd door de app-api (en door de client voor directe feedback). SHACL voor structurele constraints. De ~4.000 regels in `relationships.xml` als SHACL-alternatieven zijn waarschijnlijk te zwaar per write. |
| E | Modellen per dataset | meerdere modellen in één HealthyData-dataset; of één instantie per model | Meerdere modellen per dataset, gescheiden via IRI-scope; herzien na de meting uit A. |
| F | Productnaam | "WebArchi" bevat het geregistreerde merk "Archi" | Vóór publicatie een naam kiezen die geen goedkeuring door Archi suggereert, of toestemming vragen. Intern volstaat "WebArchi" als werknaam. |
| G | UI-taal | Engels (zoals Archi) met i18n, of Nederlands | Engels als basis met i18n-structuur; de Archi-`messages.properties` kunnen als bron dienen. |
| H | Authenticatie en meerdere gebruikers | single-user eerst, of meteen RBAC | Eerst single-user met een actor-ID voor provenance; RBAC als latere slice. Optimistische concurrency vanaf het begin. |
| I | Locatie van commit-samenvattingen | `docs/commit-summary-*.md` of `docs/commit-summaries/` | Een submap, zodat `docs/` overzichtelijk blijft bij veel werksets. Tot er een besluit is, geldt de regel uit `AGENTS.md`. |
| J | Archi-bron | zip-kopie in `archi-master/`, of een git-submodule op een upstream-commit | **Besloten:** submodule op `fbfa447`, zie [ADR-0001](adr/0001-archi-bron-als-submodule.md). |
| K | Afbeeldingen (images, profielafbeeldingen) | `xsd:hexBinary` in OneDB, of buiten OneDB | Uitstellen tot na de eerste fase. Opslag buiten OneDB vraagt een expliciete architectuurbeslissing, omdat dit afwijkt van "OneDB is de centrale opslag". |
| L | Package manager | pnpm workspaces; npm workspaces | **Besloten:** pnpm, zie [ADR-0002](adr/0002-pnpm-workspaces.md). |

## 13. Voorgestelde eerste iteraties

0. **Repo-opzet** (uitgevoerd, zie `docs/commit-summary-iteration00-repo-opzet.md`): `git init` en een GitHub-repo, een monorepo-skelet, de lint/typecheck/testtooling, de compose-stacks met de poorten uit §10, de HealthyData-sync en -check, CI, `README.md` en `docs/testing.md`.
1. **Semantische basis:** generator voor ecore/relationships/viewpoints → TTL, SHACL-shapes, installatieprofielen `empty` en `demo`, capabilitycheck en de contractcatalogus-route.
2. **Import, opslag en export:** Archisurance en de compatibiliteitsmodellen importeren via de app-api, readmodels voor modelboom en view, `.archimate`-export, round-trip-tests en de spike uit §12-A (triples, latency, limieten).
3. **Modelbewerkingen:** aanmaken, hernoemen, verplaatsen, properties, verwijderen met impact, relaties volgens de regels, conflictafhandeling, provenance en de smoke-suite.
4. **GUI read-only:** modelboom, eigenschappen en view-rendering van de notatie; visuele vergelijking met Archi-exports. De spike uit §12-C komt hiervóór.
5. **Diagrambewerking:** verplaatsen, resizen, verbinden, bendpoints, palette, viewpoints en undo/redo.

## 14. Korte ontwikkelprompt

```text
Werk in `C:\_code\WebArchi`. Volg `AGENTS.md`, `docs/ontwikkelafspraken.md` en `docs/technologiekeuze.md`.

Ontwikkel data-first: semantische assets/contracten -> app-api/businessobjecten/procesacties -> tests -> GUI-slice.
HealthyData blijft generiek en draait op de actuele `main`; de app-api praat alleen via de HealthyData API met opslag
en exposeert geen generieke OneDB-proxy. De webapp bevat geen eigen waarheid over relatieregels, validatie of verwijderimpact.
`archi-master/` is read-only referentie; noem de Archi-bronklassen van ieder geporteerd onderdeel.

Feature: [BESCHRIJF FEATURE]
Archi-referentie: [BRONKLASSEN / GEDRAG]
Scope: [SEMANTIEK / API / WEB / TESTS / DOCS]
Acceptatiecriteria: [CRITERIA, incl. round-trip waar relevant]
Buiten scope: [NIET DOEN]

Analyseer relevante code, implementeer volgens bestaande patronen, voeg passende tests toe, draai minimaal typecheck,
lint en unittests (plus relevante smoke), en rapporteer gewijzigde bestanden plus checks.
```
