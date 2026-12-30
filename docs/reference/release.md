# `release`

`release` is the contract's reader for the deterministic plain `vX.Y.Z` tag grammar (Decision 0092) and the closed
release-contract documents. It performs no network request, invents no identity, and writes no release state. It
validates documents supplied by a caller against the canonical shapes used by the shared release gate.

The release line is one exact spelling in both directions:

| Kind | Form | Example |
|---|---|---|
| tag | `vX.Y.Z` | `v0.0.0`, `v0.0.10`, `v0.8.3` |
| package version | `X.Y.Z` | `0.0.0`, `0.0.10`, `0.8.3` |

Each component is ASCII `0` or a non-zero ASCII digit followed by ASCII digits. Leading zeros, `-beta` or prerelease
suffixes, `beta-v*` tags, aliases, non-ASCII digits and contradictory tag and version pairs fail. Ordering is numeric
across major, minor and patch, so `v0.0.9` sorts before `v0.0.10`. There is no prerelease fallback.

Every repository field in every shape uses canonical lowercase GitHub `owner/repo` grammar. The owner contains
lowercase letters or digits with single internal hyphens and cannot start or end with a hyphen; the repository
contains lowercase letters, digits, dots, underscores or hyphens but cannot be a dot-only component such as `.`, `..`
or `...`. Uppercase case aliases are rejected rather than normalised, while `we-the-rebel-alliance/.github` remains
valid. Uniqueness, self-dependency, receipt matching, dependency-lock bijection and special-profile repository rules
all compare these exact canonical names.

Strings use anchored patterns. In JavaScript a non-multiline `$` matches only the end of input, so trailing newlines
are rejected without Python's extra end-of-input lookahead; tests pin that behaviour. Calendar dates and `verified_at`
timestamps must be real dates and UTC times, not only pattern matches. `version_source.file` is a raw non-empty
portable relative path, checked lexically as written before any path normalisation, in both the release manifest and
the authoritative inventory. It has no leading slash, backslash, NUL or other control character and no Windows drive
prefix, and its forward-slash separated segments are non-empty and are not `.` or `..`. Ambiguous forms such as
`./package.json`, `a//b`, `.` and `a/` are rejected by the validator and canonical schemas rather than collapsed first,
while nested paths, hidden names and `...` remain valid.

## Closed release-contract shapes

The reader does not use a provisional version field. Each document carries its exact schema identifier and a closed
field set.

| Schema | Purpose | Key checks |
|---|---|---|
| `staged-dependency.v1` | one staged dependency pin | repository, exact tag and version, full commit OID, `release_manifest_sha256`, and assets by safe bare name, byte length and SHA-256; assets include `release.json` and `SHA256SUMS`; `release_manifest_sha256` equals the `release.json` asset digest |
| `release.v1` | the release manifest | repository, tag, version, commit, profile, `channel: release`, pinned workflow repository/path/commit, canonical version source, build toolchain and run provenance, signing disposition or reviewed exception, four notes lists, successful candidate-check evidence, targets, payload roles and targets, images, dependencies, SBOM metadata and `pack_digest`; six canonical profile policies and the authoritative inventory interface |
| `sealed-bundle.v1` | the exact final file set | sorted bare files including `release.json` and `SHA256SUMS`, required `SHA256SUMS.minisig` for signed bundles or an unexpired exception without a signature, post-seal approval/receipt/tag/ledger files excluded, `release_manifest_sha256` and canonical `bundle_digest` |
| `publication-receipt.v1` | the published verification receipt | repository, tag, version, commit, profile, annotated tag object, non-draft non-prerelease Release, manifest digest, bundle digest, release asset ids, byte lengths and digests, verified/quarantined/retracted state, verification time and verifier |

`release.v1` excludes `release.json`, `SHA256SUMS` and `SHA256SUMS.minisig` from its payload `files`, because the seal
writes them. `SHA256SUMS` covers the payload files plus the final `release.json`. The canonical `release.json` bytes are
compact sorted-key ASCII JSON with one final newline. The bundle digest is the SHA-256 of the compact canonical sorted
JSON list of every final file name, byte length and digest. The receipt digest is checked against the canonical sorted
list of its own assets even when no bundle sidecar is supplied. The staged `SHA256SUMS` bytes themselves are hashed and
compared with the lock's `SHA256SUMS` asset digest, so alternate line endings or extra blank lines fail even when every
parsed entry still looks valid.

An inventory's approved target coverage is the union of approved output targets and approved image targets, so
image-only service targets can share outputs with other targets. The release manifest's images must match the
inventory's required images by exact `(target, name, digest)` join.

`checkDependencyReceipts` requires one canonical staged dependency and one matching verified, unretracted receipt per
upstream repository, with exact distinct asset names, byte lengths and digests. Duplicate locks, duplicate or extra
receipts, missing receipts and split or partial member sets fail. A quarantined or retracted receipt is never
pin-eligible.

## Staging and verification

`scripts/stage-release.mjs` stages only raw contract payloads from an exact materialized tree of the reviewed full
commit: the npm tarball, the standalone conformance module and the schema bundle. The tree comes from `git ls-tree` and
raw `git cat-file` blob bytes with checked regular modes, never `git archive`, local attributes or `TAR_OPTIONS`.
`ls-tree -z` names are decoded with fatal UTF-8 validation and BOM preservation; invalid raw filename bytes are
rejected and BOM bytes in names or file contents are preserved. Untracked and ignored worktree files and dependencies
are never read, tracked modifications are refused, duplicate options and ambiguous Git environment values are rejected,
and any Git inspection error fails without a replacement commit or remote fetch. Isolated Git reads use
`--no-replace-objects` with `GIT_NO_REPLACE_OBJECTS=1`, `GIT_NO_LAZY_FETCH=1`, isolated config and exact commit/tree
verification, and reject symlink or non-regular entries. The standalone conformance module is deterministically
assembled from the exact commit's committed `dist` modules by `scripts/standalone-module.mjs`: the graph rooted at
`dist/conformance.js` is folded into one ES module with Node builtin imports only and no builder, dependency tree,
npm cache, ambient `node_modules`, `NODE_PATH`, `ESBUILD_BINARY_PATH` or absolute staging path. The commit's
`package-lock.json` must be readable with a packages map and name and version matching `package.json`. The schema
bundle is the exact sorted set of the commit's `dist/schemas` JSON files with the package name, version and
`CONTRACT_VERSION`. Its `--out` path must be a new private directory below an existing real parent; existing paths,
symlinks and unsafe parents are refused without deleting or altering prior files. Staged files are created exclusively,
success verifies exact directory/file identity and bytes, and rollback quarantines candidates in a private
same-filesystem directory, verifies after move and immediately before removal inside quarantine, restores mismatches
without overwrite or leaves unknown/changed content, and removes directories only with non-recursive `rmdir` after
identity and emptiness checks. Residual assumption: the 0700 quarantine directory is inaccessible to other users;
same-UID races during the final verify-to-unlink instruction or between separate pathname checks are outside the
boundary. It writes no `release.json`, `SHA256SUMS`, signature, staged dependency lock, receipt or tag. The trusted
release gate owns the canonical sidecars and publication. Pushing a `v*` tag triggers `.github/workflows/release.yml`
(using `scripts/release.mjs`, publishing the tarball, conformance module, schemas bundle, and `SHA256SUMS`); the
separate staged preparer is not wired to any tag.

`scripts/cold-install.mjs` verifies canonical sidecars supplied as inputs and installs the raw tarball cold and
offline. `--repo` is required so the package and standalone bytes are bound to the exact reviewed commit and its
trusted pins before any candidate module is loaded or npm runs; missing or unverifiable proof fails hard. It checks
the staged dependency lock, canonical `release.json` bytes, `SHA256SUMS` bytes and digest, exact file set, optional
`sealed-bundle.v1`, optional `publication-receipt.v1`, full asset digests, source commit version source and provenance.
The optional bundle and receipt files require exact canonical #31 persisted JSON bytes: recursively sorted object
keys by Unicode code point, two-space indent, literal UTF-8 and one final LF newline. Duplicate JSON keys, unpaired
surrogate escapes, BOMs, CRLF, alternate whitespace and alternate key order, including plain-object numeric key
reordering, are refused before npm runs. It materializes the exact commit from its regular Git blobs with isolated
Git reads, then verifies the tarball is exactly one gzip member without a concatenated member or trailing bytes, the
decompressed tar archive ends with two terminal 512-byte zero blocks and only aligned zero bytes after them, its
exact packed file set and bytes match the commit and its `package.json` files list, the standalone conformance
module bytes match the deterministic assembly of the commit's committed `dist` conformance modules byte for byte,
the schema bundle bytes match the canonical schema set of the commit's committed `dist/schemas` files with
`manifestVersion` derived independently from the commit's static `dist/index.js` `CONTRACT_VERSION`, and the
commit's `package-lock.json` name and version pins match. The commit's `dist/index.js` is decoded as fatal UTF-8 and
parsed with the TypeScript AST parser; `CONTRACT_VERSION` must have exactly one unambiguous top-level canonical
decimal integer declaration and one exact own-name export, with no conflicting or shadowed binding, no leading
zeros, no alias or namespace re-export, no reassignment or mutation, and no direct, parenthesised, tagged-template or
indirect global eval or Function reference or call. Before npm runs it refuses runtime dependency fields including
local file references, `file:` and `link:` references, bundled dependency fields, peer and optional dependencies,
local `file:`, `link:`, `git+file:`, `npm:`-aliased local or malformed aliases, tilde-slash, relative, absolute,
drive-relative Windows, unparseable URL, special-scheme forms with missing or backslash slashes, loopback,
unspecified, IPv4-mapped IPv6 loopback, non-standard numeric IPv4 host, backslashes or control characters in a
specifier, and local `overrides` dependencies, plus package lifecycle scripts. It
copies the verified tarball, standalone module and schema bundle bytes into a private directory under an
ancestor-safe temporary root and verifies them again before use. The fresh empty-cache npm install and
installed-package check run from those private copies with a clean environment (dropping inherited `NODE_OPTIONS`,
`NODE_PATH`, `TAR_OPTIONS` and ambient npm config), so imports cannot fall back to ancestor `node_modules`. Module
resolution hooks confine resolved files to the private root and restrict imports originating in the standalone module
to Node builtins and that standalone file itself, refusing static, dynamic and CJS requests for sibling files or the
installed package. Standalone origin is matched by canonical parent file path, not exact module URL, so query strings,
fragments and path aliases cannot create a distinct standalone module URL that escapes the restriction on subsequent
imports. The runner checks the exact packed schema file set and content against runtime `SCHEMAS` and the standalone
schema bundle, checks the exact conformance export set on both the standalone module and the packed `./conformance`
module, and compares every packed export and the schema bundle. Substituted tarball or standalone bytes with internally
coherent sidecars, missing or extra schemas, wrong schema `manifestVersion`, duplicate or non-canonical bundle or
receipt bytes, wrong exports, local runtime or development dependencies and extra lifecycle scripts fail; a tampered
byte, a missing file, a non-canonical manifest, altered sums bytes, a wrong commit, an ancestor-only dependency or a
quarantined receipt also fail. It retains the manifest provenance in its result, never rebuilds or replaces the
sealed bytes, and never seals, signs, tags or publishes.

`scripts/supported-v2-check.mjs` is the separate v2 matrix gate. Published mode parses exact ten-cell rows before any
network request, checks annotated tag objects and peeled commits, canonical release bytes, sums and full asset
digests, and requires canonical repository identity and Release asset URLs with positive safe unique ids, exact sizes
and digests under a finite 64 MiB cap. It cancels excess streamed bytes, uses finite 60 second timeouts, refuses
redirects on GitHub JSON reads, follows at most three manual redirects only for default-API Release assets to exact
HTTPS signed hosts with no credential or onward header, and reports only numeric HTTP status without signed URLs.
Every supported beta row needs both a canonical presented `publication-receipt.v1` from `--receipts` and a current
receipt from the caller-controlled external authority program named by `--receipt-authority` with its identity bound
by `--receipt-authority-id`; a missing, failing or malformed authority, missing, mismatched, stale, duplicate,
contradictory, retracted, quarantined or withdrawn current receipt, extra or colliding record or false producer fails
closed with `SUPPORTED.receipt`. It never uses Latest. Candidate mode validates staged rows from canonical staged
dependencies and raw payloads without authority or network and refuses rows that claim `supported`, including unused
staged dependencies, duplicate pins and extra lock-set fields. It is not wired into CI while the beta matrix and
receipts are joined; the legacy matrix job stays frozen on its historical checker and existing v1 pins are untouched.

## Limits

This module reads and verifies canonical documents; it is not the central validator, seal, signer, ledger or publisher.
The shared schema, immutable ledger and vectors, sealing and signature verification, trusted promotion identity,
recoverable remote workflow and canaries belong to the separate release gates and are joined there. Tests use synthetic
fixtures and local offline npm artefacts only; no test result is a qualification receipt.

## Exports

| Export | Does |
|---|---|
| `RELEASE_TAG_PATTERN`, `RELEASE_VERSION_PATTERN`, `COMMIT_OID_PATTERN`, `SHA256_PATTERN`, `STAGED_DEPENDENCY_SCHEMA`, `RELEASE_SCHEMA`, `BUNDLE_SCHEMA`, `RECEIPT_SCHEMA`, `RELEASE_PROFILES`, `FILE_ROLES` | the grammar, digest, schema, profile and role constants |
| `ReleaseVersion`, `ReleaseProfile`, `FileRole`, `ReleaseFileDigest`, `ReleaseManifestFile`, `ReleaseManifest`, `ReleaseSigningException`, `ReleaseCheckEvidence`, `ReleaseImage`, `ReleaseSbom`, `StagedDependency`, `SealedBundle`, `ReceiptAsset`, `PublicationReceipt`, `ReleaseProfileRecord`, `SumsEntry`, `SumsResult`, `ReleaseValidationOptions` | the canonical JSON shapes and option types |
| `parseReleaseTag`, `parseReleaseVersion`, `isReleaseTag`, `isReleaseVersion`, `releaseTagOf`, `releaseVersionOf`, `releasePatchOf`, `compareReleaseTags`, `checkReleasePair` | exact plain `vX.Y.Z` parsing, conversion, numeric ordering and pair checking |
| `isSafeReleaseName` | whether a value is a safe canonical release file or target name |
| `sha256Hex`, `fileDigest`, `checkFileDigest` | bare SHA-256 hex of bytes or a file, and a strict digest record check |
| `canonicalReleaseBytes`, `canonicalReleaseSha256`, `canonicalBundleList`, `bundleDigest` | canonical manifest bytes/digest and canonical bundle list/digest |
| `checkReleaseProfile`, `checkInventory`, `checkReleaseManifest` | validate a canonical profile policy, inventory and `release.v1` manifest, including optional inventory authority and as-of date |
| `checkStagedDependency`, `checkStagedFiles`, `verifyStagedDirectory`, `stagedLockFromDirectory` | validate and build canonical staged pins and check exact staged files, canonical manifest bytes, sums and real digests |
| `checkBundle`, `checkReleaseAgainstBundle` | validate `sealed-bundle.v1` and match a release manifest to its sealed payload bytes and signing disposition |
| `checkReceipt`, `checkVerifiedReceipt`, `checkDependencyReceipts` | validate `publication-receipt.v1` with or without a bundle, require verified state, and enforce the dependency/receipt bijection |
| `parseSha256Sums` | parse `SHA256SUMS` with safe bare names, lowercase digests and no duplicates |
