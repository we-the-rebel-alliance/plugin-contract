# Release

Releases are annotated GitHub prereleases on the beta line, not npm releases. A consumer pins the exact tag and
installs with no build:

```sh
npm install github:we-the-rebel-alliance/plugin-contract#v0.0.0-beta.3
```

The current beta prerelease uses the `v<version>` tag `v0.0.0-beta.3` (because `v0.0.0-beta` is already taken and the
repository's active `.github/workflows/release.yml` handles `v*` tags through `scripts/release.mjs`). For the upcoming
staged beta line, the only tag and version spellings are `beta-v0.0.N` and `0.0.N-beta`, for ASCII `N` equal to `0` or a
non-zero digit
followed by digits. Leading zeros, legacy `v` tags and aliases are refused by `scripts/stage-release.mjs`. The canonical
readers and sidecar shapes are
in [release](../reference/release.md).

## Prepare a beta candidate

For the active pre-migration `v*` workflow (including `0.0.0-beta.3` / `v0.0.0-beta.3`), prepare the candidate in one
pull request and verify the dry run with:

```sh
node scripts/release.mjs --dry-run
```

For the upcoming staged `beta-v0.0.N` line, a beta candidate is prepared in one pull request,
`chore(release): prepare 0.0.N-beta`, with:

- the beta version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section for the release;
- `dist/` rebuilt with `npm run build`.

The pull request merges only when `npm run check` passes. Pushing a `v*` tag triggers `.github/workflows/release.yml`
using `scripts/release.mjs` (it does not check whether the tag is on `master`, and publishes the three release files plus
`SHA256SUMS`); `scripts/stage-release.mjs` is for the upcoming staged beta line.

## Stage raw payloads

The separate staged preparer stages only raw contract payloads from the exact reviewed full commit materialized from
its normal regular blob list and raw Git object bytes (never `git archive`, repository attributes or `TAR_OPTIONS`):

```sh
node scripts/stage-release.mjs --commit <40-char commit OID> --out /tmp/staged-beta-v0.0.N beta-v0.0.N
```

It produces the npm tarball, the standalone conformance module and the schema bundle. Untracked and ignored worktree
files and dependencies are never read, tracked modifications are refused, duplicate or ambiguous options and Git
environment overrides are rejected, and any Git inspection error fails rather than falling back to another commit or
a remote fetch. Every isolated Git read disables replace objects and lazy fetches (`GIT_NO_REPLACE_OBJECTS=1`,
`GIT_NO_LAZY_FETCH=1`, `--no-replace-objects`, no ambient Git config), verifies the exact commit and tree OIDs, and
refuses symlink or non-regular Git entries. The tree is materialized with `ls-tree` and raw `cat-file` blob bytes using
only checked `100644`/`100755` modes; repository-local attributes and `TAR_OPTIONS` cannot omit or transform files.
`ls-tree -z` bytes are decoded strictly as UTF-8 with fatal validation and BOM preservation, so invalid raw filename
encoding fails rather than being lossily replaced; blob bytes, including a UTF-8 BOM, are copied verbatim.

The standalone conformance module is assembled deterministically from the exact commit's committed `dist` modules by
`scripts/standalone-module.mjs`: the module graph rooted at `dist/conformance.js` is folded into one ES module with
Node builtin imports only, and every tracked `dist` file is read as a raw blob byte for byte. No builder, dependency
tree, npm cache, preparer `node_modules`, ambient `NODE_PATH`, `ESBUILD_BINARY_PATH` or absolute staging path enters
those bytes, and ancestor `node_modules` directories cannot be selected even when `TMPDIR` is below the repository.
The commit's `package-lock.json` must be readable, have a packages map, and name and version must match
`package.json`. The schema bundle is the exact sorted set of the commit's `dist/schemas` JSON files with the package
name, version and `CONTRACT_VERSION`. Staging never reads installed dependencies and fails if any required commit blob
is missing or unreadable.

The `--out` path must be a new private directory below an existing real parent. Existing files or directories,
symlinks, symlinked parents and non-directory parents are refused without removing or changing prior evidence; staged
files are created exclusively with `O_EXCL`, track their exact inode, metadata and bytes, and keep their exact content.
Success verifies the directory identity/mode, exact file set, and every file's identity, mode and bytes. If output
creation or verification fails, rollback moves candidates into a private 0700 same-filesystem quarantine directory
inside the still-owned output directory, verifies the moved inode, metadata and bytes, and verifies again immediately
before removal inside quarantine. Mismatched, unknown or changed content is restored by hard link without overwriting
or left in quarantine, never deleted by pathname; directories are removed only with non-recursive `rmdir` after
identity and emptiness checks. Raced, replaced or in-place-modified files and directories are preserved. Residual
assumption: the 0700 quarantine directory is inaccessible to other users; a same-UID process could still race the
final verify-to-unlink instruction inside quarantine or swap output/quarantine directories between separate pathname
checks, which is outside this isolation boundary. It does not write `release.json`, `SHA256SUMS`, a signature, a
staged dependency lock, a publication receipt or a tag. The trusted release gate owns the canonical sidecars
(`staged-dependency.v1`, `release.v1`, `sealed-bundle.v1` and `publication-receipt.v1`) and the publication path. On a
`0.0.N-beta` checkout (not the pre-migration `0.0.0-beta.3` version, which uses `node scripts/release.mjs --dry-run`),
the dry run stages the raw payloads without requiring an intended tag:

```sh
node scripts/stage-release.mjs --dry-run
```

## Verify canonical sidecars and install cold

Given canonical sidecars from the trusted gate and the exact reviewed commit checkout, verify the staged bytes and
install the tarball cold and offline:

```sh
node scripts/cold-install.mjs --lock <staged-dependency.v1 JSON> --assets /tmp/staged \
  --bundle <sealed-bundle.v1 JSON> --receipt <publication-receipt.v1 JSON> --repo .
```

`--repo` is required: cold install refuses an unverifiable proof rather than loading package or standalone bytes
without a commit binding. The verifier checks the canonical staged dependency, canonical `release.json` bytes and
digest, `SHA256SUMS` bytes against the lock's digest, exact file set, optional bundle and receipt full-asset matches,
source commit version source and retained provenance. Optional bundle and receipt sidecars require exact canonical
#31 persisted JSON bytes: recursively sorted object keys by Unicode code point, two-space indent, literal UTF-8 and
one final LF newline. Duplicate JSON keys, unpaired surrogate escapes, BOMs, CRLF, alternate whitespace or alternate
key order, including plain-object numeric key reordering, are refused. It materializes the exact reviewed commit from
its regular Git blobs with isolated Git reads, then verifies before loading any candidate module or running npm that
the tarball is exactly one gzip member with no concatenated member or trailing bytes, that its decompressed tar
archive ends with two terminal zero blocks and only aligned zero bytes after them, that its exact packed file set and
bytes match the commit and its `package.json` files list, that the standalone conformance module bytes equal the
deterministic assembly of the commit's committed `dist` conformance modules byte for byte, that the schema bundle
bytes are the canonical schema set of the commit's committed `dist/schemas` files with `manifestVersion` derived
independently from the commit's static `dist/index.js` `CONTRACT_VERSION`, and that the commit's `package-lock.json`
name and version match `package.json`. The commit's `dist/index.js` is decoded as fatal UTF-8 and parsed with the
TypeScript AST parser; `CONTRACT_VERSION` must have exactly one unambiguous top-level canonical decimal integer
declaration and one exact own-name export, with no conflicting or shadowed binding, comments or strings ignored,
no leading zeros, no alias or namespace re-export, no reassignment or mutation, and no direct, parenthesised,
tagged-template or indirect global eval or Function reference or call. It refuses runtime dependency fields including
local file references, `file:` and `link:` references, bundled dependency fields, peer and optional dependencies,
local `file:`, `link:`, `git+file:`, `npm:`-aliased local or malformed aliases, tilde-slash, relative, absolute,
drive-relative Windows, unparseable URL, special-scheme forms with missing or backslash slashes, loopback,
unspecified, IPv4-mapped IPv6 loopback, non-standard numeric IPv4 host, backslashes or control characters in a
specifier, and local `overrides` dependencies, plus package lifecycle scripts, before npm runs. Missing or
extra packed files, hidden archive entries after the terminal zero blocks, substituted tarball or standalone bytes
even with internally coherent sidecars, a staged schema bundle whose schemas differ from the commit or whose
`manifestVersion` is wrong, duplicate or non-canonical bundle or receipt bytes, and local runtime or development
dependencies and extra lifecycle scripts fail before candidate code is loaded or npm runs. Missing or extra schemas
in the installed package and wrong conformance exports are detected in the post-install runner after the cold
offline install.

It copies the verified tarball, standalone module and schema bundle into a new private verified directory under an
ancestor-safe temporary root, verifies the copied bytes against the lock and manifest, and runs the fresh
empty-cache offline npm install and installed-package runner from those private copies with a clean environment (no
inherited `NODE_OPTIONS`, `NODE_PATH`, `TAR_OPTIONS` or ambient npm configuration), so ancestor `node_modules`
fallback is impossible. Module-resolution hooks confine all resolved files to the private root; imports originating
in the standalone module are further restricted to Node builtins and the standalone file itself, refusing static,
dynamic or CJS requests for sibling files or the installed package. Standalone origin is tracked by canonical parent
file path rather than exact module URL, so aliases, query strings and fragments remain restricted on their subsequent
imports too. The runner checks the exact packed schema file set and content against runtime `SCHEMAS` and the
standalone schema bundle, checks the exact conformance export set on both the standalone module and the packed
`./conformance` module, and compares every packed export and the schema bundle. A tampered byte, a missing file, a
non-canonical manifest, altered sums bytes, a wrong commit, an ancestor-only dependency or a quarantined receipt
fails. It never rebuilds or replaces the sealed bytes, and it never seals, signs, tags or publishes.

## Support claims

The existing `SUPPORTED.md` rows and pins are unchanged. The legacy `supported` job stays frozen on its historical
checker for those v1 rows. The separate v2 matrix gate (`scripts/supported-v2-check.mjs`) parses the exact ten-cell
tables and refuses malformed, ambiguous or truncated rows before any network request. It checks annotated tag objects
and peeled commits, canonical `release.v1` bytes, `SHA256SUMS` and full asset digests without asking for Latest,
refuses redirects on GitHub JSON reads, and requires canonical repository identity and canonical Release asset URLs
with positive safe unique ids, exact sizes and digests under a finite 64 MiB cap. It cancels excess streamed bytes,
uses finite 60 second timeouts, follows at most three manual redirects only for default-API Release assets to exact
HTTPS signed hosts with no credential or onward header, and reports only numeric HTTP status without signed URLs.
Every supported beta row also requires two independent receipt pieces: a canonical presented
`publication-receipt.v1` from `--receipts`, and a current receipt from the caller-controlled external authority
program named by `--receipt-authority` with the identity bound by `--receipt-authority-id`. The presented receipt
is checked structurally against the fetched Release but cannot establish current state on its own. A missing,
mismatched, stale, duplicate, contradictory, retracted, quarantined or withdrawn current receipt, extra or colliding
records, a false producer, or a missing, failing or malformed authority fails closed with `SUPPORTED.receipt`.
Staged candidate mode validates canonical locks and raw payloads without authority or network and refuses rows that
claim `supported`. It is not wired into CI until the beta matrix and verified receipts are joined in a later reviewed
update. The family compatibility matrix and its receipts stay outside the contract's own seal.

The `CHANGELOG.md` section lists the features and fixes the release ships. [CI](ci.md) describes the gate.

## Principal, project and service-declaration wave plan

The wave (#206, #207, #215-#219) stays in the `Unreleased` changelog section until the programme's release stage. Its
companion order is:

1. Identity mints the additive claim version (`cv: 2`) with `agt`, asker `on_behalf_of`, `project`, `project_role`,
   `grant_id`/`grant_rev` and `grants`, and accepts project-scoped host requests.
2. Hosts accept the strict resource-token body `{ audience, account, sessionID?, project? }`, confirm
   `project`/`project_role` responses, supply the extended host principal, and optionally register the neutral service
   bridge `Symbol.for("opencode.plugin.services")` with host capabilities.
3. `plugin-contract` ships this wave as the next compatible minor at the programme release stage, with the recorded conformance fixtures
   (`principals`, `resourceToken`, `service`) and rebuilt `dist/` and schema bundle.
4. Service plugins and hosts feature-detect the new fields, run `plugin-kit conformance` with the new fixture sections,
   and pin the new tag together; the OpenCode baseline stays `2.6.7` with separate binary verification required.
5. downstream deployments refresh the BOM pins after the companion releases, and the programme's integration suite runs the
   Metal, Identity, plugin-contract and service-plugin round trip before any beta tag. Metal and every cross-language
   reader must evaluate USD `multipleOf: 0.000001` through the canonical IEEE-754 binary64 shortest roundtrip decimal
   string to safe exact micros, use `usd_micros` where unambiguous, and agree with the shared metering and validation
   vectors including high-magnitude rounding boundaries; a library's default `multipleOf` tolerance is not parity.

Rollback is a pin back to `v0.9.0`: all new manifest and credential fields are additive, and a host without project
support refuses project requests without issuing a wider token.
