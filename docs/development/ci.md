# CI

Every job runs on the organisation's public runner, `boxd-public`. The workflow is
[`.github/workflows/ci.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/ci.yml).

## The jobs

| Job | What it does |
|---|---|
| `check` | installs the tooling, runs actionlint, `npm run check`, the committed `dist/` check, the kit on every example and the release dry run |
| `check-bun` | installs or uses Bun 1.4.5 and runs `npm run test:bun` |
| `check-node22` | installs Node 22 and runs `npm run test:node` |
| `docs` | installs the pinned requirements and runs `mkdocs build --strict` |
| `supported` | checks every `SUPPORTED.md` row, currently historical v1 tags through the pinned historical reader, against the plugin's manifest and Release at its tag |
| `brand` | runs `node scripts/brand-guard.mjs --self-test` and scans tracked runtime files against `scripts/brand-allowlist.json` |
| `repo-check` | verifies the organisation's repository baseline |
| `tear` | runs the pinned Tear model-based test gate and planted-mutant proofs |
| `ci` | the required check: it runs even when a job it needs failed and fails unless all eight succeeded |

The org ruleset requires the check named exactly `ci`. The aggregate reads `needs.check.result`,
`needs.check-bun.result`, `needs.check-node22.result`, `needs.docs.result`, `needs.supported.result`,
`needs.brand.result`, `needs.repo-check.result` and `needs.tear.result`, so a failed or skipped job cannot pass it.

## The runner and TLS

Every `boxd-public` runner pre-installs Bun `1.4.5`, and its network intercepts TLS. Node and curl reach GitHub and
bun.sh only when they trust the system store, so both workflows set `NODE_EXTRA_CA_CERTS: /etc/ssl/certs/ca-certificates.crt`
at the top level; the file exists on the Ubuntu runner and nowhere else. `oven-sh/setup-bun` downloads the archive over
Node's `fetch`, which that interception refuses, so the `check`, `check-bun` and `build` jobs use the pre-installed Bun when it is at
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

The beta release gate in `scripts/supported-v2-check.mjs` reads the same ten-cell rows with an exact complete-table
parser: every pipe row must have its leading and trailing pipe, every table must have a valid separator, plugin tables
must use the exact header and ten cells, and ambiguous headers, truncated rows or omitted Plugin, Repository or Tag
identity fail with `SUPPORTED.matrix` before any network request. Non-plugin tables in the file must also be
well-formed. It checks the annotated tag object and peeled commit for each row, requires canonical `release.v1` bytes,
`SHA256SUMS` and full asset digests, and never asks for Latest. GitHub JSON reads refuse redirects before any follow-up
request, and the package repository identity must parse exactly to canonical `github.com` owner and name. Every Release
asset URL must byte-equal the canonical API URL
`https://api.github.com/repos/we-the-rebel-alliance/<repository>/releases/assets/<id>` (or the configured API origin in a
local fixture) with a positive safe unique id, and each asset needs a positive safe integer size and a canonical
`sha256:` digest matching its exact downloaded bytes. Release assets have a finite 64 MiB (67108864 byte) cap: size
metadata above it, an oversized or invalid `Content-Length`, or streamed body bytes beyond the asset size or cap are
refused with the body cancelled before completion. Only the canonical Release asset endpoint on the default GitHub
API may follow at most three manual redirects, each only to exact HTTPS `release-assets.githubusercontent.com` or
`objects.githubusercontent.com` with no userinfo, port, fragment or host suffix and no authentication or onward header.
Configured API fixtures stay strict and follow no redirects. Every request uses a finite 60 second timeout, unused
redirect and error response bodies are cancelled, and errors report only the numeric HTTP status, never untrusted
reason phrases or signed asset URLs.

Redirect hosts are matched lexically on the parsed exact HTTPS hostname. The checker does not pin IP addresses or
bypass the runtime DNS resolver or TLS trust store, so DNS rebinding or a compromised resolver or certificate store for
`api.github.com` on the default API, `release-assets.githubusercontent.com` or `objects.githubusercontent.com` is
outside this boundary. Redirect paths and signed query strings are treated as opaque, used only for that single asset
fetch and never printed or persisted. Tests route the simulated default API and signed hosts to a local fixture and make
no real DNS or network request.

A supported beta row also needs two independent pieces of receipt evidence: a canonical presented
`publication-receipt.v1` from `--receipts`, and a current receipt returned by the caller-controlled external authority
program named by `--receipt-authority` with the identity bound by `--receipt-authority-id`. The presented file is only
validated structurally and checked against the fetched Release; it cannot establish current verified, unretracted
state on its own. The authority is run as a separate Node process with an empty environment, no ambient tokens, no
URL target and a fixed local program path. Its closed response carries the caller-bound authority identity and
canonical `publication-receipt.v1` records using the shared release-contract types; withdrawal is a separate boolean,
not a new receipt state. Missing, mismatched, stale, duplicate, contradictory, retracted, quarantined or withdrawn
current receipts, a false producer, and unused, colliding or extra presented or authoritative records all fail with
`SUPPORTED.receipt`. A missing, failing or malformed authority fails closed. For an offline check,
`--candidate <lock.json> --assets <staged directory>` reads canonical `staged-dependency.v1` locks and raw payloads
with no authority or network and refuses staged rows that claim `supported`; unused staged dependencies, duplicate
pins and extra lock-set fields are refused. The operational boundary is that this
matrix gate consumes a trusted caller-supplied authority and GitHub Release reads; it does not operate the authority,
ledger or signature verification itself. The CI job will switch to this gate with the reviewed beta matrix and
authoritative receipts. Until then the historical job keeps its existing rows and pins.

A private repository cannot be read with that token. In the legacy v1 checker, a row whose repository is named in
`.github/supported-private.json`, with a reason, is skipped with a `SUPPORTED.private` warning. The v2 gate never
exempts a private supported beta claim or a candidate row; a non-claim private row keeps the warning and skip.
Remove an entry when its repository becomes public. An entry with no row fails, so the list cannot go stale.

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
obligation remains. Remove the `--reader historical` route and the pinned reader together only after every
v1 consumer has migrated or has an owner-approved retirement, the full v2 family and disabled recovery pass,
and the owner authorises the exact inventory retirement required by 0088.

## Publishing the site

[`.github/workflows/docs.yml`](https://github.com/we-the-rebel-alliance/plugin-contract/blob/master/.github/workflows/docs.yml)
builds the site when `docs/`, `mkdocs.yml` or `README.md` changes on `master`, and publishes it to GitHub Pages. The
deploy job carries the condition:

```yaml
if: github.event_name == 'push' && github.ref == 'refs/heads/master'
```

A manual run on another branch builds and stops, and a pull request never deploys.

## Release

On the existing release line a tag `v<package.json version>` on a `master` commit whose `ci` passed starts
`release.yml`. Its `build` job
checks out full Git history, including the ordinary `refs/tags/v0.0.0-beta` retaining tag when it exists, so the gate has
the pinned v1 reader. It runs `npm run check`, checks the committed `dist/` and the release files, and creates the GitHub
Release using `scripts/release.mjs`.

No beta tag-triggered workflow builds or publishes from this repository. `scripts/stage-release.mjs` stages
candidate payloads separately from an exact commit tree. The trusted release gate requires verification
against the canonical sidecars. [Release](release.md) has the steps.

## The same commands locally

```sh
npm ci --ignore-scripts
npm run check
npm run test:bun
node scripts/release.mjs --dry-run
node scripts/stage-release.mjs --dry-run
GITHUB_TOKEN=... node scripts/supported-check.mjs
GITHUB_TOKEN=... node scripts/supported-check.mjs --reader historical
```

Run these from a full clone, or keep the exact pinned v1 commit reachable through `refs/tags/v0.0.0-beta` or a retained
branch; `npm run check` and the historical matrix check both install the pinned reader and fail explicitly on a cold
shallow checkout without it.

The docs commands are in [Testing](testing.md).
