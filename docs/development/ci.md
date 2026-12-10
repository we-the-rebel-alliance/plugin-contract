# CI

Every job runs on the organisation's public runner, `boxd-public`. The workflow is
[`.github/workflows/ci.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/ci.yml).

## The jobs

| Job | What it does |
|---|---|
| `check` | installs the tooling, runs actionlint, `npm run check`, the committed `dist/` check, the kit on every example, the Bun tests, the release dry run and the Node 22 tests |
| `docs` | installs the pinned requirements and runs `mkdocs build --strict` |
| `supported` | checks every `SUPPORTED.md` row against the plugin's manifest and Release at its tag |
| `brand` | runs `node scripts/brand-guard.mjs --self-test` and scans tracked runtime files against `scripts/brand-allowlist.json` |
| `ci` | the required check: it runs even when a job it needs failed and fails unless all four succeeded |

The org ruleset requires the check named exactly `ci`. The aggregate reads `needs.check.result`, `needs.docs.result`,
`needs.supported.result` and `needs.brand.result`, so a failed or skipped job cannot pass it.

## The runner and TLS

Every `boxd-public` runner pre-installs Bun `1.4.5`, and its network intercepts TLS. Node and curl reach GitHub and
bun.sh only when they trust the system store, so `ci.yml` and `release.yml` set
`NODE_EXTRA_CA_CERTS: /etc/ssl/certs/ca-certificates.crt` at the top level; the file exists on the Ubuntu runner and
nowhere else. `docs.yml` sets no such variable: it runs no Node and no Bun. `oven-sh/setup-bun` downloads the archive
over Node's `fetch`, which that interception refuses, so the `check` and `build` jobs use the pre-installed Bun when it
is at least `1.4.5`, and otherwise install the pinned `bun-v1.4.5` through the installer at bun.sh over curl.

## The supported matrix

[`scripts/supported-check.mjs`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/scripts/supported-check.mjs)
reads the ten-cell plugin rows of `SUPPORTED.md`. For each row it fetches the repository at the row's tag, validates the
`capabilities` manifest in that tag's `package.json`, rebuilds the row with the kit's `supportedCells`, and compares all
ten cells. A row whose `Status` is `supported` must also have a Release at that tag with `conformance.json` carrying
`"ok": true` and `SHA256SUMS`. A mismatch fails with `SUPPORTED.row` and the plugin and cell, and a missing Release file
fails with `SUPPORTED.release`. The requests are public and read only; `GITHUB_TOKEN` raises GitHub's rate limit.

A tag released before this contract's tested release lists the release it ran on, such as `2.4.1`. The script validates
each manifest with `checkManifest(..., { allowHistoricalTested: true })`, so every `tested` entry must be a release
inside `OPENCODE_RANGE`, but none need be `2.4.5`; every other rule still applies. That lets the matrix pass while Wave 2
bumps each plugin to the `2.4.5` baseline.

A private repository cannot be read with that token. A row whose repository is named in
`.github/supported-private.json`, with a reason, is skipped with a `SUPPORTED.private` warning. The file names ten
repositories today; remove an entry when its repository becomes public. An entry with no row fails, so the list cannot
go stale.

The job runs on a pull request that touches `SUPPORTED.md`, `src/kit/supported.ts`, `scripts/supported-check.mjs` or the
workflow itself, on a master push that touches one of them, and every day at 05:17 UTC. The daily run catches a deleted
tag, a moved Release asset or a repository that has become private.

## Publishing the site

[`.github/workflows/docs.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/docs.yml)
builds the site when `docs/`, `mkdocs.yml` or `README.md` changes on `master`, and publishes it to GitHub Pages. The
deploy job carries the condition:

```yaml
if: github.event_name == 'push' && github.ref == 'refs/heads/master'
```

A manual run on another branch builds and stops, and a pull request never deploys.

## Release

A tag `v<package.json version>` on a `master` commit whose `ci` passed starts the release workflow. It runs the gate,
checks the committed `dist/` and the release files, and creates the GitHub Release. [Release](release.md) has the
steps.

## The same commands locally

```sh
npm ci --ignore-scripts
npm run check
npm run test:bun
node scripts/release.mjs --dry-run
GITHUB_TOKEN=... node scripts/supported-check.mjs
```

The docs commands are in [Testing](testing.md).
