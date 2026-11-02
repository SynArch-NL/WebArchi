# 0017. The e-mail address as the login, its verification, and one-time codes by mail

- Status: Accepted (the user's request of 2026-11-02; the decisions of section 9 of the [end-user authentication plan](../end-user-authentication-plan.md), most of them the agent's choices under that request, with the preview's mail provider open)
- Date: 2026-11-02
- Decides: what a user signs in with, how an address is shown to reach its user, how a one-time code by mail signs in, and how WebArchi sends mail
- Builds on: [ADR-0016](0016-end-user-authentication-and-https.md) (local accounts, stateless sessions, the levels and roles), whose decision 5.8 on the directory it changes

## Context

Iteration 20 built local accounts with a username and a password (ADR-0016) and rolled them out to the preview on 2026-11-01. WebArchi sent no mail; the e-mail address was an optional attribute that admins saw. The user asked on 2026-11-02 for the address to become the mandatory login, for it to be verified, and for a second way to sign in with a one-time token sent by mail.

## Decision

**The e-mail address is the login** (9.1). The sign-in asks for the address; a user is created only with one; it is stored in lower case and unique among the users that are not deleted (`409 EmailTaken`). The username is no longer asked, shown, or used; the stored usernames stay as data. Because the shapes validate the whole graph and the preview's existing users have no address, the shapes keep `acc:email` optional and the app-api makes it mandatory; a user without an address cannot sign in until an admin gives one. The directory shows the address to every signed-in user (9.2, changing decision 5.8), as it identifies people for sharing.

**Verification by a code** (9.4). An address counts as verified (`acc:emailVerifiedAt`) once a code sent to it has been entered: at a sign-in by code, or at the step a password sign-in with an unverified address asks for (`403 EmailNotVerified`, a code sent). A changed address is unverified again. The bootstrap admin's address comes from `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL` and counts as verified by configuration (9.9), so that the break-glass account never depends on mail.

**One-time codes** (9.3, 9.6, 9.11). Six digits from a cryptographic source, ten minutes, one use, five tries, the latest replacing the earlier, held in the app-api's memory as an HMAC under the session key, never in OneDB. The mail carries the code and the web's address and no sign-in link: a GET has no side effects, and mail scanners open links. `POST /api/session/code` answers `202` for every address of a valid form, the same way, and sends a code only to an enabled user's address after answering. Limits: three requests per address and twenty per client address in fifteen minutes; wrong codes count in the per-address limit of failed sign-ins (9.10).

**The password is optional** (9.5). A user without a password signs in by code and may set one.

**Mail through SMTP** (9.7, 9.8). The app-api sends with `nodemailer` through `WEBARCHI_SMTP_URL`, `WEBARCHI_SMTP_USER`, `WEBARCHI_SMTP_PASSWORD_FILE`, `WEBARCHI_MAIL_FROM`, and names `WEBARCHI_PUBLIC_WEB_URL` in the mail. Without a transport it starts and answers `503 MailUnavailable` where mail is needed. The smoke stack and development use Mailpit, whose API the tests read; the preview's provider is the user's choice.

**A tombstone loses the address** (9.12), which is then free again.

## Consequences

- The sign-in of the smoke suite, the GUI tests, the scripts, and the web changes from the username to the address; the role users of the suite verify their addresses through Mailpit.
- A compromised mailbox opens WebArchi for a user who signs in by code; a user with a password is protected only as far as the mailbox is. Multi-factor authentication stays out of scope.
- One app-api instance holds the codes; a restart voids them, and several instances need a shared store (iteration 22).
- The preview's rollout of this addition needs a mail provider (9.8) and SPF and DKIM records for the sending domain at INWX; until then the preview runs the previous version.

## Alternatives considered

- **A sign-in link instead of a code:** refused, as a GET with a side effect and because mail scanners would use the link.
- **Codes in OneDB:** refused; transient secrets are not domain data, and every write is validated against the whole graph.
- **Keeping the username as a second login:** refused, two identifiers for one user without a need.
- **`sh:minCount 1` on `acc:email`:** refused for now; the preview's existing users would make the installation fail. It can follow once every user has an address.
