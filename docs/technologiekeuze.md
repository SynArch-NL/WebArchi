# Technologiekeuze WebArchi: onafhankelijke beoordeling

Status: advies van 2026-10-05.

Deze beoordeling vertrekt uitsluitend vanuit wat WebArchi technisch vraagt. Welke technologie HealthyData intern gebruikt, telt niet mee: WebArchi praat met HealthyData alleen via HTTP en OpenAPI. Een samenvatting van de gekozen stack staat in §8. De afspraken die hierop voortbouwen, staan in [ontwikkelafspraken.md](ontwikkelafspraken.md) §5.

Vaste randvoorwaarden: HealthyData als opslag (HTTP/JSON met OpenAPI), ontwikkeling op Windows, CI en containers op Linux.

## 1. Wat het project technisch vraagt

| Eis | Bron / omvang | Gevolg voor de keuze |
| --- | --- | --- |
| Een volwaardige diagrameditor in de browser | Archi heeft 104 figuurklassen, geneste elementen, relaties naar relaties, junctions, bendpoints, een Manhattan-router, eigen anchors (`OrthogonalAnchor`), een `TextRenderer` met labelexpressies, zoom, direct edit en SVG/PNG-export. | De diagram-engine is de belangrijkste toolkeuze (§3). |
| Een IDE-achtige werkomgeving | Modelboom, eigenschappen, palette, outline, dockbare panelen, veel toetsenbordgebruik. | UI-ecosysteem en toegankelijkheid wegen zwaar. |
| Dezelfde regels op twee plekken | Relatieregels, viewpoints en metamodel zijn in de client nodig voor directe feedback (welke relatie mag hier?) en in de app-api voor de afdwinging. | Eén implementatie die in browser én server draait voorkomt dat de twee uit elkaar groeien. |
| Bestandsformaten | `.archimate` (XML, ook als zip met afbeeldingen), Open Group exchange format (met XSD), CSV. | Streaming XML-parsing, deterministische serialisatie, XSD-validatie. |
| RDF en SHACL | Turtle-assets, mapping naar triples, SHACL Core-validatie in HealthyData. | Een volwassen RDF-bibliotheek; liefst dezelfde SHACL-engine als HealthyData. |
| Een backend die vooral wacht op I/O | De app-api orkestreert HTTP-calls naar HealthyData en rekent nauwelijks. | Een async I/O-runtime is ruim voldoende; ruwe rekenkracht is geen criterium. |
| Port van ±1.500 Java-bestanden | Eclipse RCP, SWT, GEF en draw2d bestaan niet in de browser. | Concepten porten, niet regel voor regel vertalen. |
| Toekomst | Scripting (jArchi gebruikt JavaScript), rapportages, samenwerken. | Een JavaScript-runtime is hier een voordeel. |

## 2. Ontwikkeltaal

### Frontend

**TypeScript.** Er is geen serieus alternatief. WebAssembly-talen (Kotlin/Wasm, Rust met Yew/Leptos, C# met Blazor) hebben een zwak ecosysteem voor DOM- en SVG-editors en voegen interop-kosten toe, zonder voordeel voor dit type applicatie.

### Backend

| Optie | Codedeling met de client | Hergebruik van Archi-code | RDF/XML-ecosysteem | Oordeel |
| --- | --- | --- | --- | --- |
| **TypeScript / Node.js** | volledig: metamodel, regels, commands, notatie, I/O | geen (concepten porten) | goed (N3.js, `shacl-engine`, saxes, xmllint-wasm) | **aanbevolen** |
| Java / Kotlin met de EMF-code van Archi | geen; regels dubbel (Java + TS) | hoog voor model en I/O | uitstekend (Jena, JAXB) | afgewezen: twee implementaties van de regels, zware EMF/OSGi/Tycho-build, en daarbovenop nog een EMF↔RDF-mapping |
| C# / .NET | geen | geen | redelijk (dotNetRDF) | geen voordeel ten opzichte van TS |
| Go | geen | geen | zwak voor RDF/SHACL | afgewezen |
| Python | geen | geen | goed (rdflib, pySHACL) | geen codedeling en een zwakkere typering |
| Rust | beperkt (via WASM) | geen | beperkt | te hoge ontwikkelkosten voor een I/O-gebonden laag |

Conclusie: **TypeScript voor de hele stack, met een isomorfe kern.** De packages `core` (metamodel, relatieregels, viewpoints, command-definities), `notation` (notatiegeometrie) en `archimate-io` (`.archimate`- en exchange-format-I/O) draaien zowel in de browser als in de app-api.

Dit verdraagt zich met de afspraak dat de web-app geen eigen waarheid heeft. De regels zelf komen als data uit OneDB, via de app-api. De client gebruikt dezelfde code alleen voor directe feedback, en de app-api blijft degene die de regels afdwingt.

Afgewezen routes om Archi zoveel mogelijk ongewijzigd te draaien:

- **Eclipse RAP:** draait SWT-UI's server-side in de browser, maar ondersteunt GEF/draw2d onvoldoende. De UI blijft dan op de server en sluit niet aan op HealthyData.
- **CheerpJ, TeaVM of J2CL** (Java naar de browser): SWT en GEF worden niet ondersteund, de bundels worden zwaar, en voor CheerpJ gelden commerciële licentievoorwaarden.
- **Sirius Web** (EMF met Spring en React, sinds 2024 op React Flow) en **Eclipse GLSP** (een TS-client met Sprotty en een Java- of Node-server): dit zijn frameworks voor web-modelleertools. Ze leggen wel een eigen architectuur op: een eigen persistentie (Sirius Web) of stateful serversessies met een eigen commandstack en protocol (GLSP). Dat botst met een stateless app-api boven HealthyData. Hun concepten zijn wel bruikbaar als inspiratie.

Bruikbaar is wel **Archi zelf als testorakel.** De headless command-line van Archi (`com.archimatetool.commandline`) kan referentie-exports maken (exchange format, CSV) om de compatibiliteit van WebArchi tegen te toetsen. Dat vraagt Java en een Archi-installatie, dus waarschijnlijk alleen lokaal of in een periodieke CI-job.

### Taal- en runtime-instellingen

- TypeScript met `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` en `verbatimModuleSyntax`; overal ESM.
- Runtime-validatie op iedere systeemgrens: HealthyData-responses, imports en requestbodies.
- **Node.js 26**: volgens planning LTS vanaf oktober 2026. Tot die promotie is Node 24 LTS de terugvaloptie. Vanaf Node 27 brengt Node.js nog één major per jaar uit (in april, met LTS in oktober). Deno en Bun bieden hier geen voordeel dat opweegt tegen de bredere compatibiliteit van Node met Docker-images, Playwright en tooling.

## 3. Diagram-engine

| Criterium | Eigen SVG-engine (GEF-concepten geport) | JointJS core | maxGraph | React Flow (xyflow) | GLSP / Sprotty | yFiles / GoJS |
| --- | --- | --- | --- | --- | --- | --- |
| Nesting met relatieve coördinaten zoals Archi | ja, by design | ja (embedding) | ja (groups) | beperkt (sub-flows) | ja | ja |
| Relatie naar relatie, junctions | ja, by design | ja (link-to-link sinds 3.0) | ja (connectable edges) | nee, alleen via workarounds | ja | ja |
| Bendpoints en orthogonale routing | port van draw2d-router en -anchors | ja (vertices, manhattan-router) | ja (edge styles) | maatwerk | ja | ja |
| Wie bezit het model | het WebArchi-model | de library (eigen graph-model) | de library (eigen graph-model) | de library | de server (GLSP) | de library |
| Licentie | eigen code (MIT-attributie Archi) | MPL-2.0 (veel editortools zitten in het commerciële JointJS+) | Apache-2.0, nog 0.x | MIT | EPL-2.0 | commercieel |
| Inspanning | hoog | middel | middel | middel, met slechte fit | hoog (architectuur) | laag tot middel, maar betaald |

Het belangrijkste inzicht: het Archi-model, met relatieve bounds en bendpoints die relatief zijn ten opzichte van bron en doel, moet leidend zijn. Een library met een eigen graph-model dwingt tot synchronisatie in twee richtingen tussen twee modellen, en dat is in dit soort editors de grootste bron van bugs. Een eigen engine kan bovendien de 104 draw2d-figuren porten als pure functies (bounds + stijl → SVG), en de `ManhattanConnectionRouter` en anchors direct overnemen. Daarmee krijg je de hoogste visuele trouw aan Archi.

**Aanbeveling:** een getimeboxte spike van één à twee weken: een eigen SVG-engine tegen JointJS core. De spike rendert drie Archisurance-views en implementeert twee interacties: een genest element verplaatsen met de verbindingen eraan, en een relatie naar een relatie leggen. Mijn verwachting is dat de eigen engine wint op trouw en eenvoud. JointJS core is de beste terugvaloptie als de inspanning tegenvalt.

React Flow valt af voor deze notatie (geen verbindingen tussen relaties). GLSP valt af om architectuurredenen. yFiles en GoJS zijn alleen het overwegen waard als er budget is.

Kleine hulpbibliotheken bij een eigen engine:

- `d3-zoom` (ISC) voor pan en zoom;
- `rbush` (MIT) als ruimtelijke index voor hit-testing en marquee-selectie;
- later eventueel `elkjs` (EPL-2.0) voor automatische layout.

## 4. Frontend

| Onderdeel | Keuze | Waarom |
| --- | --- | --- |
| UI-framework | React | Het grootste ecosysteem voor IDE-achtige componenten. De diagram-engine blijft framework-onafhankelijk (plain TS), zodat het canvas niet afhangt van de React-reconciliatie. Svelte 5 en SolidJS zijn verdedigbaar (fijnmazige reactiviteit), maar hun ecosysteem voor docking, trees en toegankelijkheid is kleiner. |
| Build | Vite | Snel, standaard, goede werking op Windows. |
| Docking-layout | `dockview` (MIT) | Panelen zoals in Archi (boom, eigenschappen, outline, palette). |
| Modelboom | `headless-tree` of `react-arborist` | Gevirtualiseerd, voor modellen met duizenden nodes. |
| Toegankelijke primitives | React Aria Components (Apache-2.0) | Focus- en toetsenbordbeheer voor menu's, contextmenu's en dialogen. |
| Serverstate | TanStack Query | Caching en invalidatie van readmodels. |
| Editorstate en undo | Een eigen commandstack (port van het GEF-`Command`-patroon) op een immutable model; Immer `produceWithPatches` levert inverse patches. | Undo/redo zonder rollback in de database. De app-api-operaties blijven leidend. |
| i18n | Lingui of i18next | Archi's `messages.properties` zijn om te zetten. |
| Markdown in documentatie | `markdown-it` met DOMPurify | Archi ondersteunt Markdown in documentatievelden. |
| Styling | CSS Modules met CSS custom properties | Thema's en donker thema, zoals de Archi-themes, zonder zwaar CSS-framework. |

Een generieke formulierlaag zoals JSON Forms voegt hier weinig toe. Eigenschappenpanelen volgen rechtstreeks uit de metamodelmetadata per concepttype.

## 5. Backend (app-api)

| Onderdeel | Keuze | Waarom |
| --- | --- | --- |
| HTTP-framework | Fastify | Schema-first: één schema levert validatie, serialisatie en OpenAPI (`@fastify/swagger`). Hono is een lichter alternatief. NestJS voegt DI- en decoratorlagen toe die een orkestratielaag niet nodig heeft. |
| Schema's | TypeBox (of Zod 4, maar kies er één) | TypeBox is direct JSON Schema, dus geen verlies bij het genereren van OpenAPI. |
| HealthyData-client | Types gegenereerd uit HealthyData `/docs/openapi.json` met `openapi-typescript` en `openapi-fetch` | Getypeerde calls; in CI zichtbaar wanneer het HealthyData-contract afwijkt. |
| Webclient van de app-api | Dezelfde generatie uit de OpenAPI van de app-api | Contractwijzigingen worden compileerfouten. |
| XML | `saxes` (streaming) voor import; een eigen deterministische serializer voor export; `xmllint-wasm` (MIT, libxml2) voor XSD-validatie; `fflate` voor gezipte `.archimate`-archieven | Grote modellen, stabiele round-trip-diffs, XSD-validatie zonder native dependency. |
| RDF | N3.js voor Turtle; `shacl-engine` in dezelfde versie als HealthyData op `main` (nu 1.1.2) | Assets en gemapte modellen al in unittests valideren, zonder Docker, met dezelfde engine als productie. De contractcheck in CI meldt een versieverschil met HealthyData-`main`. |
| CSV | `csv-parse` / `csv-stringify` | Port van de CSV-import en -export van Archi. |
| Logging en tracing | pino (ingebouwd in Fastify), een `Server-Timing`-header en later OpenTelemetry | Readmodel-prestaties vanaf dag één zichtbaar. |

## 6. Testen en kwaliteit

| Tool | Gebruik |
| --- | --- |
| Vitest | Unittests, ook in browser-mode voor figuurrendering. |
| Playwright | E2E, traces, visuele vergelijking. |
| **fast-check** (property-based) | Willekeurige modellen: import → RDF → export moet hetzelfde model opleveren. Willekeurige command-reeksen gevolgd door volledige undo moeten de oorspronkelijke staat opleveren. Dit past bijzonder goed bij een port met round-trip-eisen. |
| MSW (Mock Service Worker) | De mock/fixture-stap van de GUI-slices, met dezelfde handlers in tests en lokale ontwikkeling. |
| **dependency-cruiser** | Laagregels automatisch afdwingen: `web` mag geen app-api-internals importeren, de app-api geen database-drivers, en `core` geen DOM- of netwerk-I/O. |
| knip | Ongebruikte code en dependencies opsporen. |
| ESLint met typescript-eslint (type-aware), plus Prettier | Onder andere `no-floating-promises`, essentieel bij een async orkestratielaag. |
| Testcontainers (optioneel) | Geïsoleerde integratietests op tijdelijke poorten in CI. De vaste smoke-stack blijft bestaan voor flows. |
| autocannon (MIT) | Prestatiebudgetten van de API. |

Visuele vergelijking met Archi-exports: pixeldiffs wijken af door verschillen in fontrendering. Daarom vergelijken we de geometrie (bounds uit de SVG-DOM tegen het model) exact, en afbeeldingen met een tolerantie. De golden images komen na review uit onze eigen renderer.

## 7. Monorepo en werkwijze

- **pnpm workspaces:** de strikte `node_modules` voorkomt phantom dependencies en versterkt zo de packagegrenzen. pnpm is snel op Windows, en de versie wordt vastgezet via het `packageManager`-veld. npm workspaces is eenvoudiger en een acceptabel alternatief, maar dwingt grenzen minder af.
- **TypeScript project references** (`tsc -b`) voor incrementele typechecks. Turborepo pas toevoegen als taken merkbaar traag worden.
- Versies vastzetten via `.nvmrc`/`engines` en `packageManager`; `.gitattributes` met `eol=lf`; Renovate voor dependency-updates.
- **ADR's** in `docs/adr/` (licht MADR-formaat) voor de open beslissingen. Er staan er nu twaalf open in de ontwikkelafspraken, en een vaste vorm houdt ze herleidbaar.

## 8. Samenvatting van de stack

| Gebied | Keuze | Status |
| --- | --- | --- |
| Taal en runtime | TypeScript (strict, ESM), Node.js 26 LTS (terugval 24 LTS) | advies |
| Architectuur | isomorfe kern (`core`, `notation`, `archimate-io`) gedeeld door web en app-api | advies |
| Workspaces | pnpm, met TypeScript project references | besloten ([ADR-0002](adr/0002-pnpm-workspaces.md)) |
| App-api | Fastify, TypeBox, OpenAPI, gegenereerde HealthyData-client | advies |
| Web | React, Vite, dockview, `headless-tree`/`react-arborist`, React Aria, TanStack Query, eigen commandstack met Immer-patches | advies |
| Diagram-engine | eigen SVG-engine (voorkeur) of JointJS core | spike (ontwikkelafspraken §12-C) |
| Bestanden en RDF | saxes, eigen serializer, xmllint-wasm, fflate, N3.js, `shacl-engine`, csv-parse | advies |
| Testen | Vitest, Playwright, fast-check, MSW, optioneel Testcontainers, autocannon | advies |
| Kwaliteit | ESLint (type-aware), Prettier, dependency-cruiser, knip, Renovate | advies |
| Beslissingen | ADR's in `docs/adr/` | ingevoerd |

## Bronnen voor de actuele stand van externe tools

- maxGraph, opvolger van het end-of-life mxGraph, nog 0.x: <https://github.com/maxGraph/maxGraph>
- JointJS core onder MPL-2.0, link-to-link-verbindingen: <https://github.com/clientIO/joint>
- React Flow zonder native verbindingen tussen edges: <https://reactflow.dev/examples/edges/temporary-edges>
- Sirius Web op React Flow sinds 2024.3: <https://blog.obeosoft.com/sirius-web-2024-5-0>
- Eclipse GLSP (Sprotty-client, Node-server): <https://eclipse.dev/glsp/>
- xmllint-wasm (MIT, libxml2 2.13): <https://github.com/notengrafik/xmllint-wasm>
- Node.js 26 LTS in oktober 2026, jaarlijkse releases vanaf 27: <https://endoflife.date/nodejs>, <https://infoq.com/news/2026/06/nodejs-release-changes>
