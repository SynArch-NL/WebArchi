# 0013. The language of the user interface: English, with an i18n structure

- Status: Accepted
- Date: 2026-10-10 (proposed at the close of iteration 7); accepted by the user on 2026-10-11, at the close of iteration 8
- Decides: decision G, the UI language ([development-agreements.md](../development-agreements.md) §12)
- Builds on: [development-plan.md](../development-plan.md), iteration 7

## Context

The workbench of iteration 7 is the first screen with many texts:

- the library;
- the panel titles;
- the search options;
- the property labels;
- the hints;
- the names of concept types and viewpoints.

The development agreements left the language open (§12-G) and recommended English as the base with an i18n structure.

What applies:

- **Archi is English.** Its texts are English in `messages.properties` and `plugin.properties`. The hints are 110 English pages, generated into the web app in iteration 7. The names of the concept types and viewpoints come from Archi's generated metamodel. Archi has no translations in its repository: language packs are built outside it (`other/com.archimatetool.nls` holds only the build project).
- **ArchiMate is English.** Its users know the concept names in English, as the standard and its literature use them.
- **The users of WebArchi** are Dutch, at least at first. A Dutch interface would be friendlier, but would differ from the Archi they know and from the ArchiMate vocabulary.
- **The i18n structure exists.** Iteration 7 built every text of the web app through i18next:
  - one English catalogue, `packages/texts/src/en.ts` (in `b973f63:apps/web/src/i18n/en.ts` until the follow-ups of the second shell, 2026-10-28);
  - typed keys, so that a missing text fails the typecheck;
  - React through `react-i18next`.
  - Texts from Archi (type names, viewpoints, hints) are data, not catalogue entries.
- **The repository is English** (development agreements §5). The chat with the user may be Dutch.

## Options

**A. English only, with the i18n structure (as built).** Every text in the English catalogue; Archi's own texts as Archi has them.

**B. Dutch as the language of the interface.** A Dutch catalogue, and Dutch names of concept types, viewpoints, and hints. That means translating Archi's texts and its 110 hint pages, and keeping them current with every Archi upgrade.

**C. Both from now on.** An English and a Dutch catalogue, a language choice per user, and translated type names and hints.

## Decision

**Option A: English, with the i18n structure.**

- The interface is English, as Archi is.
- Every text of the web app goes through the English catalogue with typed keys; no text is written into a component.
- Archi's own texts (concept types, viewpoints, hints, Archi's labels) stay English and come from Archi's sources, as generated data.
- A second language is an addition, not a rebuild. It means:
  - a second catalogue with the same keys;
  - translations of the generated texts;
  - the plural forms of the translation library, as a language may have more than the two that English has. Until then, a text with a count has a text of its own for one beside it (the owner, 2026-12-29, #367; [the index](README.md));
  - a language choice.
  - It is planned when the user asks for it, not before.

## Consequences

- **The workbench reads like Archi,** so users of Archi recognise it, and the ArchiMate terms stay those of the standard.
- **No translations to keep current** with every Archi upgrade.
- **Dutch users read an English interface.** The cost of adding Dutch later is a second catalogue and the translation of Archi's generated texts, without changes to the components.
- **Dates and numbers are formatted for English** (`Intl` with `en`). A second language would take its locale from the catalogue.
- **Tests and GUI tests address texts by their English names.** A second language would let them choose the catalogue.

## If the user decides otherwise

Option B or C becomes a workset of its own:

- a Dutch catalogue with the same typed keys;
- Dutch names of concept types and viewpoints, as a table beside the generated metamodel;
- the hint pages translated as data with a generator check that every hint has a translation;
- a language choice in the library.
