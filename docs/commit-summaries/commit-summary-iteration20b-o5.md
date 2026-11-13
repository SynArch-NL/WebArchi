# Commit summary: iteration 20b, workset O5, the preview's single sign-on with Microsoft Entra ID

## Scope

Issue #123, workset O5 of the refinement of iteration 20b (`docs/end-user-authentication-plan.md`, section 10.5), the configuration part: the preview takes the app registration from an optional credentials file and runs without single sign-on without it (decision 10.11); the steps of the registration in Microsoft Entra ID are documented beside the mail's. The rollout itself, with the user's registration, follows in a commit of its own once the user has made it.

Built from `main`, which holds workset O1; the preview's sign-in through the provider and its screens come with pull requests #128 (O2 and O3) and #129 (O4), on which the rollout depends.

## Changes

- `scripts/lib/preview-oidc.mjs`: `previewOidcEnv` reads `.cache/preview-oidc-credentials` (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME`; `KEY=VALUE` lines as the mail's file) into the compose variables, the secret as a Compose secret; without the file every variable is empty; with it, an action that starts the stack refuses a file others may read, an issuer that is not https or carries a query, a missing client ID or secret, and unknown or repeated keys, and any other action keeps the variables empty. Nothing of the file is printed. The unit test covers each, and keeps the compose file in step: every variable to the app-api, the secret as a file, and no provisioning, local-login, or plain-http setting in the compose file (the app-api's defaults, the user's choices).
- `infra/docker/docker-compose.preview.yml`: the four variables and the secret `oidc_client_secret` on the app-api.
- `scripts/stack.mjs`: the preview's compose environment takes them.
- `docs/testing.md`: the row of single sign-on in the table of the stacks' values, and "The single sign-on through Microsoft Entra ID" beside the mail's steps: the registration (single tenant, the web platform with the callback under the web's address, no implicit grant), the secret and its renewal, the claims (`openid`, `profile`, `email` with admin consent; Entra ID's pairwise `sub` and its tokens without `email_verified`), and the file with the update that reads it.
- `docs/adr/0016-end-user-authentication-and-https.md`: what iteration 20b built.

## Archi sources

None.

## Validation

- `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: clean; `pnpm test`: the whole suite passes on `main` with this change, the reader's six tests included (the compose file kept in step by one of them).
- No stack run: the preview's compose file changes by four empty variables and a secret, which the preview reads at its next update; the smoke stack is not touched. The rollout with the registration is the next commit's validation.

## Limitations and follow-up

- The rollout: the user makes the registration and puts the file in place; then `pnpm stack:session pnpm stack:preview:update`, the first sign-in through Entra ID, and the admin's links of the existing accounts, recorded in a commit summary without the installation's values, with the development plan's iteration 20b closed (issue #123).
