# 0016. End-user authentication, authorization, and HTTPS: local accounts, levels and roles as grants, stateless sessions, and TLS for the web

- Status: Accepted (the decisions of section 5 of the [end-user authentication plan](../end-user-authentication-plan.md), taken by the user on 2026-10-30 after the plan's independent review; recorded with workset 1 of iteration 20) Note of 2026-11-01: the zone `synarch.nl` moved from STRATO to INWX, which has a DNS API; the delegation of the challenge to deSEC is kept, because deSEC's token can be limited to the one record while INWX's API takes the account's credentials (decision 5.4 otherwise unchanged).
- Date: 2026-10-30
- Decides: how WebArchi authenticates and authorises its end users, where their data lives, what reaches HealthyData of them, and how the web is served over TLS
- Builds on: [ADR-0015](0015-access-to-healthydata.md) (the app-api's own credential and the end-user boundary), [ADR-0014](0014-operations-api.md) (the model's last change and the write pattern), [ADR-0009](0009-current-state-with-provenance.md) (provenance, no history), [ADR-0007](0007-rdf-mapping-of-models.md) (the mapping and the shapes on text), HealthyData's [ADR 0001](https://github.com/SynArch-NL/HealthyData/blob/main/docs/architecture/adr-0001-authentication-and-authorization.md)

## Context

WebArchi has had no end users: every change is attributed to one actor (`<base>actor/local`), the app-api sends that actor to HealthyData as `x-on-behalf-of`, and the preview's web is reachable on the local network over plain HTTP, so that anyone on that network can read and change models (finding D1 of the HealthyData authentication plan, a risk the user accepted until this iteration). HealthyData's ADR 0001 requires every consumer to authenticate and authorise its own users and to pass them through for auditing only; it stores no roles and never sees a browser.

The user asked on 2026-10-29 for authentication with a username and a password first and single sign-on later; an administrator who creates users and sets their level (admin: users and the access to models; model admin: the access to models; user); owners who give others read or read-and-update access to their own models; and HTTPS in this iteration rather than with the production hosting. The plan was reviewed by three independent lenses on 2026-10-29 and the user took the decisions below on 2026-10-30.

## Options

1. **Where users and grants live:** triples in OneDB under an access vocabulary with shapes, or a store of the app-api's own.
2. **Sessions:** a stateless signed token, or server-side sessions in memory or in OneDB.
3. **The levels on a model's content:** administrators as implicit owners of every model, or as administrators of grants who reach content only through a visible grant.
4. **The preview's certificate:** the stack's own CA with its root installed on every device, or a publicly trusted certificate for a DNS name of the preview.
5. **Smaller choices:** the hash, the password policy, the directory, the health route, `403` or `404`, a deleted user, templates, co-owners, admin-set passwords, the pull requests, the first sign-in through a provider.

## Decision

**Users, credentials, and grants are application data in OneDB** (5.1), under the vocabulary `acc:` (`https://synarch.nl/ns/access#`) with SHACL shapes installed by `semantic-install`; the app-api keeps no storage of its own. Resources: `acc:User` (`<base>user/<uuid>`: username in lower case, display name, optional e-mail, level, enabled, credential version, created by and at, a tombstone date), `acc:LocalCredential` (the scrypt hash, `mustChangePassword`), `acc:ExternalIdentity` (issuer and subject, for single sign-on), `acc:Grant` (`<base>access/grant/<uuid>`: model, user, role, granted by and at), and `acc:Registry` (`<base>access/registry`). Grants carry no `mdl:model` and stay out of the mapping, the export, the listing, and the versions; `deleteModel` deletes a model's grants in its transaction. Every transactional write of users or grants reads the registry's triples by ID in the same build as its uniqueness read and deletes them, so a competing write meets HealthyData's `409` and is built again; the app-api creates the registry at start. The owner grant of a new model travels in the model's batch. Orphan grants are tolerated, ignored, and removable by an admin. Text is shaped as `sh:nodeKind sh:Literal` (ADR-0007). Password hashes are readable with `triples:read`, as a users table is to a database administrator; scrypt is chosen for that.

**Levels administer grants; roles reach content** (5.11, 5.17, 5.16, 5.12b):

- A level per user: `admin` (users and grants), `model-admin` (grants), `user`. Admins and model admins see every model and every grant, give and take every role including `owner`, and create models; they reach a model's content only through a grant, which they may give themselves and which is visible like any other. Nobody holds invisible rights on content.
- A role per user per model: `owner`, `editor` (read and update), `reader`. An owner gives and takes `reader`, `editor`, and `owner`; a model never loses its last owner through the access routes (`400 LastOwner`). Every user may create and import models and becomes their owner (5.3).
- Templates are read by every signed-in user; only an owner of a model saves it as a template; the template's creator owns it; a template's model under the model routes follows the template rule.
- A deleted user leaves a tombstone: the credential and the grants go, the user stays marked deleted with its names, the username is free again; the deleting admin takes an `owner` grant on every model the user owned alone. The last enabled admin cannot be demoted, disabled, or deleted; nobody changes their own level or deletes their own account.
- At the rollout, `admin` gets an `owner` grant on every model without an owner, the demo model included (5.10).

**The session is a stateless signed token** (5.2): HMAC-SHA-256 with the key of `WEBARCHI_SESSION_KEY_FILE`, naming the user, the credential version, the login time, and the expiry; 7 days without use, 30 days at most since the login; reissued by `GET /api/session` and mutating requests only. For the web it is the cookie `webarchi_session_<stack>`, `HttpOnly`, `SameSite=Strict`, `Path=/api`, always `Secure`; every cookie-carrying request that is not a `GET` also needs an `Origin` equal to the web's own origin. For a shell on another origin it is `Authorization: Bearer`, reissued through `x-webarchi-session`. Revocation is the credential version: a password change, disabling, an admin's "end sessions", and the user's own "sign out everywhere" raise it; the user record is cached for 30 s per instance. Signing in writes nothing to HealthyData.

**Passwords** (5.6, 5.7, 5.18): scrypt with N = 2^17, r = 8, p = 1 from Node's `crypto`, verified against a dummy hash for an unknown, deleted, or disabled user so that every refusal takes as long; 12 to 128 characters, no composition rules, not the username; failures counted per username (five in fifteen minutes, then `429` with `Retry-After`) and per address only as a high ceiling. An admin sets a password (within the policy, `mustChangePassword` on by default) or lets the server generate one in a typeable form. The first admin comes from `WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE` when the dataset holds no user; `WEBARCHI_BOOTSTRAP_ADMIN_RESET=1` for one start is the break-glass that needs the host.

**The actor** is the signed-in user's IRI, `<base>user/<id>`, in the model's last change and in `x-on-behalf-of` per call; calls outside a request run as `<base>actor/system`; `actor/local` disappears from the app-api.

**Every route declares its requirement** in `schema['x-access']`; one `preHandler` enforces it and fails closed (`500 UndeclaredRoute`); a test over Fastify's route table refuses a route without a declaration; the smoke suite calls every route as every role. A model the caller may not read answers `403 Forbidden` (5.5). `GET /api/health` and the OpenAPI document stay public (5.9). Every signed-in user sees the directory of users (ID, username, display name); the rest is for admins (5.8).

**HTTPS** (5.4, 5.13, 5.14): nginx terminates TLS for the browser in every environment with one configuration; the app-api stays plain HTTP behind it inside the same host group. The smoke stack's certificate comes from the stack's own CA through a `web-cert` sidecar; the web reloads nginx itself when the certificate file changes (a watcher in its entrypoint), as BusyBox's `pkill` cannot find nginx by name. The preview's certificate is publicly trusted: Let's Encrypt for `webarchi-preview.synarch.nl`, whose A record at STRATO points at the machine's address on the local network, with the DNS-01 challenge delegated by a CNAME to a zone at deSEC (STRATO has no API) and an ACME sidecar (`goacme/lego`) that renews it; no root is installed on any device. A plain-HTTP request on the TLS port is redirected; `Strict-Transport-Security` is sent for the preview's DNS name only, never for `localhost` or an address. The GUI tests' Chromium runs with `ignoreHTTPSErrors` while a smoke step verifies the chain with Node against the stack's root.

**Single sign-on** (iteration 20b, 5.20): OpenID Connect with the authorization code flow and PKCE in the app-api, the state cookie `SameSite=Lax`, the same session token afterwards; an unknown user is refused until an admin has created or linked it, never linked by e-mail, never to an admin.

**Three pull requests** (5.19): A after worksets 1 and 2 (HTTPS alone), B after workset 9, C for workset 10, each with the independent review of `AGENTS.md`.

## Consequences

- The app-api gains authentication, sessions, and authorisation as responsibilities (development agreements §2); the web shows and hides from the app-api's `access` answers and never decides; HealthyData changes nothing.
- Finding D1 closes with the second rollout: the local network needs an account and carries TLS from the first.
- The provenance names people: `mdl:lastChangedBy` is a user IRI, and a tombstone keeps the names readable after a user is deleted.
- Every host-side script and the GUI tests sign in with the bearer form; the smoke stack's session key and admin password join the documented non-secrets, and the app-api refuses them outside a loopback listener.
- The preview depends on a DNS name, a deSEC zone and token, and outbound access to Let's Encrypt and deSEC; the way back without them is the stack's root with the router's name, recorded in the plan.
- ADR-0015's sentences on iteration 20 are met by this ADR; it is not rewritten.
