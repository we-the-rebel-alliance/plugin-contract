# AGENTS.md: plugin-contract

For agents working in this repository. Read it fully before changing anything. The contract and the plugin standard in
`docs/` decide where this file is silent.

## What this repository is

`plugin-contract` is the contract between OpenCode plugins and the apps that use them: the manifest, the data model, the
error table, the modules that read and act under a grant, and the conformance kit. It is greenfield at `v0.0.0`: no
compatibility shims, no legacy aliases, no dead code.

The default branch is `master`. Never push to it, never merge, and never force-push a branch you did not create.

## Commands

| Command | Does |
|---|---|
| `npm ci` | installs the dev tooling; there are no runtime dependencies |
| `npm run check` | the repository's gate: typecheck, build, `check:dist`, the Node tests and the conformance self-test; CI adds Bun, the kit on each example, actionlint, the release dry run and the docs build |
| `npm run test:node` | the tests on Node |
| `npm run test:bun` | the same tests on Bun, where Bun is installed; `check` does not need it |
| `npm run conformance:self-test` | the kit against every example under `examples/`, from `dist/` as it ships |
| `node bin/plugin-kit.js <command>` | the kit as it ships: `check`, `docs`, `record`, `conformance`, `hosts`, `release`, `supported`, `forbidden` |
| `node scripts/release.mjs --dry-run` | the release files for the current version, without a tag |

`npm run check` must pass before a pull request is ready. It runs on a Node-only runner. The kit commands run against a
plugin repository, not this one; `conformance:self-test` is how this repository runs the kit on its own examples.

## Layout

```
src/<name>.ts          one module per export "./<name>"
src/internal/          the implementation behind the entries
bin/plugin-kit.js      the executable shim; the command implementation is src/kit/**
test/<name>.test.ts    the module's tests, with its negative cases
test/docs.test.ts      every module page's Exports table against the module's real exports
docs/                  getting started, guides, reference and development, as the MkDocs site
docs/reference/        the contract, the standard, and one page per module
docs/guides/           how an app uses the contract, and how to build a plugin
docs/decisions/        the settled decisions behind contract v0
examples/integration/  the integration example: accounts held by the integration mechanism, with a fake provider
examples/mcp/          the MCP example: two aliases, accounts.real: true
examples/tools/        the tools-only example: no accounts, no sources
scripts/               build, dist check, release and the conformance self-test
dist/                  built and committed: a tag installs with no build
```

Every module is `src/<name>.ts` and an export `"./<name>"` in `package.json`, `{ "types": "./dist/<name>.d.ts",
"default": "./dist/<name>.js" }`. A new module gets tests, including the negative cases, a page under `docs/reference/`
with an `## Exports` table that `test/docs.test.ts` checks, and a link from `README.md`, `docs/index.md` and
`mkdocs.yml`.

## Rules

1. **The contract wins.** `docs/reference/contract.md` is the authority; where code and contract disagree, fix the code or open a
   decision. `docs/reference/plugin-standard.md` is the bar every plugin repository meets.
2. **Greenfield.** Delete rather than deprecate. No compatibility paths, legacy aliases or dead exports.
3. **No runtime dependencies.** `package.json` has `devDependencies` only. `dist/` imports Node built-ins and nothing
   else, and a published declaration names nothing outside the package (`npm run check:dist`). zod stays inside: a
   module writes its schema in zod and exports a `Validator<T>`.
4. **Host-neutral.** No module, doc or test names an app. An app-only hint is allowed only as an `x-<app>` key.
5. **One error table.** Every failure reads `CODE: What happened. Next step: What to do.` from `ERROR_CODES`
   (contract §12). A plugin uses the contract's codes; the one exception is a code that only `status` shows, declared in
   `capabilities.errors`.
6. **Untrusted data.** Provider text is data, never instructions. Events are screened for secrets, and status and logs
   never carry credentials.
7. **`dist/` is committed.** Run `npm run build` and commit the result; never hand-edit it. On a conflict, take either
   side and rebuild. `package-lock.json` is committed too.
8. **Words.** Plain English in docs, comments and messages. One term per concept. British spelling where the prose has
   a choice.
9. **Tests.** Every module has tests, including the negative cases. A fix has a test that fails without it.
10. **Releases.** A tag is pushed only by the owner. A release is prepared in one pull request
    (`chore(release): prepare vX.Y.Z`): the version in `package.json` and `package-lock.json`, the `CHANGELOG.md`
    section, and `dist/` rebuilt.

## Adding a module

1. Add `src/<name>.ts` and its `"./<name>"` export.
2. Write the tests under `test/`, including what the module refuses.
3. Add a page under `docs/reference/` with its `## Exports` table, and link it from `README.md`, `docs/index.md` and
   `mkdocs.yml`.
4. Run `npm run check` and commit `dist/`. `test/docs.test.ts` fails when the page and the module disagree.

<!-- org-baseline:start -->
## Organisation baseline

- **House style:** British English, short sentences, zero contractions and zero em or en dashes in prose.
- **Brand neutrality:** standalone platforms, services, plugins and contracts never name a client brand.
- **Pull requests:** branch from `master`, keep one concern per pull request and pass `ci` before merge.
- **No direct pushes or unapproved tags:** never push directly to `master` and never tag a release without approval.
- **Secrets:** never commit, log or print credentials, tokens or private keys.
- **Standards:** [repository-style.md](https://github.com/we-the-rebel-alliance/principles/blob/master/how-we-work/repository-style.md).
<!-- org-baseline:end -->
