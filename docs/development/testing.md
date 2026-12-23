# Testing

For the wire transition install each packed release line into a separate clean project. Run
`node scripts/check-wire.mjs <v1-package-dir> <v2-package-dir>` with the two installed package directories
under `node_modules/@we-the-rebel-alliance/`. This checks rejection in both directions and the v2 package exports.

You need Node 22.18 or later. Bun is optional; it runs the same tests locally.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the gate CI runs:

| Step | What it proves |
|---|---|
| `npm run typecheck` | the sources and tests typecheck under strict settings |
| `npm run build` | `dist/` is built, with one bundled ES module per export, its declarations, the JSON Schemas and the notices of what is bundled |
| `npm run check:dist` | `dist/` imports only Node built-ins, its declarations name nothing outside the package, and every export loads from a bare copy |
| `npm test` | the tests pass on Node |
| `npm run test:sign-in-host` | the sign-in client's five calls pass on the real OpenCode 2.6.6 routes, alone so the real host does not compete with the other tests |
| `npm run conformance:self-test` | the kit accepts every example under `examples/`, from `dist/` as it ships |

A module's tests live in `test/<name>.test.ts` and include the negative cases: what the module refuses, not only what it
accepts. `test/docs.test.ts` checks every module page's `## Exports` table against the module's real exports.

## The tests on Bun

```sh
npm run test:bun
```

Bun runs the same suite. The check does not need it, but CI runs it on the same commit.

## The kit on the examples

```sh
for example in integration mcp tools; do node bin/plugin-kit.js check --dir "examples/$example"; done
```

This is what a plugin repository runs against its own manifest and handlers. The self-test does the same from `dist/`, so
the kit as it ships is the one the examples pass.

## The docs site

```sh
python3 -m venv /tmp/plugin-contract-docs
/tmp/plugin-contract-docs/bin/pip install -r docs/requirements.txt
/tmp/plugin-contract-docs/bin/mkdocs build --strict
```

The build fails on a broken link, a missing nav page or a page outside the nav. [CI](ci.md) runs the same command on
every pull request.

## A new module

Add `src/<name>.ts`, its `"./<name>"` export, its tests and a page under `docs/reference/` with an `## Exports` table.
Link the page from `README.md`, `docs/index.md` and the site's nav. Run `npm run check` and commit `dist/`.
