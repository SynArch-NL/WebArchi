# 0002. pnpm workspaces als package manager

- Status: Aanvaard
- Datum: 2026-10-06
- Lost op: open beslissing L uit [ontwikkelafspraken.md](../ontwikkelafspraken.md) §12

## Context

WebArchi is een monorepo met meerdere apps en (vanaf iteratie 1) isomorfe packages die zowel in de browser als in de app-api draaien. De packagegrenzen zijn architectuurgrenzen: de webapp mag niet stilzwijgend afhankelijk worden van server-only packages, en omgekeerd.

## Opties

1. **npm workspaces.** Zit standaard bij Node, en is eenvoudig. Gehoiste `node_modules` maken het wel mogelijk om packages te importeren die niet in de eigen `package.json` staan (phantom dependencies).
2. **pnpm workspaces.** Strikte, symlinked `node_modules`: een package ziet alleen zijn eigen dependencies. Snelle installatie met een gedeelde store; de versie wordt vastgezet via `packageManager`.

## Besluit

Optie 2, met pnpm 12 via corepack (`packageManager: pnpm@12.9.1`).

## Gevolgen

- **Eenmalige setup:** ontwikkelaars draaien `corepack enable pnpm`. Docker-images en CI doen hetzelfde (`corepack enable pnpm`, `pnpm/action-setup`).
- **Minimale publicatieleeftijd:** pnpm weigert standaard versies die pas zeer recent zijn gepubliceerd. Dat is een bescherming tegen supply-chain-aanvallen, en die houden we aan. Versiebereiken in `package.json` laten ruimte (bijvoorbeeld `^8.60.0`), zodat pnpm de nieuwste versie kiest die lang genoeg uit is. We voegen geen uitzonderingen toe zonder expliciete reden.
- **Build-scripts:** pnpm voert install-scripts van dependencies alleen uit na expliciete goedkeuring. Dependencies met build-scripts worden daarom bewust gekozen. In iteratie 0 is er geen enkele nodig: de app-api draait in ontwikkeling via Node's eigen TypeScript-ondersteuning in plaats van via `tsx`/`esbuild`.
- **Toekomstige Node-versies:** Node 25 en later leveren corepack niet meer mee. Bij de overstap naar Node 26 LTS wordt pnpm in Dockerfiles en documentatie anders geïnstalleerd (bijvoorbeeld `npm install -g pnpm@<versie>`).
