/**
 * Deterministic synthetic sidecars for the release-reader tests. These are local test documents only; they are never a
 * release, seal, signature, receipt or qualification evidence.
 */
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  BUNDLE_SCHEMA,
  RECEIPT_SCHEMA,
  RELEASE_SCHEMA,
  STAGED_DEPENDENCY_SCHEMA,
  canonicalReleaseBytes,
  canonicalReleaseSha256,
  bundleDigest,
  checkReleaseManifest,
  type FileRole,
  type PublicationReceipt,
  type ReleaseFileDigest,
  type ReleaseManifest,
  type SealedBundle,
  type StagedDependency,
} from "../../src/release.ts"

const sha = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex")

export interface SyntheticFile {
  readonly name: string
  readonly role: FileRole
  readonly target?: string | undefined
  readonly content?: string | Uint8Array | undefined
}

export interface SyntheticReleaseOptions {
  readonly repository: string
  readonly profile: ReleaseManifest["profile"]
  readonly tag?: string | undefined
  readonly version?: string | undefined
  readonly commit?: string | undefined
  readonly signing?: ReleaseManifest["signing"] | undefined
  readonly workflow?: ReleaseManifest["workflow"] | undefined
  readonly notes?: ReleaseManifest["notes"] | undefined
  readonly targets?: readonly string[] | undefined
  readonly checks?: ReleaseManifest["checks"] | undefined
  readonly files: readonly SyntheticFile[]
  readonly signature?: boolean | undefined
}

export interface SyntheticStaged {
  readonly manifest: ReleaseManifest
  readonly releaseBytes: Buffer
  readonly files: readonly ReleaseFileDigest[]
  readonly lock: StagedDependency
}

const DEFAULT_WORKFLOW = {
  repository: "example/workflow",
  path: ".github/workflows/reusable-release.yml",
  commit: "c".repeat(40),
}

function defaultChecks(repository: string, profile: ReleaseManifest["profile"]): ReleaseManifest["checks"] {
  const categories = profile === "contract" ? ["ci", "consumer-acceptance", "consumer-rejection"] : profile === "plugin" ? ["ci", "plugin-conformance", "plugin-install"] : ["ci"]
  if (repository === "we-the-rebel-alliance/plugin-contract" && !categories.includes("packed-exports")) categories.push("packed-exports")
  if (repository === "we-the-rebel-alliance/plugin-template" && !categories.includes("template-generator")) categories.push("template-generator")
  return categories.map((category, index) => ({
    name: `synthetic-${category}`,
    issuer: "synthetic-test",
    category,
    conclusion: "success" as const,
    run_id: 100 + index,
    attempt: 1,
  }))
}

/** Write payloads, canonical release.json, SHA256SUMS and an optional synthetic signature placeholder, then pin them. */
export function writeSyntheticRelease(directory: string, options: SyntheticReleaseOptions): SyntheticStaged {
  for (const file of options.files) {
    const path = join(directory, file.name)
    if (file.content !== undefined) writeFileSync(path, file.content)
    else if (!existsSync(path)) writeFileSync(path, `synthetic ${file.name}\n`)
  }
  const payloadFiles: ReleaseManifest["files"] = options.files.map((file) => {
    const bytes = readFileSync(join(directory, file.name))
    return { name: file.name, bytes: bytes.length, sha256: sha(bytes), role: file.role, target: file.target ?? "universal" }
  })
  const signing = options.signing ?? { disposition: "minisign" as const, exception: null }
  const manifest: ReleaseManifest = {
    schema: RELEASE_SCHEMA,
    repository: options.repository,
    tag: options.tag ?? "beta-v0.0.0",
    version: options.version ?? "0.0.0-beta",
    commit: options.commit ?? "a".repeat(40),
    profile: options.profile,
    channel: "beta",
    workflow: options.workflow ?? DEFAULT_WORKFLOW,
    version_source: { file: "package.json", field: "version" },
    build: { toolchain: ["node@synthetic-test"], provenance: { run_id: 1, attempt: 1 } },
    signing,
    notes: options.notes ?? { features: ["Synthetic release fixture."], fixes: [], breaks: [], migration: [] },
    checks: options.checks ?? defaultChecks(options.repository, options.profile),
    targets: options.targets ?? ["universal"],
    files: payloadFiles,
    images: [],
    dependencies: [],
    sbom: null,
    pack_digest: options.profile === "plugin" ? "1".repeat(64) : null,
  }
  const manifestProblems = checkReleaseManifest(manifest)
  if (manifestProblems.length > 0) throw new Error(`synthetic release fixture is invalid: ${manifestProblems.join("; ")}`)
  const releaseBytes = canonicalReleaseBytes(manifest)
  writeFileSync(join(directory, "release.json"), releaseBytes)
  if (signing.disposition === "minisign" && options.signature !== false) {
    writeFileSync(join(directory, "SHA256SUMS.minisig"), "synthetic detached signature placeholder; not a real signature\n")
  }
  const manifestDigest = { name: "release.json", bytes: releaseBytes.length, sha256: sha(releaseBytes) }
  const sumsEntries = [
    { ...manifestDigest, sha256: manifestDigest.sha256 },
    ...payloadFiles.map((file) => ({ name: file.name, sha256: file.sha256 })),
  ]
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    .map((entry) => `${entry.sha256}  ${entry.name}`)
  writeFileSync(join(directory, "SHA256SUMS"), `${sumsEntries.join("\n")}\n`)
  const files = readdirSync(directory)
    .sort()
    .map((name) => {
      const bytes = readFileSync(join(directory, name))
      return { name, bytes: bytes.length, sha256: sha(bytes) }
    })
  const releaseEntry = files.find((file) => file.name === "release.json")!
  const lock: StagedDependency = {
    schema: STAGED_DEPENDENCY_SCHEMA,
    repository: manifest.repository,
    tag: manifest.tag,
    version: manifest.version,
    commit: manifest.commit,
    release_manifest_sha256: releaseEntry.sha256,
    assets: files,
  }
  return { manifest, releaseBytes, files, lock }
}

/** Build a sealed-bundle.v1 sidecar for the synthetic directory files. */
export function syntheticBundle(staged: SyntheticStaged, options: { readonly signed?: boolean | undefined } = {}): SealedBundle {
  const signed = options.signed ?? staged.manifest.signing.disposition === "minisign"
  const signing = signed
    ? { disposition: "signed" as const, signature: "SHA256SUMS.minisig", exception: null }
    : { disposition: "exception" as const, signature: null, exception: staged.manifest.signing.exception }
  return {
    schema: BUNDLE_SCHEMA,
    repository: staged.manifest.repository,
    tag: staged.manifest.tag,
    version: staged.manifest.version,
    commit: staged.manifest.commit,
    profile: staged.manifest.profile,
    channel: "beta",
    workflow: staged.manifest.workflow,
    release_manifest_sha256: canonicalReleaseSha256(staged.manifest),
    files: staged.files,
    bundle_digest: bundleDigest(staged.files),
    signing,
  }
}

/** Build a publication-receipt.v1 sidecar from the staged files. */
export function syntheticReceipt(
  staged: SyntheticStaged,
  options: {
    readonly tagObject?: string | undefined
    readonly releaseId?: number | undefined
    readonly verifiedAt?: string | undefined
    readonly verifier?: string | undefined
    readonly state?: PublicationReceipt["state"] | undefined
    readonly bundleDigestOverride?: string | undefined
  } = {},
): PublicationReceipt {
  const assets = staged.files.map((file, index) => ({ ...file, id: index + 1 }))
  return {
    schema: RECEIPT_SCHEMA,
    repository: staged.manifest.repository,
    tag: staged.manifest.tag,
    version: staged.manifest.version,
    commit: staged.manifest.commit,
    profile: staged.manifest.profile,
    tag_object: options.tagObject ?? "9".repeat(40),
    release: { id: options.releaseId ?? 77, tag: staged.manifest.tag, draft: false, prerelease: true, latest: false },
    manifest_sha256: canonicalReleaseSha256(staged.manifest),
    bundle_digest: options.bundleDigestOverride ?? bundleDigest(assets),
    assets,
    state: options.state ?? "verified",
    verified_at: options.verifiedAt ?? "2026-12-22T12:00:00Z",
    verifier: options.verifier ?? "synthetic-test-verifier",
  }
}
