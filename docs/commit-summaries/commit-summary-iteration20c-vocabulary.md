# Commit summary: iteration 20c, workset E2, the vocabulary and the shapes

## Scope

Workset E2 of iteration 20c (the e-mail address as the login and one-time codes; the plan's section 9, ADR-0017), on `email-login`: the data of the addition. Additive only, so that the preview's existing users, who have no address, keep the dataset valid when the installer replaces the access assets.

## Changes

- `packages/semantic-install/assets/access.ttl`: `acc:emailVerifiedAt` (an `xsd:dateTime`: when a code sent to the address was entered); `acc:email` described as the login, stored in lower case and unique among the users that are not deleted; `acc:username` described as kept data, no longer the login.
- `packages/semantic-install/assets/access-shapes.ttl`: `shape:User-email` gains `sh:maxLength 320` and the pattern of one `@` with something on either side (the app-api's own check), still optional; new `shape:User-emailVerifiedAt` (at most one, `xsd:dateTime`); the comments.
- `packages/core/src/access.ts`: `ACC_TERMS.emailVerifiedAt`.
- `packages/semantic-install/test/access-shapes.test.ts`: the valid set carries a verified address; a new test with two addresses, an address without `@`, one with a space, one too long, one as an IRI, a verification time that is no date, and two times, each a violation of its shape; a user without an address stays valid.

## Archi sources

None.

## Validation

`vitest run packages/semantic-install packages/core`: 580 tests in 45 files pass (the vocabulary's check that it names the same terms as `packages/core` included). Not performed: the installation on a stack, which follows with the smoke runs of E5.

## Known limitations and follow-up

- `acc:email` stays optional in the shapes (ADR-0017); a `sh:minCount 1` can follow once every user of every installation has an address.
