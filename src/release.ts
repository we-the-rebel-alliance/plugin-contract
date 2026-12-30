/**
 * `release`: the canonical readers for the deterministic plain `vX.Y.Z` release tag grammar and the closed
 * release-contract documents (Decision 0092).
 *
 * This module validates the shared closed shapes without a network call or a release side effect:
 *
 * - the exact plain `vX.Y.Z` tag and `X.Y.Z` version grammar (no `-beta` or prerelease suffixes);
 * - `staged-dependency.v1` with the `release.json` digest and the full asset list;
 * - `release.v1`, its six profile policies and the authoritative inventory interface;
 * - `sealed-bundle.v1` with its canonical release bytes, sorted files and digest;
 * - `publication-receipt.v1`, verified receipts and the exact dependency/receipt bijection.
 *
 * The validators never write, sign, seal, publish or invent a release identity. They take documents supplied by the
 * caller and return every problem, one sentence each, with an empty list for a valid document.
 */
import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

/** The exact plain release tag line: `vX.Y.Z`, with no leading zeros and no prerelease suffix. */
export const RELEASE_TAG_PATTERN = /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/

/** The exact plain package version line: `X.Y.Z`, with no leading zeros and no prerelease suffix. */
export const RELEASE_VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/

/** A full Git commit OID: 40 lowercase hexadecimal digits. */
export const COMMIT_OID_PATTERN = /^[0-9a-f]{40}$/

/** A bare SHA-256 digest: 64 lowercase hexadecimal digits. */
export const SHA256_PATTERN = /^[0-9a-f]{64}$/

/** The closed schema identifiers accepted by the shared release contract. */
export const STAGED_DEPENDENCY_SCHEMA = "staged-dependency.v1" as const
export const RELEASE_SCHEMA = "release.v1" as const
export const BUNDLE_SCHEMA = "sealed-bundle.v1" as const
export const RECEIPT_SCHEMA = "publication-receipt.v1" as const

/** The six canonical release profiles. */
export const RELEASE_PROFILES = ["contract", "plugin", "service", "platform", "app", "tool"] as const
export type ReleaseProfile = (typeof RELEASE_PROFILES)[number]

/** The file roles a release manifest may declare. */
export const FILE_ROLES = [
  "payload",
  "schema",
  "vectors",
  "acceptance",
  "rejection",
  "tarball",
  "module",
  "conformance",
  "coverage",
  "evaluation",
  "native",
  "provenance",
  "sbom",
  "binary",
  "installer",
  "signature",
  "package",
  "compatibility",
  "generator",
] as const
export type FileRole = (typeof FILE_ROLES)[number]

/** One plain release, in both spellings, with its canonical decimal major, minor and patch digits. */
export interface ReleaseVersion {
  readonly tag: string
  readonly version: string
  readonly major: string
  readonly minor: string
  readonly patch: string
}

/** One released file by safe bare name, byte length and lowercase SHA-256 hex digest. */
export interface ReleaseFileDigest {
  readonly name: string
  readonly bytes: number
  readonly sha256: string
}

/** One release manifest payload file with its role and target. */
export interface ReleaseManifestFile extends ReleaseFileDigest {
  readonly role: FileRole
  readonly target: string
}

/** The canonical `release.v1` manifest. */
export interface ReleaseManifest {
  readonly schema: typeof RELEASE_SCHEMA
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly profile: ReleaseProfile
  readonly channel: "release"
  readonly workflow: { readonly repository: string; readonly path: string; readonly commit: string }
  readonly version_source: { readonly file: string; readonly field: string }
  readonly build: { readonly toolchain: readonly string[]; readonly provenance: { readonly run_id: number; readonly attempt: number } }
  readonly signing: { readonly disposition: "minisign" | "exception"; readonly exception: ReleaseSigningException | null }
  readonly notes: { readonly features: readonly string[]; readonly fixes: readonly string[]; readonly breaks: readonly string[]; readonly migration: readonly string[] }
  readonly checks: readonly ReleaseCheckEvidence[]
  readonly targets: readonly string[]
  readonly files: readonly ReleaseManifestFile[]
  readonly images: readonly ReleaseImage[]
  readonly dependencies: readonly { readonly name: string; readonly version: string }[]
  readonly sbom: ReleaseSbom | null
  readonly pack_digest: string | null
}

/** A reviewed signing exception inside a release manifest or sealed bundle. */
export interface ReleaseSigningException {
  readonly id: string
  readonly owner: string
  readonly reason: string
  readonly expires: string
}

/** One independent candidate-check evidence row. */
export interface ReleaseCheckEvidence {
  readonly name: string
  readonly issuer: string
  readonly category: string
  readonly conclusion: string
  readonly run_id: number
  readonly attempt: number
}

/** One immutable image pin. */
export interface ReleaseImage {
  readonly target: string
  readonly name: string
  readonly digest: string
}

/** One CycloneDX SBOM summary inside a release manifest. */
export interface ReleaseSbom {
  readonly file: string
  readonly bom_format: "CycloneDX"
  readonly spec_version: "1.4" | "1.5" | "1.6"
  readonly components: readonly { readonly type: string; readonly name: string; readonly version: string }[]
}

/** The canonical staged dependency lock. */
export interface StagedDependency {
  readonly schema: typeof STAGED_DEPENDENCY_SCHEMA
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly release_manifest_sha256: string
  readonly assets: readonly ReleaseFileDigest[]
}

/** The canonical sealed bundle. */
export interface SealedBundle {
  readonly schema: typeof BUNDLE_SCHEMA
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly profile: ReleaseProfile
  readonly channel: "release"
  readonly workflow: { readonly repository: string; readonly path: string; readonly commit: string }
  readonly release_manifest_sha256: string
  readonly files: readonly ReleaseFileDigest[]
  readonly bundle_digest: string
  readonly signing: {
    readonly disposition: "signed" | "exception"
    readonly signature: string | null
    readonly exception: ReleaseSigningException | null
  }
}

/** One published Release asset in a publication receipt. */
export interface ReceiptAsset extends ReleaseFileDigest {
  readonly id: number
}

/** The canonical publication receipt. */
export interface PublicationReceipt {
  readonly schema: typeof RECEIPT_SCHEMA
  readonly repository: string
  readonly tag: string
  readonly version: string
  readonly commit: string
  readonly profile: ReleaseProfile
  readonly tag_object: string
  readonly release: { readonly id: number; readonly tag: string; readonly draft: false; readonly prerelease: false; readonly latest: boolean }
  readonly manifest_sha256: string
  readonly bundle_digest: string
  readonly assets: readonly ReceiptAsset[]
  readonly state: "verified" | "quarantined" | "retracted"
  readonly verified_at: string
  readonly verifier: string
}

/** The canonical profile policy record. */
export interface ReleaseProfileRecord {
  readonly schema: "release-profile.v1"
  readonly profile: ReleaseProfile
  readonly required_roles: readonly FileRole[]
  readonly per_target_required: readonly FileRole[]
  readonly per_target_any: readonly (readonly string[])[]
  readonly requires_sbom: boolean
  readonly requires_conformance: boolean
  readonly allows_images: boolean
  readonly conformance_name: string | null
  readonly required_checks: readonly string[]
}

/** One parsed `SHA256SUMS` line. */
export interface SumsEntry {
  readonly name: string
  readonly sha256: string
}

/** A parsed sums file, or every problem with it. */
export type SumsResult =
  | { readonly ok: true; readonly entries: readonly SumsEntry[] }
  | { readonly ok: false; readonly problems: readonly string[] }

/** Options for release, bundle and receipt validation. */
export interface ReleaseValidationOptions {
  readonly inventory?: unknown
  readonly asOf?: string | undefined
  readonly bundle?: unknown
}

const plainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isInt = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value)
const isNonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim() !== ""
// Every pattern below is anchored with a non-multiline `$`. In JavaScript, `$` without `m` matches only the end of
// the input, so a trailing newline is rejected; unlike Python's `$`, no extra end-of-input lookahead is needed.
const isHex40 = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{40}$/.test(value)
const isHex64 = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
const GITHUB_OWNER_PATTERN = /^[a-z0-9](?:[a-z0-9]|-[a-z0-9])*$/
const GITHUB_REPOSITORY_PATTERN = /^[a-z0-9._-]+$/
const REPOSITORY_GRAMMAR = "canonical lowercase GitHub owner/name without . or .. components"
const isRepository = (value: unknown): value is string => {
  if (typeof value !== "string") return false
  const pieces = value.split("/")
  if (pieces.length !== 2) return false
  const [owner, name] = pieces as [string, string]
  return GITHUB_OWNER_PATTERN.test(owner) && GITHUB_REPOSITORY_PATTERN.test(name) && !/^\.+$/.test(name)
}
const isSafeName = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value)
const isTarget = isSafeName
const isWorkflowPath = (value: unknown): value is string => typeof value === "string" && /^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/.test(value)
const DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/
const TIMESTAMP_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})Z$/
const isDate = (value: unknown): value is string => {
  if (typeof value !== "string") return false
  const match = DATE_PATTERN.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= days[month - 1]!
}
const isTimestamp = (value: unknown): value is string => {
  if (typeof value !== "string") return false
  const match = TIMESTAMP_PATTERN.exec(value)
  if (match === null) return false
  if (!isDate(`${match[1]}-${match[2]}-${match[3]}`)) return false
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  return hour <= 23 && minute <= 59 && second <= 59
}
const isGhcrName = (value: unknown): value is string => typeof value === "string" && /^ghcr\.io\/[a-z0-9][a-z0-9._/-]*$/.test(value)
const isImageDigest = (value: unknown): value is string => typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value)
const isVersionField = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z_][A-Za-z0-9_.-]*(\.[A-Za-z_][A-Za-z0-9_.-]*)*$/.test(value)

const CHECK_CATEGORIES = [
  "ci",
  "consumer-acceptance",
  "consumer-rejection",
  "packed-exports",
  "plugin-conformance",
  "plugin-install",
  "template-generator",
  "api-wire",
  "migration",
  "config",
  "health",
  "upgrade",
  "rollback",
  "compatibility-matrix",
  "host-engine-sdk-pins",
  "install",
  "optional-service-degradation",
  "host-matrix",
  "install-smoke",
  "update-smoke",
  "usage",
  "clean-install-run",
] as const
const CHECK_CONCLUSIONS = ["success", "failure", "neutral", "cancelled", "skipped", "timed_out", "action_required", "stale", "startup_failure"] as const
const CYCLONEDX_TYPES = ["application", "framework", "library", "container", "operating-system", "device", "firmware", "file", "platform", "device-driver", "machine-learning-model", "data", "cryptographic-asset"] as const
const DISPOSITIONS = ["releasing", "infrastructure", "docs-deploy", "frozen-legacy", "deferred"] as const
const MIRROR_MODES = ["none", "create-only"] as const
const RECEIPT_STATES = ["verified", "quarantined", "retracted"] as const
const FILE_ROLE_SET = new Set<string>(FILE_ROLES)
const FORBIDDEN_RELEASE_NAMES = ["release.json", "SHA256SUMS", "SHA256SUMS.minisig"]
const FORBIDDEN_BUNDLE_NAMES = ["approval.json", "receipt.json", "publication-receipt.json", "tag.json", "ledger.json"]

const PROFILE_POLICIES: Readonly<Record<ReleaseProfile, ReleaseProfileRecord>> = {
  contract: {
    schema: "release-profile.v1",
    profile: "contract",
    required_roles: ["schema", "vectors", "acceptance", "rejection"],
    per_target_required: ["schema", "vectors"],
    per_target_any: [],
    requires_sbom: false,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "consumer-acceptance", "consumer-rejection"],
  },
  plugin: {
    schema: "release-profile.v1",
    profile: "plugin",
    required_roles: ["tarball", "conformance", "coverage", "evaluation"],
    per_target_required: ["tarball"],
    per_target_any: [],
    requires_sbom: false,
    requires_conformance: true,
    allows_images: false,
    conformance_name: "conformance.json",
    required_checks: ["ci", "plugin-conformance", "plugin-install"],
  },
  service: {
    schema: "release-profile.v1",
    profile: "service",
    required_roles: ["sbom"],
    per_target_required: [],
    per_target_any: [["binary", "image"]],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: true,
    conformance_name: null,
    required_checks: ["ci", "api-wire", "migration", "config", "health", "upgrade", "rollback"],
  },
  platform: {
    schema: "release-profile.v1",
    profile: "platform",
    required_roles: ["package", "compatibility", "provenance", "sbom"],
    per_target_required: ["package"],
    per_target_any: [],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "compatibility-matrix", "host-engine-sdk-pins", "install", "upgrade", "optional-service-degradation", "rollback"],
  },
  app: {
    schema: "release-profile.v1",
    profile: "app",
    required_roles: ["installer", "signature", "sbom"],
    per_target_required: ["installer", "signature"],
    per_target_any: [],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "host-matrix", "install-smoke", "update-smoke"],
  },
  tool: {
    schema: "release-profile.v1",
    profile: "tool",
    required_roles: ["sbom"],
    per_target_required: [],
    per_target_any: [["binary", "package"]],
    requires_sbom: true,
    requires_conformance: false,
    allows_images: false,
    conformance_name: null,
    required_checks: ["ci", "usage", "clean-install-run"],
  },
}

const SPECIAL_REPOSITORY_REQUIREMENTS: Readonly<Record<string, { readonly profile: ReleaseProfile; readonly required_roles: readonly string[]; readonly required_checks: readonly string[] }>> = {
  "we-the-rebel-alliance/plugin-contract": { profile: "contract", required_roles: ["tarball", "module", "schema"], required_checks: ["packed-exports"] },
  "we-the-rebel-alliance/plugin-template": { profile: "plugin", required_roles: ["generator"], required_checks: ["template-generator"] },
}

const today = (): string => new Date().toISOString().slice(0, 10)

/** The tag and version a plain release owns, or nothing for a prerelease, alias or malformed value. */
function releaseOf(major: string, minor: string, patch: string): ReleaseVersion {
  const version = `${major}.${minor}.${patch}`
  return { tag: `v${version}`, version, major, minor, patch }
}

/** Read a plain release tag (`vX.Y.Z`), or undefined for any other string. */
export function parseReleaseTag(value: unknown): ReleaseVersion | undefined {
  if (typeof value !== "string") return undefined
  const match = RELEASE_TAG_PATTERN.exec(value)
  return match === null ? undefined : releaseOf(match[1]!, match[2]!, match[3]!)
}

/** Read a plain release package version (`X.Y.Z`), or undefined for any other string. */
export function parseReleaseVersion(value: unknown): ReleaseVersion | undefined {
  if (typeof value !== "string") return undefined
  const match = RELEASE_VERSION_PATTERN.exec(value)
  return match === null ? undefined : releaseOf(match[1]!, match[2]!, match[3]!)
}

/** Whether a value is an exact plain release tag (`vX.Y.Z`). */
export function isReleaseTag(value: unknown): value is string {
  return parseReleaseTag(value) !== undefined
}

/** Whether a value is an exact plain release package version (`X.Y.Z`). */
export function isReleaseVersion(value: unknown): value is string {
  return parseReleaseVersion(value) !== undefined
}

/** The exact tag (`vX.Y.Z`) for a plain package version (`X.Y.Z`). Throws for an invalid version. */
export function releaseTagOf(version: string): string {
  const parsed = parseReleaseVersion(version)
  if (parsed === undefined) throw new Error(`version ${JSON.stringify(version)} is not X.Y.Z with ASCII non-negative integers and no leading zeros or prerelease suffix`)
  return parsed.tag
}

/** The exact version (`X.Y.Z`) for a plain release tag (`vX.Y.Z`). Throws for an invalid tag. */
export function releaseVersionOf(tag: string): string {
  const parsed = parseReleaseTag(tag)
  if (parsed === undefined) throw new Error(`tag ${JSON.stringify(tag)} is not vX.Y.Z with ASCII non-negative integers and no leading zeros or prerelease suffix`)
  return parsed.version
}

/** The canonical decimal patch digits of either spelling. Throws for an invalid value. */
export function releasePatchOf(value: string): string {
  const parsed = parseReleaseVersion(value) ?? parseReleaseTag(value)
  if (parsed === undefined) throw new Error(`${JSON.stringify(value)} is neither a release tag nor a release version`)
  return parsed.patch
}

function compareDecimal(left: string, right: string): number {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1
  return left < right ? -1 : left > right ? 1 : 0
}

/** Numeric comparison of two plain release tags: negative, zero or positive. Throws for a malformed tag. */
export function compareReleaseTags(left: string, right: string): number {
  const a = parseReleaseTag(left)
  const b = parseReleaseTag(right)
  if (a === undefined) throw new Error(`tag ${JSON.stringify(left)} is not vX.Y.Z`)
  if (b === undefined) throw new Error(`tag ${JSON.stringify(right)} is not vX.Y.Z`)
  return compareDecimal(a.major, b.major) || compareDecimal(a.minor, b.minor) || compareDecimal(a.patch, b.patch)
}

function tagGrammarProblems(value: unknown, what: "tag" | "version"): string[] {
  const pattern = what === "tag" ? /^v([0-9]+)\.([0-9]+)\.([0-9]+)$/ : /^([0-9]+)\.([0-9]+)\.([0-9]+)$/
  if (typeof value === "string") {
    const loose = pattern.exec(value)
    if (loose !== null && [loose[1]!, loose[2]!, loose[3]!].some((part) => part.length > 1 && part.startsWith("0"))) {
      return [`${what} ${JSON.stringify(value)} has a leading zero; each component is 0 or [1-9][0-9]*`]
    }
  }
  return [`${what} ${JSON.stringify(value)} is not ${what === "tag" ? "vX.Y.Z" : "X.Y.Z"} with ASCII non-negative integers and no prerelease suffix`]
}

/** Every problem with a tag and version pair, with the canonical grammar wording; none when `tag === "v" + version`. */
export function checkReleasePair(tag: unknown, version: unknown): string[] {
  const problems: string[] = []
  const tagParsed = parseReleaseTag(tag)
  const versionParsed = parseReleaseVersion(version)
  if (tagParsed === undefined) problems.push(...tagGrammarProblems(tag, "tag"))
  if (versionParsed === undefined) problems.push(...tagGrammarProblems(version, "version"))
  if (tagParsed !== undefined && versionParsed !== undefined && tagParsed.version !== versionParsed.version) {
    problems.push(`tag ${JSON.stringify(tag)} names version ${tagParsed.version}, but the manifest version is ${JSON.stringify(version)}`)
  }
  return problems
}

/** Whether a value is a safe canonical release file or target name. */
export function isSafeReleaseName(value: unknown): value is string {
  return isSafeName(value)
}

/** The bare lowercase SHA-256 hex digest of bytes or UTF-8 text. */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex")
}

/** The digest of one file on disk, optionally under another bare display name. */
export function fileDigest(path: string, name = basename(path)): ReleaseFileDigest {
  const data = readFileSync(path)
  return { name, bytes: data.length, sha256: sha256Hex(data) }
}

/** The problems with one canonical file digest record, one sentence each. */
export function checkFileDigest(value: unknown, what = "the file digest", options: { readonly role?: boolean | undefined } = {}): string[] {
  if (!plainObject(value)) return [`${what} must be an object`]
  const keys = options.role === true ? ["name", "bytes", "sha256", "role", "target"] : ["name", "bytes", "sha256"]
  const problems: string[] = []
  for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`${what}.${key}: unknown field`)
  for (const key of keys) if (!Object.hasOwn(value, key)) problems.push(`${what}: missing required field '${key}'`)
  if (!isSafeName(value["name"])) problems.push(`${what}.name: ${JSON.stringify(value["name"])} does not match the safe bare release name`)
  if (!isInt(value["bytes"]) || value["bytes"] < 0) problems.push(`${what}.bytes: expected a non-negative integer`)
  if (!isHex64(value["sha256"])) problems.push(`${what}.sha256: ${JSON.stringify(value["sha256"])} does not match 64 lowercase hexadecimal digits`)
  if (options.role === true) {
    if (!FILE_ROLE_SET.has(value["role"] as string)) problems.push(`${what}.role: ${JSON.stringify(value["role"])} is not one of ${FILE_ROLES.join(", ")}`)
    if (!isTarget(value["target"])) problems.push(`${what}.target: ${JSON.stringify(value["target"])} does not match a target name`)
  }
  return problems
}

function canonicalJsonAscii(value: unknown): string {
  const sort = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(sort)
    if (plainObject(item)) {
      const result: Record<string, unknown> = {}
      for (const key of Object.keys(item).sort()) result[key] = sort(item[key])
      return result
    }
    return item
  }
  const text = JSON.stringify(sort(value))
  if (text === undefined) throw new Error("canonical JSON cannot represent this value")
  return text.replace(/[\u0080-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)
}

/** The exact canonical UTF-8 bytes of `release.json`, including one final newline. */
export function canonicalReleaseBytes(manifest: unknown): Buffer {
  if (!plainObject(manifest)) throw new Error("release manifest: expected an object")
  return Buffer.from(`${canonicalJsonAscii(manifest)}\n`, "utf8")
}

/** The SHA-256 of the canonical `release.json` bytes. */
export function canonicalReleaseSha256(manifest: unknown): string {
  return sha256Hex(canonicalReleaseBytes(manifest))
}

/** The canonical sorted bundle list of file names, lengths and digests. */
export function canonicalBundleList(files: readonly ReleaseFileDigest[]): ReleaseFileDigest[] {
  return [...files]
    .map((entry) => ({ name: entry.name, bytes: entry.bytes, sha256: entry.sha256 }))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
}

/** The bundle digest: SHA-256 over the canonical sorted JSON list of names, lengths and digests. */
export function bundleDigest(files: readonly ReleaseFileDigest[]): string {
  return sha256Hex(canonicalJsonAscii(canonicalBundleList(files)))
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (typeof left !== typeof right) return false
  if (left === null || right === null) return left === right
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((item, index) => jsonEqual(item, right[index]))
  }
  if (typeof left === "object" && typeof right === "object") {
    const a = left as Record<string, unknown>
    const b = right as Record<string, unknown>
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    return keys.every((key) => Object.hasOwn(b, key) && jsonEqual(a[key], b[key]))
  }
  return left === right
}

function sameSet(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((item) => right.has(item))
}

function closedObject(value: unknown, path: string, keys: readonly string[], problems: string[]): value is Record<string, unknown> {
  if (!plainObject(value)) {
    problems.push(`${path}: expected an object`)
    return false
  }
  for (const key of Object.keys(value)) if (!keys.includes(key)) problems.push(`${path}.${key}: unknown field`)
  for (const key of keys) if (!Object.hasOwn(value, key)) problems.push(`${path}: missing required field '${key}'`)
  return true
}

function resolveAsOf(value: string | undefined, problems: string[]): string | undefined {
  if (value === undefined) return today()
  if (!isDate(value)) {
    problems.push(`as_of: invalid date ${JSON.stringify(value)}`)
    return undefined
  }
  return value
}

// Check the raw path lexically before any normalisation, matching the shared schema's raw path pattern. Ambiguous
// spellings such as `./package.json`, `a//b` and trailing slashes are refused rather than collapsed; `...`, hidden
// names and nested paths remain valid.
function checkRelativePath(value: unknown, path: string, problems: string[]): void {
  if (typeof value !== "string" || value.length === 0) {
    problems.push(`${path}: expected a non-empty relative path`)
    return
  }
  if (value.includes("\\") || value.startsWith("/") || /^[A-Za-z]:/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    problems.push(`${path}: path must be relative and portable`)
    return
  }
  const parts = value.split("/")
  if (parts.includes("..")) {
    problems.push(`${path}: path is outside the repository`)
    return
  }
  if (parts.some((part) => part === "" || part === ".")) {
    problems.push(`${path}: path is not normalized`)
    return
  }
}

function checkException(value: unknown, path: string, asOf: string | undefined, problems: string[]): void {
  if (!plainObject(value)) {
    problems.push(`${path}: a reviewed exception is required`)
    return
  }
  closedObject(value, path, ["id", "owner", "reason", "expires"], problems)
  if (typeof value["expires"] !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value["expires"])) problems.push(`${path}.expires: expected YYYY-MM-DD`)
  else if (!isDate(value["expires"])) problems.push(`${path}.expires: invalid date ${JSON.stringify(value["expires"])}`)
  else if (asOf !== undefined && value["expires"] < asOf) problems.push(`${path}: signing exception expired on ${value["expires"]}`)
  for (const key of ["id", "owner", "reason"] as const) {
    if (!isNonEmpty(value[key])) problems.push(`${path}.${key}: expected a non-empty string`)
  }
}

function checkWorkflow(value: unknown, path: string, problems: string[]): void {
  if (!closedObject(value, path, ["repository", "path", "commit"], problems)) return
  if (!isRepository(value["repository"])) problems.push(`${path}.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
  if (!isWorkflowPath(value["path"])) problems.push(`${path}.path: expected a path under .github/workflows/`)
  if (!isHex40(value["commit"])) problems.push(`${path}.commit: expected a 40-character lowercase Git commit OID`)
}

/** Every problem with a canonical release-profile policy record. */
export function checkReleaseProfile(value: unknown): string[] {
  const problems: string[] = []
  if (!closedObject(value, "$", ["schema", "profile", "required_roles", "per_target_required", "per_target_any", "requires_sbom", "requires_conformance", "allows_images", "conformance_name", "required_checks"], problems)) return problems
  if (value["schema"] !== "release-profile.v1") problems.push(`$.schema: must equal 'release-profile.v1'`)
  const profile = value["profile"]
  if (typeof profile !== "string" || !(RELEASE_PROFILES as readonly string[]).includes(profile)) {
    problems.push(`$.profile: ${JSON.stringify(profile)} is not one of ${RELEASE_PROFILES.join(", ")}`)
    return problems
  }
  const policy = PROFILE_POLICIES[profile as ReleaseProfile]
  if (!jsonEqual(value, policy)) problems.push(`$.profile: policy record for ${profile} is weakened or differs from the canonical policy`)
  return problems
}

interface InventoryEntry {
  readonly repository: string
  readonly disposition: string
  readonly profile: unknown
  readonly version_source: unknown
  readonly targets: readonly string[]
  readonly outputs: readonly { name: string; role: string; target: string }[]
  readonly required_checks: readonly { name: string; issuer: string; category: string }[]
  readonly trusted_issuers: readonly string[]
  readonly required_images: readonly { target: string; name: string; digest: string }[]
}

/** Every problem with the canonical authoritative inventory document. */
export function checkInventory(value: unknown): string[] {
  const problems: string[] = []
  if (!closedObject(value, "$", ["schema", "repositories"], problems)) return problems
  if (value["schema"] !== "release-inventory.v1") problems.push("$.schema: must equal 'release-inventory.v1'")
  if (!Array.isArray(value["repositories"]) || value["repositories"].length === 0) {
    problems.push("$.repositories: expected at least 1 item")
    return problems
  }
  const seen = new Set<string>()
  for (const [index, raw] of value["repositories"].entries()) {
    const path = `$.repositories[${index}]`
    if (!closedObject(raw, path, ["repository", "owner", "disposition", "profile", "version_source", "targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies", "mirror"], problems)) continue
    const entry = raw
    if (!isRepository(entry["repository"])) problems.push(`${path}.repository: ${JSON.stringify(entry["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
    else if (seen.has(entry["repository"])) problems.push(`${path}.repository: duplicate repository ${JSON.stringify(entry["repository"])}`)
    else seen.add(entry["repository"])
    if (!isNonEmpty(entry["owner"])) problems.push(`${path}.owner: expected a non-empty owner`)
    const disposition = entry["disposition"]
    if (typeof disposition !== "string" || !(DISPOSITIONS as readonly string[]).includes(disposition)) {
      problems.push(`${path}.disposition: ${JSON.stringify(disposition)} is not one of ${DISPOSITIONS.join(", ")}`)
      continue
    }
    const releasing = disposition === "releasing"
    const repository = typeof entry["repository"] === "string" ? entry["repository"] : ""
    const special = SPECIAL_REPOSITORY_REQUIREMENTS[repository]
    if (releasing) {
      if (entry["profile"] === null) problems.push(`${path}.profile: a releasing repository requires a profile`)
      else if (typeof entry["profile"] !== "string" || !(RELEASE_PROFILES as readonly string[]).includes(entry["profile"])) problems.push(`${path}.profile: ${JSON.stringify(entry["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`)
      else if (special !== undefined && entry["profile"] !== special.profile) problems.push(`${path}.profile: ${JSON.stringify(repository)} requires the ${JSON.stringify(special.profile)} profile`)
      const source = entry["version_source"]
      if (source === null || !plainObject(source)) problems.push(`${path}.version_source: a releasing repository requires a canonical version source`)
      else {
        closedObject(source, `${path}.version_source`, ["file", "field"], problems)
        checkRelativePath(source["file"], `${path}.version_source.file`, problems)
        if (!isVersionField(source["field"])) problems.push(`${path}.version_source.field: expected a field name`)
      }
      if (!Array.isArray(entry["targets"]) || entry["targets"].length === 0) problems.push(`${path}.targets: a releasing repository requires exact targets`)
      else {
        if (new Set(entry["targets"]).size !== entry["targets"].length) problems.push(`${path}.targets: duplicate target`)
        for (const [targetIndex, target] of entry["targets"].entries()) if (!isTarget(target)) problems.push(`${path}.targets[${targetIndex}]: does not match a target name`)
      }
      const targets = new Set<string>(Array.isArray(entry["targets"]) ? entry["targets"].filter((item): item is string => typeof item === "string") : [])
      const outputTargets = new Set<string>()
      if (!Array.isArray(entry["outputs"]) || entry["outputs"].length === 0) problems.push(`${path}.outputs: a releasing repository requires its exact approved output set`)
      else {
        const outputNames = new Set<string>()
        const outputRoles = new Set<string>()
        for (const [outputIndex, output] of entry["outputs"].entries()) {
          const outputPath = `${path}.outputs[${outputIndex}]`
          if (!closedObject(output, outputPath, ["name", "role", "target"], problems)) continue
          if (!isSafeName(output["name"])) problems.push(`${outputPath}.name: does not match a safe release name`)
          else if (FORBIDDEN_RELEASE_NAMES.includes(output["name"])) problems.push(`${outputPath}.name: reserved name ${JSON.stringify(output["name"])}`)
          else if (outputNames.has(output["name"])) problems.push(`${outputPath}.name: duplicate output name ${JSON.stringify(output["name"])}`)
          else outputNames.add(output["name"])
          if (!isTarget(output["target"])) problems.push(`${outputPath}.target: does not match a target name`)
          if (typeof output["target"] === "string") {
            if (!targets.has(output["target"])) problems.push(`${outputPath}.target: not in targets`)
            outputTargets.add(output["target"])
          }
          if (typeof output["role"] !== "string" || !FILE_ROLE_SET.has(output["role"])) problems.push(`${outputPath}.role: unknown role`)
          else outputRoles.add(output["role"])
        }
        if (special !== undefined) {
          for (const role of special.required_roles) if (!outputRoles.has(role)) problems.push(`${path}.outputs: ${JSON.stringify(repository)} requires a ${JSON.stringify(role)} approved output`)
        }
      }
      if (!Array.isArray(entry["required_checks"]) || entry["required_checks"].length === 0) problems.push(`${path}.required_checks: a releasing repository requires independent checks`)
      else {
        const keys = new Set<string>()
        for (const [checkIndex, check] of entry["required_checks"].entries()) {
          const checkPath = `${path}.required_checks[${checkIndex}]`
          if (!closedObject(check, checkPath, ["name", "issuer", "category"], problems)) continue
          if (!isNonEmpty(check["name"]) || !isNonEmpty(check["issuer"])) problems.push(`${checkPath}: expected non-empty name and issuer`)
          if (typeof check["category"] !== "string" || !(CHECK_CATEGORIES as readonly string[]).includes(check["category"])) problems.push(`${checkPath}.category: ${JSON.stringify(check["category"])} is not one of ${CHECK_CATEGORIES.join(", ")}`)
          if (typeof check["name"] === "string" && typeof check["issuer"] === "string") {
            const key = `${check["name"]}\u0000${check["issuer"]}`
            if (keys.has(key)) problems.push(`${checkPath}: duplicate check`)
            keys.add(key)
          }
        }
        if (special !== undefined) {
          const categories = new Set((entry["required_checks"] as Record<string, unknown>[]).map((check) => check["category"]).filter((category): category is string => typeof category === "string"))
          for (const category of special.required_checks) if (!categories.has(category)) problems.push(`${path}.required_checks: ${JSON.stringify(repository)} requires the ${JSON.stringify(category)} check`)
        }
      }
      const trusted = entry["trusted_issuers"]
      if (!Array.isArray(trusted) || trusted.length === 0) problems.push(`${path}.trusted_issuers: a releasing repository requires trusted issuers`)
      else {
        if (new Set(trusted).size !== trusted.length) problems.push(`${path}.trusted_issuers: duplicate issuer`)
        for (const issuer of trusted) if (!isNonEmpty(issuer)) problems.push(`${path}.trusted_issuers: expected non-empty issuer`)
        if (Array.isArray(entry["required_checks"])) {
          for (const check of entry["required_checks"] as unknown[]) {
            if (plainObject(check) && typeof check["issuer"] === "string" && !trusted.includes(check["issuer"])) problems.push(`${path}.required_checks: issuer ${JSON.stringify(check["issuer"])} is not trusted`)
          }
        }
      }
      const images = entry["required_images"]
      const imageTargets = new Set<string>()
      if (!Array.isArray(images)) problems.push(`${path}.required_images: expected a list`)
      else {
        const imageKeys = new Set<string>()
        for (const [imageIndex, image] of images.entries()) {
          const imagePath = `${path}.required_images[${imageIndex}]`
          if (!closedObject(image, imagePath, ["target", "name", "digest"], problems)) continue
          if (!isTarget(image["target"])) problems.push(`${imagePath}.target: does not match a target name`)
          else if (!targets.has(image["target"])) problems.push(`${imagePath}.target: not in targets`)
          else imageTargets.add(image["target"])
          if (!isGhcrName(image["name"])) problems.push(`${imagePath}.name: expected a ghcr.io image`)
          if (!isImageDigest(image["digest"])) problems.push(`${imagePath}.digest: invalid image digest`)
          if (typeof image["target"] === "string" && typeof image["name"] === "string") {
            const key = `${image["target"]}\u0000${image["name"]}`
            if (imageKeys.has(key)) problems.push(`${imagePath}: duplicate image target`)
            imageKeys.add(key)
          }
        }
      }
      if (Array.isArray(entry["outputs"]) && entry["outputs"].length > 0) {
        const coveredTargets = new Set<string>([...outputTargets, ...imageTargets])
        const missingTargets = [...targets].filter((target) => !coveredTargets.has(target)).sort()
        if (missingTargets.length > 0) {
          problems.push(`${path}: no approved output or image for targets [${missingTargets.map((target) => `'${target}'`).join(", ")}]`)
        }
      }
      const deps = entry["repository_dependencies"]
      if (!Array.isArray(deps)) problems.push(`${path}.repository_dependencies: expected a list`)
      else {
        if (new Set(deps).size !== deps.length) problems.push(`${path}.repository_dependencies: duplicate dependency`)
        for (const [depIndex, dep] of deps.entries()) {
          if (!isRepository(dep)) problems.push(`${path}.repository_dependencies[${depIndex}]: ${JSON.stringify(dep)} does not match ${REPOSITORY_GRAMMAR}`)
          else if (dep === repository) problems.push(`${path}.repository_dependencies[${depIndex}]: repository depends on itself`)
        }
      }
    } else {
      if (entry["profile"] !== null) problems.push(`${path}.profile: only a releasing repository has a profile`)
      if (entry["version_source"] !== null) problems.push(`${path}.version_source: only a releasing repository has a version source`)
      for (const key of ["targets", "outputs", "required_checks", "trusted_issuers", "required_images", "repository_dependencies"]) {
        const keyValue = entry[key]
        if (keyValue !== undefined && (!Array.isArray(keyValue) || keyValue.length > 0)) problems.push(`${path}.${key}: a ${JSON.stringify(disposition)} repository has no release requirements`)
      }
    }
    const mirror = entry["mirror"]
    if (!closedObject(mirror, `${path}.mirror`, ["required", "mode"], problems)) continue
    if (typeof mirror["required"] !== "boolean") problems.push(`${path}.mirror.required: expected a boolean`)
    if (typeof mirror["mode"] !== "string" || !(MIRROR_MODES as readonly string[]).includes(mirror["mode"])) problems.push(`${path}.mirror.mode: ${JSON.stringify(mirror["mode"])} is not one of ${MIRROR_MODES.join(", ")}`)
    else if (mirror["required"] === true && mirror["mode"] !== "create-only") problems.push(`${path}.mirror: a required mirror must use create-only mode`)
    else if (mirror["required"] === false && mirror["mode"] !== "none") problems.push(`${path}.mirror: contradictory mirror policy`)
  }
  return problems
}

function inventoryEntry(inventory: Record<string, unknown>, repository: string): InventoryEntry | undefined {
  const entries = inventory["repositories"]
  if (!Array.isArray(entries)) return undefined
  return entries.find((entry): entry is InventoryEntry => plainObject(entry) && entry["repository"] === repository)
}

/** Every problem with a canonical `release.v1` manifest, optionally checked against an inventory and an as-of date. */
export function checkReleaseManifest(value: unknown, options: ReleaseValidationOptions & { readonly repository?: string | undefined; readonly tag?: string | undefined; readonly commit?: string | undefined; readonly profile?: ReleaseProfile | undefined } = {}): string[] {
  const problems: string[] = []
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "channel", "workflow", "version_source", "build", "signing", "notes", "checks", "targets", "files", "images", "dependencies", "sbom", "pack_digest"]
  if (!closedObject(value, "$", keys, problems)) return problems
  const manifest = value as unknown as Record<string, unknown>
  if (manifest["schema"] !== RELEASE_SCHEMA) problems.push(`$.schema: must equal '${RELEASE_SCHEMA}'`)
  if (!isRepository(manifest["repository"])) problems.push(`$.repository: ${JSON.stringify(manifest["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
  problems.push(...checkReleasePair(manifest["tag"], manifest["version"]))
  if (!isHex40(manifest["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID")
  const profile = manifest["profile"]
  if (typeof profile !== "string" || !(RELEASE_PROFILES as readonly string[]).includes(profile)) {
    problems.push(`$.profile: ${JSON.stringify(profile)} is not one of ${RELEASE_PROFILES.join(", ")}`)
    return problems
  }
  const profileName = profile as ReleaseProfile
  const policy = PROFILE_POLICIES[profileName]
  const repository = typeof manifest["repository"] === "string" ? manifest["repository"] : ""
  const special = SPECIAL_REPOSITORY_REQUIREMENTS[repository]
  if (special !== undefined && profileName !== special.profile) problems.push(`repository ${JSON.stringify(repository)} requires the ${JSON.stringify(special.profile)} profile, not ${JSON.stringify(profileName)}`)
  if (manifest["channel"] !== "release") problems.push("$.channel: must equal 'release'")
  const asOf = resolveAsOf(options.asOf, problems)
  checkWorkflow(manifest["workflow"], "$.workflow", problems)
  const source = manifest["version_source"]
  if (closedObject(source, "$.version_source", ["file", "field"], problems)) {
    checkRelativePath(source["file"], "$.version_source.file", problems)
    if (!isVersionField(source["field"])) problems.push("$.version_source.field: expected a field name")
  }
  const build = manifest["build"]
  if (closedObject(build, "$.build", ["toolchain", "provenance"], problems)) {
    if (!Array.isArray(build["toolchain"]) || build["toolchain"].length === 0) problems.push("$.build.toolchain: expected at least 1 item")
    else {
      if (new Set(build["toolchain"]).size !== build["toolchain"].length) problems.push("$.build.toolchain: duplicate entries")
      for (const item of build["toolchain"]) if (!isNonEmpty(item)) problems.push("$.build.toolchain: entries must not be blank")
    }
    const provenance = build["provenance"]
    if (closedObject(provenance, "$.build.provenance", ["run_id", "attempt"], problems)) {
      if (!isInt(provenance["run_id"]) || provenance["run_id"] < 1) problems.push("$.build.provenance.run_id: expected an integer of at least 1")
      if (!isInt(provenance["attempt"]) || provenance["attempt"] < 1) problems.push("$.build.provenance.attempt: expected an integer of at least 1")
    }
  }
  const signing = manifest["signing"]
  if (closedObject(signing, "$.signing", ["disposition", "exception"], problems)) {
    if (signing["disposition"] === "minisign") {
      if (signing["exception"] !== null) problems.push("$.signing.exception: must be null for minisign signing")
    } else if (signing["disposition"] === "exception") {
      checkException(signing["exception"], "$.signing.exception", asOf, problems)
    } else problems.push(`$.signing.disposition: ${JSON.stringify(signing["disposition"])} is not one of ["minisign", "exception"]`)
  }
  const notes = manifest["notes"]
  if (closedObject(notes, "$.notes", ["features", "fixes", "breaks", "migration"], problems)) {
    for (const key of ["features", "fixes", "breaks", "migration"] as const) {
      if (!Array.isArray(notes[key])) problems.push(`$.notes.${key}: expected a list`)
      else for (const item of notes[key]) if (!isNonEmpty(item)) problems.push(`$.notes.${key}: notes must not be blank`)
    }
  }
  const checks = manifest["checks"]
  const seenCheckKeys = new Set<string>()
  const seenCheckCategories = new Set<string>()
  if (!Array.isArray(checks) || checks.length === 0) problems.push("$.checks: expected at least 1 item")
  else {
    for (const [index, check] of checks.entries()) {
      const path = `$.checks[${index}]`
      if (!closedObject(check, path, ["name", "issuer", "category", "conclusion", "run_id", "attempt"], problems)) continue
      if (!isNonEmpty(check["name"]) || !isNonEmpty(check["issuer"])) problems.push(`${path}: expected non-empty name and issuer`)
      if (typeof check["category"] !== "string" || !(CHECK_CATEGORIES as readonly string[]).includes(check["category"])) problems.push(`${path}.category: ${JSON.stringify(check["category"])} is not one of ${CHECK_CATEGORIES.join(", ")}`)
      if (typeof check["conclusion"] !== "string" || !(CHECK_CONCLUSIONS as readonly string[]).includes(check["conclusion"])) problems.push(`${path}.conclusion: ${JSON.stringify(check["conclusion"])} is not one of ${CHECK_CONCLUSIONS.join(", ")}`)
      if (!isInt(check["run_id"]) || check["run_id"] < 1) problems.push(`${path}.run_id: expected an integer of at least 1`)
      if (!isInt(check["attempt"]) || check["attempt"] < 1) problems.push(`${path}.attempt: expected an integer of at least 1`)
      if (typeof check["name"] === "string" && typeof check["issuer"] === "string") {
        const key = `${check["name"]}\u0000${check["issuer"]}`
        if (seenCheckKeys.has(key)) problems.push(`${path}: duplicate check evidence for ${JSON.stringify([check["name"], check["issuer"]])}`)
        seenCheckKeys.add(key)
      }
      if (check["conclusion"] !== "success") problems.push(`${path}.conclusion: candidate-check evidence must be success, not ${JSON.stringify(check["conclusion"])}`)
      if (typeof check["category"] === "string") seenCheckCategories.add(check["category"])
    }
  }
  const targets = manifest["targets"]
  const targetSet = new Set<string>()
  if (!Array.isArray(targets) || targets.length === 0) problems.push("$.targets: expected at least 1 item")
  else {
    if (new Set(targets).size !== targets.length) problems.push("$.targets: duplicate target")
    for (const [index, target] of targets.entries()) {
      if (!isTarget(target)) problems.push(`$.targets[${index}]: does not match a target name`)
      else targetSet.add(target)
    }
  }
  const files = manifest["files"]
  const seenNames = new Set<string>()
  const filesByName = new Map<string, Record<string, unknown>>()
  const seenRoles = new Map<string, Set<string>>([...targetSet].map((target) => [target, new Set<string>()]))
  if (!Array.isArray(files) || files.length === 0) problems.push("$.files: expected at least 1 item")
  else {
    for (const [index, entry] of files.entries()) {
      const path = `$.files[${index}]`
      if (!closedObject(entry, path, ["name", "bytes", "sha256", "role", "target"], problems)) continue
      if (!isSafeName(entry["name"])) problems.push(`${path}.name: ${JSON.stringify(entry["name"])} does not match a safe bare release name`)
      else if (FORBIDDEN_RELEASE_NAMES.includes(entry["name"])) problems.push(`${path}.name: ${JSON.stringify(entry["name"])} is written by the seal, not included in release.json`)
      else if (seenNames.has(entry["name"])) problems.push(`${path}.name: duplicate file name ${JSON.stringify(entry["name"])}`)
      else seenNames.add(entry["name"])
      if (!isInt(entry["bytes"]) || entry["bytes"] < 0) problems.push(`${path}.bytes: expected a non-negative integer`)
      if (!isHex64(entry["sha256"])) problems.push(`${path}.sha256: ${JSON.stringify(entry["sha256"])} does not match 64 lowercase hexadecimal digits`)
      if (!isTarget(entry["target"])) problems.push(`${path}.target: does not match a target name`)
      else if (!targetSet.has(entry["target"])) problems.push(`${path}.target: ${JSON.stringify(entry["target"])} is not declared in targets`)
      if (typeof entry["role"] !== "string" || !FILE_ROLE_SET.has(entry["role"])) problems.push(`${path}.role: unknown role`)
      const role = entry["role"]
      const name = entry["name"]
      if (role === "conformance" && name !== "conformance.json") problems.push(`${path}.name: the conformance report must be named conformance.json`)
      if (role === "sbom" && typeof name === "string" && !name.endsWith(".cdx.json")) problems.push(`${path}.name: an SBOM must be a .cdx.json file`)
      if (role === "tarball" && typeof name === "string" && !name.endsWith(".tgz")) problems.push(`${path}.name: a plugin tarball must end in .tgz`)
      if (role === "module" && typeof name === "string" && !name.endsWith(".mjs") && !name.endsWith(".js") && !name.endsWith(".cjs")) problems.push(`${path}.name: a standalone conformance module must end in .mjs, .js or .cjs`)
      if (typeof role === "string" && typeof entry["target"] === "string") seenRoles.get(entry["target"])?.add(role)
      if (typeof name === "string") filesByName.set(name, entry)
    }
  }
  const roles = new Set<string>(Array.isArray(files) ? (files as Record<string, unknown>[]).map((entry) => entry["role"]).filter((role): role is string => typeof role === "string") : [])
  for (const requiredRole of policy.required_roles) {
    if (!roles.has(requiredRole)) {
      if (requiredRole === "conformance") problems.push(`profile ${JSON.stringify(profileName)} requires conformance.json`)
      else if (requiredRole === "sbom") problems.push(`profile ${JSON.stringify(profileName)} requires a CycloneDX SBOM file`)
      else problems.push(`profile '${profileName}' requires a '${requiredRole}' artifact`)
    }
  }
  for (const target of targetSet) {
    for (const requiredRole of policy.per_target_required) {
      if (!seenRoles.get(target)?.has(requiredRole)) problems.push(`profile '${profileName}' requires a '${requiredRole}' artifact for target '${target}'`)
    }
    for (const choices of policy.per_target_any) {
      const hasFile = choices.some((choice) => choice !== "image" && seenRoles.get(target)?.has(choice))
      const hasImage = choices.includes("image") && Array.isArray(manifest["images"]) && (manifest["images"] as Record<string, unknown>[]).some((image) => image["target"] === target)
      if (!hasFile && !hasImage) problems.push(`profile '${profileName}' requires one of [${choices.map((choice) => `'${choice}'`).join(", ")}] for target '${target}'`)
    }
  }
  if (roles.has("native") && !roles.has("provenance")) problems.push("native assets require native provenance")
  if (policy.requires_conformance && !roles.has("conformance")) problems.push(`profile ${JSON.stringify(profileName)} requires conformance.json`)
  if (profileName === "plugin" && manifest["pack_digest"] === null) problems.push("profile 'plugin' requires pack_digest")
  else if (profileName !== "plugin" && manifest["pack_digest"] !== null) problems.push(`profile ${JSON.stringify(profileName)} must not carry a plugin pack_digest`)
  if (manifest["pack_digest"] !== null && !isHex64(manifest["pack_digest"])) problems.push("$.pack_digest: expected 64 lowercase hexadecimal digits or null")
  if (!policy.allows_images && Array.isArray(manifest["images"]) && manifest["images"].length > 0) problems.push(`profile ${JSON.stringify(profileName)} does not allow image targets`)
  const requiredCategories = [...policy.required_checks]
  if (special !== undefined) {
    for (const requiredRole of special.required_roles) {
      if (!roles.has(requiredRole)) {
        if (requiredRole === "generator") problems.push(`repository '${repository}' requires template generator evidence`)
        else if (requiredRole === "module") problems.push(`repository '${repository}' requires a standalone conformance module`)
        else problems.push(`repository '${repository}' requires a '${requiredRole}' artifact`)
      }
    }
    requiredCategories.push(...special.required_checks)
  }
  for (const category of [...new Set(requiredCategories)]) {
    if (!seenCheckCategories.has(category)) problems.push(`profile '${profileName}' requires independent successful check evidence for category '${category}'`)
  }
  const images = manifest["images"]
  if (!Array.isArray(images)) problems.push("$.images: expected a list")
  else {
    const seenImages = new Set<string>()
    for (const [index, image] of images.entries()) {
      const path = `$.images[${index}]`
      if (!closedObject(image, path, ["target", "name", "digest"], problems)) continue
      if (!isTarget(image["target"])) problems.push(`${path}.target: does not match a target name`)
      else if (!targetSet.has(image["target"])) problems.push(`${path}.target: ${JSON.stringify(image["target"])} is not declared in targets`)
      if (!isGhcrName(image["name"])) problems.push(`${path}.name: expected a lowercase ghcr.io image name`)
      if (!isImageDigest(image["digest"])) problems.push(`${path}.digest: expected sha256 followed by 64 lowercase hex characters`)
      if (typeof image["target"] === "string" && typeof image["name"] === "string") {
        const key = `${image["target"]}\u0000${image["name"]}`
        if (seenImages.has(key)) problems.push(`${path}: duplicate image target ${JSON.stringify([image["target"], image["name"]])}`)
        seenImages.add(key)
      }
    }
  }
  const dependencies = manifest["dependencies"]
  const seenDependencies = new Set<string>()
  if (!Array.isArray(dependencies)) problems.push("$.dependencies: expected a list")
  else {
    for (const [index, dependency] of dependencies.entries()) {
      const path = `$.dependencies[${index}]`
      if (!closedObject(dependency, path, ["name", "version"], problems)) continue
      if (!isNonEmpty(dependency["name"]) || !isNonEmpty(dependency["version"])) problems.push(`${path}: name and version must not be blank`)
      if (typeof dependency["name"] === "string" && typeof dependency["version"] === "string") {
        const key = `${dependency["name"]}\u0000${dependency["version"]}`
        if (seenDependencies.has(key)) problems.push(`${path}: duplicate dependency ${JSON.stringify([dependency["name"], dependency["version"]])}`)
        seenDependencies.add(key)
      }
    }
  }
  const sbom = manifest["sbom"]
  const sbomFiles = Array.isArray(files) ? (files as Record<string, unknown>[]).filter((entry) => entry["role"] === "sbom") : []
  if (sbom !== null) {
    if (!closedObject(sbom, "$.sbom", ["file", "bom_format", "spec_version", "components"], problems)) {
      // Problems already recorded.
    } else {
      if (typeof sbom["file"] !== "string" || !filesByName.has(sbom["file"]) || filesByName.get(sbom["file"])?.["role"] !== "sbom") problems.push("$.sbom.file: must name a file with role 'sbom'")
      if (sbom["bom_format"] !== "CycloneDX") problems.push("$.sbom.bom_format: must equal 'CycloneDX'")
      if (typeof sbom["spec_version"] !== "string" || !["1.4", "1.5", "1.6"].includes(sbom["spec_version"])) problems.push("$.sbom.spec_version: is not one of 1.4, 1.5, 1.6")
      if (!Array.isArray(sbom["components"])) problems.push("$.sbom.components: expected a list")
      else {
        const components = new Set<string>()
        for (const [index, component] of sbom["components"].entries()) {
          const path = `$.sbom.components[${index}]`
          if (!closedObject(component, path, ["type", "name", "version"], problems)) continue
          if (typeof component["type"] !== "string" || !(CYCLONEDX_TYPES as readonly string[]).includes(component["type"])) problems.push(`${path}.type: ${JSON.stringify(component["type"])} is not one of ${CYCLONEDX_TYPES.join(", ")}`)
          if (!isNonEmpty(component["name"]) || !isNonEmpty(component["version"])) problems.push(`${path}: expected non-empty name and version`)
          if (typeof component["name"] === "string" && typeof component["version"] === "string") {
            const key = `${component["name"]}\u0000${component["version"]}`
            if (components.has(key)) problems.push(`${path}: duplicate component`)
            components.add(key)
          }
        }
        const expected = new Set<string>()
        if (Array.isArray(dependencies)) for (const dependency of dependencies as Record<string, unknown>[]) if (typeof dependency["name"] === "string" && typeof dependency["version"] === "string") expected.add(`${dependency["name"]}\u0000${dependency["version"]}`)
        if (!sameSet(components, expected)) {
          const missing = [...expected].filter((key) => !components.has(key)).map((key) => key.split("\u0000"))
          const extra = [...components].filter((key) => !expected.has(key)).map((key) => key.split("\u0000"))
          problems.push(`$.sbom: CycloneDX components do not match shipped dependencies (missing=${JSON.stringify(missing)}, extra=${JSON.stringify(extra)})`)
        }
      }
    }
  }
  if (policy.requires_sbom) {
    if (!roles.has("sbom") || sbom === null) problems.push(`profile ${JSON.stringify(profileName)} requires a CycloneDX SBOM and sbom metadata`)
  } else {
    if (roles.has("sbom") && sbom === null) problems.push("release carries an SBOM file without sbom metadata")
    if (sbom !== null && !roles.has("sbom")) problems.push("$.sbom: metadata names no SBOM file")
  }

  if (options.inventory !== undefined) {
    const inventoryProblems = checkInventory(options.inventory)
    problems.push(...inventoryProblems)
    if (inventoryProblems.length === 0 && plainObject(options.inventory)) {
      const entry = inventoryEntry(options.inventory, repository)
      if (entry === undefined) problems.push(`repository ${JSON.stringify(repository)} is absent from the authoritative inventory`)
      else {
        if (entry["disposition"] !== "releasing") problems.push(`repository ${JSON.stringify(repository)} is ${JSON.stringify(entry["disposition"])}, not a releasing repository`)
        if (profileName !== entry["profile"]) problems.push(`caller profile ${JSON.stringify(profileName)} is weaker or different from the authoritative profile ${JSON.stringify(entry["profile"])}`)
        const expectedTargetSet = new Set<string>(((entry as unknown as Record<string, unknown>)["targets"] as string[]).filter((item): item is string => typeof item === "string"))
        if (!sameSet(targetSet, expectedTargetSet)) {
          const missing = [...expectedTargetSet].filter((target) => !targetSet.has(target)).sort()
          const extra = [...targetSet].filter((target) => !expectedTargetSet.has(target)).sort()
          problems.push(`release targets do not match the authoritative target set (missing=${JSON.stringify(missing)}, extra=${JSON.stringify(extra)})`)
        }
        if (!jsonEqual(source, (entry as unknown as Record<string, unknown>)["version_source"])) problems.push("release version_source contradicts the authoritative inventory version source")
        const approvedOutputs = new Map<string, Record<string, unknown>>()
        for (const output of entry["outputs"]) approvedOutputs.set(output.name, output as unknown as Record<string, unknown>)
        const observedOutputs = new Map<string, Record<string, unknown>>()
        if (Array.isArray(files)) {
          for (const file of files as Record<string, unknown>[]) {
            if (typeof file["name"] === "string") observedOutputs.set(file["name"], { name: file["name"], role: file["role"], target: file["target"] })
          }
        }
        const missingOutputs = [...approvedOutputs.keys()].filter((name) => !observedOutputs.has(name)).sort()
        const extraOutputs = [...observedOutputs.keys()].filter((name) => !approvedOutputs.has(name)).sort()
        if (missingOutputs.length > 0) problems.push(`inventory requires the file '${missingOutputs[0]}'`)
        if (extraOutputs.length > 0) problems.push(`release contains undeclared file '${extraOutputs[0]}' not in inventory`)
        for (const name of [...approvedOutputs.keys()].filter((key) => observedOutputs.has(key)).sort()) {
          const approved = approvedOutputs.get(name)!
          const observed = observedOutputs.get(name)!
          if (observed["role"] !== approved["role"]) problems.push(`file '${name}' has role ${JSON.stringify(observed["role"])}, inventory requires '${String(approved["role"])}'`)
          if (observed["target"] !== approved["target"]) problems.push(`file '${name}' has target ${JSON.stringify(observed["target"])}, inventory requires '${String(approved["target"])}'`)
        }
        const issuers = new Set<string>(Array.isArray((entry as unknown as Record<string, unknown>)["trusted_issuers"]) ? ((entry as unknown as Record<string, unknown>)["trusted_issuers"] as unknown[]).filter((issuer): issuer is string => typeof issuer === "string") : [])
        if (issuers.size === 0) problems.push("inventory has no trusted issuer")
        if (Array.isArray(checks)) {
          for (const [index, check] of (checks as Record<string, unknown>[]).entries()) {
            if (typeof check["issuer"] === "string" && !issuers.has(check["issuer"])) problems.push(`$.checks[${index}].issuer: ${JSON.stringify(check["issuer"])} is not a trusted issuer`)
          }
        }
        for (const requiredCheck of entry["required_checks"]) {
          const found = Array.isArray(checks) && (checks as Record<string, unknown>[]).some((check) => check["name"] === requiredCheck.name && check["issuer"] === requiredCheck.issuer && check["category"] === requiredCheck.category)
          if (!found) problems.push(`inventory required check ${JSON.stringify([requiredCheck.name, requiredCheck.issuer, requiredCheck.category])} has no successful evidence`)
        }
        const expectedImages = new Set<string>()
        for (const image of (entry as unknown as Record<string, unknown>)["required_images"] as Record<string, unknown>[]) expectedImages.add(`${String(image["target"])}\u0000${String(image["name"])}\u0000${String(image["digest"])}`)
        const observedImages = new Set<string>()
        if (Array.isArray(images)) for (const image of images as Record<string, unknown>[]) observedImages.add(`${String(image["target"])}\u0000${String(image["name"])}\u0000${String(image["digest"])}`)
        if (!sameSet(expectedImages, observedImages)) {
          const missingImages = [...expectedImages].filter((key) => !observedImages.has(key)).sort()
          const mismatched = [...expectedImages]
            .filter((key) => !observedImages.has(key) && [...observedImages].some((observed) => {
              const [target, name] = key.split("\u0000")
              const [otherTarget, otherName] = observed.split("\u0000")
              return target === otherTarget && name === otherName
            }))
            .map((key) => [key.split("\u0000"), [...observedImages].find((observed) => {
              const [target, name] = key.split("\u0000")
              const [otherTarget, otherName] = observed.split("\u0000")
              return target === otherTarget && name === otherName
            })!.split("\u0000")])
          if (mismatched.length > 0) problems.push(`image digest mismatch against inventory evidence: ${JSON.stringify(mismatched)}`)
          else problems.push(`release images do not match inventory required images (missing=${JSON.stringify(missingImages.map((key) => key.split("\u0000")))})`)
        }
      }
    }
  }

  if (options.repository !== undefined && manifest["repository"] !== options.repository) problems.push(`$.repository: ${JSON.stringify(manifest["repository"])} is not ${JSON.stringify(options.repository)}`)
  if (options.tag !== undefined && manifest["tag"] !== options.tag) problems.push(`$.tag: ${JSON.stringify(manifest["tag"])} is not ${JSON.stringify(options.tag)}`)
  if (options.commit !== undefined && manifest["commit"] !== options.commit) problems.push(`$.commit: ${JSON.stringify(manifest["commit"])} is not ${JSON.stringify(options.commit)}`)
  if (options.profile !== undefined && manifest["profile"] !== options.profile) problems.push(`$.profile: ${JSON.stringify(manifest["profile"])} is not ${JSON.stringify(options.profile)}`)
  return problems
}

function checkAssetList(value: unknown, path: string, options: { readonly ids?: boolean | undefined; readonly forbidden?: readonly string[] | undefined } = {}): { readonly list: ReleaseFileDigest[] | undefined; readonly assets: Record<string, unknown>[]; readonly problems: string[] } {
  const problems: string[] = []
  if (!Array.isArray(value) || value.length < 2) {
    problems.push(`${path}: expected at least 2 item(s)`)
    return { list: undefined, assets: [], problems }
  }
  const names = new Set<string>()
  const ids = new Set<number>()
  const list: ReleaseFileDigest[] = []
  const assets: Record<string, unknown>[] = []
  const keys = options.ids === true ? ["name", "id", "bytes", "sha256"] : ["name", "bytes", "sha256"]
  for (const [index, entry] of value.entries()) {
    const at = `${path}[${index}]`
    if (!closedObject(entry, at, keys, problems)) continue
    const name = entry["name"]
    if (!isSafeName(name)) problems.push(`${at}.name: ${JSON.stringify(name)} does not match a safe release name`)
    else if (options.forbidden?.includes(name)) problems.push(`${at}.name: ${JSON.stringify(name)} is a post-seal approval, receipt or tag file and belongs outside the sealed payload`)
    else if (names.has(name)) problems.push(`${at}.name: duplicate asset name ${JSON.stringify(name)}`)
    if (typeof name === "string") names.add(name)
    if (!isInt(entry["bytes"]) || entry["bytes"] < 0) problems.push(`${at}.bytes: expected a non-negative integer`)
    if (!isHex64(entry["sha256"])) problems.push(`${at}.sha256: ${JSON.stringify(entry["sha256"])} does not match 64 lowercase hexadecimal digits`)
    if (options.ids === true) {
      if (!isInt(entry["id"]) || entry["id"] < 1) problems.push(`${at}.id: expected an integer of at least 1`)
      else if (ids.has(entry["id"])) problems.push(`${at}.id: duplicate release asset id ${entry["id"]}`)
      else ids.add(entry["id"])
    }
    if (typeof name === "string" && isInt(entry["bytes"]) && typeof entry["sha256"] === "string") list.push({ name, bytes: entry["bytes"], sha256: entry["sha256"] })
    assets.push(entry)
  }
  return { list, assets, problems }
}

/** Every problem with a canonical `staged-dependency.v1` lock. */
export function checkStagedDependency(value: unknown, what = "$"): string[] {
  const problems: string[] = []
  if (!closedObject(value, what, ["schema", "repository", "tag", "version", "commit", "release_manifest_sha256", "assets"], problems)) return problems
  if (value["schema"] !== STAGED_DEPENDENCY_SCHEMA) problems.push(`${what}.schema: must equal '${STAGED_DEPENDENCY_SCHEMA}'`)
  if (!isRepository(value["repository"])) problems.push(`${what}.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
  problems.push(...checkReleasePair(value["tag"], value["version"]))
  if (!isHex40(value["commit"])) problems.push(`${what}.commit: expected a 40-character lowercase Git commit OID`)
  if (!isHex64(value["release_manifest_sha256"])) problems.push(`${what}.release_manifest_sha256: expected 64 lowercase hexadecimal digits`)
  const assets = checkAssetList(value["assets"], `${what}.assets`, { forbidden: FORBIDDEN_BUNDLE_NAMES })
  problems.push(...assets.problems)
  const byName = new Map((assets.assets as Record<string, unknown>[]).filter((asset) => typeof asset["name"] === "string").map((asset) => [asset["name"] as string, asset]))
  for (const required of ["release.json", "SHA256SUMS"]) {
    if (!byName.has(required)) problems.push(`${what}.assets: missing required asset '${required}'`)
  }
  const releaseAsset = byName.get("release.json")
  if (releaseAsset !== undefined && typeof releaseAsset["sha256"] === "string" && releaseAsset["sha256"] !== value["release_manifest_sha256"]) {
    problems.push(`${what}.release_manifest_sha256: does not match the release.json asset digest`)
  }
  return problems
}

/** Every problem with a canonical `sealed-bundle.v1` document. */
export function checkBundle(value: unknown, options: ReleaseValidationOptions = {}): string[] {
  const problems: string[] = []
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "channel", "workflow", "release_manifest_sha256", "files", "bundle_digest", "signing"]
  if (!closedObject(value, "$", keys, problems)) return problems
  if (value["schema"] !== BUNDLE_SCHEMA) problems.push(`$.schema: must equal '${BUNDLE_SCHEMA}'`)
  if (!isRepository(value["repository"])) problems.push(`$.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
  problems.push(...checkReleasePair(value["tag"], value["version"]))
  if (!isHex40(value["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID")
  if (typeof value["profile"] !== "string" || !(RELEASE_PROFILES as readonly string[]).includes(value["profile"])) problems.push(`$.profile: ${JSON.stringify(value["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`)
  if (value["channel"] !== "release") problems.push("$.channel: must equal 'release'")
  checkWorkflow(value["workflow"], "$.workflow", problems)
  if (!isHex64(value["release_manifest_sha256"])) problems.push("$.release_manifest_sha256: expected 64 lowercase hexadecimal digits")
  const assets = checkAssetList(value["files"], "$.files", { forbidden: FORBIDDEN_BUNDLE_NAMES })
  problems.push(...assets.problems)
  const files = assets.assets as Record<string, unknown>[]
  const names = files.map((entry) => entry["name"]).filter((name): name is string => typeof name === "string")
  if (!jsonEqual(names, [...names].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)))) problems.push("$.files: bundle files must be listed in sorted order")
  const byName = new Map(files.filter((entry) => typeof entry["name"] === "string").map((entry) => [entry["name"] as string, entry]))
  for (const required of ["release.json", "SHA256SUMS"]) if (!byName.has(required)) problems.push(`$.files: missing required file '${required}'`)
  const releaseEntry = byName.get("release.json")
  if (releaseEntry !== undefined && typeof releaseEntry["sha256"] === "string" && releaseEntry["sha256"] !== value["release_manifest_sha256"]) problems.push("$.release_manifest_sha256: does not match release.json")
  const asOf = resolveAsOf(options.asOf, problems)
  if (closedObject(value["signing"], "$.signing", ["disposition", "signature", "exception"], problems)) {
    const signing = value["signing"]
    const signature = signing["signature"]
    if (signing["disposition"] === "signed") {
      if (signature !== "SHA256SUMS.minisig" || !byName.has("SHA256SUMS.minisig")) problems.push("$.signing: signed bundle requires SHA256SUMS.minisig")
      if (signing["exception"] !== null) problems.push("$.signing.exception: contradictory exception on a signed bundle")
    } else if (signing["disposition"] === "exception") {
      if (signature !== null) problems.push("$.signing.signature: an excepted bundle must not carry a signature file")
      if (byName.has("SHA256SUMS.minisig")) problems.push("$.files: an excepted bundle must not carry SHA256SUMS.minisig")
      checkException(signing["exception"], "$.signing.exception", asOf, problems)
    } else problems.push(`$.signing.disposition: ${JSON.stringify(signing["disposition"])} is not one of ["signed", "exception"]`)
  }
  if (!isHex64(value["bundle_digest"])) problems.push("$.bundle_digest: expected 64 lowercase hexadecimal digits")
  else if (assets.list !== undefined) {
    const computed = bundleDigest(assets.list)
    if (computed !== value["bundle_digest"]) problems.push("$.bundle_digest: does not match the canonical sorted bundle files")
  }
  return problems
}

/** Every problem with a canonical `publication-receipt.v1` document, optionally against a sealed bundle. */
export function checkReceipt(value: unknown, options: ReleaseValidationOptions = {}): string[] {
  const problems: string[] = []
  const keys = ["schema", "repository", "tag", "version", "commit", "profile", "tag_object", "release", "manifest_sha256", "bundle_digest", "assets", "state", "verified_at", "verifier"]
  if (!closedObject(value, "$", keys, problems)) return problems
  if (value["schema"] !== RECEIPT_SCHEMA) problems.push(`$.schema: must equal '${RECEIPT_SCHEMA}'`)
  if (!isRepository(value["repository"])) problems.push(`$.repository: ${JSON.stringify(value["repository"])} does not match ${REPOSITORY_GRAMMAR}`)
  problems.push(...checkReleasePair(value["tag"], value["version"]))
  if (!isHex40(value["commit"])) problems.push("$.commit: expected a 40-character lowercase Git commit OID")
  if (typeof value["profile"] !== "string" || !(RELEASE_PROFILES as readonly string[]).includes(value["profile"])) problems.push(`$.profile: ${JSON.stringify(value["profile"])} is not one of ${RELEASE_PROFILES.join(", ")}`)
  const receiptAsOf = resolveAsOf(options.asOf, problems)
  if (!isHex40(value["tag_object"])) problems.push("$.tag_object: expected a 40-character lowercase Git commit OID")
  if (!isHex64(value["manifest_sha256"])) problems.push("$.manifest_sha256: expected 64 lowercase hexadecimal digits")
  if (!isHex64(value["bundle_digest"])) problems.push("$.bundle_digest: expected 64 lowercase hexadecimal digits")
  if (typeof value["verified_at"] !== "string" || !TIMESTAMP_PATTERN.test(value["verified_at"])) problems.push("$.verified_at: expected YYYY-MM-DDTHH:MM:SSZ")
  else if (!isTimestamp(value["verified_at"])) problems.push(`$.verified_at: invalid timestamp ${JSON.stringify(value["verified_at"])}`)
  if (!isNonEmpty(value["verifier"])) problems.push("$.verifier: expected a non-empty string")
  if (typeof value["state"] !== "string" || !(RECEIPT_STATES as readonly string[]).includes(value["state"])) problems.push(`$.state: ${JSON.stringify(value["state"])} is not one of ${RECEIPT_STATES.join(", ")}`)
  const release = value["release"]
  if (closedObject(release, "$.release", ["id", "tag", "draft", "prerelease", "latest"], problems)) {
    if (!isInt(release["id"]) || release["id"] < 1) problems.push("$.release.id: expected an integer of at least 1")
    if (release["tag"] !== value["tag"]) problems.push("$.release.tag: contradicts the receipt tag")
    if (release["draft"] !== false) problems.push("$.release.draft: a published receipt must be non-draft")
    if (release["prerelease"] !== false) problems.push("$.release.prerelease: a plain release receipt must not be a prerelease")
    if (typeof release["latest"] !== "boolean") problems.push("$.release.latest: expected a boolean")
  }
  const assets = checkAssetList(value["assets"], "$.assets", { ids: true, forbidden: FORBIDDEN_BUNDLE_NAMES })
  problems.push(...assets.problems)
  const receiptAssets = assets.assets as Record<string, unknown>[]
  const byName = new Map(receiptAssets.filter((asset) => typeof asset["name"] === "string").map((asset) => [asset["name"] as string, asset]))
  for (const required of ["release.json", "SHA256SUMS"]) if (!byName.has(required)) problems.push(`$.assets: missing required asset ${JSON.stringify(required)}`)
  const releaseEntry = byName.get("release.json")
  if (releaseEntry !== undefined && typeof releaseEntry["sha256"] === "string" && releaseEntry["sha256"] !== value["manifest_sha256"]) problems.push("$.manifest_sha256: does not match the release.json asset digest")
  if (assets.list !== undefined && isHex64(value["bundle_digest"])) {
    if (bundleDigest(assets.list) !== value["bundle_digest"]) problems.push("$.bundle_digest: does not match the canonical sorted receipt asset list")
  }
  if (options.bundle !== undefined) {
    const bundleProblems = checkBundle(options.bundle, { asOf: receiptAsOf })
    problems.push(...bundleProblems)
    if (bundleProblems.length === 0 && plainObject(options.bundle)) {
      const bundle = options.bundle
      for (const field of ["repository", "tag", "version", "commit", "profile"] as const) {
        if (value[field] !== bundle[field]) problems.push(`$.${field}: receipt does not match the sealed bundle`)
      }
      if (value["manifest_sha256"] !== bundle["release_manifest_sha256"]) problems.push("$.manifest_sha256: receipt does not match the sealed manifest")
      if (value["bundle_digest"] !== bundle["bundle_digest"]) problems.push("$.bundle_digest: receipt does not match the sealed bundle digest")
      const expected = new Set<string>()
      if (Array.isArray(bundle["files"])) for (const entry of bundle["files"] as Record<string, unknown>[]) expected.add(`${String(entry["name"])}\u0000${String(entry["bytes"])}\u0000${String(entry["sha256"])}`)
      const observed = new Set<string>()
      for (const entry of receiptAssets) observed.add(`${String(entry["name"])}\u0000${String(entry["bytes"])}\u0000${String(entry["sha256"])}`)
      if (!sameSet(expected, observed)) problems.push("$.assets: receipt assets do not match the sealed bundle")
      const signature = plainObject(bundle["signing"]) ? bundle["signing"]["signature"] : null
      if (value["state"] === "verified" && typeof signature === "string" && !byName.has(signature)) problems.push("$.assets: verified receipt is missing the detached signature")
    }
  }
  return problems
}

/** Every problem with a publication receipt that must be verified and unretracted. */
export function checkVerifiedReceipt(value: unknown, options: ReleaseValidationOptions = {}): string[] {
  const problems = checkReceipt(value, options)
  if (plainObject(value) && value["state"] !== "verified") problems.push(`receipt state is ${JSON.stringify(value["state"])}; only a verified, unretracted receipt is pin-eligible`)
  return problems
}

/** Validate a release manifest and a sealed bundle as one identity, including exact canonical bytes and payload sets. */
export function checkReleaseAgainstBundle(release: unknown, bundle: unknown, options: ReleaseValidationOptions = {}): string[] {
  const problems = [...checkReleaseManifest(release, { asOf: options.asOf })]
  const bundleProblems = checkBundle(bundle, { asOf: options.asOf })
  problems.push(...bundleProblems)
  if (problems.length > 0 || !plainObject(release) || !plainObject(bundle)) return [...new Set(problems)]
  for (const field of ["repository", "tag", "version", "commit", "profile"]) {
    if (release[field] !== bundle[field]) problems.push(`$.${field}: release manifest and sealed bundle disagree`)
  }
  if (!jsonEqual(release["workflow"], bundle["workflow"])) problems.push("$.workflow: release manifest and sealed bundle disagree")
  const canonical = canonicalReleaseBytes(release)
  const canonicalSha = sha256Hex(canonical)
  const files = Array.isArray(bundle["files"]) ? (bundle["files"] as Record<string, unknown>[]) : []
  const releaseEntry = files.find((entry) => entry["name"] === "release.json")
  if (releaseEntry === undefined || bundle["release_manifest_sha256"] !== canonicalSha || releaseEntry["sha256"] !== canonicalSha || releaseEntry["bytes"] !== canonical.length) {
    problems.push("release.json canonical bytes and count do not match the sealed bundle manifest digest")
  }
  const bundlePayloads = new Map<string, string>()
  for (const entry of files) {
    if (["release.json", "SHA256SUMS", "SHA256SUMS.minisig"].includes(entry["name"] as string)) continue
    bundlePayloads.set(`${String(entry["name"])}\u0000${String(entry["bytes"])}\u0000${String(entry["sha256"])}`, String(entry["name"]))
  }
  const manifestFiles = new Set<string>()
  if (Array.isArray(release["files"])) for (const entry of release["files"] as Record<string, unknown>[]) manifestFiles.add(`${String(entry["name"])}\u0000${String(entry["bytes"])}\u0000${String(entry["sha256"])}`)
  if (!sameSet(new Set(bundlePayloads.keys()), manifestFiles)) problems.push("$.files: release manifest file list does not match the sealed payload files")
  const expectedDisposition = plainObject(release["signing"]) && release["signing"]["disposition"] === "minisign" ? "signed" : "exception"
  if (plainObject(bundle["signing"]) && bundle["signing"]["disposition"] !== expectedDisposition) problems.push("$.signing: release manifest and sealed bundle signing dispositions disagree")
  if (expectedDisposition === "exception" && !jsonEqual(plainObject(release["signing"]) ? release["signing"]["exception"] : null, plainObject(bundle["signing"]) ? bundle["signing"]["exception"] : null)) {
    problems.push("$.signing.exception: release manifest and sealed bundle exceptions disagree")
  }
  return [...new Set(problems)]
}

/** Every problem with the one-to-one staged dependency and publication receipt set. */
export function checkDependencyReceipts(dependencies: unknown, receipts: unknown, options: ReleaseValidationOptions = {}): string[] {
  if (!Array.isArray(dependencies) || !Array.isArray(receipts)) return ["dependencies and receipts must be lists"]
  const problems: string[] = []
  const validatedDependencies: Record<string, unknown>[] = []
  for (const [index, dependency] of dependencies.entries()) {
    const found = checkStagedDependency(dependency, `$.dependencies[${index}]`)
    problems.push(...found)
    if (found.length === 0 && plainObject(dependency)) validatedDependencies.push(dependency)
  }
  const validatedReceipts: Record<string, unknown>[] = []
  for (const [index, receipt] of receipts.entries()) {
    const found = checkReceipt(receipt, { asOf: options.asOf })
    problems.push(...found)
    if (found.length === 0 && plainObject(receipt)) validatedReceipts.push(receipt)
  }
  const dependencyRepositories = new Set<string>()
  for (const dependency of validatedDependencies) {
    const repository = String(dependency["repository"])
    if (dependencyRepositories.has(repository)) problems.push(`duplicate staged dependency for repository ${JSON.stringify(repository)}; one version line per repository at a time`)
    dependencyRepositories.add(repository)
  }
  const seenReceipts = new Set<string>()
  const receiptsByRepository = new Map<string, Record<string, unknown>>()
  for (const receipt of validatedReceipts) {
    const repository = String(receipt["repository"])
    if (seenReceipts.has(repository)) problems.push(`duplicate receipt for repository ${JSON.stringify(repository)}`)
    seenReceipts.add(repository)
    receiptsByRepository.set(repository, receipt)
  }
  for (const repository of [...seenReceipts].filter((name) => !dependencyRepositories.has(name)).sort()) problems.push(`unexpected publication receipt for repository ${JSON.stringify(repository)} with no staged dependency`)
  for (const dependency of validatedDependencies) {
    const repository = String(dependency["repository"])
    const receipt = receiptsByRepository.get(repository)
    if (receipt === undefined) {
      problems.push(`missing publication receipt for dependency ${JSON.stringify(repository)}`)
      continue
    }
    if (receipt["state"] !== "verified") problems.push(`receipt for dependency ${JSON.stringify(repository)} is ${JSON.stringify(receipt["state"])}, not verified and unretracted`)
    for (const field of ["tag", "version", "commit"] as const) if (receipt[field] !== dependency[field]) problems.push(`receipt for dependency ${JSON.stringify(repository)} has a mismatched ${field}`)
    if (receipt["manifest_sha256"] !== dependency["release_manifest_sha256"]) problems.push(`receipt for dependency ${JSON.stringify(repository)} has a mismatched manifest digest`)
    const expected = new Set<string>()
    if (Array.isArray(dependency["assets"])) for (const asset of dependency["assets"] as Record<string, unknown>[]) expected.add(`${String(asset["name"])}\u0000${String(asset["bytes"])}\u0000${String(asset["sha256"])}`)
    const observed = new Set<string>()
    if (Array.isArray(receipt["assets"])) for (const asset of receipt["assets"] as Record<string, unknown>[]) observed.add(`${String(asset["name"])}\u0000${String(asset["bytes"])}\u0000${String(asset["sha256"])}`)
    if (!sameSet(expected, observed)) problems.push(`receipt for dependency ${JSON.stringify(repository)} has mismatched assets`)
  }
  return problems
}

/** Parse a `SHA256SUMS` file: safe bare names, 64 lowercase hex digits, two spaces or a space and star, no duplicates. */
export function parseSha256Sums(text: string): SumsResult {
  if (typeof text !== "string") return { ok: false, problems: ["SHA256SUMS is not text"] }
  const problems: string[] = []
  const entries: SumsEntry[] = []
  const names = new Set<string>()
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line === "") continue
    const at = `SHA256SUMS line ${index + 1}`
    const match = /^([0-9a-f]{64}) [ *](.+)$/.exec(line)
    if (match === null) {
      problems.push(`${at} is not 64 lowercase hex digits, two spaces or a space and star, then a bare file name`)
      continue
    }
    const sha256 = match[1]!
    const name = match[2]!
    if (!isSafeName(name)) {
      problems.push(`${at} names ${JSON.stringify(name)}, which does not match a safe bare file name`)
      continue
    }
    if (names.has(name)) {
      problems.push(`${at} lists ${JSON.stringify(name)} again`)
      continue
    }
    names.add(name)
    entries.push({ name, sha256 })
  }
  if (entries.length === 0 && problems.length === 0) problems.push("SHA256SUMS lists no file")
  return problems.length === 0 ? { ok: true, entries } : { ok: false, problems }
}

/** Check a canonical staged pin's complete file map, release manifest and sums. */
export function checkStagedFiles(
  pin: unknown,
  files: Readonly<Record<string, ReleaseFileDigest>>,
  releaseManifest: unknown,
  sumsText: string | undefined,
  options: ReleaseValidationOptions = {},
): string[] {
  const problems = checkStagedDependency(pin)
  if (problems.length > 0) return problems
  const dependency = pin as StagedDependency
  const expected = new Map<string, ReleaseFileDigest>()
  for (const asset of dependency.assets) expected.set(asset.name, asset)
  for (const name of Object.keys(files).sort()) {
    if (!expected.has(name)) problems.push(`staged directory has unexpected file ${JSON.stringify(name)}`)
  }
  for (const [name, wanted] of expected) {
    const actual = files[name]
    if (actual === undefined) {
      problems.push(`staged directory is missing ${JSON.stringify(name)}`)
      continue
    }
    if (actual.bytes !== wanted.bytes) problems.push(`staged file ${JSON.stringify(name)} is ${actual.bytes} bytes, not ${wanted.bytes}`)
    if (actual.sha256 !== wanted.sha256) problems.push(`staged file ${JSON.stringify(name)} SHA-256 is ${actual.sha256}, not ${wanted.sha256}`)
  }
  const canonicalProblems = checkReleaseManifest(releaseManifest, {
    repository: dependency.repository,
    tag: dependency.tag,
    commit: dependency.commit,
    asOf: options.asOf,
  })
  problems.push(...canonicalProblems)
  if (canonicalProblems.length === 0 && plainObject(releaseManifest)) {
    if (releaseManifest["version"] !== dependency.version) problems.push(`release manifest version ${JSON.stringify(releaseManifest["version"])} is not ${JSON.stringify(dependency.version)}`)
    const canonical = canonicalReleaseBytes(releaseManifest)
    const canonicalSha = sha256Hex(canonical)
    if (canonicalSha !== dependency.release_manifest_sha256) problems.push("release.json canonical bytes do not match release_manifest_sha256")
    const releaseFile = files["release.json"]
    if (releaseFile !== undefined && (releaseFile.sha256 !== canonicalSha || releaseFile.bytes !== canonical.length)) problems.push("staged release.json is not the canonical release manifest bytes")
    const manifestFiles = new Map<string, ReleaseFileDigest>()
    if (Array.isArray(releaseManifest["files"])) {
      for (const entry of releaseManifest["files"] as Record<string, unknown>[]) {
        if (typeof entry["name"] === "string" && isInt(entry["bytes"]) && typeof entry["sha256"] === "string") manifestFiles.set(entry["name"], { name: entry["name"], bytes: entry["bytes"], sha256: entry["sha256"] })
      }
    }
    const payloads = dependency.assets.filter((asset) => asset.name !== "release.json" && asset.name !== "SHA256SUMS" && asset.name !== "SHA256SUMS.minisig")
    if (manifestFiles.size !== payloads.length) problems.push("release manifest file list does not match the staged payload assets")
    for (const payload of payloads) {
      const declared = manifestFiles.get(payload.name)
      if (declared === undefined) problems.push(`release manifest does not list payload ${payload.name}`)
      else if (declared.bytes !== payload.bytes || declared.sha256 !== payload.sha256) problems.push(`release manifest digest for ${payload.name} differs from the staged asset`)
    }
    for (const name of manifestFiles.keys()) {
      if (!payloads.some((payload) => payload.name === name)) problems.push(`release manifest lists ${name}, which is not a staged payload asset`)
    }
    if (sumsText === undefined) problems.push("staged directory is missing SHA256SUMS")
    else {
      const sumsAsset = expected.get("SHA256SUMS")
      const sumsBytes = Buffer.from(sumsText, "utf8")
      if (sumsAsset === undefined || sumsBytes.length !== sumsAsset.bytes || sha256Hex(sumsBytes) !== sumsAsset.sha256) {
        problems.push("SHA256SUMS bytes do not match the lock's SHA256SUMS asset digest")
      }
      const parsed = parseSha256Sums(sumsText)
      if (!parsed.ok) problems.push(...parsed.problems)
      else {
        const expectedNames = new Set<string>(["release.json", ...manifestFiles.keys()])
        const actualNames = new Set(parsed.entries.map((entry) => entry.name))
        for (const name of expectedNames) if (!actualNames.has(name)) problems.push(`SHA256SUMS does not cover ${name}`)
        for (const name of actualNames) if (!expectedNames.has(name)) problems.push(`SHA256SUMS lists ${name}, which is not a payload or release.json`)
        for (const entry of parsed.entries) {
          const actual = files[entry.name]
          if (actual === undefined) problems.push(`SHA256SUMS lists ${entry.name}, which is not staged`)
          else if (actual.sha256 !== entry.sha256) problems.push(`SHA256SUMS digest for ${entry.name} is ${entry.sha256}, not the staged ${actual.sha256}`)
        }
      }
    }
  }
  return [...new Set(problems)]
}

/** Check a staged directory against a canonical pin, exact file set, canonical manifest bytes and sums. */
export function verifyStagedDirectory(pin: unknown, directory: string, options: ReleaseValidationOptions = {}): string[] {
  const problems = checkStagedDependency(pin)
  if (problems.length > 0) return problems
  const dependency = pin as StagedDependency
  let entries: string[]
  try {
    entries = readdirSync(directory).sort()
  } catch (error) {
    return [`staged directory ${directory} is not readable: ${error instanceof Error ? error.message : String(error)}`]
  }
  const files: Record<string, ReleaseFileDigest> = {}
  const expected = new Map<string, ReleaseFileDigest>()
  for (const asset of dependency.assets) expected.set(asset.name, asset)
  for (const name of entries) {
    const path = join(directory, name)
    let stat
    try {
      stat = lstatSync(path)
    } catch (error) {
      problems.push(`staged entry ${JSON.stringify(name)} is not readable: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      problems.push(`staged entry ${JSON.stringify(name)} is not a regular file`)
      continue
    }
    if (!isSafeName(name)) {
      problems.push(`staged entry has unsafe name ${JSON.stringify(name)}`)
      continue
    }
    if (!expected.has(name)) {
      problems.push(`staged directory has unexpected file ${JSON.stringify(name)}`)
      continue
    }
    files[name] = fileDigest(path, name)
  }
  let releaseManifest: unknown
  try {
    const raw = readFileSync(join(directory, "release.json"))
    releaseManifest = JSON.parse(raw.toString("utf8"))
    if (plainObject(releaseManifest)) {
      const canonical = canonicalReleaseBytes(releaseManifest)
      if (!raw.equals(canonical)) problems.push("staged release.json is not the canonical UTF-8 release manifest bytes with one final newline")
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT")) {
      problems.push(`staged release.json is not readable JSON: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let sumsText: string | undefined
  try {
    sumsText = readFileSync(join(directory, "SHA256SUMS"), "utf8")
  } catch {
    // checkStagedFiles names the missing sums file.
  }
  problems.push(...checkStagedFiles(dependency, files, releaseManifest, sumsText, options))
  return [...new Set(problems)]
}

/** Build a canonical staged dependency pin from a directory with canonical release.json and sidecars. */
export function stagedLockFromDirectory(
  directory: string,
  identity?: { readonly repository?: string | undefined; readonly tag?: string | undefined; readonly version?: string | undefined; readonly commit?: string | undefined },
): StagedDependency {
  const manifestPath = join(directory, "release.json")
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  } catch (error) {
    throw new Error(`${directory} has no readable release.json: ${error instanceof Error ? error.message : String(error)}`)
  }
  const manifestProblems = checkReleaseManifest(manifest)
  if (manifestProblems.length > 0) throw new Error(`cannot stage release.json: ${manifestProblems.join("; ")}`)
  const record = manifest as ReleaseManifest
  if (identity?.repository !== undefined && identity.repository !== record.repository) throw new Error("staged repository does not match release.json")
  if (identity?.tag !== undefined && identity.tag !== record.tag) throw new Error("staged tag does not match release.json")
  if (identity?.version !== undefined && identity.version !== record.version) throw new Error("staged version does not match release.json")
  if (identity?.commit !== undefined && identity.commit !== record.commit) throw new Error("staged commit does not match release.json")
  const names = readdirSync(directory).sort()
  const assets: ReleaseFileDigest[] = []
  for (const name of names) {
    if (!isSafeName(name)) throw new Error(`${directory} has unsafe file name ${JSON.stringify(name)}`)
    const stat = lstatSync(join(directory, name))
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${join(directory, name)} is not a regular file`)
    assets.push(fileDigest(join(directory, name), name))
  }
  const manifestDigest = assets.find((asset) => asset.name === "release.json")
  if (manifestDigest === undefined) throw new Error(`${directory} has no release.json`)
  const pin: StagedDependency = {
    schema: STAGED_DEPENDENCY_SCHEMA,
    repository: record.repository,
    tag: record.tag,
    version: record.version,
    commit: record.commit,
    release_manifest_sha256: manifestDigest.sha256,
    assets,
  }
  const problems = verifyStagedDirectory(pin, directory)
  if (problems.length > 0) throw new Error(`cannot stage ${record.repository} ${record.tag}: ${problems.join("; ")}`)
  return pin
}
