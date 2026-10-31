# Commit summary: iteration 20, workset 3, the access vocabulary and its shapes

## Scope

Workset 3 of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 2.3), on branch `iteration20`, the first workset of pull request B: the vocabulary `acc:` of users, credentials, external identities, grants, and the registry, with its SHACL shapes, as hand-written semantic assets that every installation gets, and the terms and IRI builders in `packages/core` that the app-api (workset 4a) and the web will share.

## Refinement of this workset

- **The concepts of the value lists carry their scheme's name:** `acc:Level-admin`, `acc:Level-modelAdmin`, `acc:Level-user` and `acc:Role-owner`, `acc:Role-editor`, `acc:Role-reader`, as `mdl:FolderType-business` does, because the plan's `acc:user` as the level would share its IRI with the predicate `acc:user` (the user of a credential or a grant); the test that checks the vocabulary against the shapes found the clash. `skos:notation` names each level and role as the API does (`admin`, `model-admin`, `user`; `owner`, `editor`, `reader`). The plan's section 2.3 is updated.
- **The ends of a grant are not required to exist** (`sh:nodeKind sh:IRI`, not `sh:class`): an orphan grant, which a concurrent delete or the installer's profile switch can leave, must stay valid for the app-api to ignore and an admin to remove (the plan's section 2.3); `acc:user` of a credential and of an identity does demand an `acc:User`, as those are written with their user.
- **`acc:createdBy`, `acc:grantedBy`, `acc:lastChangedBy`, and `acc:linkedBy` take any IRI**, so that the system actor (`<base>actor/system`, the first admin's creator) and a deleted user's tombstone fit.
- **The identity's shape is installed now,** unused until iteration 20b, so that no shape changes on a populated preview then; `acc:username` is optional for a user with an external identity only, and non-empty when present.
- The assets live in `packages/semantic-install/assets/`, next to `generated/`, which the generator owns; `SEMANTIC_ASSETS` lists them in installation order (the vocabulary with the vocabularies, the shapes last), and `isAssetIri` already covers `https://synarch.nl/ns/`.

## Changes

- New `packages/semantic-install/assets/access.ttl`: the ontology, the classes `acc:User`, `acc:LocalCredential`, `acc:ExternalIdentity`, `acc:Grant`, `acc:Registry`, the schemes `acc:Level` and `acc:Role` with their concepts, and every predicate with its domain and range.
- New `packages/semantic-install/assets/access-shapes.ttl`: node shapes on the five classes with property shapes per predicate: cardinalities, `sh:nodeKind sh:Literal` on text (ADR-0007; `sh:minLength 1` where empty is wrong), `sh:datatype` on booleans, integers (`acc:credentialVersion` at least 0), and dates, `sh:class acc:User` on the user of a credential and an identity, `sh:nodeKind sh:IRI` on the ends of a grant and the attribution predicates, `sh:in` on the level and the role.
- `packages/semantic-install/src/assets.ts`: the two assets in `SEMANTIC_ASSETS`.
- New `packages/core/src/access.ts` (exported by `core`): `ACC_NAMESPACE`, `accIri`, `LEVELS` and `ROLES` with their IRIs and the way back (`levelOf`, `roleOf`), `ACC_TERMS`, `isAccessId` (a UUID), and the IRIs of users, credentials, identities, grants, the registry, and the system actor.
- Tests: `packages/core/test/access.test.ts`; `packages/semantic-install/test/access-shapes.test.ts` (a complete set validates with the model data; one thing broken at a time per shape; a user without a username and a tombstone pass; an orphan grant passes; the vocabulary declares every guarded predicate with a range, names the same terms as `core`, and lists exactly `core`'s levels and roles in the schemes and in the shapes' value lists; the assets include both files); the existing asset tests (datatypes, blank nodes only in lists, the budget) and vocabulary tests cover the new assets as well.
- `tests/integration/smoke-suite.mjs`: the step "the semantic assets are installed" also reads `acc:Level-user`'s notation and the path of `shape:Grant-role`.
- `docs/development-agreements.md` §4 and `docs/testing.md` ("Semantic installation") name the hand-written assets; `docs/end-user-authentication-plan.md` section 2.3 names the concepts.

## Archi sources

None. Archi has no users; nothing is generated or ported.

## Validation

- `pnpm typecheck`: clean. `eslint` on the changed packages: clean. `pnpm format:check`, `pnpm depcruise`, and `pnpm generate:check` (run with workset 4a's tree): clean.
- `vitest run packages/core packages/semantic-install` (within the run of 2026-10-31 that also covered workset 4a: 122 files, 1,423 tests passed): the access terms and IRIs, and the shapes with a complete set, one thing broken at a time, a user without a username, a tombstone, and an orphan grant.
- **Not performed yet:** the smoke suite's step "the semantic assets are installed" with the access assets on the smoke stack. The machine-wide smoke lock was held by another session's run for the whole of this workset; the run follows with the later worksets' as soon as the lock is free and before pull request B is ready, and is recorded in the commit summary of the workset during which the lock became free.
- No HealthyData change: the assets install through the existing installer.

## Known limitations and follow-up

- Nothing writes users or grants yet: workset 4a brings the store, the registry at start, and the first admin. The installer installs the vocabulary and the shapes on the next start of a stack; the smoke stack gets them with the next `pnpm stack:test:up`, the preview with the rollout of pull request B.
- Uniqueness of the username and of a user's grant on a model is the app-api's (the registry), not a shape's.
