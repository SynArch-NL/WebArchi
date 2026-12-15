# Contributing to WebArchi

Thank you for your interest. This file says what a contribution from outside the project needs. How the work itself is done, for everyone, is in [AGENTS.md](AGENTS.md), and the checks and how to run them in [docs/testing.md](docs/testing.md).

## Before you start

Every pull request has an issue ([AGENTS.md](AGENTS.md), "Work and decisions"). Open one first, or say on an existing one that you want to work on it, so that you build nothing that the project will not take. All content of the repository is in English.

Open the pull request as a draft. The checks run when you mark it ready for review, and not on a push: set it back to draft before you push, and mark it ready again after it.

## The contributor licence agreement

WebArchi is licensed under `AGPL-3.0-only` ([LICENSE](LICENSE), [ADR-0023](docs/adr/0023-licence.md)). Before a pull request of yours is merged, you sign the [WebArchi Individual Contributor License Agreement](docs/cla/agreement.md) ([ADR-0024](docs/adr/0024-contributor-licence-agreement.md)). In short, and without replacing its text:

- You keep the copyright in what you write, and may use it elsewhere as you like.
- You give SynArch a licence to it, and to your patents that it uses, that does not end.
- SynArch may license your contribution under any licence, also a commercial one, and then also licenses it under the licence that WebArchi has on the day you submit it.

Everyone signs who opens a pull request, once for each version of the agreement; only the owner of the repository and the bots that the owner installed do not. Employees ask their employer first: section 3 of the agreement has you confirm that your employer approves.

### How to sign

Read [the agreement](docs/cla/agreement.md), and add a file to your first pull request, from your own GitHub account. Its name is `docs/cla/signatures/<your GitHub account>.txt`, with the account written as GitHub shows it, and its text is:

```text
I have read the WebArchi Individual Contributor License Agreement, version 1.0
(docs/cla/agreement.md), and I agree to it.

GitHub account: <your GitHub account>
Full name: <your full name>
```

Change nothing else in `docs/cla/`. The check "Contributor licence agreement" reads the file, and prints this text, filled in with your account, when it is missing or differs.

Your signature is public, with your name and account in it, and stays in the history of the repository. Leave your e-mail address and any other personal data out of it.

## Work that is not yours

If a part of your contribution was written by someone else, such as code from another project or a colleague's text, say so in the pull request: which part, where it comes from, who holds the copyright, and under which licence. It goes in only when that licence is compatible with `AGPL-3.0-only` ([ADR-0023](docs/adr/0023-licence.md)), and it gets its entry in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Code of draw2d, GEF, or another library under the EPL is not taken, also not translated.
