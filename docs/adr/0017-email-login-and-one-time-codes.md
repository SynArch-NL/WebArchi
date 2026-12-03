# 0017. The e-mail address as the login, its verification, and one-time codes by mail

- Status: Accepted (the user's request of 2026-11-02; the decisions of section 9 of the [end-user authentication plan](../end-user-authentication-plan.md), most of them the agent's choices under that request; the preview's mail provider, Microsoft 365, the user's choice of the same day)
- Date: 2026-11-02; decision 9.8 taken by the user the same day (Microsoft 365); refined by the review of pull request #47 on the same day (the codes bound to their address, the password reset after a code, the day's limit, TLS for every SMTP connection, no new address without mail, and the break-glass)
- Decides: what a user signs in with, how an address is shown to reach its user, how a one-time code by mail signs in, and how WebArchi sends mail
- Builds on: [ADR-0016](0016-end-user-authentication-and-https.md) (local accounts, stateless sessions, the levels and roles), whose decision 5.8 on the directory it changes

## Context

Iteration 20 built local accounts with a username and a password (ADR-0016) and rolled them out to the preview on 2026-11-01. WebArchi sent no mail; the e-mail address was an optional attribute that admins saw. The user asked on 2026-11-02 for the address to become the mandatory login, for it to be verified, and for a second way to sign in with a one-time token sent by mail.

## Decision

**The e-mail address is the login** (9.1). The sign-in asks for the address; a user is created only with one; it is stored in lower case and unique among the users that are not deleted (`409 EmailTaken`). The username is no longer asked, shown, or used; the stored usernames stay as data. Because the shapes validate the whole graph and the preview's existing users have no address, the shapes keep `acc:email` optional and the app-api makes it mandatory; a user without an address cannot sign in until an admin gives one. The directory shows the address to every signed-in user (9.2, changing decision 5.8), as it identifies people for sharing.

**Verification by a code** (9.4). An address counts as verified (`acc:emailVerifiedAt`) once a code sent to it has been entered: at a sign-in by code, or at the step a password sign-in with an unverified address asks for (`403 EmailNotVerified`, a code sent). A changed address is unverified again. The bootstrap admin's address comes from `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL` and counts as verified by configuration (9.9), also for an admin who already holds it; held by a user who is no admin, it is left as it is with a warning. The break-glass resets an admin only, never a user who took the address over later, and verifies the address of the admin it resets, so that it never depends on mail.

**One-time codes** (9.3, 9.6, 9.11). Six digits from a cryptographic source, ten minutes, one use, five tries, the latest replacing the earlier, held in the app-api's memory as an HMAC under the session key, never in OneDB. A code counts for the address it was mailed to only: after an admin changes the address, it neither signs in nor verifies the new one. The mail carries the code and the web's address and no sign-in link: a GET has no side effects, and mail scanners open links. `POST /api/session/code` answers `202` for every address of a valid form, the same way, and sends a code only to an enabled user's address after answering. Limits: twenty requests per client address and three per address in fifteen minutes, the client's limit counted first, so that a client beyond it spends no address's requests, and ten per address a day; wrong codes count in the per-address limit of failed sign-ins (9.10). The day's limit bounds the guesses at an address's codes to fifty a day: a persistent attacker would guess a code with a chance of about 1.8 % in a year, while the user receives the ten mails a day that show the attack.

**The password is optional** (9.5). A user without a password signs in by code and may set one. A session begun with a code may set a new password without the current one (`currentPasswordRequired: false` in the session): the code proves the address as a reset link by mail would, so a user who forgot the password, or never got a given one that must be changed, signs in by code and sets one. A session begun with a password needs the current one, as before.

**Mail through SMTP or Microsoft Graph** (9.7, 9.8). The app-api sends with `nodemailer` through `WEBARCHI_SMTP_URL`, `WEBARCHI_SMTP_USER`, `WEBARCHI_SMTP_PASSWORD_FILE`, `WEBARCHI_MAIL_FROM`, and names `WEBARCHI_PUBLIC_WEB_URL` in the mail. `smtp://` requires STARTTLS (`smtps://` is TLS from the start), because the codes are sign-in secrets; only `WEBARCHI_SMTP_ALLOW_PLAINTEXT`, refused with credentials, allows a server without it, for the smoke stack's Mailpit and a development server. Without a transport it starts and answers `503 MailUnavailable` where mail is needed: a code, a password sign-in that needs the verification, a new user, and a changed address, since a new address could never be verified. For a Microsoft 365 tenant, whose Exchange Online takes no SMTP with a password, the second transport is Microsoft Graph's `sendMail` with an app registration's client credentials (`WEBARCHI_MAIL_GRAPH_TENANT_ID`, `WEBARCHI_MAIL_GRAPH_CLIENT_ID`, `WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE`), the sender being the mailbox of `WEBARCHI_MAIL_FROM`, to which Exchange Online's RBAC for Applications scopes the application. The two exclude each other; SMTP serves every provider with a relay, and a provider with only an API of its own would be one more transport behind the `Mailer` interface. The smoke stack and development use Mailpit, whose API the tests read; the preview sends through the user's Microsoft 365 (9.8, decided on 2026-11-02).

**A tombstone loses the address** (9.12), which is then free again.

## Consequences

- The sign-in of the smoke suite, the GUI tests, the scripts, and the web changes from the username to the address; the role users of the suite verify their addresses through Mailpit.
- A compromised mailbox opens WebArchi for a user who signs in by code; a user with a password is protected only as far as the mailbox is. Multi-factor authentication stays out of scope.
- One app-api instance holds the codes; a restart voids them, and several instances need a shared store (iteration 22).
- Anyone may ask codes for a known address: each request voids the code before, and three of them make the limit refuse the user's own requests for up to fifteen minutes. The newest mail's code stays valid, so a user is delayed rather than locked out; a user without a password who misses it waits for the window.
- The addresses stored before iteration 20c were neither unique nor in lower case. An address that two users share signs neither of them in until an admin gives one of them another; the preview's one stored address was checked to be in lower case on 2026-11-02.
- The preview's rollout of this addition needs the app registration in the user's Microsoft 365 tenant and its scope to the sender's mailbox (9.8), with SPF, DKIM, and DMARC of the sender's domain pointing at Microsoft 365. The preview was rolled out with this addition on 2026-11-02 (pull request #48).

## Alternatives considered

- **A sign-in link instead of a code:** refused, as a GET with a side effect and because mail scanners would use the link.
- **Codes in OneDB:** refused; transient secrets are not domain data, and every write is validated against the whole graph.
- **Keeping the username as a second login:** refused, two identifiers for one user without a need.
- **`sh:minCount 1` on `acc:email`:** refused for now; the preview's existing users would make the installation fail. It can follow once every user has an address.
