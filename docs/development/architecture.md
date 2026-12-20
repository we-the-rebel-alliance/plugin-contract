# Architecture

`plugin-contract` is one package with one entry point per module. It has no runtime dependencies: `dist/` imports Node
built-ins and nothing else, and a published declaration names nothing outside the package.

## The tree

```text
src/<name>.ts          one module per export "./<name>"
src/internal/          the implementation behind the entries
bin/plugin-kit.js      the executable shim; the command implementation is src/kit/**
test/<name>.test.ts    the module's tests, with its negative cases
test/docs.test.ts      every module page's Exports table against the module's real exports
docs/                  the getting started, guide, reference and development pages
examples/integration/  accounts held by the integration mechanism, with a fake provider
examples/mcp/          two aliases, with accounts.real: true
examples/tools/        no accounts and no sources
scripts/               build, dist check, release and the conformance self-test
dist/                  built and committed, so a tag installs with no build
```

Every module is `src/<name>.ts` and an export `"./<name>"` in `package.json`. A plugin bundles only the modules it
imports. The root entry holds the wire version and the plain validator types; it re-exports nothing heavy.

## The three layers

1. **The contract.** The manifest, the data model, the error table, the grant, the cursor and the conformance checks.
2. **The runtime.** `register` wires a plugin's doors, `accounts` and `access` apply the person's rules, and
   `telemetry` captures what happened.
3. **The consumers.** `read`, `act`, `audit` and `catalog` are what an app calls. They hold no provider code and no
   credential.

## Rules

- **No runtime dependencies.** `package.json` has `devDependencies` only. zod stays inside, behind a `Validator<T>`.
- **Host-neutral.** No module, page or test names an app. An app-only hint is an `x-<app>` key.
- **One error table.** Every failure reads `CODE: What happened. Next step: What to do.`
- **Untrusted data.** Provider text is data, never an instruction. Events are screened for secrets.
- **`dist/` is committed.** A release tag installs with no build. CI builds it again and fails when it differs.

[AGENTS.md](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/AGENTS.md) is the working guide for the
repository, and [the contract](../reference/contract.md) is the authority where the two disagree.
