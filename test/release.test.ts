/**
 * Focused canonical release-reader cases on deterministic synthetic sidecars and real filesystem bytes.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import {
  COMMIT_OID_PATTERN,
  RELEASE_TAG_PATTERN,
  RELEASE_VERSION_PATTERN,
  SHA256_PATTERN,
  bundleDigest,
  canonicalReleaseBytes,
  canonicalReleaseSha256,
  checkBundle,
  checkDependencyReceipts,
  checkInventory,
  checkReceipt,
  checkReleaseAgainstBundle,
  checkReleaseManifest,
  checkReleasePair,
  checkStagedDependency,
  checkStagedFiles,
  checkVerifiedReceipt,
  compareReleaseTags,
  fileDigest,
  isReleaseTag,
  isReleaseVersion,
  isSafeReleaseName,
  parseReleaseTag,
  parseReleaseVersion,
  parseSha256Sums,
  releasePatchOf,
  releaseTagOf,
  releaseVersionOf,
  sha256Hex,
  stagedLockFromDirectory,
  verifyStagedDirectory,
} from "../src/release.ts"
import { syntheticBundle, syntheticReceipt, writeSyntheticRelease } from "./support/release.ts"

const temp = (): { readonly dir: string; cleanup: () => void } => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-release-reader-"))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

const root = dirname(fileURLToPath(import.meta.url))
const vectors = JSON.parse(readFileSync(join(root, "fixtures", "release", "vectors.json"), "utf8")) as {
  readonly positive: readonly { readonly id: string; readonly document: Record<string, unknown>; readonly context?: Record<string, unknown> }[]
}
const vector = (id: string): { readonly document: Record<string, unknown>; readonly context?: Record<string, unknown> } => vectors.positive.find((entry) => entry.id === id)!
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const PACKAGE = "example/plugin"
const PLUGIN_FILES = [
  { name: "example-plugin-0.0.9.tgz", role: "tarball" as const },
  { name: "conformance.json", role: "conformance" as const },
  { name: "coverage.json", role: "coverage" as const },
  { name: "evaluation.json", role: "evaluation" as const },
]

test("the plain release grammar accepts exactly vX.Y.Z and X.Y.Z with no prerelease suffixes", () => {
  assert.ok(RELEASE_TAG_PATTERN instanceof RegExp)
  assert.ok(RELEASE_VERSION_PATTERN instanceof RegExp)
  assert.ok(COMMIT_OID_PATTERN instanceof RegExp)
  assert.ok(SHA256_PATTERN instanceof RegExp)
  for (const patch of ["0", "1", "9", "10", "42", "12345678901234567890"]) {
    assert.equal(isReleaseTag(`v0.0.${patch}`), true)
    assert.equal(isReleaseVersion(`0.0.${patch}`), true)
    assert.deepEqual(parseReleaseTag(`v0.0.${patch}`), { tag: `v0.0.${patch}`, version: `0.0.${patch}`, major: "0", minor: "0", patch })
    assert.deepEqual(parseReleaseVersion(`0.0.${patch}`), { tag: `v0.0.${patch}`, version: `0.0.${patch}`, major: "0", minor: "0", patch })
    assert.equal(releaseTagOf(`0.0.${patch}`), `v0.0.${patch}`)
    assert.equal(releaseVersionOf(`v0.0.${patch}`), `0.0.${patch}`)
    assert.equal(releasePatchOf(`v0.0.${patch}`), patch)
  }
  assert.equal(isReleaseTag("v0.8.3"), true)
  assert.equal(isReleaseVersion("0.1.8"), true)
  for (const bad of ["v0.0.00", "v0.0.01", "v0.0.0-beta", "v0.0.0-beta.1", "beta-v0.0.0", "0.0.0-beta", "0.0.01", "v0.0.١", " v0.0.0", "v0.0.0 "]) {
    assert.equal(isReleaseTag(bad), false, bad)
    assert.equal(isReleaseVersion(bad), false, bad)
  }
  assert.ok(compareReleaseTags("v0.0.9", "v0.0.10") < 0)
  assert.ok(compareReleaseTags("v0.0.10", "v0.1.0") < 0)
  assert.ok(compareReleaseTags("v0.0.12345678901234567890", "v0.0.12345678901234567891") < 0)
  assert.ok(checkReleasePair("v0.0.00", "0.0.0").some((problem) => problem.includes("leading zero")))
  assert.ok(checkReleasePair("v0.0.9", "0.0.10").some((problem) => problem.includes("names version 0.0.9")))
})

test("safe names and digests match the canonical patterns", () => {
  for (const name of ["plugin-contract-0.8.3.tgz", "SHA256SUMS", "SHA256SUMS.minisig", "a+b_c.d-1.tgz"]) assert.equal(isSafeReleaseName(name), true, name)
  for (const name of ["", ".", "..", "./a", "../a", "a/b", "a\\b", ".env", "a b", "a@b", undefined, null, 5]) assert.equal(isSafeReleaseName(name), false, String(name))
  assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
  assert.equal(sha256Hex(Buffer.from("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  const local = temp()
  try {
    writeFileSync(join(local.dir, "a.tgz"), "abc")
    assert.deepEqual(fileDigest(join(local.dir, "a.tgz"), "a.tgz"), { name: "a.tgz", bytes: 3, sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" })
  } finally {
    local.cleanup()
  }
})

test("canonical release bytes and bundle digest reproduce the shared public vectors", () => {
  const release = vector("release/plugin-valid").document
  const bundle = vector("bundle/signed-valid").document
  assert.equal(canonicalReleaseSha256(release), bundle["release_manifest_sha256"])
  assert.equal(bundleDigest(bundle["files"] as never), bundle["bundle_digest"])
  const bytes = canonicalReleaseBytes(release)
  assert.equal(bytes.at(-1), 0x0a)
  assert.equal(sha256Hex(bytes), bundle["release_manifest_sha256"])
  const unicode = { ...release, notes: { ...(release["notes"] as Record<string, unknown>), features: ["café"] } }
  const encoded = canonicalReleaseBytes(unicode).toString("utf8")
  assert.match(encoded, /caf\\u00e9/)
  assert.equal(encoded.endsWith("\n"), true)
})

test("canonical staged dependency rejects the old provisional shape and validates a real staged directory", () => {
  const local = temp()
  try {
    const stage = join(local.dir, "stage")
    mkdirSync(stage)
    const staged = writeSyntheticRelease(stage, { repository: PACKAGE, profile: "plugin", tag: "v0.0.9", version: "0.0.9", commit: "e".repeat(40), files: PLUGIN_FILES })
    assert.deepEqual(checkStagedDependency(staged.lock), [])
    assert.deepEqual(checkReleaseManifest(staged.manifest), [])
    assert.deepEqual(verifyStagedDirectory(staged.lock, stage), [])
    assert.deepEqual(stagedLockFromDirectory(stage), staged.lock)
    assert.ok(checkStagedDependency({ schemaVersion: 1, repository: PACKAGE, tag: "v0.0.9", version: "0.0.9", commit: "e".repeat(40), manifest: staged.files.find((file) => file.name === "release.json"), assets: staged.files }).some((problem) => problem.includes("unknown field")))
    assert.ok(checkStagedDependency({ ...staged.lock, schema: "staged-dependency.v2" }).some((problem) => problem.includes("staged-dependency.v1")))
    assert.ok(checkStagedDependency({ ...staged.lock, schema: "staged-dependency.v1", version: "0.0.10" }).some((problem) => problem.includes("names version 0.0.9")))
    assert.ok(checkStagedDependency({ ...staged.lock, release_manifest_sha256: "0".repeat(64) }).some((problem) => problem.includes("does not match the release.json")))
    assert.ok(checkStagedDependency({ ...staged.lock, assets: staged.lock.assets.filter((file) => file.name !== "SHA256SUMS") }).some((problem) => problem.includes("missing required asset 'SHA256SUMS'")))
    assert.ok(checkStagedDependency({ ...staged.lock, assets: [...staged.lock.assets, { name: "receipt.json", bytes: 1, sha256: "a".repeat(64) }] }).some((problem) => problem.includes("post-seal")))
  } finally {
    local.cleanup()
  }
})

test("staged directory verification enforces canonical bytes, exact files, sums and real digests", () => {
  const local = temp()
  try {
    const stage = join(local.dir, "stage")
    mkdirSync(stage)
    const staged = writeSyntheticRelease(stage, { repository: PACKAGE, profile: "plugin", tag: "v0.0.9", version: "0.0.9", commit: "e".repeat(40), files: PLUGIN_FILES })
    // A pretty-printed release.json has the same JSON value but not the canonical bytes.
    writeFileSync(join(stage, "release.json"), `${JSON.stringify(staged.manifest, null, 2)}\n`)
    assert.ok(verifyStagedDirectory(staged.lock, stage).some((problem) => problem.includes("canonical")))
    writeFileSync(join(stage, "release.json"), canonicalReleaseBytes(staged.manifest))
    assert.deepEqual(verifyStagedDirectory(staged.lock, stage), [])
    writeFileSync(join(stage, "conformance.json"), '{"ok":false}\n')
    assert.ok(verifyStagedDirectory(staged.lock, stage).some((problem) => problem.includes("SHA-256")))
    writeFileSync(join(stage, "conformance.json"), "synthetic conformance.json\n")
    writeFileSync(join(stage, "extra.txt"), "extra")
    assert.ok(verifyStagedDirectory(staged.lock, stage).some((problem) => problem.includes("unexpected file")))
    rmSync(join(stage, "extra.txt"))
    const sums = readFileSync(join(stage, "SHA256SUMS"), "utf8").split("\n").filter(Boolean)
    writeFileSync(join(stage, "SHA256SUMS"), `${sums.slice(1).join("\n")}\n`)
    assert.ok(verifyStagedDirectory(staged.lock, stage).some((problem) => problem.includes("SHA256SUMS")))
    const release = fileDigest(join(stage, "release.json"), "release.json")
    const files = Object.fromEntries(staged.files.map((file) => [file.name, file]))
    assert.ok(checkStagedFiles(staged.lock, { ...files, "release.json": release }, staged.manifest, "bad\n").some((problem) => problem.includes("SHA256SUMS")))
  } finally {
    local.cleanup()
  }
})

test("release, bundle, receipt and dependency-receipt checks enforce full identities and assets", () => {
  const local = temp()
  try {
    const stage = join(local.dir, "stage")
    mkdirSync(stage)
    const staged = writeSyntheticRelease(stage, { repository: PACKAGE, profile: "plugin", tag: "v0.0.9", version: "0.0.9", commit: "e".repeat(40), files: PLUGIN_FILES })
    const bundle = syntheticBundle(staged)
    const receipt = syntheticReceipt(staged, { tagObject: "f".repeat(40) })
    assert.deepEqual(checkBundle(bundle, { asOf: "2026-12-22" }), [])
    assert.deepEqual(checkReleaseAgainstBundle(staged.manifest, bundle, { asOf: "2026-12-22" }), [])
    assert.deepEqual(checkReceipt(receipt, { bundle, asOf: "2026-12-22" }), [])
    assert.deepEqual(checkVerifiedReceipt(receipt, { bundle, asOf: "2026-12-22" }), [])
    assert.deepEqual(checkDependencyReceipts([staged.lock], [receipt], { asOf: "2026-12-22" }), [])
    assert.ok(checkReleaseAgainstBundle(staged.manifest, { ...bundle, bundle_digest: "0".repeat(64) }).some((problem) => problem.includes("canonical sorted bundle files")))
    assert.ok(checkReleaseAgainstBundle({ ...staged.manifest, notes: { ...staged.manifest.notes, features: ["Changed notes of another size."] } }, bundle).some((problem) => problem.includes("canonical bytes and count")))
    assert.ok(checkReceipt({ ...receipt, schema: "publication-receipt.v2" }).some((problem) => problem.includes("publication-receipt.v1")))
    assert.ok(checkReceipt({ ...receipt, status: "verified", state: undefined }).some((problem) => problem.includes("state")))
    assert.ok(checkReceipt({ ...receipt, state: "quarantined" }, {}).length === 0)
    assert.ok(checkVerifiedReceipt({ ...receipt, state: "quarantined" }).some((problem) => problem.includes("only a verified")))
    assert.ok(checkVerifiedReceipt({ ...receipt, state: "retracted" }).some((problem) => problem.includes("only a verified")))
    assert.ok(checkReceipt({ ...receipt, release: { ...receipt.release, draft: true } }).some((problem) => problem.includes("release.draft")))
    assert.ok(checkReceipt({ ...receipt, release: { ...receipt.release, prerelease: true } }).some((problem) => problem.includes("release.prerelease")))
    assert.deepEqual(checkReceipt({ ...receipt, release: { ...receipt.release, latest: true } }), [])
    assert.ok(checkReceipt({ ...receipt, assets: receipt.assets.map((asset, index) => (index === 0 ? { ...asset, id: receipt.assets[1]!.id } : asset)) }).some((problem) => problem.includes("duplicate release asset id")))
    assert.ok(checkReceipt({ ...receipt, manifest_sha256: "0".repeat(64) }).some((problem) => problem.includes("does not match the release.json")))
    assert.ok(checkDependencyReceipts([staged.lock], []).some((problem) => problem.includes("missing publication receipt")))
    assert.ok(checkDependencyReceipts([staged.lock], [{ ...receipt, commit: "0".repeat(40) }]).some((problem) => problem.includes("mismatched commit")))
    assert.ok(checkReceipt({ ...receipt, assets: receipt.assets.map((asset, index) => (index === 0 ? { ...asset, sha256: "0".repeat(64) } : asset)) }).some((problem) => problem.includes("canonical sorted receipt asset list")))
    const changedLock = { ...staged.lock, assets: staged.lock.assets.map((asset) => (asset.name === "conformance.json" ? { ...asset, sha256: "0".repeat(64) } : asset)) }
    assert.ok(checkDependencyReceipts([changedLock], [receipt]).some((problem) => problem.includes("mismatched assets")))
    assert.ok(checkDependencyReceipts([staged.lock], [receipt, { ...receipt, repository: "example/extra" }]).some((problem) => problem.includes("unexpected publication receipt")))
  } finally {
    local.cleanup()
  }
})

test("the SHA256SUMS parser enforces bare names, lowercase digests and uniqueness", () => {
  assert.deepEqual(parseSha256Sums(`${"a".repeat(64)}  one.tgz\n${"b".repeat(64)} *two.mjs\n`), {
    ok: true,
    entries: [
      { name: "one.tgz", sha256: "a".repeat(64) },
      { name: "two.mjs", sha256: "b".repeat(64) },
    ],
  })
  for (const bad of ["", `${"A".repeat(64)}  one.tgz\n`, `${"a".repeat(63)}  one.tgz\n`, `${"a".repeat(64)} ./one.tgz\n`, `${"a".repeat(64)}  a/b\n`, `${"a".repeat(64)}  one.tgz\n${"b".repeat(64)}  one.tgz\n`, "not a sum\n"]) {
    assert.equal(parseSha256Sums(bad).ok, false, bad)
  }
})

test("repository fields use canonical lowercase GitHub grammar and reject dot-only components", () => {
  const release = clone(vector("release/plugin-valid").document)
  assert.deepEqual(checkReleaseManifest({ ...release, repository: "we-the-rebel-alliance/.github" }), [])
  const invalid = ["EXAMPLE/PLUGIN", "example/Plugin", "./plugin", "../plugin", "example/.", "example/..", "example/...", "own_er/plugin", "-owner/plugin", "owner-/plugin", "owner/plugin/child", "owner//plugin"]
  for (const repository of invalid) {
    assert.ok(checkReleaseManifest({ ...release, repository }).some((problem) => problem.includes("does not match")), `release ${repository}`)
    const changedWorkflow = clone(release)
    ;(changedWorkflow["workflow"] as Record<string, unknown>)["repository"] = repository
    assert.ok(checkReleaseManifest(changedWorkflow).some((problem) => problem.includes("does not match")), `workflow ${repository}`)
  }
  const inventory = clone(vector("inventory/valid").document)
  const entries = inventory["repositories"] as Record<string, unknown>[]
  for (const repository of invalid) {
    const changed = clone(inventory)
    ;(changed["repositories"] as Record<string, unknown>[])[entries.findIndex((entry) => entry["disposition"] === "releasing")]!["repository"] = repository
    assert.ok(checkInventory(changed).some((problem) => problem.includes("does not match")), `inventory ${repository}`)
  }
  const staged = clone(vector("staged-dependency/valid").document)
  const bundle = clone(vector("bundle/signed-valid").document)
  const receipt = clone(vector("receipt/verified-valid").document)
  assert.ok(checkStagedDependency({ ...staged, repository: "EXAMPLE/PLUGIN" }).some((problem) => problem.includes("does not match")))
  assert.ok(checkBundle({ ...bundle, repository: "EXAMPLE/PLUGIN" }).some((problem) => problem.includes("does not match")))
  assert.ok(checkReceipt({ ...receipt, repository: "EXAMPLE/PLUGIN" }).some((problem) => problem.includes("does not match")))
})

test("impossible calendar dates and timestamps are refused", () => {
  const release = clone(vector("release/plugin-valid").document)
  const withExpiry = (expires: string): Record<string, unknown> => ({
    ...release,
    signing: { disposition: "exception", exception: { id: "exception-1", owner: "release-reviewers", reason: "Synthetic test exception", expires } },
  })
  assert.deepEqual(checkReleaseManifest(withExpiry("2024-02-29"), { asOf: "2024-02-29" }), [])
  for (const bad of ["2026-02-30", "2025-02-29", "2026-04-31", "2026-13-01", "0000-01-01", "2026-00-10", "2026-01-00"]) {
    assert.ok(checkReleaseManifest(withExpiry(bad), { asOf: "2026-12-22" }).some((problem) => problem.includes("invalid date")), bad)
  }
  assert.ok(checkReleaseManifest(withExpiry("2026-12-31"), { asOf: "2026-02-30" }).some((problem) => problem.includes("as_of: invalid date")))

  const receipt = clone(vector("receipt/verified-valid").document)
  assert.deepEqual(checkReceipt({ ...receipt, verified_at: "2024-02-29T23:59:59Z" }), [])
  for (const bad of ["2026-02-30T12:00:00Z", "2025-02-29T00:00:00Z", "2026-12-22T24:00:00Z", "2026-12-22T23:60:00Z", "2026-12-22T23:59:60Z", "0000-01-01T00:00:00Z"]) {
    assert.ok(checkReceipt({ ...receipt, verified_at: bad }).some((problem) => problem.includes("invalid timestamp")), bad)
  }
})

test("version_source.file is checked lexically as a raw portable relative path before normalisation", () => {
  const release = clone(vector("release/plugin-valid").document)
  for (const file of ["sub/package.json", "versions/plugin.json", "config/release/package.json", ".github/workflows/release.yml", "..."]) {
    assert.deepEqual(checkReleaseManifest({ ...release, version_source: { file, field: "version" } }), [], JSON.stringify(file))
  }
  const invalid: readonly (readonly [string, string])[] = [
    ["", "expected a non-empty relative path"],
    [".", "path is not normalized"],
    ["./package.json", "path is not normalized"],
    ["a//b", "path is not normalized"],
    ["a/./b", "path is not normalized"],
    ["a/", "path is not normalized"],
    ["a/../b", "path is outside the repository"],
    ["a/./../b", "path is outside the repository"],
    ["../package.json", "path is outside the repository"],
    ["/package.json", "path must be relative and portable"],
    ["a\\b.json", "path must be relative and portable"],
    ["a\u0000b", "path must be relative and portable"],
    ["C:/package.json", "path must be relative and portable"],
    ["package.json\n", "path must be relative and portable"],
  ]
  for (const [file, reason] of invalid) {
    const found = checkReleaseManifest({ ...release, version_source: { file, field: "version" } })
    assert.ok(found.some((problem) => problem.includes(`version_source.file: ${reason}`)), `${JSON.stringify(file)} expected ${JSON.stringify(reason)}, got ${JSON.stringify(found)}`)
  }
  const inventory = clone(vector("inventory/valid").document)
  const entries = inventory["repositories"] as Record<string, unknown>[]
  const releasingIndex = entries.findIndex((entry) => entry["disposition"] === "releasing")
  for (const [file, reason] of invalid) {
    const changed = clone(inventory)
    ;((changed["repositories"] as Record<string, unknown>[])[releasingIndex]!["version_source"] as Record<string, unknown>)["file"] = file
    const found = checkInventory(changed)
    assert.ok(found.some((problem) => problem.includes(`version_source.file: ${reason}`)), `${JSON.stringify(file)} expected ${JSON.stringify(reason)}, got ${JSON.stringify(found)}`)
  }
  const nestedInventory = clone(vector("inventory/nested-version-source").document)
  assert.deepEqual(checkInventory(nestedInventory), [])
})

test("inventory target coverage aggregates approved file and image targets", () => {
  const service = vector("release/service-two-image-targets")
  const document = clone(service.document)
  const inventory = clone(service.context!["inventory"]) as Record<string, unknown>
  assert.deepEqual(checkInventory(inventory), [])
  assert.deepEqual(checkReleaseManifest(document, { inventory, asOf: "2026-12-22" }), [])
  const entries = inventory["repositories"] as Record<string, unknown>[]
  const serviceIndex = entries.findIndex((entry) => entry["repository"] === "example/image-service")
  const uncovered = clone(inventory)
  const uncoveredEntry = (uncovered["repositories"] as Record<string, unknown>[])[serviceIndex]!
  uncoveredEntry["required_images"] = (uncoveredEntry["required_images"] as Record<string, unknown>[]).filter((image) => image["target"] !== "linux-arm64")
  assert.ok(checkInventory(uncovered).some((problem) => problem.includes("no approved output or image for targets ['linux-arm64']")))

  const missingImage = clone(document)
  missingImage["images"] = (missingImage["images"] as Record<string, unknown>[]).filter((image) => image["target"] !== "linux-arm64")
  assert.ok(
    checkReleaseManifest(missingImage, { inventory: service.context!["inventory"], asOf: "2026-12-22" }).some((problem) =>
      problem.includes("requires one of ['binary', 'image'] for target 'linux-arm64'"),
    ),
  )
})

test("checkStagedFiles compares SHA256SUMS text bytes with the lock digest", () => {
  const local = temp()
  try {
    const stage = join(local.dir, "stage")
    mkdirSync(stage)
    const staged = writeSyntheticRelease(stage, { repository: PACKAGE, profile: "plugin", tag: "v0.0.9", version: "0.0.9", commit: "e".repeat(40), files: PLUGIN_FILES })
    const files = Object.fromEntries(staged.files.map((file) => [file.name, file]))
    const sums = readFileSync(join(stage, "SHA256SUMS"), "utf8")
    assert.deepEqual(checkStagedFiles(staged.lock, files, staged.manifest, sums), [])
    for (const altered of [`${sums}\n`, sums.replace(/\n/g, "\r\n")]) {
      assert.ok(checkStagedFiles(staged.lock, files, staged.manifest, altered).some((problem) => problem.includes("lock's SHA256SUMS asset digest")))
    }
  } finally {
    local.cleanup()
  }
})

test("non-multiline JS patterns reject trailing newlines across the release readers", () => {
  // JavaScript's `$` without `m` matches only the end of input, so trailing newlines are rejected without Python's
  // extra end-of-input lookahead. These exported patterns and reader checks pin that behavior.
  for (const pattern of [RELEASE_TAG_PATTERN, RELEASE_VERSION_PATTERN, COMMIT_OID_PATTERN, SHA256_PATTERN]) assert.equal(pattern.multiline, false)
  assert.equal(RELEASE_TAG_PATTERN.test("v0.0.0\n"), false)
  assert.equal(RELEASE_VERSION_PATTERN.test("0.0.0\n"), false)
  assert.equal(COMMIT_OID_PATTERN.test(`${"a".repeat(40)}\n`), false)
  assert.equal(SHA256_PATTERN.test(`${"a".repeat(64)}\n`), false)
  assert.equal(isSafeReleaseName("plugin.tgz\n"), false)

  const withField = (mutate: (document: Record<string, unknown>) => void): string[] => {
    const document = clone(vector("release/plugin-valid").document)
    mutate(document)
    return checkReleaseManifest(document)
  }
  for (const field of ["repository", "tag", "version", "commit"]) {
    assert.ok(withField((document) => { document[field] = `${String(document[field])}\n` }).length > 0, field)
  }
  assert.ok(withField((document) => { (document["workflow"] as Record<string, unknown>)["repository"] = `${String((document["workflow"] as Record<string, unknown>)["repository"])}\n` }).length > 0)
  assert.ok(withField((document) => { (document["workflow"] as Record<string, unknown>)["path"] = `${String((document["workflow"] as Record<string, unknown>)["path"])}\n` }).length > 0)
  assert.ok(withField((document) => { (document["workflow"] as Record<string, unknown>)["commit"] = `${String((document["workflow"] as Record<string, unknown>)["commit"])}\n` }).length > 0)
  assert.ok(withField((document) => { ((document["files"] as Record<string, unknown>[])[0]!)["name"] = `${String(((document["files"] as Record<string, unknown>[])[0]!)["name"])}\n` }).length > 0)
  assert.ok(withField((document) => { ((document["files"] as Record<string, unknown>[])[0]!)["target"] = `${String(((document["files"] as Record<string, unknown>[])[0]!)["target"])}\n` }).length > 0)

  const inventory = clone(vector("inventory/valid").document)
  ;(inventory["repositories"] as Record<string, unknown>[])[0]!["repository"] = `${String((inventory["repositories"] as Record<string, unknown>[])[0]!["repository"])}\n`
  assert.ok(checkInventory(inventory).length > 0)
  const staged = clone(vector("staged-dependency/valid").document)
  assert.ok(checkStagedDependency({ ...staged, repository: `${String(staged["repository"])}\n` }).length > 0)
  const bundle = clone(vector("bundle/signed-valid").document)
  ;(bundle["workflow"] as Record<string, unknown>)["repository"] = `${String((bundle["workflow"] as Record<string, unknown>)["repository"])}\n`
  assert.ok(checkBundle(bundle).length > 0)
  const receipt = clone(vector("receipt/verified-valid").document)
  assert.ok(checkReceipt({ ...receipt, verified_at: `${String(receipt["verified_at"])}\n` }).length > 0)
})
