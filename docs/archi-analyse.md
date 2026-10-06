# Analyse van de Archi-codebase

Status: opgesteld in iteratie 1 (2026-10-06).

Bron: de submodule `archi-master/` op upstream-commit `fbfa447` (Archi `5.10.0-SNAPSHOT`, modelversie `5.0.0`, ArchiMate 3.2).

Dit document beschrijft wat Archi doet en hoe, en beoordeelt per onderdeel hoe WebArchi het overneemt. Het [ontwikkelplan](ontwikkelplan.md) bouwt hierop voort. Bronverwijzingen zijn relatief ten opzichte van `archi-master/`.

## Leeswijzer: overnamestrategieën

Ieder onderdeel krijgt één van deze strategieën. De keuze wordt per geval gemotiveerd: Archi's code is een bron van kennis, geen sjabloon dat we blind volgen.

| Code | Strategie | Betekenis |
| --- | --- | --- |
| **G** | Genereren | Data uit Archi-bronbestanden (ecore, XML, HTML) wordt door een generator omgezet naar WebArchi-assets. Er wordt niets handmatig overgetypt. |
| **P** | Porten | Het algoritme wordt inhoudelijk vertaald naar TypeScript, met de Archi-tests als testgevallen. Alleen bij pure, goed afgebakende logica. |
| **H** | Herbouwen | Het gedrag van Archi is de specificatie; de implementatie is eigen en past bij een webarchitectuur. |
| **V** | Verbeteren | We wijken bewust af van Archi, omdat een webomgeving of de centrale opslag een betere oplossing mogelijk maakt. De reden wordt vastgelegd. |
| **U** | Uitstellen | Waardevol, maar na de kernfunctionaliteit. |
| **N** | Niet overnemen | Hoort bij de desktop- of Eclipse-omgeving, of heeft in WebArchi geen functie. |

## 1. Omvang en opbouw

Archi bestaat uit 23 Eclipse-plug-ins met ongeveer 155.000 regels Java (niet-lege regels), plus 17 testplug-ins.

| Plug-in | Regels | Rol in Archi | Strategie |
| --- | ---: | --- | --- |
| `com.archimatetool.model` | 47.057 | EMF-model van ArchiMate, relatieregels, viewpoints, ID's, XMI-persistentie. Ongeveer 7.000 regels zijn gegenereerde EMF-hulpklassen (`ArchimateSwitch`, `ArchimateAdapterFactory`); het grootste deel is gegenereerde getters/setters (`impl/`). | G + P (zie §3–§4) |
| `com.archimatetool.editor` | 75.347 | Workbench, modelboom, eigenschappen, diagrameditor (GEF), figuren, commando's, voorkeuren, import/export-infrastructuur | H, met P voor kernalgoritmes |
| `com.archimatetool.canvas` | 8.928 | Canvas-editor (blokken, stickies, afbeeldingen) met een eigen EMF-model | U |
| `org.opengroup.archimate.xmlexchange` | 3.207 | Import/export Open Group Exchange Format 3.1, met XSD-validatie | P/H |
| `com.archimatetool.templates` | 3.251 | Modellen maken uit en opslaan als template (`.architemplate`) | H |
| `com.archimatetool.export.svg` | 2.403 | Views exporteren als SVG/PDF (Apache Batik/FOP) | V (de webrenderer is zelf SVG) |
| `com.archimatetool.jasperreports` | 2.053 | Rapporten via JasperReports | N |
| `com.archimatetool.hammer` | 1.989 | Validator met 8 controles | P |
| `com.archimatetool.modelimporter` | 1.972 | Een ander model importeren in een bestaand model (merge/update) | P (later) |
| `com.archimatetool.zest` | 1.796 | Visualiser: relatiegraaf rond een element | V |
| `com.archimatetool.csv` | 1.726 | CSV-import/export | P |
| `com.archimatetool.reports` | 703 | Statisch HTML-rapport (StringTemplate) met view-afbeeldingen | V |
| `com.archimatetool.help` | 682 (+ HTML) | Eclipse-help, cheat sheets, 110 hint-pagina's per concept | G (hints), N (Eclipse-help) |
| `com.archimatetool.commandline` (+ 5 providers) | ±1.500 | Headless gebruik: CSV, exchange, HTML-rapport, model importeren | N in WebArchi; wel als testorakel (§8) |
| `com.archimatetool.editor.browser` | 453 | Interne browser-editor | N |
| `com.archimatetool.widgets`, `jdom`, `markdown` | ±675 | Hulpbibliotheken (o.a. Markdown-rendering van documentatie) | H (Markdown), N (rest) |
| `com.archimatetool.editor.themes` | (CSS) | Lichte en donkere Eclipse-thema's | V (CSS-tokens) |

## 2. Architectuur van Archi en de vertaling naar WebArchi

| Archi-mechanisme | Hoe het werkt in Archi | WebArchi | Motivatie |
| --- | --- | --- | --- |
| Eclipse RCP-workbench | Perspectives, views en editors (SWT) | React-shell met dockbare panelen | Webplatform. De paneelindeling van Archi (modelboom, editor, eigenschappen, outline, palette) blijft het referentieontwerp. |
| EMF-model | Gegenereerde klassen met containment, opposite-referenties en change notifications (adapters) | Getypeerde, immutable TS-objecten in `packages/core`; persistentie als RDF in OneDB | EMF bestaat niet in de browser. Containment en opposites (bijvoorbeeld `sourceRelationships`) worden afgeleide indexen in de client-store. |
| XMI-resource (`.archimate`) | Het werkformaat; het model staat in één bestand in het geheugen | Alleen import- en exportformaat (`packages/archimate-io`) | De centrale opslag is OneDB. Het bestand blijft volledig ondersteund voor uitwisseling met Archi (round-trip-eis). |
| GEF EditParts, EditPolicies, Requests, Tools | Model-view-controller per diagramobject; policies bepalen welke interacties mogen | Eigen diagram-engine (spike, ontwikkelafspraken §12-C) met dezelfde concepten in vereenvoudigde vorm: tools → interactiecontroller, policies → pure validatiefuncties uit `core`, requests → commands | De concepten zijn bruikbaar; de klassenhiërarchie is sterk aan GEF gebonden en wordt niet overgenomen. |
| draw2d-figuren en -layers | Imperatief tekenen op een `Graphics`-context | Declaratieve SVG; de geometrie per figuur geport als pure functie (`packages/notation`) | Dezelfde vormen, maar testbaar zonder browser en ook bruikbaar voor SVG/PNG-export. |
| `CommandStack` per model, dirty-status, Save | Wijzigingen staan eerst in het geheugen; Save schrijft het bestand | Client-commandstack. Ieder command is één app-api-operatie die direct (atomisch) in OneDB wordt vastgelegd; undo is een inverse operatie. | Centrale opslag en meerdere gebruikers. "Opslaan" verdwijnt; "Opslaan als" wordt "exporteren". |
| Eclipse preference store | Ongeveer 13 voorkeurenpagina's (§6.4) | Gebruikersinstellingen; modelbrede standaarden apart | Voorkeuren die modelinhoud beïnvloeden (standaardfiguren, ARM) moeten voorspelbaar zijn voor alle gebruikers van een model. |
| Tabbed properties | 46 property sections in 8 tabs | Eigenschappenpaneel met dezelfde tabindeling | Bekend voor Archi-gebruikers. |
| Extension points, p2, dropins | 7 eigen extension points; plug-ins installeren | Geen pluginmechanisme in de eerste fases | Een web-extensie-API (bijvoorbeeld scripts à la jArchi) is later een eigen ontwerpvraag. |
| Headless command-line | CSV, exchange, HTML-rapport en import zonder UI | App-api-operaties; Archi-CLI als testorakel | Zie §8. |

## 3. Domeinmodel

### 3.1 Concepten

- **61 elementtypen**, gegroepeerd per laag:
  - Strategy 4: Resource, Capability, Value Stream, Course of Action;
  - Business 13;
  - Application 9;
  - Technology 13;
  - Physical 4;
  - Motivation 10;
  - Implementation & Migration 5;
  - Other: Location, Grouping, en Junction als connector.

  De volgorde per laag staat in `ArchimateModelUtils.get*Classes()` en bepaalt de palette en de menu's.
- **11 relatietypen:** Composition, Aggregation, Assignment, Realization, Serving, Access, Influence, Triggering, Flow, Specialization, Association.
- **Relaties zijn volwaardige concepten.** Ze hebben een ID, naam, documentatie, properties en specialisaties, en kunnen zelf bron of doel van een relatie zijn. In de regels heet zo'n relatie als concept `Relationship`.
- **Typespecifieke attributen:**
  - Access: `accessType` met 0 = write (standaard), 1 = read, 2 = access (unspecified), 3 = read/write;
  - Association: `directed`;
  - Influence: `strength` (vrije tekst);
  - Junction: `type`, and of or.

### 3.2 Modelstructuur

| Klasse | Inhoud |
| --- | --- |
| `ArchimateModel` | `name`, `purpose`, `version` (modelversie, nu `5.0.0`), `metadata` (key/value), `profiles` (specialisaties), `folders` |
| `Folder` | `type`, `elements` (concepten, views, submappen), `documentation`, `properties`. Vaste mappen op topniveau per `FolderType`: strategy, business, application, technology, motivation, implementation_migration, other, relations, diagrams. Submappen zijn vrij. |
| Concept (element/relatie) | `id`, `name`, `documentation`, `properties`, `features`, `profiles` |
| `Property` | `key`, `value`. Geordend; dezelfde key mag meerdere keren voorkomen. |
| `Feature` | Interne naam/waarde-paren voor uitbreidingen zonder schemawijziging (§3.4) |
| `Profile` (specialisatie) | `name`, `conceptType`, `specialization`, `imagePath` |

### 3.3 Diagrammen

| Klasse | Belangrijkste attributen |
| --- | --- |
| `ArchimateDiagramModel` (view) | `viewpoint`, `connectionRouterType` (handmatig of Manhattan), `children` |
| `SketchModel` | `background`, met stickies en actors |
| `DiagramModelArchimateObject` | `archimateElement` (ref), `type` (figuur 0 = rechthoek met icoon, 1 = eigen ArchiMate-vorm), `bounds`, `fillColor`, `alpha`, `lineColor`, `lineWidth`, `font`, `fontColor`, `textAlignment`, `textPosition`, `imagePath`, `imagePosition`, plus features |
| `DiagramModelGroup`, `DiagramModelNote`, `DiagramModelImage`, `DiagramModelReference` | Visuele objecten zonder ArchiMate-concept. Een notitie met feature `legend` is een **legenda**. Een reference verwijst naar een andere view. |
| `DiagramModelConnection` / `…ArchimateConnection` | `source`/`target` (object of verbinding), `bendpoints`, `textPosition`, `type` (bitmask: lijnstijl en pijlen), `archimateRelationship` (ref) |
| `Bounds` | `x`, `y` (relatief ten opzichte van de ouder), `width`, `height`; `-1` betekent standaardgrootte |
| `DiagramModelBendpoint` | `startX`, `startY` (relatief ten opzichte van het midden van de bron), `endX`, `endY` (relatief ten opzichte van het midden van het doel) |

Enumeraties: `textPosition` 0/1/2 = boven/midden/onder; `textAlignment` 1/2/4 = links/midden/rechts. Het `type` van een verbinding is een bitmask: 0 = doorgetrokken, 2 = gestreept, 4 = gestippeld, en voor pijlen 1/8 = gevuld doel/bron, 16/32 = hol, 64/128 = lijn.

### 3.4 Features

Visuele en uitbreidingsinstellingen staan als `feature`-paren, niet als schema-attributen:

| Feature | Betekenis |
| --- | --- |
| `labelExpression` | Labelexpressie per diagramobject (§4.5) |
| `nameVisible` | Naam tonen |
| `textRelativePosition` | Positie van het label op een verbinding |
| `gradient` | Verloop in de vulling |
| `iconColor` | Kleur van het icoon |
| `iconVisible` | Icoon tonen: indien geen afbeelding / altijd / nooit |
| `imageSource` | Afbeelding uit specialisatie of eigen afbeelding |
| `lineAlpha` | Transparantie van de lijn (outline) |
| `lineStyle` | Lijnstijl |
| `deriveElementLineColor` | Lijnkleur afleiden van de vulkleur (standaard aan) |
| `hideJunctionArrows` | Pijlen bij junctions verbergen |
| `legend` | Legenda-instellingen (sortering, kleurenschema, rijen per kolom) op een notitie |

**Gevolg voor WebArchi:** de RDF-mapping moet onbekende features generiek bewaren (naam/waarde), zodat een round-trip van modellen uit nieuwere Archi-versies niets verliest.

### 3.5 Standaardwaarden die de notatie bepalen

- **Standaardgrootte** van een element: 120 × 55, instelbaar in Archi's voorkeuren.
- **Vulkleur per laag:**

  | Laag | RGB |
  | --- | --- |
  | Business | 255,255,181 |
  | Application | 181,255,255 |
  | Technology en Physical | 201,231,183 |
  | Motivation | 204,204,255 |
  | Strategy | 245,222,170 |
  | Implementation & Migration | 255,224,224 |

- **Overige standaardkleuren:**
  - Group: 210,215,215;
  - view-reference: 220,235,235;
  - overig: wit;
  - lijn: 92,92,92.

Bron: `ui/factory/elements/AbstractArchimateElementUIProvider.java`, `ui/factory/AbstractGraphicalObjectUIProvider.java`, `preferences/PreferenceInitializer.java`.

## 4. Kernalgoritmen

### 4.1 Relatieregels: G + P

- **Bron:** `com.archimatetool.model/model/relationships.xml` (ArchiMate 3.2), `relationships-keys.xml` en `util/RelationshipsMatrix.java`. Het bestand bevat 62 bronconcepten (61 elementtypen plus `Relationship`), 3.844 bron/doel-combinaties en samen 11.569 toegestane (bron, doel, relatietype)-combinaties.
- **Matrix:** per bron- en doelconcept staat een reeks sleutelletters (bijvoorbeeld `fiortv`). De letters zijn: a = access, c = composition, f = flow, g = aggregation, i = assignment, n = influence, o = association, r = realization, s = specialization, t = triggering, v = serving. Een kleine letter betekent "afgeleid" (derived). Hoofdletters zijn bedoeld voor "direct", maar staan nog niet in het bestand; de code bevat daarvoor TODO's.
- **Relaties als bron of doel:** alle relatietypen worden in de matrix samengevoegd tot het pseudoconcept `Relationship`.
- **Procedurele regels** (`ArchimateModelUtils.isValidRelationship` en `isValidRelationshipStart`):
  - Twee concepten mogen geen relatie krijgen als de een al een relatie van de ander is (`hasDirectRelationship`).
  - **Junctions:**
    - alle relaties van een junction moeten van hetzelfde type zijn;
    - voor iedere relatie die via de junction loopt, moet de combinatie van uiteindelijke bron en doel zelf geldig zijn;
    - uitzondering: Grouping en Location mogen altijd aggregation of composition naar een junction hebben (ArchiMate 3, Appendix B).
- **WebArchi:**
  - de generator zet de matrix om naar data: TTL voor OneDB en een gegenereerde TS-tabel voor `core`;
  - de junction-logica wordt geport als pure functie;
  - de Archi-tests `RelationshipsMatrixTests` en `ArchimateModelUtilsTests` leveren de testgevallen.
  - De app-api dwingt de regels af; de client gebruikt dezelfde functie voor directe feedback, bijvoorbeeld in de palette en de magic connector.

### 4.2 Viewpoints: G + P

- **Bron:** `model/viewpoints.xml` (25 viewpoints) en `viewpoints/ViewpointManager.java` / `Viewpoint.java`.
- **Collecties:** een viewpoint noemt concepten of collecties zoals `$BusinessElements$` en `$StructuralRelationships$`. Junction en Grouping zijn altijd toegestaan. Een lege elementlijst betekent "alle elementen"; hetzelfde geldt voor relaties.
- **Verbindingen:** een verbinding is toegestaan als het relatietype is toegestaan én bron en doel zijn toegestaan (recursief).
- **Gebruik in de UI:** niet-toegestane objecten worden in de view gedimd ("ghosted"). Palette en modelboom filteren erop.
- **Meertaligheid:** de viewpointnamen zijn meertalig (`xml:lang`). OneDB kent geen taal-tags; vertalingen horen daarom in i18n-bestanden, niet in de data.

### 4.3 Geometrie: bounds en bendpoints: P

- **Bron:** `editor/model/DiagramModelUtils.java` (MIT).
- **Bounds:** relatief ten opzichte van het ouderobject. Absoluut = de som van de ouder-offsets; relatief = de omgekeerde berekening.
- **Bendpoints (`RelativeBendpoint`-semantiek):** bendpoint *i* (1-gebaseerd) van *n* krijgt gewicht `w = i / (n + 1)`. De positie is `(1 − w) · (middenBron + start) + w · (middenDoel + end)`. Verplaatst de gebruiker bron of doel, dan bewegen de bendpoints mee. Dit moet exact worden overgenomen, anders zien geïmporteerde views er anders uit.
- **`-1` als grootte:** betekent standaardgrootte, en wordt bij import ingevuld via de compatibiliteitsregel `FixDefaultSizesHandler`.
- **Verbinding naar verbinding:** de bestaande Archi-code bevat hier TODO's ("connections not yet supported"); de anchor ligt op het midden van de verbinding. Dit wordt in de engine-spike expliciet getest.

### 4.4 Geneste objecten en ARM: P (regels) + H (dialoog)

- **Verborgen verbindingen:** een verbinding wordt verborgen als bron en doel ouder en kind zijn en het relatietype in de instelbare "verberg"-lijst staat (`DiagramModelUtils.shouldBeHiddenConnection`). Dat werkt ook recursief voor verbindingen naar verbindingen.
- **ARM:** sleept een gebruiker een element in een ander element, dan biedt `CreateNestedArchimateConnectionsWithDialogCommand` aan een relatie aan te maken (type uit de instelbare lijst), of maakt een ontbrekende verbinding voor een bestaande relatie.
- **Voorkeuren:** `USE_NESTED_CONNECTIONS`, `NEW_RELATIONS_TYPES` en `HIDDEN_RELATIONS_TYPES`.
- **WebArchi:** de regels worden geport naar `core`; de dialoog wordt een eigen UI-flow. De ARM-instellingen worden modelbrede instellingen, omdat ze bepalen welke relaties in het gedeelde model ontstaan.

### 4.5 Labelexpressies: P

- **Bron:** `editor/ui/textrender/` (12 renderers, `TextRenderer.java`), met tests in `com.archimatetool.editor.tests`.
- **Placeholders:**
  - `${name}`, `${documentation}`/`${doc}`, `${type}`, `${specialization}`, `${content}`, `${viewpoint}`;
  - `${property:key}`, `${properties}`, `${propertiesvalues}`, `${properties:scheiding:key}`;
  - `${accessType}`, `${strength}`;
  - `${if:conditie:tekst}` en `${nvl:…}`;
  - `${wordwrap:n:…}`.
- **Prefixen:** `$model`, `$view`, `$mfolder`, `$vfolder`, `$parent`, `$source`, `$target`, `$connection:source`/`:target`, en per relatietype (bijvoorbeeld `$serving:target`).
- **WebArchi:** de grammatica wordt geport als isomorfe parser/evaluator in `core`, met Archi's renderer-tests als testgevallen. Hetzelfde label ontstaat dan in de browser, bij SVG-export en bij round-trip.

### 4.6 Kopiëren en plakken: H (gedrag exact)

- **Bron:** `diagram/actions/CopySnapshot.java` (776 regels; volgens de auteur "very horrible code").
- **Snapshot:** bij kopiëren wordt een snapshot gemaakt, zodat bewerken of verwijderen van het origineel het plakken niet beïnvloedt.
- **Nieuwe kopieën of verwijzingen:** bij plakken ontstaan nieuwe kopieën van de concepten als:
  - het doel een ander model is;
  - het originele concept verwijderd is;
  - het concept al in de doel-view staat.

  In alle andere gevallen plakt Archi een verwijzing naar hetzelfde concept.
- **Paste Special:** forceert, afhankelijk van een voorkeur, "by reference" (binnen hetzelfde model) of een kloon.
- **Verbindingen:** alleen geselecteerde verbindingen worden meegenomen, plus verbindingen tussen geplakte objecten waar mogelijk.
- **Positie:** gebaseerd op de muispositie, of anders steeds +10,+10.
- **WebArchi:** plakken wordt één app-api-operatie (snapshot-ID's plus doel-view), zodat ook plakken tussen modellen en gebruikers transactioneel is. De semantiek hierboven is de acceptatiespecificatie.

### 4.7 Verwijderen: H

- **"Delete from model"** (boom of view) verwijdert ook alle relaties van het concept en alle diagramobjecten die ernaar verwijzen, verspreid over alle views (`DeleteCommandHandler`).
- **"Delete from view"** verwijdert alleen het diagramobject. **"Delete from view (keep children)"** verwijdert een container en behoudt de kinderen.
- **WebArchi:** de impact wordt eerst als dry-run getoond (ontwikkelafspraken §7) en daarna als één transactie uitgevoerd.

### 4.8 View genereren: V

- **Bron:** `tools/GenerateViewCommand.java`.
- **Archi:** de geselecteerde elementen komen in een kolom op x = 20, verwante elementen in kolommen vanaf x = 170, met vaste stappen in y. Verbindingen worden toegevoegd (optioneel alleen naar de geselecteerde elementen), plus verbindingen naar verbindingen. Een viewpoint en een naam kies je in een dialoog.
- **WebArchi:** dezelfde selectie en verbindingslogica, maar met automatische layout (bijvoorbeeld ELK layered). De eenvoudige rasterindeling is een bekend zwak punt.

### 4.9 Integriteit en compatibiliteit: P (bij import)

- **`ModelChecker`:** controleert bij het openen:
  - de mappenstructuur;
  - dat ieder object een ID heeft;
  - dat relatie-uiteinden bestaan;
  - dat diagramobjecten naar bestaande concepten in hetzelfde model verwijzen;
  - de consistentie van verbindingen.
- **Compatibiliteitsregels** zetten oudere modellen om:
  - `Archimate2To3Handler`: modellen van vóór Archi 4;
  - `Archimate32Handler`: modelversie 5.0.0;
  - `DefaultTextAlignmentHandler`: modellen ouder dan 4.4.0;
  - `FixDefaultSizesHandler`: `-1`-groottes;
  - `OutlineOpacityHandler`: 4.6.0.
- **WebArchi:** beide worden onderdeel van de `.archimate`-import. Wat in OneDB staat is altijd al gemigreerd; SHACL bewaakt de structurele integriteit daarna.

### 4.10 Identiteit: P

Nieuwe ID's zijn `id-` gevolgd door een UUID zonder streepjes (`util/UUIDFactory.java`). Oudere modellen bevatten korte ID's (bijvoorbeeld `650` in Archisurance). Zie ontwikkelafspraken §6 voor de modelscope in IRI's.

### 4.11 Validator (hammer): P

Acht controles, elk met tests:

- `InvalidRelationsChecker`
- `JunctionsChecker`
- `UnusedElementsChecker`
- `UnusedRelationsChecker`
- `EmptyViewsChecker`
- `NestedElementsChecker`
- `DuplicateElementChecker`
- `ViewpointChecker`

De resultaten hebben drie niveaus: Error, Warning en Advice.

**WebArchi:** een app-api-route die over het hele model rapporteert, met dezelfde controles en niveaus. De resultaten zijn klikbaar naar boom en view.

### 4.12 Interactiehulpmiddelen: H

| Onderdeel | Archi-bron | Gedrag |
| --- | --- | --- |
| Magic connector | `diagram/tools/MagicConnectionCreationTool.java` (564 regels) | Vanaf een element een relatie trekken naar een bestaand element of naar lege ruimte. Een menu toont alleen geldige relatie- en elementtypen. |
| Format painter | `diagram/tools/FormatPainterTool.java` | Opmaak kopiëren naar andere objecten |
| Find/replace | `ui/findreplace/` | Zoeken en vervangen in namen, documentatie en properties (boom en view) |
| Zoekfilter modelboom | `views/tree/search/` | Filteren op naam, documentatie, propertywaarden en specialisatie |
| Uitlijnen, raster en snap | `diagram/actions/*Grid*`, `SnapEditPartAdapter` | Raster, magnetische hulplijnen, uitlijnacties |
| Z-volgorde, vergrendelen, standaardgrootte, aspectratio | `diagram/actions/` | Standaardacties op diagramobjecten |
| Quick add | `NewElementHandler` | Snel een nieuw element toevoegen |

### 4.13 Figuren en routing: P (geometrie) / H (rendering)

- **Omvang:** 104 figuurklassen (±11.500 regels).
- **Delegates:** figuren gebruiken delegates (`RectangleFigureDelegate`, `RoundedRectangleFigureDelegate`, `EllipseFigureDelegate`, `ProcessFigureDelegate`, `ServiceFigureDelegate`, `CylinderFigureDelegate`, `ParallelogramFigureDelegate`, `BoxFigureDelegate`), plus icoontekeningen per elementtype.
- **Twee varianten per elementtype:** figuur 0 (rechthoek met klein icoon) en figuur 1 (eigen vorm).
- **Verbindingen:** decoraties per relatietype (pijlpunten, ruit, cirkel, gestreept) in `diagram/figures/connections/`.
- **Anchors:** `OrthogonalAnchor` en `LineConnectionAnchor` zijn Archi-code (MIT), en dus te porten.
- **Licentiegrens:** `ChopboxAnchor`, `EllipseAnchor`, `ManhattanConnectionRouter`, `FanRouter`, `BendpointConnectionRouter` en `RelativeBendpoint` komen uit Eclipse draw2d. Die bibliotheek valt onder **EPL-2.0** en staat niet in deze repository. Die code wordt niet gekopieerd. Het gedrag (Manhattan-routing, chopbox-snijpunt) wordt zelf geïmplementeerd en getoetst tegen referentie-exports. De bendpointformule staat al in Archi's eigen MIT-code (§4.3).

## 5. Bestandsformaten en uitwisseling

| Formaat | Archi-bron | Kenmerken | Strategie |
| --- | --- | --- | --- |
| `.archimate` (XMI) | `ArchimateResourceFactory`, `ArchiveManager` | Zie §5.1 en §5.2 | P (`archimate-io`) |
| Open Group Exchange Format 3.1 | `org.opengroup.archimate.xmlexchange` (`XMLModelExporter`/`Importer`, `XMLTypeMapper`, XSD's) | `organizations` (mappen), `propertyDefinitions`, `views` met nodes en connections in **absolute** coördinaten, stijlen (RGBA, fonts), viewpoint-namen, `xml:lang`. Archi-specifieke opmaak (labelexpressies, figuurtype) valt buiten het formaat. | P/H |
| CSV | `com.archimatetool.csv` | Drie bestanden: `elements.csv` (ID, Type, Name, Documentation, Specialization), `relations.csv` (+ Source, Target), `properties.csv` (ID, Key, Value). Opties: scheidingsteken, prefix, encoding, Excel-compatibiliteit. Import maakt aan of werkt bij op ID. | P |
| Model importeren | `com.archimatetool.modelimporter` | Een ander model samenvoegen in het huidige; opties update, update-all, mappenstructuur | P (later) |
| Templates | `com.archimatetool.templates` | `.architemplate` = zip met `manifest.xml`, `model.archimate` en thumbnails; nieuw model uit template; opslaan als template | H |
| HTML-rapport | `com.archimatetool.reports` | StringTemplate genereert een statische site met een pagina per concept en per view, plus view-afbeeldingen met image maps | V: de webapp zelf is het "rapport" (alleen-lezen toegang). Een statische export volgt eventueel later. |
| Afbeeldingen | `ImageExportProvider`, `export.svg` | PNG, JPEG, BMP, SVG en PDF (via Batik/FOP); kopiëren naar het klembord | V: SVG en PNG direct uit de renderer, PDF later |
| Jasper | `com.archimatetool.jasperreports` | Rapportsjablonen | N |

### 5.1 Structuur van `.archimate`

- **Opbouw:** root `archimate:model` met `name`, `id` en `version`. Concepten zijn `element`-nodes met `xsi:type`, in `folder`-nodes. Views zijn ook `element`-nodes, met `child`-nodes die genest kunnen zijn.
- **Bounds:** een eigen `bounds`-element (`x`, `y`, `width`, `height`).
- **Verbindingen:** een `sourceConnection` staat in het bron-`child` en heeft `source`, `target` en `archimateRelationship`. Het doelobject draagt een `targetConnections`-attribuut met een lijst van ID's.
- **Overige onderdelen:** `bendpoint`, `property` (`key`/`value`), `feature` (`name`/`value`), `documentation`, `purpose`, `content` en `profile` als aparte elementen.

### 5.2 Archiefformaat

Een model mét afbeeldingen is een zip met `model.xml` en `images/<uuid>.<ext>`. `imagePath` verwijst naar dat pad.

## 6. Gebruikersinterface

### 6.1 Views (panelen)

- Models (modelboom)
- Properties
- Outline
- Navigator
- Palette
- Validator
- Hints
- Visualiser

### 6.2 Editors

- ArchiMate View
- Sketch
- Canvas
- Browser

### 6.3 Commando's

Ongeveer 57 in de editor-plug-in, plus de import-, export-, validator-, template- en visualiser-commando's van de andere plug-ins. Gegroepeerd:

- **Model:** nieuw, nieuw uit template, openen, sluiten, opslaan, opslaan als, dupliceren, Properties Manager, Specializations Manager.
- **View:** zoom, full screen, Generate View, standaardgrootte, Paste Special, z-volgorde, tekstuitlijning en -positie, Delete from Model, Delete from View (keep children), Select in Model Tree, Select Objects of Same Type, Invert Connection, Delete Bendpoints, Quick Add, kopiëren als afbeelding.
- **Import/export:** CSV, Open Exchange, model importeren, HTML-rapport, Jasper.
- **Overig:** validator, visualiser, hints, cheat sheets, plug-ins beheren.

### 6.4 Voorkeuren

| Pagina | Inhoud |
| --- | --- |
| General | Algemeen; ook o.a. labelexpressie-instellingen |
| Appearance, Fonts, Colours | Weergave, lettertypen, kleuren |
| Diagram | Diagraminstellingen, o.a. plakgedrag |
| Default Figures | Standaardfiguur per elementtype |
| Legend | Legenda-instellingen |
| Connections, ARM | Verbindingen en automatisch relaties aanmaken bij nesten |
| Network Connections, System, Keys | Desktopspecifiek |
| Canvas, Validator, Jasper | Per plug-in |

### 6.5 Eigenschappen-tabs

Main, Properties, Analysis (relaties en "gebruikt in views"), Appearance, Label, Figure, Image en Legend.

## 7. Tests en testdata in Archi

Herbruikbaar als specificatie en testgevallen. Alleen de testgevallen worden vertaald; de Java-testcode niet.

| Testplug-in | Relevante tests | Gebruik in WebArchi |
| --- | --- | --- |
| `model.tests` (39) | `RelationshipsMatrix`, `ArchimateModelUtils`, `ViewpointManager`, `UUIDFactory`, `Bounds`, `DiagramModelBendpoint`, `LegendOptions`, `FeaturesEList` | `core`: regels, viewpoints, ID's, features |
| `editor.tests` (106) | `TextRenderer` (12 renderers), `DiagramModelUtils` (+ `NestedRelations`), `CopySnapshot`, `DeleteCommandHandler`, `ModelChecker`, `ModelCompatibility` + handlers, `ArchiveManager` | labelexpressies, geometrie, ARM, plakken, verwijderen, import |
| `hammer.tests` (19) | Alle 8 checkers | validator |
| `xmlexchange.tests` (5) | Exporter, importer, utils, met `Archisurance.xml`, `Sample1.xml`, `bendpoint.test.xml` | exchange format |
| `csv.tests` (3) | Exporter/importer met 13 CSV-fixtures | CSV |
| `modelimporter.tests` (3) | ModelImporter | merge |

**Testmodellen:**

- `Archisurance.archimate` (2×);
- `testmodel1`, `compatibility_test1..3`, `model_zipped`;
- `testCopySnapshot`, `testDeleteHandler`, `testFindReplace`;
- `test.archimate` (importer, reports).

Geen van deze modellen bevat specialisaties, features, legenda's of afbeeldingen in de huidige vorm. Daarvoor is een eigen "alles-erin"-referentiemodel nodig, gemaakt met Archi 5.x (zie ontwikkelplan, iteratie 3).

## 8. Archi als testorakel

De headless command-line van Archi (`com.archimatetool.commandline`) kent onder meer:

- `--loadModel`, `--saveModel`, `--createEmptyModel`;
- `--csv.export` / `--csv.import`;
- `--xmlexchange.export` / `--xmlexchange.import`;
- `--html.createReport` (inclusief afbeeldingen van alle views);
- `--importModel`.

Daarmee kunnen we referentie-uitvoer maken voor CSV, het exchange format en view-afbeeldingen, en WebArchi daartegen toetsen.

Er zijn twee randvoorwaarden: een Archi-installatie (Java), en op Linux een virtuele display voor het renderen van afbeeldingen. Referentie-uitvoer wordt daarom gegenereerd en als bevroren fixture vastgelegd (reviewplichtig), niet bij iedere CI-run opnieuw gemaakt.

## 9. Licenties en herkomst

| Bron | Licentie | Gevolg |
| --- | --- | --- |
| Archi-code, help, hints, iconen | MIT (© Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group) | Porten en hergebruiken mag, met copyright- en licentievermelding in `THIRD_PARTY_NOTICES.md` |
| Eclipse draw2d/GEF (afhankelijkheid, niet in de repo) | EPL-2.0 | Geen code kopiëren of vertalen. Gedrag zelf implementeren (§4.13). |
| Open Group XSD's (in `xmlexchange/xsd`) | Geen licentievermelding in de bestanden | Gebruiken voor validatie. Vóór herdistributie in WebArchi de voorwaarden van The Open Group controleren. |
| ArchiMate® en Archi® | Geregistreerde merken | Zie `AGENTS.md` en ontwikkelafspraken §12-F |

## 10. Overzicht: overname per onderdeel

| Onderdeel | Strategie | Iteratie in het plan |
| --- | --- | --- |
| Metamodel, laagindeling en volgorde, standaardwaarden | G | 2 |
| Relatieregels (matrix + junctions) | G + P | 2 |
| Viewpoints | G + P | 2 |
| Hint-teksten per concept | G | 7 |
| `.archimate`-import/export, archief, compatibiliteit, ModelChecker, ID's | P | 3 |
| RDF-mapping en opslag (geen Archi-equivalent) | nieuw | 4 |
| Modelbibliotheek, modelboom, zoekfilter, eigenschappen (lezen) | H | 5, 7 |
| Notatie: figuren, decoraties, kleuren, fonts, labelexpressies | P (geometrie, grammatica) / H | 6, 8 |
| Bendpoint- en boundsgeometrie, verborgen geneste verbindingen | P | 6, 8 |
| Routing en anchors | H (eigen implementatie, EPL-grens) | 6, 12 |
| Modelbewerkingen (aanmaken, hernoemen, verwijderen met impact, mappen, properties) | H | 9, 10 |
| Diagrambewerking (selectie, verplaatsen, resizen, palette, z-volgorde, raster, vergrendelen, direct edit) | H | 11 |
| Verbindingen, magic connector, junctions, bendpoints, ARM | H + P (regels) | 12 |
| Opmaak, format painter, legenda, standaardfiguren | H | 13 |
| Kopiëren/plakken, Paste Special, View genereren, find/replace, select-acties | H / V (layout) | 14 |
| Specialisaties, Properties Manager, afbeeldingen | H | 15 |
| Validator | P | 16 |
| Exchange format, CSV, model importeren, templates | P / H | 17 |
| Visualiser, navigator, HTML-rapport | V | 18 |
| Sketch, Canvas | U | 19 |
| Jasper, p2/plug-ins, browser-editor, Eclipse-help, update-check, netwerkinstellingen | N | n.v.t. |
