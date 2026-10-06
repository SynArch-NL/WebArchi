# Agent werkinstructies

De uitgewerkte afspraken staan in `docs/ontwikkelafspraken.md`, de onderbouwing van taal en tools in `docs/technologiekeuze.md`. Deze instructies zijn de bindende samenvatting voor agents.

## Architectuurgrenzen

- HealthyData (`https://github.com/SynArch-NL/HealthyData`, lokaal `C:\_code\HealthyData`) is de generieke opslag- en validatiekern. Voeg daar geen ArchiMate- of WebArchi-specifieke tabellen, endpoints, uitzonderingen of standaardinhoud toe.
- `apps/app-api` praat uitsluitend via de HealthyData API met de opslag: geen databaseverbinding, geen SQL, geen kennis van OneDB-tabellen. De app-api biedt geen publieke kopie van generieke `/triples`- of `/validation`-routes.
- `apps/web` bevat geen eigen waarheid over relatieregels, validatie of verwijderimpact en schrijft nooit rechtstreeks triples.
- GET-routes zijn vrij van bijwerkingen en doen geen zware berekeningen. Een model of view openen en navigeren levert uitsluitend GET-aanvragen op.
- De `TRIPLE_MUTATION_TOKEN` staat alleen in de configuratie van de app-api, nooit in webcode of in Git. Uitzondering: een vaste testtoken in de compose-definitie van de smoke-stack.
- Werk data-first: semantische assets en contracten → app-api-contracten en procesacties → tests → GUI-slice.

## Archi-referentiebron

- `archi-master/` is een read-only referentie van de Archi-broncode (MIT). Wijzig, formatteer of verplaats daar niets, en neem het niet op in de build.
- Archi is de functionele referentie, geen technisch sjabloon. Bestudeer per functie de Archi-code (gedrag, randgevallen, tests) en kies daarna bewust een strategie: genereren, porten, herbouwen, verbeteren, uitstellen of niet overnemen (`docs/archi-analyse.md`). Port alleen pure, goed testbare logica. Leg een afwijking van Archi met reden vast in de commit-samenvatting.
- Noem bij ieder geporteerd onderdeel de Archi-bronbestanden of -klassen, in een headercommentaar en in de commit-samenvatting.
- Kopieer of vertaal geen code uit Eclipse draw2d/GEF of andere EPL-bibliotheken. Implementeer dat gedrag zelf (`docs/archi-analyse.md` §4.13 en §9).
- Assets die uit Archi-bronbestanden worden afgeleid (`archimate.ecore`, `relationships.xml`, `viewpoints.xml`), worden via een generator in `scripts/` opnieuw gegenereerd en niet handmatig bewerkt.
- Geporteerde code en assets behouden de copyright- en licentievermelding van Archi via `THIRD_PARTY_NOTICES.md`.
- "Archi®" en "ArchiMate®" zijn geregistreerde merken. Gebruik ze niet in productnaam, logo of branding zonder expliciet besluit van de gebruiker.

## Docker-omgevingen

Deze repo hoort lokaal twee Docker-omgevingen te hebben, elk met een eigen HealthyData- en PostgreSQL-instantie. Deel nooit een HealthyData-instantie of -database met andere applicaties: SHACL valideert de volledige graph, dus shapes en data van andere applicaties zouden elkaar beïnvloeden.

1. `webarchi-preview`
   - Web: `http://localhost:5273`
   - App-api: `http://localhost:3200`
   - HealthyData: `http://localhost:3010`
   - PostgreSQL: `localhost:5442`
   - Compose: `infra/docker/docker-compose.preview.yml`
   - Doel: handmatige GUI-beoordeling, demo's en functionele preview.
   - Data: persistent en behoudend behandelen.

2. `webarchi-smoke`
   - Web: `http://localhost:5274`
   - App-api: `http://localhost:3201`
   - HealthyData: `http://localhost:3011`
   - PostgreSQL: `localhost:5443`
   - Compose: `infra/docker/docker-compose.test.yml`
   - Doel: smoke-tests en testdata.
   - Data: mag gewijzigd, vervuild en opnieuw opgebouwd worden voor smoke-tests.

Gebruik geen extra permanente Docker- of devserveromgeving zonder expliciete reden.

## HealthyData volgt altijd de actuele `main`

Iedere WebArchi-omgeving (preview, smoke en CI) draait HealthyData op de actuele `main` van `https://github.com/SynArch-NL/HealthyData`.

- De stacks bouwen HealthyData uit de door scripts beheerde clone `.cache/healthydata/`, niet uit de ontwikkel-checkout `C:\_code\HealthyData`. Wijzig nooit handmatig bestanden in `.cache/healthydata/`.
- Start en update stacks uitsluitend via de `pnpm stack:*`-scripts (`scripts/stack.mjs`), nooit met losse `docker compose`-commando's. De scripts zetten HealthyData eerst op `origin/main` (`pnpm healthydata:sync`) en herbouwen dan ook de HealthyData-API, met behoud van het PostgreSQL-volume.
- Controleer met `pnpm healthydata:check` dat de draaiende HealthyData-revisie gelijk is aan `origin/main`. Draai bij een verschil geen smoke-tests en rapporteer geen resultaten als geldig.
- Noem in iedere commit-samenvatting de HealthyData-commit waarmee is getest.
- Bij iedere start past de stack het idempotente OneDB-schema van HealthyData-`main` toe. Vraagt een nieuwe HealthyData-`main` daarnaast een datamigratie, of PostgreSQL een major-upgrade, voer die dan uit als expliciete, gedocumenteerde stap. Reset de previewdata daarvoor nooit.
- Breekt een nieuwe HealthyData-`main` WebArchi, meld dat dan aan de gebruiker. Zet HealthyData alleen met expliciet akkoord tijdelijk vast op een eerdere commit, en leg de reden en hersteltaak vast in de commit-samenvatting.

## Git-branches en pull requests

Werk altijd op een feature- of iteratiebranch. Commit, amend of push nooit rechtstreeks naar `main`.

Maak alleen een nieuwe branch wanneer de gebruiker daar expliciet om vraagt. Bij een verzoek om ontwikkeling of uitvoering van een plan blijft de agent op de huidige feature- of iteratiebranch werken. Controleer voor iedere wijziging wel dat de actieve branch geen `main` is; vraag de gebruiker om richting wanneer er geen geschikte feature- of iteratiebranch actief is.

Iedere werkset die wordt gecommit, moet in **dezelfde commit** een afzonderlijke commit-samenvatting in `docs/` bevatten. Gebruik de naamvorm `docs/commit-summary-<iteration-of-onderwerp>.md`. Een commitbericht is geen vervanging voor dit document. Commitberichten zijn Engelstalig en volgen conventional commits (`feat:`, `fix:`, `docs:`, `test:`).

De commit-samenvatting bevat ten minste:

- de scope van de werkset;
- de belangrijkste code-, test- en documentatiewijzigingen;
- de geraakte Archi-bronbestanden of -klassen, wanneer iets is geporteerd;
- de uitgevoerde validatie, met relevante niet-uitgevoerde controles en de gebruikte HealthyData-commit bij stacktests;
- bekende beperkingen of logisch vervolgwerk.

Wanneer een werkset voortbouwt op een eerdere commit, blijft de bestaande commit-samenvatting behouden en wordt voor de nieuwe werkset een nieuwe samenvatting toegevoegd. Pas een eerdere samenvatting alleen aan wanneer deze aantoonbaar ontbreekt of feitelijk onjuist is.

## Wijzigingen in HealthyData

Voordat werk in HealthyData wordt gestart, informeer de gebruiker expliciet waarom een wijziging in die aparte repository nodig is en vraag expliciet akkoord voor de aanpassing. Zonder dat akkoord worden geen HealthyData-bestanden gewijzigd, gecommit, gepusht of als pull request aangeboden.

Met akkoord:

1. werk in `C:\_code\HealthyData` op een nieuwe branch die op de actuele remote `main` is gebaseerd;
2. commit en push uitsluitend die branch, met een eigen commit-samenvatting volgens de conventie van HealthyData;
3. maak een pull request naar `main` en merge via GitHub;
4. synchroniseer daarna de lokale `main`. WebArchi-omgevingen nemen de wijziging pas over via `main` (de HealthyData-sync), nooit vanaf de feature-branch.

HealthyData-wijzigingen moeten generiek en breed herbruikbaar blijven; voeg daar geen WebArchi- of ArchiMate-specifieke functies of uitzonderingen toe. HealthyData heeft ook andere afnemers: een wijziging moet backward compatible zijn, of de impact wordt vooraf expliciet met de gebruiker afgestemd.

## Bugs en regressiecontrole

Wanneer een issue of bug wordt opgelost, onderzoek altijd of de onderliggende oorzaak ook in andere applicatieonderdelen, mutatiepaden, readmodels, import-/exportpaden of interfaces voorkomt. Pas de correctie waar nodig applicatiebreed toe en voeg gerichte regressietests toe. Een lokale symptoomfix is pas voldoende wanneer de vergelijkbare paden aantoonbaar zijn gecontroleerd.

Controleer bij iedere wijziging of deze impact heeft op bestaande smoke-tests, round-trip-tests of golden images. Wanneer dat het geval is, pas de betreffende tests aan zodat zij na de beoogde codewijziging blijven werken, zonder hun functionele werking of dekking aan te tasten. Bevroren fixtures en golden images worden alleen bewust en reviewbaar bijgewerkt.

### Gelaagde smoke-testaanpak

Wacht niet tot vlak vóór merge. Smoke-tests zijn onderdeel van de feature, niet alleen een merge-gate. Houd ze tijdens het werk actueel en gebruik de volledige smoke-run als eindbewijs dat de samengevoegde wijzigingen samenwerken.

- Bij elke wijziging: beoordeel meteen of een bestaande smoke-test geraakt wordt. Pas die test direct aan als het contract, een fixture of de verwachte flow verandert, zodat de branch aan het einde niet vol verrassingen zit.
- Tijdens ontwikkeling: draai gerichte unit- en contracttests en, zodra een complete gebruikersflow is gewijzigd, de relevante smoke-test op `webarchi-smoke` (`5274`).
- Vóór merge: draai altijd de volledige relevante smoke-suite op een schone/reproduceerbare smoke-stack met HealthyData op de actuele `main`, plus de afgesproken typechecks, lint en regressietests.
- Voor zeer kleine interne wijzigingen zonder gedragsimpact: geen smoke-run nodig, maar stel wel expliciet vast dat bestaande smoke-tests niet geraakt zijn.

Voorbeelden:

- Tekst, styling of een kleine interne refactor zonder contractwijziging: meestal geen smoke-test nodig; wel gerichte test, lint en typecheck.
- API-response, GUI-flow, fixture, import/export, semantische asset, relatieregel, installatiestap of diagrambewerking: smoke-test meteen aanpassen en gericht draaien.
- Werk dat meerdere lagen raakt, zoals de RDF-mapping van modellen of de opslag van diagrammen: tussentijds smoke draaien na een afgeronde slice, niet pas aan het eind.

## Preview is verplicht actueel

Bij iedere wijziging die app-api, web, runtimecontracten, GUI, fixtures of semantische data raakt, moet de preview op `5273` actueel worden uitgerold, zodra de preview-stack bestaat.

Gebruik daarvoor de preview-updateflow die de bestaande data behoudt:

```bash
pnpm stack:preview:update
```

Deze flow synchroniseert HealthyData naar de actuele `main` en herbouwt HealthyData-API, app-api en web, maar mag de preview-PostgreSQL-data niet resetten of verwijderen.

Niet gebruiken voor normale wijzigingen:

```bash
pnpm stack:preview:destroy -- --confirm
pnpm stack:preview:reset -- --confirm
```

Gebruik deze alleen wanneer de gebruiker expliciet vraagt om de previewdatabase te verwijderen. Zonder `--confirm` weigert het script.

## Smoke/teststack

Gebruik `5274` en de bijbehorende app-api/HealthyData uitsluitend voor smoke-tests en reproduceerbare testscenario's.

De smoke/teststack mag opnieuw opgebouwd worden en mag testdata schrijven. Gebruik deze stack niet voor handmatige preview of demo's, omdat smoke-tests bewust tijdelijke modellen, views, relaties en conflictscenario's kunnen toevoegen.

Lokale ontwikkelservers (`pnpm dev`: app-api 3202, web 5272) gebruiken standaard de HealthyData van de smoke-stack (3011), nooit die van de preview.

## Bronnen

- `docs/ontwikkelafspraken.md`: architectuur, ontwikkelvolgorde, testen, omgevingen en open beslissingen
- `docs/technologiekeuze.md`: taal en tools
- `docs/ontwikkelplan.md`: mijlpalen, iteraties, beslismomenten; lees bij de start van iedere iteratie het betreffende deel
- `docs/archi-analyse.md`: hoe Archi werkt en per onderdeel de overnamestrategie (G/P/H/V/U/N); lees vóór het porten of herbouwen van een Archi-functie
- HealthyData: `README.md`, `docs/architecture/core-api-boundaries.md` en `docs/api/api-layer.md` op `main`
- `docs/testing.md`: testlagen, commando's, stacks en CI
- `docs/adr/`: genomen architectuurbeslissingen
