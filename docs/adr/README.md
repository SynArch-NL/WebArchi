# Architectuurbeslissingen (ADR's)

Iedere architectuurbeslissing krijgt een eigen bestand `NNNN-<onderwerp>.md` in deze map. De vorm volgt een lichte variant van MADR. Een besluit wordt niet herschreven: een herziening is een nieuwe ADR die de oude vervangt.

| ADR | Beslissing | Status |
| --- | --- | --- |
| [0001](0001-archi-bron-als-submodule.md) | Archi-broncode als git-submodule op een vaste upstream-commit | Aanvaard |
| [0002](0002-pnpm-workspaces.md) | pnpm workspaces als package manager | Aanvaard |

De nog open beslissingen staan in [ontwikkelafspraken.md](../ontwikkelafspraken.md) §12.

## Sjabloon

```md
# NNNN. <Titel>

- Status: Voorgesteld | Aanvaard | Vervangen door NNNN
- Datum: JJJJ-MM-DD

## Context

## Opties

## Besluit

## Gevolgen
```
