/** The exact plain release tag line: `vX.Y.Z`, with no leading zeros and no prerelease suffix. */
export declare const RELEASE_TAG_PATTERN: RegExp;
/** The exact plain package version line: `X.Y.Z`, with no leading zeros and no prerelease suffix. */
export declare const RELEASE_VERSION_PATTERN: RegExp;
/** A full Git commit OID: 40 lowercase hexadecimal digits. */
export declare const COMMIT_OID_PATTERN: RegExp;
/** A bare SHA-256 digest: 64 lowercase hexadecimal digits. */
export declare const SHA256_PATTERN: RegExp;
/** The closed schema identifiers accepted by the shared release contract. */
export declare const STAGED_DEPENDENCY_SCHEMA: "staged-dependency.v1";
export declare const RELEASE_SCHEMA: "release.v1";
export declare const BUNDLE_SCHEMA: "sealed-bundle.v1";
export declare const RECEIPT_SCHEMA: "publication-receipt.v1";
/** The six canonical release profiles. */
export declare const RELEASE_PROFILES: readonly ["contract", "plugin", "service", "platform", "app", "tool"];
export type ReleaseProfile = (typeof RELEASE_PROFILES)[number];
/** The file roles a release manifest may declare. */
export declare const FILE_ROLES: readonly ["payload", "schema", "vectors", "acceptance", "rejection", "tarball", "module", "conformance", "coverage", "evaluation", "native", "provenance", "sbom", "binary", "installer", "signature", "package", "compatibility", "generator"];
export type FileRole = (typeof FILE_ROLES)[number];
/** One plain release, in both spellings, with its canonical decimal major, minor and patch digits. */
export interface ReleaseVersion {
    readonly tag: string;
    readonly version: string;
    readonly major: string;
    readonly minor: string;
    readonly patch: string;
}
/** One released file by safe bare name, byte length and lowercase SHA-256 hex digest. */
export interface ReleaseFileDigest {
    readonly name: string;
    readonly bytes: number;
    readonly sha256: string;
}
/** One release manifest payload file with its role and target. */
export interface ReleaseManifestFile extends ReleaseFileDigest {
    readonly role: FileRole;
    readonly target: string;
}
/** The canonical `release.v1` manifest. */
export interface ReleaseManifest {
    readonly schema: typeof RELEASE_SCHEMA;
    readonly repository: string;
    readonly tag: string;
    readonly version: string;
    readonly commit: string;
    readonly profile: ReleaseProfile;
    readonly channel: "release";
    readonly workflow: {
        readonly repository: string;
        readonly path: string;
        readonly commit: string;
    };
    readonly version_source: {
        readonly file: string;
        readonly field: string;
    };
    readonly build: {
        readonly toolchain: readonly string[];
        readonly provenance: {
            readonly run_id: number;
            readonly attempt: number;
        };
    };
    readonly signing: {
        readonly disposition: "minisign" | "exception";
        readonly exception: ReleaseSigningException | null;
    };
    readonly notes: {
        readonly features: readonly string[];
        readonly fixes: readonly string[];
        readonly breaks: readonly string[];
        readonly migration: readonly string[];
    };
    readonly checks: readonly ReleaseCheckEvidence[];
    readonly targets: readonly string[];
    readonly files: readonly ReleaseManifestFile[];
    readonly images: readonly ReleaseImage[];
    readonly dependencies: readonly {
        readonly name: string;
        readonly version: string;
    }[];
    readonly sbom: ReleaseSbom | null;
    readonly pack_digest: string | null;
}
/** A reviewed signing exception inside a release manifest or sealed bundle. */
export interface ReleaseSigningException {
    readonly id: string;
    readonly owner: string;
    readonly reason: string;
    readonly expires: string;
}
/** One independent candidate-check evidence row. */
export interface ReleaseCheckEvidence {
    readonly name: string;
    readonly issuer: string;
    readonly category: string;
    readonly conclusion: string;
    readonly run_id: number;
    readonly attempt: number;
}
/** One immutable image pin. */
export interface ReleaseImage {
    readonly target: string;
    readonly name: string;
    readonly digest: string;
}
/** One CycloneDX SBOM summary inside a release manifest. */
export interface ReleaseSbom {
    readonly file: string;
    readonly bom_format: "CycloneDX";
    readonly spec_version: "1.4" | "1.5" | "1.6";
    readonly components: readonly {
        readonly type: string;
        readonly name: string;
        readonly version: string;
    }[];
}
/** The canonical staged dependency lock. */
export interface StagedDependency {
    readonly schema: typeof STAGED_DEPENDENCY_SCHEMA;
    readonly repository: string;
    readonly tag: string;
    readonly version: string;
    readonly commit: string;
    readonly release_manifest_sha256: string;
    readonly assets: readonly ReleaseFileDigest[];
}
/** The canonical sealed bundle. */
export interface SealedBundle {
    readonly schema: typeof BUNDLE_SCHEMA;
    readonly repository: string;
    readonly tag: string;
    readonly version: string;
    readonly commit: string;
    readonly profile: ReleaseProfile;
    readonly channel: "release";
    readonly workflow: {
        readonly repository: string;
        readonly path: string;
        readonly commit: string;
    };
    readonly release_manifest_sha256: string;
    readonly files: readonly ReleaseFileDigest[];
    readonly bundle_digest: string;
    readonly signing: {
        readonly disposition: "signed" | "exception";
        readonly signature: string | null;
        readonly exception: ReleaseSigningException | null;
    };
}
/** One published Release asset in a publication receipt. */
export interface ReceiptAsset extends ReleaseFileDigest {
    readonly id: number;
}
/** The canonical publication receipt. */
export interface PublicationReceipt {
    readonly schema: typeof RECEIPT_SCHEMA;
    readonly repository: string;
    readonly tag: string;
    readonly version: string;
    readonly commit: string;
    readonly profile: ReleaseProfile;
    readonly tag_object: string;
    readonly release: {
        readonly id: number;
        readonly tag: string;
        readonly draft: false;
        readonly prerelease: false;
        readonly latest: boolean;
    };
    readonly manifest_sha256: string;
    readonly bundle_digest: string;
    readonly assets: readonly ReceiptAsset[];
    readonly state: "verified" | "quarantined" | "retracted";
    readonly verified_at: string;
    readonly verifier: string;
}
/** The canonical profile policy record. */
export interface ReleaseProfileRecord {
    readonly schema: "release-profile.v1";
    readonly profile: ReleaseProfile;
    readonly required_roles: readonly FileRole[];
    readonly per_target_required: readonly FileRole[];
    readonly per_target_any: readonly (readonly string[])[];
    readonly requires_sbom: boolean;
    readonly requires_conformance: boolean;
    readonly allows_images: boolean;
    readonly conformance_name: string | null;
    readonly required_checks: readonly string[];
}
/** One parsed `SHA256SUMS` line. */
export interface SumsEntry {
    readonly name: string;
    readonly sha256: string;
}
/** A parsed sums file, or every problem with it. */
export type SumsResult = {
    readonly ok: true;
    readonly entries: readonly SumsEntry[];
} | {
    readonly ok: false;
    readonly problems: readonly string[];
};
/** Options for release, bundle and receipt validation. */
export interface ReleaseValidationOptions {
    readonly inventory?: unknown;
    readonly asOf?: string | undefined;
    readonly bundle?: unknown;
}
/** Read a plain release tag (`vX.Y.Z`), or undefined for any other string. */
export declare function parseReleaseTag(value: unknown): ReleaseVersion | undefined;
/** Read a plain release package version (`X.Y.Z`), or undefined for any other string. */
export declare function parseReleaseVersion(value: unknown): ReleaseVersion | undefined;
/** Whether a value is an exact plain release tag (`vX.Y.Z`). */
export declare function isReleaseTag(value: unknown): value is string;
/** Whether a value is an exact plain release package version (`X.Y.Z`). */
export declare function isReleaseVersion(value: unknown): value is string;
/** The exact tag (`vX.Y.Z`) for a plain package version (`X.Y.Z`). Throws for an invalid version. */
export declare function releaseTagOf(version: string): string;
/** The exact version (`X.Y.Z`) for a plain release tag (`vX.Y.Z`). Throws for an invalid tag. */
export declare function releaseVersionOf(tag: string): string;
/** The canonical decimal patch digits of either spelling. Throws for an invalid value. */
export declare function releasePatchOf(value: string): string;
/** Numeric comparison of two plain release tags: negative, zero or positive. Throws for a malformed tag. */
export declare function compareReleaseTags(left: string, right: string): number;
/** Every problem with a tag and version pair, with the canonical grammar wording; none when `tag === "v" + version`. */
export declare function checkReleasePair(tag: unknown, version: unknown): string[];
/** Whether a value is a safe canonical release file or target name. */
export declare function isSafeReleaseName(value: unknown): value is string;
/** The bare lowercase SHA-256 hex digest of bytes or UTF-8 text. */
export declare function sha256Hex(data: Uint8Array | string): string;
/** The digest of one file on disk, optionally under another bare display name. */
export declare function fileDigest(path: string, name?: string): ReleaseFileDigest;
/** The problems with one canonical file digest record, one sentence each. */
export declare function checkFileDigest(value: unknown, what?: string, options?: {
    readonly role?: boolean | undefined;
}): string[];
/** The exact canonical UTF-8 bytes of `release.json`, including one final newline. */
export declare function canonicalReleaseBytes(manifest: unknown): Buffer;
/** The SHA-256 of the canonical `release.json` bytes. */
export declare function canonicalReleaseSha256(manifest: unknown): string;
/** The canonical sorted bundle list of file names, lengths and digests. */
export declare function canonicalBundleList(files: readonly ReleaseFileDigest[]): ReleaseFileDigest[];
/** The bundle digest: SHA-256 over the canonical sorted JSON list of names, lengths and digests. */
export declare function bundleDigest(files: readonly ReleaseFileDigest[]): string;
/** Every problem with a canonical release-profile policy record. */
export declare function checkReleaseProfile(value: unknown): string[];
/** Every problem with the canonical authoritative inventory document. */
export declare function checkInventory(value: unknown): string[];
/** Every problem with a canonical `release.v1` manifest, optionally checked against an inventory and an as-of date. */
export declare function checkReleaseManifest(value: unknown, options?: ReleaseValidationOptions & {
    readonly repository?: string | undefined;
    readonly tag?: string | undefined;
    readonly commit?: string | undefined;
    readonly profile?: ReleaseProfile | undefined;
}): string[];
/** Every problem with a canonical `staged-dependency.v1` lock. */
export declare function checkStagedDependency(value: unknown, what?: string): string[];
/** Every problem with a canonical `sealed-bundle.v1` document. */
export declare function checkBundle(value: unknown, options?: ReleaseValidationOptions): string[];
/** Every problem with a canonical `publication-receipt.v1` document, optionally against a sealed bundle. */
export declare function checkReceipt(value: unknown, options?: ReleaseValidationOptions): string[];
/** Every problem with a publication receipt that must be verified and unretracted. */
export declare function checkVerifiedReceipt(value: unknown, options?: ReleaseValidationOptions): string[];
/** Validate a release manifest and a sealed bundle as one identity, including exact canonical bytes and payload sets. */
export declare function checkReleaseAgainstBundle(release: unknown, bundle: unknown, options?: ReleaseValidationOptions): string[];
/** Every problem with the one-to-one staged dependency and publication receipt set. */
export declare function checkDependencyReceipts(dependencies: unknown, receipts: unknown, options?: ReleaseValidationOptions): string[];
/** Parse a `SHA256SUMS` file: safe bare names, 64 lowercase hex digits, two spaces or a space and star, no duplicates. */
export declare function parseSha256Sums(text: string): SumsResult;
/** Check a canonical staged pin's complete file map, release manifest and sums. */
export declare function checkStagedFiles(pin: unknown, files: Readonly<Record<string, ReleaseFileDigest>>, releaseManifest: unknown, sumsText: string | undefined, options?: ReleaseValidationOptions): string[];
/** Check a staged directory against a canonical pin, exact file set, canonical manifest bytes and sums. */
export declare function verifyStagedDirectory(pin: unknown, directory: string, options?: ReleaseValidationOptions): string[];
/** Build a canonical staged dependency pin from a directory with canonical release.json and sidecars. */
export declare function stagedLockFromDirectory(directory: string, identity?: {
    readonly repository?: string | undefined;
    readonly tag?: string | undefined;
    readonly version?: string | undefined;
    readonly commit?: string | undefined;
}): StagedDependency;
