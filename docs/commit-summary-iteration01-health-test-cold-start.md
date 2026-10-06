# Commit-samenvatting: iteratie 1, time-out in de health-tests bij koude start

## Scope

Een flaky unittest structureel opgelost. Er is geen productiecode gewijzigd.

## Oorzaak

`apps/app-api/test/health.test.ts` bouwde in iedere test een nieuwe Fastify-instantie met `@fastify/swagger`. De eerste, koude opbouw (pluginregistratie en JIT) viel daardoor binnen de standaardtime-out van 5 s per test.

Bij zware belasting van de ontwikkelmachine liep dat uit: de testfile duurde 11,9 s en één test faalde. In rust duurt de hele suite 1–4 s, dus het probleem uitte zich alleen sporadisch.

## Wijzigingen

`apps/app-api/test/health.test.ts`:

- De app wordt één keer per bestand opgebouwd in `beforeAll`, met een expliciete hook-time-out van 30 s en `app.ready()`. Daardoor valt de koude start niet meer binnen een testbudget.
- Een gedeelde, per test instelbare fake HealthyData-probe vervangt de opbouw per test.
- `afterAll` sluit de instantie.
- De asserties en de dekking (ok, degraded, OpenAPI) zijn ongewijzigd.

## Vergelijkbare paden gecontroleerd

Alleen dit testbestand bouwt een Fastify-instantie. De overige tests zijn puur en hebben geen koude start:

- `config.test.ts`;
- `healthydata-client.test.ts` (met fake fetch);
- `apps/web/test/health.test.ts`;
- `scripts/lib/healthydata.test.mjs`.

Nieuwe app-api-routetests volgen voortaan hetzelfde patroon: één app per bestand in `beforeAll`.

## Validatie

- `pnpm check`: typecheck, lint, formattering, depcruise en test (34/34), geslaagd.
- De testsuite is meerdere keren achter elkaar groen gedraaid.
- **Smoke-tests:** niet geraakt; er is geen productiecode, geen contract en geen stack gewijzigd. **Preview:** geen update nodig.

## Beperkingen en vervolgwerk

Geen.
