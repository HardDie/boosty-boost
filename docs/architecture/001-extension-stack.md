# 1. Extension stack

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. We build a browser extension for `https://boosty.to/*`.
2. Chrome Manifest V3 comes first.
3. Firefox must be possible later from the same code.
4. The project needs strict types, strict linting and unit tests.
5. Recovery logic must be testable without a browser.

## Considered options

1. **WXT framework**
   1. Won.
   2. One codebase builds Chrome MV3 and Firefox.
   3. Vite-based, with hot reload in development.
   4. Generates the manifest from entrypoints.
2. **Plain Vite with `@crxjs/vite-plugin`**
   1. Lost.
   2. Good for Chrome only.
   3. Firefox builds need extra manual work.
3. **pnpm as package manager**
   1. Won.
   2. Strict `node_modules`: no undeclared imports.
   3. Fast installs; good WXT support.
4. **npm**
   1. Lost.
   2. Flat `node_modules` hides missing dependencies.
5. **bun**
   1. Lost.
   2. Less proven with WXT and extension tooling.

## Decision

Use options 1 and 3.

1. Code lives in `extension/`.
2. Language: TypeScript with `strict`.
   1. Plus `noUncheckedIndexedAccess`.
   2. Plus `exactOptionalPropertyTypes`.
   3. Plus `noImplicitOverride`.
3. Lint: ESLint flat config.
   1. `typescript-eslint` `strictTypeChecked`.
   2. `typescript-eslint` `stylisticTypeChecked`.
4. Formatting: Prettier.
5. Unit tests: Vitest with jsdom.
   1. Coverage thresholds enforced in CI.
6. End-to-end tests: Playwright with the built extension in Chromium.
7. API responses checked at runtime with a schema library.
8. pnpm comes from mise (item 9), not a global install.
   1. Node 26 no longer ships corepack.
9. mise manages the toolchain.
   1. `mise.toml` at the repo root pins Node and pnpm.
   2. It also pins Go and golangci-lint for the helper.
   3. All runs and CI go through `mise run <task>`.
   4. No global pnpm install is needed.

## Consequences

### Positive

1. Firefox support later needs little extra work.
2. Type errors and unsafe code are caught before review.
3. Pure modules are unit tested fast in Node.
4. Local runs and CI share one set of tool versions via mise.

### Negative and risks

1. Strict lint rules slow down the first steps.
2. WXT is one more dependency between us and the browser APIs.
3. Contributors must install mise first.

### Neutral

1. The UI library is not decided here.
   1. Roadmap step 7 decides it in its own ADR.
