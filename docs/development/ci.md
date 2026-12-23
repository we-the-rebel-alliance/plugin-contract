# CI

Every job runs on the organisation's public runner, `boxd-public`. The workflow is
[`.github/workflows/ci.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/ci.yml).

## The jobs

| Job | What it does |
|---|---|
| `check` | installs the tooling, runs actionlint, `npm run check`, the committed `dist/` check, the kit on every example, the Bun tests, the release dry run and the Node 22 tests |
| `docs` | installs the pinned requirements and runs `mkdocs build --strict` |
| `supported` | checks every `SUPPORTED.md` row, currently historical v1 tags through the pinned historical reader, against the plugin's manifest and Release at its tag |
| `brand` | runs `node scripts/brand-guard.mjs --self-test` and scans tracked runtime files against `scripts/brand-allowlist.json` |
| `ci` | the required check: it runs even when a job it needs failed and fails unless all four succeeded |

The org ruleset requires the check named exactly `ci`. The aggregate reads `needs.check.result`, `needs.docs.result`,
`needs.supported.result` and `needs.brand.result`, so a failed or skipped job cannot pass it.

## The runner and TLS

Every `boxd-public` runner pre-installs Bun `1.4.5`, and its network intercepts TLS. Node and curl reach GitHub and
bun.sh only when they trust the system store, so both workflows set `NODE_EXTRA_CA_CERTS: /etc/ssl/certs/ca-certificates.crt`
at the top level; the file exists on the Ubuntu runner and nowhere else. `oven-sh/setup-bun` downloads the archive over
Node's `fetch`, which that interception refuses, so the `check` and `build` jobs use the pre-installed Bun when it is at
least `1.4.5`, and otherwise install the pinned `bun-v1.4.5` through the installer at bun.sh over curl.

## The supported matrix

[`scripts/supported-check.mjs`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/scripts/supported-check.mjs)
reads the ten-cell plugin rows of `SUPPORTED.md`. By default it validates v2 manifests strictly with the v2
`checkManifest`; it has no historical mode and refuses v1 declarations. For each row it fetches the repository at the
row's tag, validates the `capabilities` manifest in that tag's `package.json`, rebuilds the row with the kit's
`supportedCells`, and compares all ten cells. A row whose `Status` is `supported` must also have a Release at that tag
with `conformance.json` carrying `"ok": true` and `SHA256SUMS`. A mismatch fails with `SUPPORTED.row` and the plugin and
cell, and a missing Release file fails with `SUPPORTED.release`. The requests are public and read only; `GITHUB_TOKEN`
raises GitHub's rate limit.

Every row in `SUPPORTED.md` currently names a v1 tag, so the supported job runs
`node scripts/supported-check.mjs --reader historical`. This temporary route
([`scripts/supported-check-historical.mjs`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/scripts/supported-check-historical.mjs))
installs the checker from the full pinned v1 commit `06404083bb6a9f201e05c95410afefcbee0ca570` and tree
`8d5c2e956391372babe610792abeecfaaa52aa95` in the local Git object store, checks both identities, exports that tree to a
temporary isolated directory and runs the v1 checker there against this repository's matrix. It does not download
historical source or install an npm package. The legacy `allowHistoricalTested` option exists only inside that pinned v1
checker; v2 has no historical mode and no v1 runtime compatibility. The checker tests exercise the real isolated reader
against historical v1 fixtures, alongside the separate v2 wire rejections in both directions.

The cutover for #232 is through the `--reader` option on `scripts/supported-check.mjs` and the exported
`HISTORICAL_V1_COMMIT`, `HISTORICAL_V1_TREE` and `runHistoricalSupportedCheck` from
`scripts/supported-check-historical.mjs`: #232 replaces the matrix and release readers with the verified beta release
protocol, removes the `--reader historical` route and this pinned v1 reader together, and points the supported job at
the beta release reader.

A private repository cannot be read with that token. A row whose repository is named in
`.github/supported-private.json`, with a reason, is skipped with a `SUPPORTED.private` warning. Remove an entry when its repository
becomes public. An entry with no row fails, so the list cannot
go stale.

The job runs on a pull request that touches `SUPPORTED.md`, `src/kit/supported.ts`, `scripts/supported-check.mjs`,
`scripts/supported-check-historical.mjs` or the workflow itself, on a master push that touches one of them, and every day
at 05:17 UTC. The daily run catches a deleted tag, a moved Release asset or a repository that has become private. The
`check` and `supported` jobs check out full Git history (`fetch-depth: 0`) so their tests and the matrix check can install
the pinned v1 reader. The release workflow's `build` job also checks out full history because it runs `npm run check`.

During the 0088 coexistence window the exact v1 pin must remain reachable through an ordinary ref. In this repository it
is retained as the public annotated tag `refs/tags/v0.0.0-beta` (peeled commit
`06404083bb6a9f201e05c95410afefcbee0ca570`, tree `8d5c2e956391372babe610792abeecfaaa52aa95`); a retained branch
reachable at that exact commit also satisfies the requirement. Actions checkout with `fetch-depth: 0` fetches ordinary
branch and tag refspecs, including `refs/tags/v0.0.0-beta`, so no custom ref or exact fetch is needed. The checker itself
never fetches or downloads code: it reads only the local object store and fails closed with a diagnostic naming the
pinned commit when it is unreachable.

Do not move, rewrite or delete the retaining tag or branch while the historical reader or the 0088 coexistence
obligation remains. Its retirement gate is the #232 cutover that removes this pinned v1 reader, after every v1 consumer
has migrated or has an owner-approved retirement, the full v2 family and disabled recovery pass, and the owner
authorises the exact inventory retirement required by 0088.

## Publishing the site

[`.github/workflows/docs.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/docs.yml)
builds the site when `docs/`, `mkdocs.yml` or `README.md` changes on `master`, and publishes it to GitHub Pages. The
deploy job carries the condition:

```yaml
if: github.event_name == 'push' && github.ref == 'refs/heads/master'
```

A manual run on another branch builds and stops, and a pull request never deploys.

## Release

A tag `v<package.json version>` on a `master` commit whose `ci` passed starts the release workflow. Its `build` job
checks out full Git history, including the ordinary `refs/tags/v0.0.0-beta` retaining tag when it exists, so the gate has
the pinned v1 reader. It runs `npm run check`, checks the committed `dist/` and the release files, and creates the GitHub
Release. [Release](release.md) has the steps.

## The same commands locally

```sh
npm ci --ignore-scripts
npm run check
npm run test:bun
node scripts/release.mjs --dry-run
GITHUB_TOKEN=... node scripts/supported-check.mjs
GITHUB_TOKEN=... node scripts/supported-check.mjs --reader historical
```

Run these from a full clone, or keep the exact pinned v1 commit reachable through `refs/tags/v0.0.0-beta` or a retained
branch; `npm run check` and the historical matrix check both install the pinned reader and fail explicitly on a cold
shallow checkout without it.

The docs commands are in [Testing](testing.md).
