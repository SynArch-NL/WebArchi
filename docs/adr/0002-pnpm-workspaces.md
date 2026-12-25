# 0002. pnpm workspaces as package manager

- Status: Accepted
- Date: 2026-10-06
- Resolves: open decision L from [development-agreements.md](../development-agreements.md) §12

## Context

WebArchi is a monorepo with several apps and (from iteration 2) isomorphic packages that run both in the browser and in the app-api. The package boundaries are architecture boundaries: the web app must not silently come to depend on server-only packages, and vice versa.

## Options

1. **npm workspaces.** Ships with Node and is simple. Hoisted `node_modules` do make it possible to import packages that are not in the package's own `package.json` (phantom dependencies).
2. **pnpm workspaces.** Strict, symlinked `node_modules`: a package only sees its own dependencies. Fast installs with a shared store; the version is pinned through `packageManager`.

## Decision

Option 2, with pnpm 12 through corepack (`packageManager: pnpm@12.30.1`).

## Consequences

- **One-time setup:** developers run `corepack enable pnpm`. Docker images and CI do the same (`corepack enable pnpm`, `pnpm/action-setup`).
- **Minimum release age:** by default, pnpm refuses versions published very recently. That protects against supply-chain attacks, and we keep it on. Version ranges in `package.json` leave room (for example `^8.60.0`), so pnpm picks the newest version that has been out long enough. We add no exceptions without an explicit reason.
- **Build scripts:** pnpm only runs install scripts of dependencies after explicit approval. Dependencies with build scripts are therefore chosen deliberately. Iteration 0 needs none: in development the app-api runs through Node's built-in TypeScript support instead of `tsx`/`esbuild`.
- **Future Node versions:** Node 25 and later no longer ship corepack. When moving to Node 26 LTS, pnpm is installed differently in Dockerfiles and documentation (for example `npm install -g pnpm@<version>`).
