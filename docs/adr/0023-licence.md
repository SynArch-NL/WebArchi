# 0023. The licence of WebArchi: AGPL-3.0-only

- Status: Accepted
- Date: 2026-12-14

## Context

The repository has had no licence, so nobody but its owner may use, change, or pass on its code (issue #82). That has to be settled before a publication.

WebArchi is a web application. Its main use is to run it on a server and let people work in it through a browser: whoever runs it that way gives the users the code that runs in their browser, but no copy of the app-api.

The owner's goal: nobody makes a closed product of WebArchi. Anyone may host it and sell the service around it, a competitor included, as long as what they change in it stays open.

The licence has to fit what the repository already holds:

- the works in `THIRD_PARTY_NOTICES.md`, each under its own licence: the parts derived from Archi under the MIT licence, and the other works named there;
- no code of draw2d, GEF, or another EPL library (`docs/archi-analysis.md` §9);
- the production dependencies of the apps and the packages, by `pnpm -r licenses list --prod` at this decision: MIT, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, MIT-0, Apache-2.0, and PSF-2.0, with DOMPurify under `MPL-2.0 OR Apache-2.0` and elkjs, used unmodified in the app-api's layout process, under `EPL-2.0 OR GPL-3.0-or-later` as its package declares.

## Options

1. **MIT,** as Archi is.
2. **Apache-2.0:** as MIT, with an explicit patent licence, and trademarks left out of the grant.
3. **GPL-3.0:** whoever distributes the work or a work based on it does so under the GPL, with its source.
4. **AGPL-3.0:** the GPL, and whoever lets users work with a modified version over a network offers those users its source (section 13).
5. **EUPL-1.2:** copyleft that counts giving access to the work's functions online as distribution, with an official text in every language of the European Union.
6. **A source-available licence,** such as BSL 1.1 or FSL: the code may be read and changed, but not offered as a competing service.
7. **No licence:** the repository stays private.

## Decision

**WebArchi is licensed under the GNU Affero General Public License, version 3 only (SPDX `AGPL-3.0-only`).** Its text is `LICENSE` in the root of the repository, and every `package.json` names it in its `license` field. The works in `THIRD_PARTY_NOTICES.md` keep their own licences within it.

Why the AGPL. It is the one option that meets the goal for a web application: copyleft that reaches hosting. MIT and Apache-2.0 allow a closed fork, hosted or distributed. The GPL's obligations follow distribution, and hosting is none: a modified app-api run as a service owes its users nothing, and only the code that goes to the browser is distributed. A source-available licence forbids what the owner wants allowed, hosting by others, and is not open source. No licence keeps everyone else out, also after a publication.

Why not the EUPL, which reaches hosting too. Its compatibility clause lets a work based on both WebArchi and a work under a licence in the EUPL's appendix be distributed under that other licence. The appendix lists the GPL, the LGPL, the MPL, and the EPL, none of which has a network clause, so such a combination could go out without the obligation that the licence is chosen for. How far the clause reaches is disputed; the AGPL has none. The EUPL's own advantages, its official texts and European law, do not outweigh that for this goal.

Why `-only`. A later version of the AGPL, which the Free Software Foundation would write, does not apply to WebArchi unless the owner chooses it for a release. As the holder of the copyright, the owner can still license a later release under another version.

What the licence allows, by design:

- **Hosting WebArchi,** modified or not, and charging for it or for the service around it. A modified version offers its users the source of that version.
- **Selling copies,** with their source, under the same licence.
- **A program of its own beside WebArchi** that only exchanges data with it over its HTTP API, such as a reporting tool. By the reading of the licence's authors, programs that only communicate at arm's length, as over HTTP, are separate works, not one work based on WebArchi.
- **HealthyData,** which the app-api uses over its HTTP API, is such a separate program: this licence does not reach it.

How the dependencies fit. MIT, ISC, the BSD licences, 0BSD, MIT-0, PSF-2.0, and Apache-2.0 are compatible with version 3 of the GPL family, so with the AGPL. DOMPurify is taken under either of its licences: Apache-2.0 directly, and MPL-2.0 through its clause on secondary licences. elkjs is taken under `GPL-3.0-or-later`, which section 13 of the AGPL allows to combine with; under the EPL-2.0 alone it would not be. The parts derived from Archi keep the MIT licence and its notice. A new dependency of the apps or the packages needs a licence compatible with the AGPL-3.0: not GPL-2.0-only, the EPL alone, the SSPL, or a proprietary licence.

## Consequences

- `LICENSE` holds the licence's text as the Free Software Foundation publishes it, unchanged.
- The packages stay `private`: none is published to a registry, so the field records the licence and publishes nothing.
- **What an installation passes on with its dependencies** (issues #312 and #666):
  - `THIRD_PARTY_NOTICES.md` names what this repository copies or derives, not the packages that it installs, whose licences are those under Context.
  - The bundle that the browser gets holds the code of the web's packages. The web's build writes `licences/packages.txt` beside it: every package whose code is in the bundle, the helpers of the build tools among them, with its version, its licence, and the licence texts and notices that it ships. elkjs is not in it: only the app-api uses it.
  - A package that ships no licence text has one in `apps/web/licences/listed.ts`, read at its source, which the file names. The build stops at a package without a text, and at a listed text that is not needed or no longer fits the licence that the package declares. The same file lists the notices of code that a package copied from another project and does not name itself; the build cannot see such code, so it is looked for by hand when a package comes in.
  - The web serves that file, `LICENSE`, and `THIRD_PARTY_NOTICES.md` under `/licences/`, as the bundle and the icons also hold what the notices name. No page loads them; the interface links them where it offers the source ([#524](https://github.com/SynArch-NL/WebArchi/issues/524)).
  - The app-api's image holds its packages as they were published, each with the licence file that it ships, elkjs's among them; a few ship none.
  - Every image that is built from this repository's code holds `LICENSE` and `THIRD_PARTY_NOTICES.md`: the web's, the app-api's, the one that installs the semantic assets, and the smoke stack's mock provider. Those of the CA, its sidecars, and PostgreSQL are published images with the entrypoint scripts of `infra/docker/pki`, and hold neither. The images are built on the host that runs them, and none is published to a registry.
- A publication of the repository asks more than this licence, each a decision or a change of its own:
  - **The source in the interface.** Section 13 asks a modified version to offer its users its source. A link in the application to its source makes every installation offer it, and a fork points it at its own.
  - **Contributions from others.** Under the AGPL, the owner is bound by it for code that others contribute, unless they grant more, as in a contributor licence agreement. Without such a grant, WebArchi can no longer be offered under another licence beside the AGPL.
  - **A storage backend.** WebArchi runs only with HealthyData, which has no licence of its own yet. The app-api reaches storage through one interface (`HealthyDataClient` in `apps/app-api/src/healthydata/client.ts`), so a second backend is possible, but it has to validate every write with SHACL and keep the transactions that the interface describes.
  - **The name.** The licence grants no right to a name or a mark; the product name is open (decision F, issue #81).
