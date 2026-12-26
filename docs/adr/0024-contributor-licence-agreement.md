# 0024. Contributions from others: a contributor licence agreement

- Status: Accepted
- Date: 2026-12-15

## Context

WebArchi is licensed under `AGPL-3.0-only` ([ADR-0023](0023-licence.md)). What someone else contributes stays theirs: without a grant beyond the licence, the owner too may use it only under the AGPL. WebArchi could then no longer be offered under another licence beside it, such as a commercial one, and a change of licence would need the consent of every contributor. For a contribution that is merged, that cannot be put right afterwards without its author, so the rule has to stand before the repository takes contributions from others (issue #525). So far it holds none.

## Options

What a contributor agrees to:

1. **A contributor licence agreement (CLA):** the contributor grants the owner more than the project's licence does.
2. **The Developer Certificate of Origin:** a sign-off in every commit that the contributor may contribute it under the project's licence. It grants nothing more.
3. **Nothing beyond the licence:** a contribution comes in under the AGPL, as it goes out.

For the CLA, what it grants:

- a. a licence that is not exclusive, with the right to license the contribution on; the contributor keeps the copyright;
- b. the copyright itself.

How it is checked:

- i. a job of the repository's own CI, with the signatures in the repository;
- ii. a hosted service, such as CLA Assistant, which keeps the signatures.

## Decision

**A contribution from someone else comes in under a CLA (option 1) that grants a licence (a), checked by a job of our own (i).** The owner chose all three. The agreement is `docs/cla/agreement.md`, `CONTRIBUTING.md` says how to sign it, and `scripts/check-contributor-agreement.mjs` checks it.

**Why a CLA.** It is the only option that keeps a second licence, or a change of licence, possible. The other two are lighter for a contributor and give that up with the first contribution.

**Why a licence and not the copyright.** It is enough for the goal, and asks less: the contributor can use their work elsewhere as they like. It is also simpler to conclude. Under Dutch law, a transfer of copyright and an exclusive licence take a deed, and a licence that is not exclusive has no such form.

**The text is the Harmony Individual Contributor License Agreement 1.0,** a template made for this and licensed under CC BY 3.0, with its fifth option for what the owner may do: license the contribution under any licence, on the condition that the owner also licenses it under the licence that WebArchi has when it is submitted. So a contribution never becomes part of a closed product only. Dutch law governs the agreement, and the owner's side is named SynArch, as in the copyright line of HealthyData. What was changed in the template is in `THIRD_PARTY_NOTICES.md`.

**Who signs: everyone who opens a pull request, but the owner of the repository and bots.** A collaborator with write access signs too: access to the repository says nothing about whose the copyright is. A bot opens a pull request only where the owner installed it.

**A signature is a file that the contributor adds in a pull request of their own,** `docs/cla/signatures/<account>.txt`, with a fixed text that names the version of the agreement, the account, and the full name.

- The account that submits the pull request is what ties the signature to a person, so a contributor may change nothing in `docs/cla/` but their own file: neither the agreement nor the signature of another.
- A file per person keeps two pull requests from meeting in one list.
- A new version of the agreement asks for a new signature, since the text names the version. What came in under an earlier version stays under that one.

**Why a job of our own.** The signatures stay with the code they are about, and no other party gets access to the repository or keeps the names. The job is part of what `CI result` requires, and runs for a pull request that changes documentation only as well, as a text has a copyright too.

## Consequences

- The text has not been reviewed by a lawyer. The owner is advised to have that done before the repository is published and the first signature comes in; after that, a change of the text is a new version, with new signatures.
- The job helps the reviewer and is no barrier by itself: a pull request can change the job that checks it. The review that every change needs sees that, and the owner merges every pull request from outside (#592).
- The job asks the author of the pull request, not the author of each commit in it. Work of someone else in a pull request is for its author to name (`CONTRIBUTING.md`, "Work that is not yours") and for the reviewer to notice.
- A signature names an account of GitHub. An account that is renamed needs a new signature, and a name that was given up can be taken by someone else, who would then pass as having signed. The full name and the history of the file show whose signature it is.
- The names of contributors are in the repository, and stay in its history. Contributors are told so before they sign.
- There is no version for an organisation that signs for its employees. An employee confirms that the employer approves; when an organisation asks for its own agreement, Harmony has a template for that too.
- When the repository moves from the owner's account to an organisation, GitHub no longer calls anyone its owner, and the check asks everyone to sign until it is changed.
