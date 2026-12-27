/**
 * `read-policy`: the frozen v2 read authority policy (contract C1 and C2).
 *
 * This module is independent of the v2 `capabilities` schema declaration. It reads a frozen structural source
 * declaration, host-verified authority evidence and a host authority adapter, and decides one read:
 *
 * 1. the source has an explicit classification, category, operations and cost; a shared destination needs an explicit
 *    non-personal source and audience authority;
 * 2. a restricted grant and every request selection are normalised with one canonical form: only declared independent
 *    static set dimensions accept subsets, dynamic and opaque dimensions require exact equality, and omission inherits
 *    the full grant;
 * 3. read-time params resolve only through trusted host context and every resource or opaque param is constrained by
 *    the grant or a host-verified capability;
 * 4. the current host evidence is resolved before dispatch, on a cache hit, before delivery, before a cursor commit and
 *    on direct ingest. Evidence never comes from caller JSON: it is returned by the host authority adapter for every
 *    checkpoint and compared with the preflight plan;
 * 5. cache keys and cursor bindings include the binding id and revision, consent hash, package and manifest hashes,
 *    canonical selection, tenant, destination, verified account/identity and feed parameters.
 *
 * The module has no provider or SDK access. `fixtures/v2/reads/` holds shared positive and negative vectors for
 * cross-language consumers. The final join with #228 supplies the v2 schema fields consumed by the frozen interface.
 */
import { createHash, randomBytes } from "node:crypto"
import { canonicalJson } from "./manifest/canonical.ts"
import { MAX_BYTES_LIMIT, type Cost } from "./manifest/types.ts"
import { MAX_CURSOR_LENGTH } from "./cursor.ts"
import { hashProblem, isPlainObject, surrogateProblem, textProblem } from "./grant/text.ts"
import { amountMicros, costProblems } from "./internal/cost.ts"
import { errorCodeOf } from "./internal/events.ts"
import { failure, failureFromError, type ReadFailure } from "./internal/failure.ts"
import { readInputCollisionProblems } from "./internal/read-policy-input.ts"
import { checkReportedUsage, noRetryPaidFailure, OVER_BOUND_USAGE_NEXT, UNMEASURED_USAGE_NEXT } from "./internal/read-usage.ts"
import { ME, resolveParams, type ParamsContext } from "./params.ts"

/** The frozen read policy wire version. */
export const READ_POLICY_VERSION = 2 as const

/** The cursor binding version for a v2 read policy cursor record. */
export const READ_POLICY_CURSOR_VERSION = 1 as const

/** The cache partition version for a v2 read policy cache key. */
export const READ_POLICY_CACHE_VERSION = 1 as const

const MAX_JSON_DEPTH = 32
const SCOPE_KEY = /^[a-z][a-z0-9_]{0,31}$/
const SOURCE_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/
const METHOD_NAME = /^(?:[a-z][a-z0-9_]*|mcp:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}|\*))$/
const OPERATION = /^[A-Za-z][A-Za-z0-9._-]{0,199}$/
const RESERVED_PARAMS = new Set(["account", "scope"])

/** A checked read-policy value, or a read failure in the contract's sentence form. */
export type PolicyResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly failure: ReadFailure }

const ok = <T>(value: T): PolicyResult<T> => ({ ok: true, value })
const refuse = <T>(code: Parameters<typeof failure>[0], what: string, next: string): PolicyResult<T> => ({ ok: false, failure: failure(code, what, next) })

/** One declared scope key. */
export interface ReadPolicyScopeKey {
  /** The key a person confirms, such as `channels` or `query`. */
  readonly key: string
  /** `set`: a non-empty list of exact strings; `scalar`: one JSON scalar; `opaque`: any JSON value. */
  readonly kind: "set" | "scalar" | "opaque"
  /** Only on a set: true declares an independent dimension where a request may narrow within the grant. */
  readonly independent?: boolean | undefined
  /** True when membership can change over time; dynamic dimensions require exact equality. */
  readonly dynamic?: boolean | undefined
  /** Published cardinality of a set or array. */
  readonly cardinality?: { readonly min?: number | undefined; readonly max?: number | undefined } | undefined
  /** Published default value; omission of a request selection still inherits the grant. */
  readonly default?: unknown
  /** Human meaning shown at consent. */
  readonly describe: string
}

/** The filters a source declares. Absent: only whole-source consent is possible. */
export interface ReadPolicyScope {
  readonly describe: string
  readonly keys: readonly ReadPolicyScopeKey[]
  readonly suggest?: { readonly method: string; readonly operations?: readonly string[] | undefined } | undefined
}

/** How a read-time param is authorised. */
export type ReadPolicyParamBinding =
  | { readonly kind: "scope"; readonly key: string }
  | { readonly kind: "trusted" }
  | { readonly kind: "authority"; readonly capability: string }

/** One snapshot param in the frozen v2 read declaration. */
export interface ReadPolicyParam {
  /** JSON Schema 2020-12 of the resolved value. */
  readonly schema: Readonly<Record<string, unknown>>
  readonly relative?: boolean | undefined
  readonly me?: boolean | undefined
  readonly required?: boolean | readonly string[] | undefined
  readonly describe?: string | undefined
  readonly default?: unknown
  readonly binding: ReadPolicyParamBinding
}

/** The frozen v2 source fields the read policy reads. */
export interface ReadPolicySource {
  readonly id: string
  readonly kind: "events" | "snapshot"
  readonly method: string
  readonly input?: Readonly<Record<string, unknown>> | undefined
  /** Required in v2; a missing value is not inferred. */
  readonly private: boolean
  /** Required in v2; the policy never infers a category from ids or labels. */
  readonly category: string
  /** Provider operations the source may assert; non-empty. */
  readonly operations: readonly string[]
  /** Required cost declaration: free states no units, billed states priced units, metered may omit units (unknown price). */
  readonly cost: Cost
  readonly maxBytes?: number | undefined
  readonly scope?: ReadPolicyScope | undefined
  readonly params?: Readonly<Record<string, ReadPolicyParam>> | undefined
  readonly signals?: readonly string[] | undefined
  readonly reads?: string | undefined
  readonly output?: string | undefined
  readonly thumbnails?: true | undefined
  readonly details?: readonly { readonly id: string; readonly method: string }[] | undefined
}

/** A persisted grant selection: discriminated whole-source or restricted selection. */
export type ReadPolicySelection =
  | { readonly kind: "whole" }
  | { readonly kind: "restricted"; readonly values: Readonly<Record<string, unknown>> }

/** Where a read delivers. The host authenticates the destination and its audience authority. */
export interface ReadPolicyDestination {
  readonly id: string
  readonly kind: "personal" | "shared" | "unknown"
  readonly authorized: boolean
  readonly audiences?: readonly string[]
}

/** Verified identity evidence, when the account has one. Exact issuer and subject bytes are preserved. */
export interface ReadVerifiedIdentity {
  readonly issuer: string
  readonly subject: string
}

/** One measured count per declared price unit. */
export interface ReadCostUnitCount {
  /** The declared unit name, such as `call` or `company`. */
  readonly per: string
  /** The authoritative measured count, a non-negative integer within the safe range. */
  readonly count: number
}

/**
 * A cost amount the host can enforce: exact USD micros, exact decimal USD, or measured unit counts converted through
 * the source's declared price units. Anything that cannot convert exactly to whole USD micros is refused.
 */
export type ReadCostAmount =
  | { readonly usd_micros: number }
  | { readonly usd: number }
  | { readonly units: readonly ReadCostUnitCount[] }

/** The authenticated host-authorised bound for one paid read and the current host ceiling. */
export interface ReadCostAuthority {
  readonly bound: ReadCostAmount
  readonly ceiling: ReadCostAmount
}

/** Exact checked USD micros for one completed paid read. */
export interface ReadCostUsage {
  readonly usd_micros: number
}

/** Host-authenticated exact total measured usage for one exact read invocation. */
export interface ReadAuthenticatedUsage extends ReadCostUsage {
  /** The exact invocation the host verified this total for. */
  readonly invocationId: string
}

/** Measured usage reported by a completed read: an authoritative USD amount, declared unit counts, or both. */
export interface ReadMeasuredUsage {
  readonly usd_micros?: number
  readonly usd?: number
  readonly units?: readonly ReadCostUnitCount[]
}

/** The current host-verified read authority. Never assembled from caller JSON. */
export interface ReadAuthorityBinding {
  readonly principal: string
  readonly consumer: string
  readonly tenant: string
  readonly destination: ReadPolicyDestination
  readonly bindingId: string
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly source: string
  readonly account: string
  readonly credentialId?: string
  readonly ownerId?: string | undefined
  readonly identity?: ReadVerifiedIdentity
  readonly manifestHash: string
  readonly consentHash: string
  readonly packageHash: string
  readonly grantId: string
  readonly grantRevision: number
  readonly selection: ReadPolicySelection
  /** Paid reads only: the host-authorised bound and current ceiling, normalised to exact USD micros. */
  readonly cost?: ReadCostAuthority | undefined
  /** Paid reads only: authenticated host-verified exact usage for the queried invocation. */
  readonly usage?: ReadAuthenticatedUsage | undefined
  readonly expiresAt?: string
  readonly revoked?: boolean
  readonly disabled?: boolean
  readonly feedParameters?: Readonly<Record<string, unknown>>
  readonly authorities?: readonly string[]
  /** Host-verified exact values for authority-bound params, keyed by the manifest param name. */
  readonly authorisedParams?: Readonly<Record<string, unknown>>
}

/** The bindings a later checkpoint must still match. */
export interface ReadAuthorityExpectation {
  readonly principal: string
  readonly consumer: string
  readonly tenant: string
  readonly destination: ReadPolicyDestination
  readonly bindingId: string
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly source: string
  readonly account: string
  readonly credentialId?: string
  readonly ownerId?: string | undefined
  readonly identity?: ReadVerifiedIdentity
  readonly manifestHash: string
  readonly consentHash: string
  readonly packageHash: string
  readonly grantId: string
  readonly grantRevision: number
  readonly selection: ReadPolicySelection
  /** Paid reads only: the checked bound and ceiling that later checkpoints must still match. */
  readonly cost?: ReadCostAuthority | undefined
  readonly feedParameters?: Readonly<Record<string, unknown>>
  readonly authorities?: readonly string[]
  readonly authorisedParams?: Readonly<Record<string, unknown>>
}

/** Which boundary asks the host for current evidence. */
export type ReadPolicyCheckpoint = "preflight" | "dispatch" | "cache" | "delivery" | "cursor" | "direct"

/** What the host authority resolver receives. It uses its authenticated transport context for identity and tenant. */
export interface ReadAuthorityQuery {
  readonly check: ReadPolicyCheckpoint
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly manifestHash: string
  /** Current installed consent projection hash, when the caller has it. */
  readonly consentHash?: string | undefined
  readonly consumer: string
  readonly source: string
  readonly account: string
  readonly grantId: string
  readonly destinationId?: string
  readonly expected?: ReadAuthorityExpectation
  readonly provenance?: string
  /** Direct ingest binding evidence: the persisted active binding and exact resolved request. */
  readonly binding?: {
    readonly bindingId: string
    readonly grantId: string
    readonly grantRevision: number
    readonly consentHash: string
  }
  /** Exact applied canonical selection. Preflight includes it when known before lookup; later checks always do. */
  readonly selection?: ReadPolicySelection
  /** Immutable resolved params, including published defaults, relative times and trusted `$me` values. */
  readonly params?: Readonly<Record<string, unknown>>
  /** Immutable resolved request feed, such as since, limit, cursor, thumbnails and pick. */
  readonly feed?: Readonly<Record<string, unknown>>
  /** Immutable fixed source input that selects the source. */
  readonly sourceInput?: Readonly<Record<string, unknown>>
  readonly bindingHash?: string
  readonly provenanceDigest?: string
  readonly pageDigest?: string
  readonly accountDigest?: string
  readonly cacheKey?: string
  readonly cursor?: string
  /** Exact paid invocation sent to the trusted transport at dispatch and later checkpoints. */
  readonly invocationId?: string
  /** When set, the evidence must include authenticated exact usage for this exact invocation. */
  readonly usageInvocationId?: string
}

/** The host resolver's answer: current verified evidence, or a coded refusal. */
export type ReadAuthorityResult =
  | { readonly ok: true; readonly evidence: ReadAuthorityBinding }
  | { readonly ok: false; readonly code?: string; readonly what?: string; readonly next?: string }

/** The trusted server-side authority source. Every call resolves current state; no naked revision or identity is proof. */
export interface ReadAuthorityHost {
  resolve(query: ReadAuthorityQuery): Promise<ReadAuthorityResult>
  /** Optional trusted host clock; when absent each authority checkpoint uses a fresh local time. */
  now?(): Date | number
}

/** The trusted server-side policy attachment a read host provides. Caller request JSON never supplies these fields. */
export interface ReadPolicyHost {
  readonly authority: ReadAuthorityHost
  /** Optional compatibility metadata; may only exactly restate manifest-declared scope and paramBindings. */
  readonly metadata?:
    | ReadPolicyCompileMetadata
    | ((source: ReadPolicyManifestSource) => ReadPolicyCompileMetadata | undefined)
    | undefined
}

/** The frozen v2 input to `beginReadPolicy`. */
export interface ReadPolicyRequest {
  readonly source: ReadPolicySource
  readonly authority: ReadAuthorityHost
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly manifestHash: string
  /** The current installed consent projection hash, when the host has it. */
  readonly consentHash?: string | undefined
  readonly consumer: string
  readonly account: string
  readonly grantId: string
  readonly destinationId?: string
  /** Omitted inherits the full grant selection. Explicit `{}` is refused. */
  readonly selection?: unknown
  readonly params?: Readonly<Record<string, unknown>>
  readonly context: ParamsContext
  /** Resolved request fields for cache partitioning, such as since, limit and thumbnails. */
  readonly feed?: Readonly<Record<string, unknown>>
}

/**
 * The request-side v2 policy attachment on `ReadRequest`. It carries only request choices; the authority resolver and
 * reviewed source metadata are trusted server-side fields on `ReadHost.policy`, never caller JSON.
 */
export interface ReadPolicyAttachment {
  readonly grantId: string
  readonly destinationId?: string
  readonly selection?: unknown
  /** Stored opaque cursor record; required when a v2 events request supplies a cursor. */
  readonly cursor?: ReadCursorRecord
}

/** The installed v2 manifest source shape `compileReadPolicySource` reads. */
export interface ReadPolicyManifestSource {
  readonly id: string
  readonly kind: "events" | "snapshot"
  readonly method: string
  readonly input?: Readonly<Record<string, unknown>> | undefined
  readonly private: boolean
  readonly category: string
  readonly operations: readonly string[]
  readonly cost: Cost
  readonly maxBytes?: number | undefined
  readonly scope?:
    | {
        readonly keys: readonly (string | ReadPolicyScopeKey)[]
        readonly describe: string
        readonly suggest?: { readonly method: string; readonly operations?: readonly string[] | undefined } | undefined
      }
    | undefined
  readonly params?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined
  readonly signals?: readonly string[] | undefined
  readonly reads?: string | undefined
  readonly output?: string | undefined
  readonly thumbnails?: true | undefined
  readonly details?: readonly { readonly id: string; readonly method: string }[] | undefined
}

/** Compatibility metadata the compiler accepts only as an exact restatement of manifest-declared semantics. */
export interface ReadPolicyCompileMetadata {
  readonly scope?: ReadPolicyScope | undefined
  readonly paramBindings?: Readonly<Record<string, ReadPolicyParamBinding>> | undefined
}

/** A cursor binding for one exact v2 read binding and selection. */
export interface ReadCursorBinding {
  readonly policyVersion: typeof READ_POLICY_VERSION
  readonly cursorVersion: typeof READ_POLICY_CURSOR_VERSION
  readonly bindingId: string
  readonly grantId: string
  readonly grantRevision: number
  readonly consentHash: string
  readonly manifestHash: string
  readonly packageHash: string
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly source: string
  readonly account: string
  readonly credentialId?: string
  readonly ownerId?: string | undefined
  readonly identity?: ReadVerifiedIdentity
  readonly principal: string
  readonly consumer: string
  readonly tenant: string
  readonly destinationId: string
  readonly selection: ReadPolicySelection
  readonly feedParameters: Readonly<Record<string, unknown>>
  readonly sourceInput: Readonly<Record<string, unknown>>
}

/** The persisted metadata beside an opaque plugin cursor. */
export interface ReadCursorRecord {
  /** The plugin's opaque cursor string, never parsed by the policy. */
  readonly cursor: string
  /** The binding hash this cursor was issued under. */
  readonly bindingHash: string
  /** Optional owner identifier bound to this cursor. */
  readonly ownerId?: string | undefined
  /** Optional cursor expiry, ISO 8601. */
  readonly expiresAt?: string
}

/** The preflight plan every later checkpoint rechecks. */
export interface ReadPolicyPlan {
  readonly policyVersion: typeof READ_POLICY_VERSION
  readonly source: ReadPolicySource
  readonly plugin: string
  readonly package: string
  readonly version: string
  readonly manifestHash: string
  readonly consentHash: string
  readonly packageHash: string
  readonly principal: string
  readonly consumer: string
  readonly tenant: string
  readonly destination: ReadPolicyDestination
  readonly bindingId: string
  readonly sourceId: string
  readonly account: string
  readonly credentialId?: string
  readonly ownerId?: string | undefined
  readonly identity?: ReadVerifiedIdentity
  readonly grantId: string
  readonly grantRevision: number
  readonly grantSelection: ReadPolicySelection
  readonly selection: ReadPolicySelection
  readonly cost?: ReadCostAuthority | undefined
  readonly params: Readonly<Record<string, unknown>>
  readonly feed: Readonly<Record<string, unknown>>
  readonly feedParameters: Readonly<Record<string, unknown>>
  readonly sourceInput: Readonly<Record<string, unknown>>
  readonly authorities: readonly string[]
  readonly authorisedParams: Readonly<Record<string, unknown>>
  readonly expiresAt?: string
  readonly issuedAt: string
  /** Unique id of this exact read invocation; host usage evidence must echo it. */
  readonly invocationId: string
  /** Set on a checkpoint result after host-authenticated usage verification. */
  readonly usage?: ReadAuthenticatedUsage | undefined
  readonly cacheKey: string
  readonly cursorBinding: ReadCursorBinding
  readonly cursorBindingHash: string
  readonly requestDigest: string
}

/** A direct page's claim to belong to one approved binding; the host provenance is still required. */
export interface DirectIngestRequest extends Omit<ReadPolicyRequest, "selection"> {
  readonly provenance: string
  readonly binding: {
    readonly bindingId: string
    readonly grantId: string
    readonly grantRevision: number
    readonly consentHash: string
    readonly selection?: unknown
  }
  /** The actual page being ingested; its exact canonical page and account digests bind the provenance. */
  readonly page: unknown
  /** A caller's page account is only compared after the host evidence; it is never proof. */
  readonly pageAccount?: string
}

/** True unless a source is explicitly classified non-personal. Old/unclassified data is treated as personal. */
export function sourceIsPersonal(source: { readonly private?: unknown }): boolean {
  return source.private !== false
}

const keyOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0)

/**
 * Compile an installed v2 manifest source into the frozen read-policy interface. The manifest itself publishes the
 * classification, category, operations, cost, fixed input, scope descriptors and param bindings; those declarations
 * are part of the reviewed manifest and consent hash. A bare scope key is the shorthand for an exact non-independent
 * set. `metadata` is kept only for API compatibility: it may repeat the manifest declaration exactly as a no-op, but
 * it cannot add, rename, change or widen scope or param policy.
 */
export function compileReadPolicySource(source: ReadPolicyManifestSource, metadata: ReadPolicyCompileMetadata = {}): PolicyResult<ReadPolicySource> {
  if (!isPlainObject(source)) return refuse("SCHEMA_VIOLATION", "the manifest source must be an object", "Fix the source declaration.")
  if (!isPlainObject(metadata)) return refuse("SCHEMA_VIOLATION", "the read-policy metadata must be an object", "Pass only an exact restatement of manifest scope and paramBindings, if any.")
  const meta = metadata as ReadPolicyCompileMetadata
  for (const key of Object.keys(meta)) {
    if (key !== "scope" && key !== "paramBindings") {
      return refuse("SCHEMA_VIOLATION", `read-policy metadata.${key} is not a metadata field`, "Pass only an exact restatement of manifest scope and paramBindings, if any.")
    }
  }
  if (meta.paramBindings !== undefined && !isPlainObject(meta.paramBindings)) {
    return refuse("SCHEMA_VIOLATION", "read-policy metadata.paramBindings must be an object", "Restate only the manifest's declared param bindings.")
  }
  if (!Array.isArray(source.operations)) return refuse("SCHEMA_VIOLATION", "source.operations must be a non-empty list", "Fix the source declaration.")
  const costIssues = costProblems(source.cost, "source.cost")
  if (costIssues.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(costIssues), "Fix the source cost declaration.")
  if (source.input !== undefined && !isPlainObject(source.input)) return refuse("SCHEMA_VIOLATION", "source.input must be an object", "Fix the source declaration.")
  if (source.params !== undefined && !isPlainObject(source.params)) return refuse("SCHEMA_VIOLATION", "source.params must be an object", "Fix the source declaration.")
  const scope = source.scope
  let compiledScope: ReadPolicyScope | undefined
  if (scope !== undefined) {
    if (!isPlainObject(scope) || !Array.isArray(scope.keys) || scope.keys.length === 0) {
      return refuse("SCHEMA_VIOLATION", "source.scope must declare keys and describe", "Fix the source declaration.")
    }
    const declaredKeys = scope.keys.map((entry) => (typeof entry === "string" ? entry : isPlainObject(entry) && typeof entry.key === "string" ? entry.key : undefined))
    if (declaredKeys.some((key) => key === undefined)) return refuse("SCHEMA_VIOLATION", "source.scope keys must be names or key descriptors", "Fix the source declaration.")
    const keySet = new Set(declaredKeys as string[])
    if (keySet.size !== declaredKeys.length) return refuse("SCHEMA_VIOLATION", "source.scope repeats a key", "Declare each source scope key once.")
    const keys: ReadPolicyScopeKey[] = []
    for (const entry of scope.keys) {
      if (typeof entry === "string") {
        keys.push({ key: entry, kind: "set", independent: false, dynamic: false, describe: scope.describe })
      } else {
        keys.push(structuredClone(entry))
      }
    }
    compiledScope = { describe: scope.describe, keys, ...(scope.suggest === undefined ? {} : { suggest: scope.suggest }) }
    const scopeIssue = scopeProblems(compiledScope)
    if (scopeIssue.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(scopeIssue), "Fix the source scope declaration.")
  }
  if (meta.scope !== undefined) {
    if (compiledScope === undefined) {
      return refuse("SCHEMA_VIOLATION", "scope metadata cannot add a scope the manifest does not declare", "Declare the scope in the manifest before reading it.")
    }
    const problems = scopeProblems(meta.scope)
    if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the scope metadata.")
    if (canonicalJson(meta.scope) !== canonicalJson(compiledScope)) {
      return refuse("SCHEMA_VIOLATION", "scope metadata cannot add or change manifest-declared scope semantics", "Declare scope descriptors in the manifest instead of metadata.")
    }
  }
  return compileWith(source, compiledScope, meta)
}

function compileWith(
  source: ReadPolicyManifestSource,
  scope: ReadPolicyScope | undefined,
  metadata: ReadPolicyCompileMetadata,
): PolicyResult<ReadPolicySource> {
  const params: Record<string, ReadPolicyParam> = {}
  const bindings = metadata.paramBindings ?? {}
  const declaredParams = source.params ?? {}
  for (const key of Object.keys(bindings)) {
    if (!Object.hasOwn(declaredParams, key)) return refuse("SCHEMA_VIOLATION", `param binding ${key} is not declared by the manifest`, "Bind only params the manifest declares.")
  }
  for (const [name, spec] of Object.entries(declaredParams)) {
    if (!isPlainObject(spec)) return refuse("SCHEMA_VIOLATION", `params.${name} must be a JSON Schema object`, "Fix the source declaration.")
    if (spec["relative"] !== undefined && typeof spec["relative"] !== "boolean") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.relative must be a boolean`, "Fix the source declaration.")
    }
    if (spec["me"] !== undefined && typeof spec["me"] !== "boolean") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.me must be a boolean`, "Fix the source declaration.")
    }
    if (spec["describe"] !== undefined && typeof spec["describe"] !== "string") {
      return refuse("SCHEMA_VIOLATION", `params.${name}.describe must be a string`, "Fix the source declaration.")
    }
    const schema: Record<string, unknown> = { ...spec }
    const relative = spec["relative"] === true
    const me = spec["me"] === true
    const required = spec["required"]
    const describe = typeof spec["describe"] === "string" ? spec["describe"] : undefined
    delete schema["binding"]
    delete schema["relative"]
    delete schema["me"]
    delete schema["describe"]
    if (typeof required === "boolean") delete schema["required"]
    const trustedAnnotation = relative || me
    const hasDeclaredBinding = Object.hasOwn(spec, "binding") && spec["binding"] !== undefined
    const declaredBinding = hasDeclaredBinding ? spec["binding"] : undefined
    if (hasDeclaredBinding && !isPlainObject(declaredBinding)) {
      return refuse("SCHEMA_VIOLATION", `params.${name}.binding must be an object`, "Declare one scope, trusted or authority binding.")
    }
    if (hasDeclaredBinding && trustedAnnotation && (declaredBinding as Record<string, unknown>)["kind"] !== "trusted") {
      return refuse("SCHEMA_VIOLATION", `params.${name} has both a manifest relative/me annotation and a different binding`, "Use one unambiguous binding: trusted for relative or $me params.")
    }
    const binding = hasDeclaredBinding ? declaredBinding : trustedAnnotation ? { kind: "trusted" as const } : undefined
    if (binding === undefined) {
      return refuse("SCHEMA_VIOLATION", `params.${name} needs a declared binding in the manifest`, "Declare a scope, trusted or authority binding in the manifest, or relative: true / me: true for trusted.")
    }
    if (Object.hasOwn(bindings, name)) {
      const metadataBinding = bindings[name]
      if (!isPlainObject(metadataBinding) || canonicalJson(metadataBinding) !== canonicalJson(binding)) {
        return refuse("SCHEMA_VIOLATION", `param metadata cannot add or change the manifest binding for params.${name}`, "Declare the param binding in the manifest; metadata may only repeat it exactly.")
      }
    }
    params[name] = {
      schema,
      ...(relative ? { relative: true } : {}),
      ...(me ? { me: true } : {}),
      ...(required === undefined ? {} : { required: required as boolean | readonly string[] }),
      ...(describe === undefined ? {} : { describe }),
      ...(spec["default"] === undefined ? {} : { default: cloneJson(spec["default"]) }),
      binding: binding as ReadPolicyParamBinding,
    }
  }
  const compiled: ReadPolicySource = {
    id: source.id,
    kind: source.kind,
    method: source.method,
    ...(source.input === undefined ? {} : { input: cloneJson(source.input) as Readonly<Record<string, unknown>> }),
    private: source.private,
    category: source.category,
    operations: [...source.operations],
    cost: cloneJson(source.cost) as Cost,
    ...(source.maxBytes === undefined ? {} : { maxBytes: source.maxBytes }),
    ...(scope === undefined ? {} : { scope }),
    ...(Object.keys(params).length === 0 ? {} : { params }),
    ...(source.signals === undefined ? {} : { signals: [...source.signals] }),
    ...(source.reads === undefined ? {} : { reads: source.reads }),
    ...(source.output === undefined ? {} : { output: source.output }),
    ...(source.thumbnails === undefined ? {} : { thumbnails: source.thumbnails }),
    ...(source.details === undefined ? {} : { details: source.details.map((detail) => ({ id: detail.id, method: detail.method })) }),
  }
  const problems = sourcePolicyProblems(compiled)
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the source declaration.")
  return ok(compiled)
}

function joinProblems(problems: readonly string[]): string {
  return problems.slice(0, 4).join("; ")
}

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
}

function jsonProblems(value: unknown, where: string, depth = 0): string[] {
  if (depth > MAX_JSON_DEPTH) return [`${where} nests too deeply`]
  if (value === null) return []
  if (typeof value === "string") {
    const surrogate = surrogateProblem(value)
    return surrogate === undefined ? [] : [`${where} ${surrogate}`]
  }
  if (typeof value === "boolean") return []
  if (typeof value === "number") return Number.isFinite(value) ? [] : [`${where} is not a finite number`]
  if (Array.isArray(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) return [`${where} holds a symbol key`]
    const keys = Object.keys(value)
    if (keys.length !== value.length) return [`${where} is sparse`]
    const problems: string[] = []
    for (let index = 0; index < value.length; index += 1) problems.push(...jsonProblems(value[index], `${where}[${index}]`, depth + 1))
    return problems
  }
  if (!isPlainObject(value)) return [`${where} is not a JSON value`]
  if (Object.getOwnPropertySymbols(value).length > 0) return [`${where} holds a symbol key`]
  const problems: string[] = []
  for (const key of Object.keys(value)) {
    if (key === "__proto__") {
      problems.push(`${where} holds a reserved key`)
      continue
    }
    const surrogate = surrogateProblem(key)
    if (surrogate !== undefined) problems.push(`${where} key ${surrogate}`)
    problems.push(...jsonProblems(value[key], `${where}.${key}`, depth + 1))
  }
  return problems
}

function cloneJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) return value.map((item) => cloneJson(item))
  const record = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) out[key] = cloneJson(record[key])
  return out
}

function cloneObject(value: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
  if (value === undefined) return {}
  return cloneJson(value) as Record<string, unknown>
}

function jsonResult(value: unknown, what: string): PolicyResult<unknown> {
  const problems = jsonProblems(value, what)
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Pass JSON values only.")
  return ok(cloneJson(value))
}

function scopeStringProblem(value: unknown, what: string): string | undefined {
  if (typeof value !== "string") return `${what} must be a string`
  if (value.length === 0) return `${what} must not be empty`
  if (value.length > 200) return `${what} is over 200 characters`
  if (/[\u0000-\u001f\u007f-\u009f]/.test(value)) return `${what} holds a control character`
  const surrogate = surrogateProblem(value)
  if (surrogate !== undefined) return `${what} ${surrogate}`
  return undefined
}

function isIsoTime(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && Number.isFinite(Date.parse(value))
}

/**
 * Fresh authority time for every expiry checkpoint. A host clock is used when supplied; absent it, the current local
 * time is sampled here, never a caller-supplied timestamp. The optional checkpoint argument exists only for API
 * compatibility and is deliberately ignored for expiry checks.
 */
function authorityClock(host: ReadAuthorityHost | undefined, _staleNow?: Date | number): PolicyResult<number> {
  let raw: unknown
  if (host?.now !== undefined) {
    try {
      raw = typeof host.now === "function" ? host.now() : undefined
    } catch (error) {
      return { ok: false, failure: failureFromError(error) }
    }
  } else {
    raw = Date.now()
  }
  if (raw === undefined) return refuse("UNAVAILABLE", "the host has no valid clock", "Supply the authenticated host time.")
  const millis = raw instanceof Date ? raw.getTime() : raw
  if (typeof millis !== "number" || !Number.isFinite(millis)) return refuse("UNAVAILABLE", "the host clock is not a valid time", "Supply the authenticated host time.")
  return ok(millis)
}

function snapshotJson<T>(value: T, what: string): PolicyResult<T> {
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return refuse("SCHEMA_VIOLATION", `${what} is not a JSON value`, "Pass JSON values only.")
    return ok(JSON.parse(text) as T)
  } catch {
    return refuse("SCHEMA_VIOLATION", `${what} cannot be snapshotted as JSON`, "Pass JSON values only.")
  }
}

function snapshotContext(context: ParamsContext): ParamsContext {
  return {
    now: context.now instanceof Date ? new Date(context.now.getTime()) : context.now,
    timeZone: context.timeZone,
    ...(context.me === undefined ? {} : { me: context.me }),
  }
}

function scopeKeyProblems(rule: unknown, index: number): string[] {
  const where = `scope.keys[${index}]`
  if (!isPlainObject(rule)) return [`${where} must be an object`]
  const allowed = new Set(["key", "kind", "independent", "dynamic", "cardinality", "default", "describe"])
  const problems: string[] = []
  for (const key of Object.keys(rule)) if (!allowed.has(key)) problems.push(`${where}.${key} is not a scope key field`)
  if (typeof rule["key"] !== "string" || !SCOPE_KEY.test(rule["key"])) problems.push(`${where}.key must be a lowercase scope key such as channels`)
  if (rule["kind"] !== "set" && rule["kind"] !== "scalar" && rule["kind"] !== "opaque") problems.push(`${where}.kind must be set, scalar or opaque`)
  if (rule["kind"] !== "set" && rule["independent"] !== undefined && rule["independent"] !== false) problems.push(`${where}.independent is only declared on a set key`)
  if (rule["independent"] !== undefined && typeof rule["independent"] !== "boolean") problems.push(`${where}.independent must be a boolean`)
  if (rule["dynamic"] !== undefined && typeof rule["dynamic"] !== "boolean") problems.push(`${where}.dynamic must be a boolean`)
  const describe = textProblem(rule["describe"], `${where}.describe`, 200)
  if (describe !== undefined) problems.push(describe)
  const cardinality = rule["cardinality"]
  if (cardinality !== undefined) {
    if (rule["kind"] === "scalar") problems.push(`${where}.cardinality is not supported on a scalar key`)
    if (!isPlainObject(cardinality)) problems.push(`${where}.cardinality must be an object`)
    else {
      for (const key of Object.keys(cardinality)) if (key !== "min" && key !== "max") problems.push(`${where}.cardinality.${key} is not a cardinality field`)
      for (const key of ["min", "max"] as const) {
        const value = cardinality[key]
        if (value !== undefined && !(typeof value === "number" && Number.isSafeInteger(value) && value >= 1)) problems.push(`${where}.cardinality.${key} must be a positive integer within the safe range`)
      }
      if (typeof cardinality["min"] === "number" && typeof cardinality["max"] === "number" && cardinality["min"] > cardinality["max"]) {
        problems.push(`${where}.cardinality.min is greater than max`)
      }
    }
  }
  if (rule["default"] !== undefined) {
    const defaultValue = rule["default"]
    problems.push(...jsonProblems(defaultValue, `${where}.default`))
    const cardinalityValue = isPlainObject(cardinality) ? cardinality : undefined
    const min = cardinalityValue !== undefined && typeof cardinalityValue["min"] === "number" ? cardinalityValue["min"] : undefined
    const max = cardinalityValue !== undefined && typeof cardinalityValue["max"] === "number" ? cardinalityValue["max"] : undefined
    if (rule["kind"] === "set") {
      if (!Array.isArray(defaultValue) || defaultValue.length === 0) problems.push(`${where}.default must be a non-empty list of strings for a set key`)
      else {
        const items: string[] = []
        for (const [index, item] of defaultValue.entries()) {
          const problem = scopeStringProblem(item, `${where}.default item`)
          if (problem !== undefined) problems.push(problem)
          else items.push(item as string)
        }
        const count = new Set(items).size
        if (min !== undefined && count < min) problems.push(`${where}.default has ${count} values, under the declared minimum ${min}`)
        if (max !== undefined && count > max) problems.push(`${where}.default has ${count} values, over the declared maximum ${max}`)
      }
    } else if (rule["kind"] === "scalar") {
      if (!isScalar(defaultValue)) problems.push(`${where}.default must be a JSON scalar for a scalar key`)
      else if (typeof defaultValue === "string") {
        const problem = scopeStringProblem(defaultValue, `${where}.default`)
        if (problem !== undefined) problems.push(problem)
      }
    } else if (rule["kind"] === "opaque") {
      const empty = emptyValueProblem(defaultValue, `${where}.default`)
      if (empty !== undefined) problems.push(empty)
      if (cardinality !== undefined && !Array.isArray(defaultValue)) problems.push(`${where}.default must be an array when an opaque key declares cardinality`)
      if (Array.isArray(defaultValue)) {
        if (min !== undefined && defaultValue.length < min) problems.push(`${where}.default has ${defaultValue.length} values, under the declared minimum ${min}`)
        if (max !== undefined && defaultValue.length > max) problems.push(`${where}.default has ${defaultValue.length} values, over the declared maximum ${max}`)
      }
    }
  }
  return problems
}

function scopeProblems(scope: unknown): string[] {
  if (scope === undefined) return []
  if (!isPlainObject(scope)) return ["scope must be an object"]
  const problems: string[] = []
  const allowed = new Set(["keys", "describe", "suggest"])
  for (const key of Object.keys(scope)) if (!allowed.has(key)) problems.push(`scope.${key} is not a scope field`)
  const describe = textProblem(scope["describe"], "scope.describe", 200)
  if (describe !== undefined) problems.push(describe)
  if (!Array.isArray(scope["keys"]) || scope["keys"].length === 0) problems.push("scope.keys must be a non-empty list")
  else {
    const seen = new Set<string>()
    for (const [index, rule] of scope["keys"].entries()) {
      problems.push(...scopeKeyProblems(rule, index))
      if (isPlainObject(rule) && typeof rule["key"] === "string") {
        if (seen.has(rule["key"])) problems.push(`scope.keys[${index}].key "${rule["key"]}" is declared twice`)
        seen.add(rule["key"])
      }
    }
  }
  const suggest = scope["suggest"]
  if (suggest !== undefined) {
    if (!isPlainObject(suggest)) problems.push("scope.suggest must be an object")
    else {
      for (const key of Object.keys(suggest)) if (key !== "method" && key !== "operations") problems.push(`scope.suggest.${key} is not a suggest field`)
      if (typeof suggest["method"] !== "string" || !METHOD_NAME.test(suggest["method"])) problems.push("scope.suggest.method must be a declared method name")
      if (suggest["operations"] !== undefined) {
        if (!Array.isArray(suggest["operations"]) || suggest["operations"].length === 0) problems.push("scope.suggest.operations must be a non-empty list")
        else for (const operation of suggest["operations"]) if (typeof operation !== "string" || !OPERATION.test(operation)) problems.push("scope.suggest.operations must name provider operations")
      }
    }
  }
  return problems
}

function paramProblems(name: string, param: unknown, scope: unknown): string[] {
  const where = `params.${name}`
  if (!isPlainObject(param)) return [`${where} must be an object`]
  const problems: string[] = []
  const allowed = new Set(["schema", "relative", "me", "required", "describe", "default", "binding"])
  for (const key of Object.keys(param)) if (!allowed.has(key)) problems.push(`${where}.${key} is not a param field`)
  if (!isPlainObject(param["schema"])) problems.push(`${where}.schema must be a JSON Schema object`)
  for (const key of ["relative", "me"] as const) if (param[key] !== undefined && typeof param[key] !== "boolean") problems.push(`${where}.${key} must be a boolean`)
  if (param["required"] !== undefined) {
    if (typeof param["required"] === "boolean") {
      // okay
    } else if (!Array.isArray(param["required"]) || param["required"].some((item) => typeof item !== "string")) {
      problems.push(`${where}.required must be a boolean or a list of strings`)
    }
  }
  if (param["describe"] !== undefined) {
    const describe = textProblem(param["describe"], `${where}.describe`, 200)
    if (describe !== undefined) problems.push(describe)
  }
  if (param["default"] !== undefined) {
    problems.push(...jsonProblems(param["default"], `${where}.default`))
    if (param["me"] === true && param["default"] !== ME) {
      problems.push(`${where}.default for a me: true param must be "${ME}" so it maps to the trusted signed-in owner`)
    }
  }
  if (RESERVED_PARAMS.has(name)) problems.push(`${where} may not replace the ${name} read input`)
  const binding = param["binding"]
  if (!isPlainObject(binding)) {
    problems.push(`${where}.binding must be declared`)
    return problems
  }
  const bindingKeys = (allowed: ReadonlySet<string>): void => {
    for (const key of Object.keys(binding)) {
      if (!allowed.has(key)) problems.push(`${where}.binding.${key} is not a ${String(binding["kind"])} binding field`)
    }
  }
  if (binding["kind"] === "scope") {
    bindingKeys(new Set(["kind", "key"]))
    if (typeof binding["key"] !== "string" || !isPlainObject(scope) || !Array.isArray(scope["keys"]) || !scope["keys"].some((rule) => isPlainObject(rule) && rule["key"] === binding["key"])) {
      problems.push(`${where}.binding.key must name a declared scope key`)
    }
  } else if (binding["kind"] === "trusted") {
    bindingKeys(new Set(["kind"]))
    if (param["relative"] !== true && param["me"] !== true) problems.push(`${where}.binding kind trusted requires relative: true or me: true`)
  } else if (binding["kind"] === "authority") {
    bindingKeys(new Set(["kind", "capability"]))
    const capability = textProblem(binding["capability"], `${where}.binding.capability`, 100)
    if (capability !== undefined) problems.push(capability)
  } else {
    problems.push(`${where}.binding.kind must be scope, trusted or authority`)
  }
  if ((binding["kind"] === "scope" || binding["kind"] === "authority") && (param["relative"] === true || param["me"] === true)) {
    problems.push(`${where}.binding conflicts with relative/me; a relative or $me param uses the trusted binding`)
  }
  return problems
}

/** Every reason a frozen read-policy source declaration is invalid; empty when it is valid. */
export function sourcePolicyProblems(source: unknown): readonly string[] {
  if (!isPlainObject(source)) return ["source must be an object"]
  const problems: string[] = []
  if (typeof source["id"] !== "string" || !SOURCE_ID.test(source["id"])) problems.push("source.id must be a dotted lowercase id")
  if (source["kind"] !== "events" && source["kind"] !== "snapshot") problems.push("source.kind must be events or snapshot")
  if (typeof source["method"] !== "string" || !METHOD_NAME.test(source["method"])) problems.push("source.method must be a declared method name")
  if (source["private"] !== true && source["private"] !== false) problems.push("source.private must be true or false in v2")
  const category = textProblem(source["category"], "source.category", 64)
  if (category !== undefined) problems.push(category)
  if (!Array.isArray(source["operations"]) || source["operations"].length === 0) problems.push("source.operations must be a non-empty list in v2")
  else {
    const seen = new Set<string>()
    for (const operation of source["operations"]) {
      if (typeof operation !== "string" || !OPERATION.test(operation)) problems.push("source.operations must name provider operations")
      else if (seen.has(operation)) problems.push(`source.operations repeats ${operation}`)
      seen.add(operation)
    }
  }
  problems.push(...costProblems(source["cost"], "source.cost"))
  if (source["maxBytes"] !== undefined && !(typeof source["maxBytes"] === "number" && Number.isInteger(source["maxBytes"]) && source["maxBytes"] >= 1 && source["maxBytes"] <= MAX_BYTES_LIMIT)) {
    problems.push(`source.maxBytes must be an integer from 1 to ${MAX_BYTES_LIMIT}`)
  }
  if (source["input"] !== undefined) {
    if (!isPlainObject(source["input"])) problems.push("source.input must be an object")
    else {
      problems.push(...jsonProblems(source["input"], "source.input"))
      for (const key of Object.keys(source["input"])) {
        if (RESERVED_PARAMS.has(key)) problems.push(`source.input.${key} may not replace the ${key} read input`)
      }
    }
  }
  const scope = source["scope"]
  problems.push(...scopeProblems(scope))
  const scopeKeys = isPlainObject(scope) && Array.isArray(scope["keys"]) ? scope["keys"] : []
  const params = source["params"]
  if (params !== undefined) {
    if (source["kind"] === "events") problems.push("an events source declares no params")
    else if (!isPlainObject(params)) problems.push("source.params must be an object")
    else {
      for (const [name, param] of Object.entries(params)) {
        if (name.length === 0) problems.push("source.params has an empty param name")
        problems.push(...paramProblems(name, param, scope))
        if (isPlainObject(source["input"]) && Object.hasOwn(source["input"], name)) problems.push(`params.${name} may not replace the source fixed input`)
      }
    }
  }
  if (source["details"] !== undefined) {
    if (source["kind"] !== "events") problems.push("only an events source has details")
    else if (!Array.isArray(source["details"])) problems.push("source.details must be a list")
    else {
      const seen = new Set<string>()
      for (const [index, detail] of source["details"].entries()) {
        if (!isPlainObject(detail) || typeof detail["id"] !== "string" || typeof detail["method"] !== "string") problems.push(`source.details[${index}] must declare id and method`)
        else {
          if (seen.has(detail["id"])) problems.push(`source.details[${index}].id is declared twice`)
          seen.add(detail["id"])
          if (!METHOD_NAME.test(detail["method"])) problems.push(`source.details[${index}].method must be a method name`)
        }
      }
    }
  }
  if (source["signals"] !== undefined && (!Array.isArray(source["signals"]) || source["signals"].some((signal) => typeof signal !== "string" || signal === ""))) {
    problems.push("source.signals must be a list of signal names")
  }
  if (source["reads"] !== undefined && typeof source["reads"] !== "string") problems.push("source.reads must be a string")
  if (source["output"] !== undefined && typeof source["output"] !== "string") problems.push("source.output must be a string")
  if (source["thumbnails"] !== undefined && source["thumbnails"] !== true) problems.push("source.thumbnails must be true when declared")
  // Retain the read declaration's structure for the type system: scope keys are descriptors, not legacy strings.
  for (const [index, rule] of scopeKeys.entries()) if (!isPlainObject(rule)) problems.push(`scope.keys[${index}] must be a key descriptor`)
  return problems
}

function scopeRuleOf(scope: ReadPolicyScope | undefined, key: string): ReadPolicyScopeKey | undefined {
  return scope?.keys.find((rule) => rule.key === key)
}

function normalizeSetValue(rule: ReadPolicyScopeKey, value: unknown, where: string): PolicyResult<string[]> {
  if (!Array.isArray(value)) return refuse("SCHEMA_VIOLATION", `${where} must be a non-empty list of strings`, "Pass a list of exact values for this set.")
  if (value.length === 0) return refuse("SCHEMA_VIOLATION", `${where} must not be empty`, "Pass at least one value, or omit the whole selection to inherit the grant.")
  const items: string[] = []
  for (const item of value) {
    const problem = scopeStringProblem(item, `${where} item`)
    if (problem !== undefined) return refuse("SCHEMA_VIOLATION", problem, "Pass exact non-empty strings.")
    items.push(item as string)
  }
  const normalized = [...new Set(items)].sort()
  const min = rule.cardinality?.min
  const max = rule.cardinality?.max
  if (min !== undefined && normalized.length < min) return refuse("SCHEMA_VIOLATION", `${where} has ${normalized.length} values, under the declared minimum ${min}`, "Pass between the declared cardinality bounds.")
  if (max !== undefined && normalized.length > max) return refuse("SCHEMA_VIOLATION", `${where} has ${normalized.length} values, over the declared maximum ${max}`, "Pass between the declared cardinality bounds.")
  return ok(normalized)
}

function emptyValueProblem(value: unknown, where: string): string | undefined {
  if (typeof value === "string") return value.length === 0 ? `${where} must not be empty` : undefined
  if (Array.isArray(value)) {
    if (value.length === 0) return `${where} must not be empty`
    for (let index = 0; index < value.length; index += 1) {
      const problem = emptyValueProblem(value[index], `${where}[${index}]`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
    if (keys.length === 0) return `${where} must not be empty`
    for (const key of keys) {
      const problem = emptyValueProblem(value[key], `${where}.${key}`)
      if (problem !== undefined) return problem
    }
  }
  return undefined
}

function normalizeScopeValue(rule: ReadPolicyScopeKey, value: unknown, where: string): PolicyResult<unknown> {
  if (rule.kind === "set") return normalizeSetValue(rule, value, where)
  if (rule.kind === "scalar") {
    if (rule.cardinality !== undefined) return refuse("SCHEMA_VIOLATION", `${where} does not support cardinality on a scalar key`, "Declare cardinality only on a set or array restriction.")
    if (!isScalar(value)) return refuse("SCHEMA_VIOLATION", `${where} must be a JSON scalar`, "Preserve the scalar type the source declares.")
    if (typeof value === "string") {
      const problem = scopeStringProblem(value, where)
      if (problem !== undefined) return refuse("SCHEMA_VIOLATION", problem, "Pass a non-empty well-formed scalar string of at most 200 characters without controls.")
    }
    return ok(value)
  }
  const checked = jsonResult(value, where)
  if (!checked.ok) return checked
  const empty = emptyValueProblem(checked.value, where)
  if (empty !== undefined) return refuse("SCHEMA_VIOLATION", empty, "Pass a non-empty opaque restriction, or omit the selection to inherit the grant.")
  if (rule.cardinality !== undefined && !Array.isArray(checked.value)) {
    return refuse("SCHEMA_VIOLATION", `${where} must be an array because its scope key declares cardinality`, "Pass an array restriction, or omit the selection to inherit the grant.")
  }
  if (Array.isArray(checked.value)) {
    const min = rule.cardinality?.min
    const max = rule.cardinality?.max
    if (min !== undefined && checked.value.length < min) return refuse("SCHEMA_VIOLATION", `${where} has ${checked.value.length} values, under the declared minimum ${min}`, "Pass between the declared cardinality bounds.")
    if (max !== undefined && checked.value.length > max) return refuse("SCHEMA_VIOLATION", `${where} has ${checked.value.length} values, over the declared maximum ${max}`, "Pass between the declared cardinality bounds.")
  }
  return ok(checked.value)
}

function selectionShape(raw: unknown): PolicyResult<ReadPolicySelection | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!isPlainObject(raw)) return refuse("SCHEMA_VIOLATION", "selection must be { kind: \"whole\" } or { kind: \"restricted\", values }", "Omit the selection to inherit the grant, or pass a discriminated selection.")
  if (raw["kind"] === "whole") {
    if (Object.keys(raw).some((key) => key !== "kind")) return refuse("SCHEMA_VIOLATION", "a whole selection carries no other fields", "Pass { kind: \"whole\" }.")
    return ok({ kind: "whole" })
  }
  if (raw["kind"] === "restricted") {
    if (Object.keys(raw).some((key) => key !== "kind" && key !== "values")) return refuse("SCHEMA_VIOLATION", "a restricted selection carries only kind and values", "Pass { kind: \"restricted\", values }.")
    if (!isPlainObject(raw["values"])) return refuse("SCHEMA_VIOLATION", "a restricted selection must carry a values object", "Pass the declared restrictions.")
    if (Object.keys(raw["values"]).length === 0) return refuse("SCHEMA_VIOLATION", "an explicit restricted selection must not be empty", "Omit the selection to inherit the grant.")
    return ok({ kind: "restricted", values: raw["values"] as Record<string, unknown> })
  }
  return refuse("SCHEMA_VIOLATION", "selection must declare kind whole or restricted", "Omit the selection to inherit the grant, or pass a discriminated selection.")
}

function canonicalGrantSelection(scope: ReadPolicyScope | undefined, raw: unknown): PolicyResult<ReadPolicySelection> {
  const shape = selectionShape(raw)
  if (!shape.ok) return shape
  if (shape.value === undefined) return refuse("SCHEMA_VIOLATION", "the grant selection must be declared", "Persist a whole or restricted grant selection.")
  if (shape.value.kind === "whole") {
    return ok({ kind: "whole" })
  }
  if (scope === undefined) return refuse("PERMISSION_DENIED", "the source declares no scope descriptor, so only whole-source consent is possible", "Ask the person for whole-source consent, or update the source declaration.")
  const problems = scopeProblems(scope)
  if (problems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(problems), "Fix the source scope declaration.")
  const values = shape.value.values
  const keys = Object.keys(values)
  if (keys.length === 0) return refuse("SCHEMA_VIOLATION", "an explicit restricted selection must not be empty", "Pass the declared restrictions.")
  const declared = new Set(scope.keys.map((rule) => rule.key))
  const out: Record<string, unknown> = {}
  for (const key of keys) {
    if (!declared.has(key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not declared by the source`, "Pass only declared scope keys.")
  }
  for (const rule of [...scope.keys].sort((a, b) => keyOrder(a.key, b.key))) {
    if (!Object.hasOwn(values, rule.key)) return refuse("PERMISSION_DENIED", `restricted selection is missing the declared key ${rule.key}`, "Confirm every restriction the source declares.")
    const normalized = normalizeScopeValue(rule, values[rule.key], `selection.${rule.key}`)
    if (!normalized.ok) return normalized
    out[rule.key] = normalized.value
  }
  return ok({ kind: "restricted", values: out })
}

function sameJson(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right)
}

/**
 * Resolve one request selection against its grant selection and source descriptor.
 *
 * Omission inherits the full grant. Explicit `{}` and empty lists are refused. A restricted request must keep every
 * grant key; only a declared independent static set dimension accepts a subset. Dynamic, non-independent set, scalar
 * and opaque dimensions require exact equality. The returned selection is canonical (sorted unique sets, preserved
 * scalar types and order-sensitive opaque values).
 */
export function resolveSelection(scope: ReadPolicyScope | undefined, grant: unknown, requested: unknown): PolicyResult<ReadPolicySelection> {
  if (scope !== undefined) {
    const scopeIssue = scopeProblems(scope)
    if (scopeIssue.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(scopeIssue), "Fix the source scope declaration.")
  }
  const grantSelection = canonicalGrantSelection(scope, grant)
  if (!grantSelection.ok) return grantSelection
  if (requested === undefined) return ok(grantSelection.value)
  const requestShape = selectionShape(requested)
  if (!requestShape.ok) return requestShape
  const request = requestShape.value!
  if (request.kind === "whole") {
    if (grantSelection.value.kind === "whole") return ok({ kind: "whole" })
    return refuse("PERMISSION_DENIED", "the grant is restricted, so an explicit whole selection asks for more than the person granted", "Read within the granted restriction, or ask the person to widen it.")
  }
  if (grantSelection.value.kind === "whole") {
    if (scope === undefined) return refuse("PERMISSION_DENIED", "the source declares no filters and the grant is whole-source", "Pass no selection for the whole source.")
    return refuse("PERMISSION_DENIED", "the grant is whole-source, so a restricted request has no matching restriction to compare", "Omit the selection to inherit the whole-source grant.")
  }
  const granted = grantSelection.value.values
  const requestedValues = request.values
  if (scope === undefined) return refuse("PERMISSION_DENIED", "the source declares no filters", "Pass no selection for the whole source.")
  const ruleMap = new Map(scope.keys.map((rule) => [rule.key, rule]))
  for (const key of Object.keys(requestedValues)) {
    if (!ruleMap.has(key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not declared by the source`, "Pass only declared scope keys.")
    if (!Object.hasOwn(granted, key)) return refuse("SCHEMA_VIOLATION", `selection key ${key} is not in the grant`, "Pass only granted scope keys.")
  }
  for (const key of Object.keys(granted)) {
    if (!Object.hasOwn(requestedValues, key)) return refuse("PERMISSION_DENIED", `the read dropped the granted restriction ${key}`, "Keep every restriction or omit the selection to inherit the grant.")
  }
  const out: Record<string, unknown> = {}
  for (const rule of [...scope.keys].sort((a, b) => keyOrder(a.key, b.key))) {
    const normalized = normalizeScopeValue(rule, requestedValues[rule.key], `selection.${rule.key}`)
    if (!normalized.ok) return normalized
    const grantValue = granted[rule.key]
    if (rule.kind === "set") {
      const asked = normalized.value as string[]
      const held = grantValue as string[]
      if (rule.dynamic === true || rule.independent !== true) {
        if (!sameJson(asked, held)) {
          return refuse("PERMISSION_DENIED", `selection.${rule.key} must equal the granted value${rule.dynamic === true ? " because its membership is dynamic" : ""}`, "Use the exact granted values, or ask the person to widen the grant.")
        }
      } else if (asked.some((value) => !held.includes(value))) {
        return refuse("PERMISSION_DENIED", `selection.${rule.key} asks for a value outside the grant`, "Read only within the granted set, or ask the person to widen it.")
      }
    } else if (!sameJson(normalized.value, grantValue)) {
      return refuse("PERMISSION_DENIED", `selection.${rule.key} does not equal the granted filter`, "Use the exact granted query or ordering value.")
    }
    out[rule.key] = normalized.value
  }
  return ok({ kind: "restricted", values: out })
}

/** The canonical JSON bytes of a canonical selection. */
export function canonicalSelectionJson(selection: ReadPolicySelection): string {
  return canonicalJson(selection)
}

/** `sha256:` over the canonical selection JSON, shared across languages. */
export function selectionDigest(selection: ReadPolicySelection): string {
  return `sha256:${createHash("sha256").update(canonicalSelectionJson(selection), "utf8").digest("hex")}`
}

function authorizeParamValue(rule: ReadPolicyScopeKey, selectionValue: unknown, value: unknown, where: string): PolicyResult<unknown> {
  const normalized = normalizeScopeValue(rule, value, where)
  if (!normalized.ok) return normalized
  if (rule.kind === "set") {
    const asked = normalized.value as string[]
    const held = selectionValue as string[]
    if (rule.dynamic === true || rule.independent !== true) {
      if (!sameJson(asked, held)) return refuse("PERMISSION_DENIED", `${where} must equal the granted restriction for ${rule.key}`, "Use the exact granted values.")
    } else if (asked.some((item) => !held.includes(item))) {
      return refuse("PERMISSION_DENIED", `${where} asks for a value outside the granted restriction for ${rule.key}`, "Use only granted values.")
    }
  } else if (!sameJson(normalized.value, selectionValue)) {
    return refuse("PERMISSION_DENIED", `${where} does not equal the granted filter for ${rule.key}`, "Use the exact granted query or ordering value.")
  }
  return normalized
}

/**
 * Resolve one snapshot source's params through trusted host context and each param's JSON Schema before any binding
 * check. The values are exact canonical JSON with defaults applied and scope-bound values normalised, so they can be
 * sent to the host for authorisation and then stored immutably in the plan.
 */
function resolveParamValues(
  source: ReadPolicySource,
  requested: unknown,
  context: ParamsContext,
): PolicyResult<Record<string, unknown>> {
  const sourceProblems = sourcePolicyProblems(source)
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration.")
  if (source.kind === "events") {
    if (requested !== undefined) return refuse("SCHEMA_VIOLATION", "params are for a snapshot source", "Pass cursor, since, limit and thumbnails to an events source.")
    return ok({})
  }
  const declared = source.params ?? {}
  const specs: Record<string, Record<string, unknown>> = {}
  for (const [name, param] of Object.entries(declared)) {
    specs[name] = {
      ...param.schema,
      ...(param.relative === undefined ? {} : { relative: param.relative }),
      ...(param.me === undefined ? {} : { me: param.me }),
      ...(param.required === undefined ? {} : { required: param.required }),
      ...(param.describe === undefined ? {} : { describe: param.describe }),
    }
  }
  let effective: unknown = requested
  if (requested === undefined || isPlainObject(requested)) {
    const base = requested === undefined ? {} : { ...(requested as Record<string, unknown>) }
    let added = false
    for (const [name, param] of Object.entries(declared)) {
      if (!Object.hasOwn(base, name) && param.default !== undefined) {
        base[name] = param.default
        added = true
      }
    }
    if (requested === undefined && !added) effective = undefined
    else effective = base
  }
  const resolved = resolveParams(specs, effective, context)
  if (!resolved.ok) return refuse("SCHEMA_VIOLATION", resolved.problems.join("; "), "Pass only the params the source declares, each matching its schema.")
  const values: Record<string, unknown> = { ...resolved.value }
  for (const [name, param] of Object.entries(declared)) {
    if (param.binding.kind === "scope" && Object.hasOwn(values, name)) {
      const rule = scopeRuleOf(source.scope, param.binding.key)
      if (rule === undefined) return refuse("SCHEMA_VIOLATION", `params.${name} names undeclared scope key ${param.binding.key}`, "Fix the source declaration.")
      const normalized = normalizeScopeValue(rule, values[name], `params.${name}`)
      if (!normalized.ok) return normalized
      values[name] = normalized.value
    }
  }
  // Validate the exact canonical values, including defaults and deduplicated scope sets, against each param schema
  // before any authority lookup or provider input is built.
  let exact = values
  if (Object.keys(values).length > 0) {
    const canonical = resolveParams(specs, values, context)
    if (!canonical.ok) return refuse("SCHEMA_VIOLATION", canonical.problems.join("; "), "Pass only the params the source declares, each matching its schema.")
    exact = canonical.value
  }
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(exact).sort(keyOrder)) {
    const checked = jsonResult(exact[key], `params.${key}`)
    if (!checked.ok) return checked
    const empty = emptyValueProblem(checked.value, `params.${key}`)
    if (empty !== undefined) return refuse("SCHEMA_VIOLATION", empty, "Pass a non-empty param value, or omit the optional param.")
    out[key] = checked.value
  }
  return ok(out)
}

/**
 * Enforce every frozen param binding on exact resolved values. A scope-bound param must stay within the restricted
 * selection; a supplied or defaulted authority-bound param needs both the host-verified capability and an explicit
 * `authorisedParams` entry for its param name whose exact value equals the resolved value. Trusted params were
 * already resolved and checked against trusted host context.
 */
function checkParamBindings(
  source: ReadPolicySource,
  selection: ReadPolicySelection,
  values: Readonly<Record<string, unknown>>,
  authorities: readonly string[],
  authorisedParams: Readonly<Record<string, unknown>>,
): PolicyResult<Record<string, unknown>> {
  if (!isPlainObject(authorisedParams)) {
    return refuse("PERMISSION_DENIED", "the host param authorisations must be an object", "Resolve current host param authorisations.")
  }
  const declared = source.params ?? {}
  const out: Record<string, unknown> = { ...values }
  for (const [name, param] of Object.entries(declared)) {
    const binding = param.binding
    if (binding.kind === "scope") {
      if (selection.kind !== "restricted") {
        return refuse("PERMISSION_DENIED", `params.${name} is bound to scope key ${binding.key}, which needs a restricted grant`, "Ask the person for a restricted grant for this filter.")
      }
      const rule = scopeRuleOf(source.scope, binding.key)
      if (rule === undefined) return refuse("SCHEMA_VIOLATION", `params.${name} names undeclared scope key ${binding.key}`, "Fix the source declaration.")
      if (!Object.hasOwn(selection.values, binding.key)) return refuse("PERMISSION_DENIED", `params.${name} needs the granted restriction ${binding.key}`, "Read within the granted restriction.")
      if (!Object.hasOwn(values, name)) return refuse("PERMISSION_DENIED", `params.${name} is a restricted filter and must be supplied`, "Pass the granted value for this parameter.")
      const checked = authorizeParamValue(rule, selection.values[binding.key], values[name], `params.${name}`)
      if (!checked.ok) return checked
      out[name] = checked.value
    } else if (binding.kind === "authority") {
      if (!Object.hasOwn(values, name)) continue
      if (!authorities.includes(binding.capability)) {
        return refuse("PERMISSION_DENIED", `params.${name} needs the host-verified capability ${binding.capability}`, "Ask the host for the separately authorised capability.")
      }
      if (!Object.hasOwn(authorisedParams, name)) {
        return refuse("PERMISSION_DENIED", `params.${name} needs explicit host authorisation for its exact value`, "Ask the host to authorise this exact parameter value.")
      }
      if (!sameJson(authorisedParams[name], values[name])) {
        return refuse("PERMISSION_DENIED", `params.${name} does not match the host-verified authorisation for its exact value`, "Ask the host to authorise this exact parameter value.")
      }
    }
  }
  return ok(out)
}

/**
 * Resolve a snapshot source's params through trusted host context and enforce every frozen param binding.
 * A scope-bound param must be present (or resolved from its published default) and remain within the restricted
 * selection; an authority-bound param needs a host-verified capability and an exact name/value proof in
 * `authorisedParams`; trusted params are relative or `$me`.
 */
export function resolveReadPolicyParams(
  source: ReadPolicySource,
  selection: ReadPolicySelection,
  requested: unknown,
  context: ParamsContext,
  authorities: readonly string[] = [],
  authorisedParams: Readonly<Record<string, unknown>> = {},
): PolicyResult<Record<string, unknown>> {
  const values = resolveParamValues(source, requested, context)
  if (!values.ok) return values
  if (source.kind === "events") return ok({})
  return checkParamBindings(source, selection, values.value, authorities, authorisedParams)
}

function validateDestination(destination: unknown, source: ReadPolicySource): PolicyResult<ReadPolicyDestination> {
  if (!isPlainObject(destination)) return refuse("PERMISSION_DENIED", "the host returned no authenticated destination", "Choose a destination the host can authenticate.")
  const id = textProblem(destination["id"], "destination.id", 200)
  if (id !== undefined) return refuse("PERMISSION_DENIED", id, "Choose a known destination.")
  if (destination["kind"] !== "personal" && destination["kind"] !== "shared" && destination["kind"] !== "unknown") {
    return refuse("PERMISSION_DENIED", "the destination kind is not personal, shared or unknown", "Choose a known destination.")
  }
  if (typeof destination["authorized"] !== "boolean") return refuse("PERMISSION_DENIED", "the destination has no authenticated authorization", "Choose an authorised destination.")
  let audiences: string[] | undefined
  if (destination["audiences"] !== undefined) {
    if (!Array.isArray(destination["audiences"])) return refuse("PERMISSION_DENIED", "the destination audiences are not a list", "Choose a destination with verified audience authority.")
    const list: string[] = []
    for (const value of destination["audiences"]) {
      const problem = scopeStringProblem(value, "destination audience")
      if (problem !== undefined) return refuse("PERMISSION_DENIED", problem, "Choose a destination with verified audience authority.")
      if (!list.includes(value as string)) list.push(value as string)
    }
    audiences = list.sort()
  }
  const normalized: ReadPolicyDestination = {
    id: destination["id"] as string,
    kind: destination["kind"],
    authorized: destination["authorized"],
    ...(audiences === undefined ? {} : { audiences }),
  }
  if (normalized.kind === "unknown") return refuse("PERMISSION_DENIED", "the destination is unknown", "Choose a personal destination or an authorised shared destination.")
  if (!normalized.authorized) return refuse("PERMISSION_DENIED", "the destination is not authorised for this principal", "Choose a destination the host authorises.")
  if (normalized.kind === "shared") {
    if (sourceIsPersonal(source)) {
      return refuse("PERMISSION_DENIED", "a shared destination requires an explicit non-personal source classification", "Keep personal or unclassified data in a personal destination.")
    }
    if (normalized.audiences === undefined || normalized.audiences.length === 0) {
      return refuse("PERMISSION_DENIED", "a shared destination requires host-verified audience authority", "Ask the host for an applicable audience grant, or use a personal destination.")
    }
  }
  return ok(normalized)
}

const UNMEASURED_NEXT = UNMEASURED_USAGE_NEXT
const OVER_BOUND_NEXT = OVER_BOUND_USAGE_NEXT

/**
 * Normalise and check the host-authorised cost authority for a source. A free source needs none. A metered or billed
 * source needs an authenticated host bound and current ceiling that both convert exactly to whole USD micros, with a
 * positive bound no greater than the ceiling. Missing or unconvertible values refuse before any provider transport.
 */
function normalizeCostAuthority(source: ReadPolicySource, raw: unknown): PolicyResult<ReadCostAuthority | undefined> {
  if (source.cost.class === "free") return ok(undefined)
  if (!isPlainObject(raw)) {
    return refuse("BUDGET_EXCEEDED", "the paid source has no authenticated host-authorised cost bound and ceiling", "Have the host authorise a finite bound convertible to USD within its current ceiling before reading.")
  }
  if (Object.keys(raw).some((key) => key !== "bound" && key !== "ceiling") || !Object.hasOwn(raw, "bound") || !Object.hasOwn(raw, "ceiling")) {
    return refuse("BUDGET_EXCEEDED", "the host cost authority must state exactly a bound and a ceiling", "Have the host resolve the current bound and ceiling for this paid read.")
  }
  const bound = amountMicros(raw["bound"], source.cost, "authority.cost.bound")
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Have the host authorise a finite bound convertible to exact USD micros before reading.")
  const ceiling = amountMicros(raw["ceiling"], source.cost, "authority.cost.ceiling")
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Have the host resolve a finite current ceiling convertible to exact USD micros before reading.")
  if (bound.micros <= 0) {
    return refuse("BUDGET_EXCEEDED", "the authorised cost bound must be positive for a paid source", "Have the host authorise a positive finite bound for this paid read.")
  }
  if (bound.micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the authorised cost bound ${bound.micros} micros exceeds the current ceiling ${ceiling.micros} micros`, "Lower the authorised bound, raise the current ceiling, or do not read.")
  }
  return ok({ bound: { usd_micros: bound.micros }, ceiling: { usd_micros: ceiling.micros } })
}

/**
 * Normalise and check host-authenticated usage evidence for one exact invocation. The host must attest the exact
 * total in USD micros; a handler or provider self-report is not accepted in place of this proof.
 */
function normalizeAuthenticatedUsage(
  raw: unknown,
  invocationId: string,
  costAuthority: ReadCostAuthority,
  source: ReadPolicySource,
): PolicyResult<ReadAuthenticatedUsage> {
  if (!isPlainObject(raw)) {
    return refuse("SCHEMA_VIOLATION", "the host returned no authenticated measured usage for this exact invocation", UNMEASURED_NEXT)
  }
  const keys = Object.keys(raw)
  if (keys.length !== 2 || !Object.hasOwn(raw, "invocationId") || !Object.hasOwn(raw, "usd_micros")) {
    return refuse("SCHEMA_VIOLATION", "host measured usage must state exactly invocationId and usd_micros", UNMEASURED_NEXT)
  }
  const idProblem = textProblem(raw["invocationId"], "authority.usage.invocationId", 320)
  if (idProblem !== undefined) return refuse("SCHEMA_VIOLATION", idProblem, UNMEASURED_NEXT)
  if (raw["invocationId"] !== invocationId) {
    return refuse("SCHEMA_VIOLATION", "the host authenticated measured usage for another invocation", UNMEASURED_NEXT)
  }
  const micros = raw["usd_micros"]
  if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
    return refuse("SCHEMA_VIOLATION", "host measured usage usd_micros must be a non-negative safe integer", UNMEASURED_NEXT)
  }
  const bound = amountMicros(costAuthority.bound, source.cost, "authority.cost.bound")
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Have the host resolve an exact authorised bound and ceiling before reading.")
  const ceiling = amountMicros(costAuthority.ceiling, source.cost, "authority.cost.ceiling")
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Have the host resolve an exact authorised bound and ceiling before reading.")
  if (micros > bound.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the authorised bound ${bound.micros} micros`, OVER_BOUND_NEXT)
  }
  if (micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the current ceiling ${ceiling.micros} micros`, OVER_BOUND_NEXT)
  }
  return ok({ invocationId, usd_micros: micros })
}

type UsagePlan = Pick<ReadPolicyPlan, "source" | "cost"> & { readonly invocationId?: string | undefined }

/**
 * Check host-authenticated measured usage for one exact invocation against the plan's authorised bound and current
 * ceiling. A free source keeps its ordinary behaviour and needs no usage. A paid source needs the host's exact
 * `{ invocationId, usd_micros }` proof matching the plan's invocation; self-reported handler or provider JSON is not
 * proof. Absent, wrongly attributed, unconvertible or over-bound usage refuses and never invites a retry.
 */
export function verifyReadUsage(planInput: UsagePlan, usage: unknown): PolicyResult<ReadCostUsage> {
  if (!isPlainObject(planInput)) return refuse("SCHEMA_VIOLATION", "the read usage check needs a read policy plan", "Preflight the read with current host authority.")
  const source = planInput.source as unknown
  const sourceIssues = sourcePolicyProblems(source)
  if (sourceIssues.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceIssues), "Fix the source declaration before checking usage.")
  const checkedSource = source as ReadPolicySource
  if (checkedSource.cost.class === "free") return ok({ usd_micros: 0 })
  const rawCost = (planInput as { readonly cost?: unknown }).cost
  if (!isPlainObject(rawCost) || Object.keys(rawCost).some((key) => key !== "bound" && key !== "ceiling")) {
    return refuse("BUDGET_EXCEEDED", "the paid read plan has no enforceable cost bound and ceiling", "Preflight the read with a current host-authorised bound and current ceiling.")
  }
  const bound = amountMicros(rawCost["bound"], checkedSource.cost, "plan.cost.bound")
  if (!bound.ok) return refuse("BUDGET_EXCEEDED", bound.problem, "Preflight the read with a host-authorised bound convertible to exact USD micros.")
  const ceiling = amountMicros(rawCost["ceiling"], checkedSource.cost, "plan.cost.ceiling")
  if (!ceiling.ok) return refuse("BUDGET_EXCEEDED", ceiling.problem, "Preflight the read with a current ceiling convertible to exact USD micros.")
  if (bound.micros <= 0) return refuse("BUDGET_EXCEEDED", "the paid read plan has no positive authorised cost bound", "Preflight the read with a positive host-authorised bound.")
  if (bound.micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", "the paid read plan's authorised bound exceeds its current ceiling", "Preflight the read with a bound within the current ceiling.")
  }
  const invocationId = (planInput as { readonly invocationId?: unknown }).invocationId
  if (typeof invocationId !== "string" || invocationId.length === 0 || invocationId.length > 320) {
    return refuse("SCHEMA_VIOLATION", "the paid read plan has no exact invocation id", "Preflight the read with current host authority.")
  }
  if (!isPlainObject(usage) || Object.keys(usage).length !== 2 || !Object.hasOwn(usage, "invocationId") || !Object.hasOwn(usage, "usd_micros")) {
    return refuse("SCHEMA_VIOLATION", "measured usage must be host-authenticated { invocationId, usd_micros } evidence, not self-reported cost JSON", UNMEASURED_NEXT)
  }
  const idProblem = textProblem(usage["invocationId"], "usage.invocationId", 320)
  if (idProblem !== undefined) return refuse("SCHEMA_VIOLATION", idProblem, UNMEASURED_NEXT)
  if (usage["invocationId"] !== invocationId) {
    return refuse("SCHEMA_VIOLATION", "the host authenticated measured usage for another invocation", UNMEASURED_NEXT)
  }
  const micros = usage["usd_micros"]
  if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
    return refuse("SCHEMA_VIOLATION", "measured usage usd_micros must be a non-negative safe integer", UNMEASURED_NEXT)
  }
  if (micros > bound.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the authorised bound ${bound.micros} micros`, OVER_BOUND_NEXT)
  }
  if (micros > ceiling.micros) {
    return refuse("BUDGET_EXCEEDED", `the host-verified measured usage ${micros} micros exceeds the current ceiling ${ceiling.micros} micros`, OVER_BOUND_NEXT)
  }
  return ok({ usd_micros: micros })
}

/**
 * Check one host evidence snapshot against the query and source classification. It validates the evidence shape,
 * binding fields, expiry, revocation, destination/privacy and expected checkpoint equality. It never accepts caller
 * JSON as proof; callers obtain the snapshot from `ReadAuthorityHost.resolve`.
 */
export function checkAuthorityEvidence(
  source: ReadPolicySource,
  query: ReadAuthorityQuery,
  evidence: unknown,
  now: Date | number,
): PolicyResult<ReadAuthorityBinding> {
  const sourceProblems = sourcePolicyProblems(source)
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration.")
  const postDispatchPaid = source.cost.class !== "free" && query.usageInvocationId !== undefined
  const wrap = <T>(value: PolicyResult<T>): PolicyResult<T> =>
    postDispatchPaid && !value.ok ? { ok: false, failure: noRetryPaidFailure(value.failure) } : value
  const reject = (code: Parameters<typeof failure>[0], what: string, next: string): PolicyResult<ReadAuthorityBinding> =>
    wrap({ ok: false, failure: failure(code, what, next) })
  const millis = now instanceof Date ? now.getTime() : now
  if (typeof millis !== "number" || !Number.isFinite(millis)) return reject("UNAVAILABLE", "the authority check has no valid time", "Supply the authenticated host time.")
  if (!isPlainObject(evidence)) return reject("PERMISSION_DENIED", "the host returned no verified read authority", "Enable current host read authority for this route.")
  for (const field of ["principal", "consumer", "tenant", "bindingId", "plugin", "package", "version", "source", "account", "grantId"] as const) {
    const problem = textProblem(evidence[field], `authority.${field}`, 320)
    if (problem !== undefined) return reject("PERMISSION_DENIED", problem, "Resolve current host read authority.")
  }
  for (const field of ["manifestHash", "consentHash", "packageHash"] as const) {
    const problem = hashProblem(evidence[field], `authority.${field}`)
    if (problem !== undefined) return reject("PERMISSION_DENIED", problem, "Resolve current host read authority.")
  }
  const revision = evidence["grantRevision"]
  if (!(typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0)) {
    return reject("PERMISSION_DENIED", "authority.grantRevision must be a non-negative integer within the safe range", "Resolve current host read authority.")
  }
  if (evidence["credentialId"] !== undefined) {
    const problem = textProblem(evidence["credentialId"], "authority.credentialId", 320)
    if (problem !== undefined) return reject("PERMISSION_DENIED", problem, "Resolve current host credential binding.")
  }
  if (evidence["ownerId"] !== undefined) {
    const problem = textProblem(evidence["ownerId"], "authority.ownerId", 320)
    if (problem !== undefined) return reject("PERMISSION_DENIED", problem, "Resolve current host owner binding.")
  }
  let identity: ReadVerifiedIdentity | undefined
  if (evidence["identity"] !== undefined) {
    if (!isPlainObject(evidence["identity"])) return reject("PERMISSION_DENIED", "authority.identity must be an issuer and subject pair", "Resolve current host identity evidence.")
    const issuer = textProblem(evidence["identity"]["issuer"], "authority.identity.issuer", 512)
    const subject = textProblem(evidence["identity"]["subject"], "authority.identity.subject", 1024)
    if (issuer !== undefined || subject !== undefined) {
      return reject("PERMISSION_DENIED", issuer ?? subject ?? "authority.identity is incomplete", "Resolve both verified issuer and subject, or neither.")
    }
    identity = { issuer: evidence["identity"]["issuer"] as string, subject: evidence["identity"]["subject"] as string }
  }
  if (evidence["revoked"] === true) return reject("PERMISSION_DENIED", "the grant has been revoked", "Ask the person to grant the source again.")
  if (evidence["disabled"] === true) return reject("SOURCE_DISABLED", "the source is turned off for this consumer", "Turn the source on again to read it.")
  if (evidence["expiresAt"] !== undefined) {
    if (!isIsoTime(evidence["expiresAt"])) return reject("PERMISSION_DENIED", "authority.expiresAt is not an ISO date-time", "Resolve current host read authority.")
    if (Date.parse(evidence["expiresAt"]) <= millis) return reject("PERMISSION_DENIED", "the grant has expired", "Ask the person to grant the source again.")
  }
  const destination = validateDestination(evidence["destination"], source)
  if (!destination.ok) return wrap(destination)
  const selection = canonicalGrantSelection(source.scope, evidence["selection"])
  if (!selection.ok) return wrap(selection)
  let feedParameters: Record<string, unknown> | undefined
  if (evidence["feedParameters"] !== undefined) {
    if (!isPlainObject(evidence["feedParameters"])) return reject("PERMISSION_DENIED", "authority.feedParameters must be an object", "Resolve current host feed binding.")
    const checked = jsonResult(evidence["feedParameters"], "authority.feedParameters")
    if (!checked.ok) return wrap(checked)
    feedParameters = checked.value as Record<string, unknown>
  }
  let authorities: string[] | undefined
  if (evidence["authorities"] !== undefined) {
    if (!Array.isArray(evidence["authorities"])) return reject("PERMISSION_DENIED", "authority.authorities must be a list", "Resolve current host capabilities.")
    const list: string[] = []
    for (const value of evidence["authorities"]) {
      const problem = scopeStringProblem(value, "authority capability")
      if (problem !== undefined) return reject("PERMISSION_DENIED", problem, "Resolve current host capabilities.")
      if (!list.includes(value as string)) list.push(value as string)
    }
    authorities = list.sort()
  }
  let authorisedParams: Record<string, unknown> | undefined
  if (evidence["authorisedParams"] !== undefined) {
    if (!isPlainObject(evidence["authorisedParams"])) {
      return reject("PERMISSION_DENIED", "authority.authorisedParams must be an object keyed by param name", "Resolve current host param authorisations.")
    }
    const problems = jsonProblems(evidence["authorisedParams"], "authority.authorisedParams")
    if (problems.length > 0) return reject("PERMISSION_DENIED", joinProblems(problems), "Resolve current host param authorisations.")
    authorisedParams = cloneJson(evidence["authorisedParams"]) as Record<string, unknown>
  }
  if (evidence["plugin"] !== query.plugin || evidence["package"] !== query.package || evidence["version"] !== query.version) {
    return reject("PERMISSION_DENIED", "the host authority evidence is for another package", "Resolve authority for the installed package.")
  }
  if (evidence["consumer"] !== query.consumer) return reject("PERMISSION_DENIED", "the host authority evidence is for another consumer", "Ask the person to grant this consumer the source.")
  if (evidence["source"] !== query.source) return reject("PERMISSION_DENIED", "the host authority evidence is for another source", "Resolve authority for the source being read.")
  if (evidence["account"] !== query.account) return reject("ACCOUNT_MISMATCH", "the host authority evidence is for another account", "Sign in to the granted account or ask the person to grant this one.")
  if (evidence["grantId"] !== query.grantId) return reject("PERMISSION_DENIED", "the host authority evidence is for another grant", "Use the active grant revision.")
  if (evidence["manifestHash"] !== query.manifestHash) return reject("PERMISSION_DENIED", "the installed manifest does not match the current consent", "Ask the person to review the source and consent again.")
  if (query.consentHash !== undefined && evidence["consentHash"] !== query.consentHash) {
    return reject("PERMISSION_DENIED", "the installed manifest consent projection changed", "Ask the person to review the source and consent again.")
  }
  if (query.destinationId !== undefined && destination.value.id !== query.destinationId) {
    return reject("PERMISSION_DENIED", "the host authority evidence is for another destination", "Choose the destination that was authorised.")
  }
  const costAuthority = normalizeCostAuthority(source, evidence["cost"])
  if (!costAuthority.ok) return wrap(costAuthority)
  let authenticatedUsage: ReadAuthenticatedUsage | undefined
  if (query.usageInvocationId !== undefined) {
    if (costAuthority.value === undefined) {
      return reject("SCHEMA_VIOLATION", "a free source has no paid measured usage to authenticate", "Do not request host usage verification for a free source.")
    }
    const usage = normalizeAuthenticatedUsage(evidence["usage"], query.usageInvocationId, costAuthority.value, source)
    if (!usage.ok) return wrap(usage)
    authenticatedUsage = usage.value
  }
  const normalized: ReadAuthorityBinding = {
    principal: evidence["principal"] as string,
    consumer: evidence["consumer"] as string,
    tenant: evidence["tenant"] as string,
    destination: destination.value,
    bindingId: evidence["bindingId"] as string,
    plugin: evidence["plugin"] as string,
    package: evidence["package"] as string,
    version: evidence["version"] as string,
    source: evidence["source"] as string,
    account: evidence["account"] as string,
    ...(evidence["credentialId"] === undefined ? {} : { credentialId: evidence["credentialId"] as string }),
    ...(evidence["ownerId"] === undefined ? {} : { ownerId: evidence["ownerId"] as string }),
    ...(identity === undefined ? {} : { identity }),
    manifestHash: evidence["manifestHash"] as string,
    consentHash: evidence["consentHash"] as string,
    packageHash: evidence["packageHash"] as string,
    grantId: evidence["grantId"] as string,
    grantRevision: revision,
    selection: selection.value,
    ...(costAuthority.value === undefined ? {} : { cost: costAuthority.value }),
    ...(authenticatedUsage === undefined ? {} : { usage: authenticatedUsage }),
    ...(evidence["expiresAt"] === undefined ? {} : { expiresAt: evidence["expiresAt"] as string }),
    ...(evidence["revoked"] === true ? { revoked: true } : {}),
    ...(evidence["disabled"] === true ? { disabled: true } : {}),
    ...(feedParameters === undefined ? {} : { feedParameters }),
    ...(authorities === undefined ? {} : { authorities }),
    ...(authorisedParams === undefined ? {} : { authorisedParams }),
  }
  if (query.expected !== undefined) {
    const expected = query.expected
    const mismatches: [string, boolean][] = [
      ["principal", normalized.principal !== expected.principal],
      ["consumer", normalized.consumer !== expected.consumer],
      ["tenant", normalized.tenant !== expected.tenant],
      ["destination", !sameJson(normalized.destination, expected.destination)],
      ["bindingId", normalized.bindingId !== expected.bindingId],
      ["plugin", normalized.plugin !== expected.plugin],
      ["package", normalized.package !== expected.package],
      ["version", normalized.version !== expected.version],
      ["source", normalized.source !== expected.source],
      ["account", normalized.account !== expected.account],
      ["credentialId", (normalized.credentialId ?? null) !== (expected.credentialId ?? null)],
      ["ownerId", (normalized.ownerId ?? null) !== (expected.ownerId ?? null)],
      ["identity", !sameJson(normalized.identity ?? null, expected.identity ?? null)],
      ["manifestHash", normalized.manifestHash !== expected.manifestHash],
      ["consentHash", normalized.consentHash !== expected.consentHash],
      ["packageHash", normalized.packageHash !== expected.packageHash],
      ["grantId", normalized.grantId !== expected.grantId],
      ["grantRevision", normalized.grantRevision !== expected.grantRevision],
      ["selection", !sameJson(normalized.selection, expected.selection)],
      ["cost", !sameJson(normalized.cost ?? null, expected.cost ?? null)],
      ["feedParameters", !sameJson(normalized.feedParameters ?? {}, expected.feedParameters ?? {})],
      ["authorities", !sameJson(normalized.authorities ?? [], expected.authorities ?? [])],
      ["authorisedParams", !sameJson(normalized.authorisedParams ?? {}, expected.authorisedParams ?? {})],
    ]
    const changed = mismatches.find(([, bad]) => bad)
    if (changed !== undefined) {
      if (changed[0] === "account") return reject("ACCOUNT_MISMATCH", "the active account binding changed during the read", "Restart the read under the current account and grant.")
      if (changed[0] === "ownerId") return reject("ACCOUNT_MISMATCH", "the account owner changed during the read", "Restart the read under the current account and grant.")
      if (changed[0] === "cost") return reject("BUDGET_EXCEEDED", "the current cost bound or ceiling changed since preflight", "Re-read the source under the current authorised cost bound and ceiling.")
      return reject("PERMISSION_DENIED", `the current authority changed (${changed[0]}) since preflight`, "Re-read the source under the current grant.")
    }
  }
  return ok(normalized)
}

async function askHost(host: ReadAuthorityHost | undefined, query: ReadAuthorityQuery): Promise<PolicyResult<unknown>> {
  const hostRefuse = (value: ReadFailure): PolicyResult<unknown> => ({
    ok: false,
    failure: query.usageInvocationId === undefined ? value : noRetryPaidFailure(value),
  })
  if (host === undefined || typeof host.resolve !== "function") {
    return hostRefuse(failure("UNAVAILABLE", "the host has no read authority resolver", "Enable current host read authority for this route."))
  }
  let result: unknown
  try {
    result = await host.resolve(query)
  } catch (error) {
    return hostRefuse(failureFromError(error))
  }
  if (!isPlainObject(result)) {
    return hostRefuse(failure("UNAVAILABLE", "the host read authority resolver returned no result", "Enable current host read authority for this route."))
  }
  if (result["ok"] === true) {
    const evidenceSnapshot = snapshotJson(result["evidence"], "authority evidence")
    if (!evidenceSnapshot.ok) return hostRefuse(evidenceSnapshot.failure)
    return ok(evidenceSnapshot.value)
  }
  if (result["ok"] !== false) {
    return hostRefuse(failure("UNAVAILABLE", "the host read authority resolver returned an invalid result", "Enable current host read authority for this route."))
  }
  const rawCode = typeof result["code"] === "string" ? errorCodeOf(result["code"]) : undefined
  const code = rawCode ?? "PERMISSION_DENIED"
  const what = typeof result["what"] === "string" && result["what"].length > 0 ? result["what"] : "the host refused the read authority"
  const next = typeof result["next"] === "string" && result["next"].length > 0 ? result["next"] : "Resolve current host read authority."
  return hostRefuse(failure(code, what, next))
}

function expectationOf(plan: ReadPolicyPlan): ReadAuthorityExpectation {
  const expected: ReadAuthorityExpectation = {
    principal: plan.principal,
    consumer: plan.consumer,
    tenant: plan.tenant,
    destination: plan.destination,
    bindingId: plan.bindingId,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    source: plan.sourceId,
    account: plan.account,
    ...(plan.credentialId === undefined ? {} : { credentialId: plan.credentialId }),
    ...(plan.ownerId === undefined ? {} : { ownerId: plan.ownerId }),
    ...(plan.identity === undefined ? {} : { identity: plan.identity }),
    manifestHash: plan.manifestHash,
    consentHash: plan.consentHash,
    packageHash: plan.packageHash,
    grantId: plan.grantId,
    grantRevision: plan.grantRevision,
    selection: plan.grantSelection,
    ...(plan.cost === undefined ? {} : { cost: plan.cost }),
    feedParameters: plan.feedParameters,
    authorities: plan.authorities,
    authorisedParams: plan.authorisedParams,
  }
  // Isolate nested expected values (especially cost) from the mutable plan and from the resolver receiving the query.
  return cloneJson(expected) as ReadAuthorityExpectation
}

function cursorBindingFrom(
  plan: Omit<ReadPolicyPlan, "cursorBinding" | "cursorBindingHash" | "cacheKey" | "requestDigest">,
): ReadCursorBinding {
  return {
    policyVersion: READ_POLICY_VERSION,
    cursorVersion: READ_POLICY_CURSOR_VERSION,
    bindingId: plan.bindingId,
    grantId: plan.grantId,
    grantRevision: plan.grantRevision,
    consentHash: plan.consentHash,
    manifestHash: plan.manifestHash,
    packageHash: plan.packageHash,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    source: plan.sourceId,
    account: plan.account,
    ...(plan.credentialId === undefined ? {} : { credentialId: plan.credentialId }),
    ...(plan.ownerId === undefined ? {} : { ownerId: plan.ownerId }),
    ...(plan.identity === undefined ? {} : { identity: plan.identity }),
    principal: plan.principal,
    consumer: plan.consumer,
    tenant: plan.tenant,
    destinationId: plan.destination.id,
    selection: plan.selection,
    feedParameters: plan.feedParameters,
    sourceInput: plan.sourceInput,
  }
}

function sha256Hash(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value), "utf8").digest("hex")}`
}

function assemblePlan(input: {
  readonly source: ReadPolicySource
  readonly evidence: ReadAuthorityBinding
  readonly selection: ReadPolicySelection
  readonly grantSelection: ReadPolicySelection
  readonly params: Record<string, unknown>
  readonly feed: Record<string, unknown>
  readonly sourceInput: Record<string, unknown>
  readonly now: number
}): ReadPolicyPlan {
  const { source, evidence, selection, grantSelection, params, feed, sourceInput, now } = input
  const feedParameters = cloneObject(evidence.feedParameters)
  const authorities = [...(evidence.authorities ?? [])]
  const authorisedParams = cloneObject(evidence.authorisedParams)
  const base: Omit<ReadPolicyPlan, "cursorBinding" | "cursorBindingHash" | "cacheKey" | "requestDigest"> = {
    policyVersion: READ_POLICY_VERSION,
    source,
    plugin: evidence.plugin,
    invocationId: `inv_${randomBytes(16).toString("hex")}`,
    package: evidence.package,
    version: evidence.version,
    manifestHash: evidence.manifestHash,
    consentHash: evidence.consentHash,
    packageHash: evidence.packageHash,
    principal: evidence.principal,
    consumer: evidence.consumer,
    tenant: evidence.tenant,
    destination: evidence.destination,
    bindingId: evidence.bindingId,
    sourceId: source.id,
    account: evidence.account,
    ...(evidence.credentialId === undefined ? {} : { credentialId: evidence.credentialId }),
    ...(evidence.ownerId === undefined ? {} : { ownerId: evidence.ownerId }),
    ...(evidence.identity === undefined ? {} : { identity: evidence.identity }),
    grantId: evidence.grantId,
    grantRevision: evidence.grantRevision,
    grantSelection,
    selection,
    ...(evidence.cost === undefined ? {} : { cost: evidence.cost }),
    params,
    feed,
    feedParameters,
    sourceInput,
    authorities,
    authorisedParams,
    ...(evidence.expiresAt === undefined ? {} : { expiresAt: evidence.expiresAt }),
    issuedAt: new Date(now).toISOString(),
  }
  const cursorBinding = cursorBindingFrom(base)
  const cursorBindingHash = sha256Hash(cursorBinding)
  const requestDigest = sha256Hash({ selection, params, feed })
  const cacheKey = sha256Hash({
    version: READ_POLICY_CACHE_VERSION,
    binding: cursorBinding,
    ...(base.cost === undefined ? {} : { cost: base.cost }),
    params,
    feed,
  })
  return { ...base, cacheKey, cursorBinding, cursorBindingHash, requestDigest }
}

/**
 * Preflight one v2 read: validate the frozen source, resolve current host authority, resolve the selection and params,
 * and return a plan whose binding every later checkpoint rechecks.
 */
export async function beginReadPolicy(requestInput: ReadPolicyRequest): Promise<PolicyResult<ReadPolicyPlan>> {
  if (!isPlainObject(requestInput)) return refuse("SCHEMA_VIOLATION", "the read policy request must be an object", "Pass the frozen read policy request.")
  if (!isPlainObject(requestInput.context)) return refuse("SCHEMA_VIOLATION", "the read policy request needs the trusted host params context", "Pass the host time, time zone and signed-in account context.")
  const authority = requestInput.authority
  const sourceSnapshot = snapshotJson(requestInput.source, "source")
  if (!sourceSnapshot.ok) return sourceSnapshot
  const selectionSnapshot = requestInput.selection === undefined ? ok(undefined) : snapshotJson(requestInput.selection, "selection")
  if (!selectionSnapshot.ok) return selectionSnapshot
  const paramsSnapshot = requestInput.params === undefined ? ok(undefined) : snapshotJson(requestInput.params, "params")
  if (!paramsSnapshot.ok) return paramsSnapshot
  const feedSnapshot = requestInput.feed === undefined ? ok(undefined) : snapshotJson(requestInput.feed, "feed")
  if (!feedSnapshot.ok) return feedSnapshot
  const request: ReadPolicyRequest = {
    ...requestInput,
    authority,
    source: sourceSnapshot.value,
    context: snapshotContext(requestInput.context),
    ...(selectionSnapshot.value === undefined ? {} : { selection: selectionSnapshot.value }),
    ...(paramsSnapshot.value === undefined ? {} : { params: paramsSnapshot.value }),
    ...(feedSnapshot.value === undefined ? {} : { feed: feedSnapshot.value }),
  }
  const sourceProblems = sourcePolicyProblems(request.source)
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration before reading.")
  const source = request.source
  for (const field of ["plugin", "package", "version", "manifestHash", "consumer", "account", "grantId"] as const) {
    const problem = textProblem(request[field], field, 320)
    if (problem !== undefined) return refuse("SCHEMA_VIOLATION", problem, "Pass the installed package and grant identifiers.")
  }
  if (hashProblem(request.manifestHash, "manifestHash") !== undefined) return refuse("SCHEMA_VIOLATION", "manifestHash must be a sha256 hash", "Pass the installed manifest hash.")
  const shape = selectionShape(request.selection)
  if (!shape.ok) return shape
  if (request.feed !== undefined) {
    if (!isPlainObject(request.feed)) return refuse("SCHEMA_VIOLATION", "feed must be an object", "Pass resolved request fields only.")
    const feedProblems = jsonProblems(request.feed, "feed")
    if (feedProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(feedProblems), "Pass resolved request fields only.")
  }
  const preflightParams = resolveParamValues(source, request.params, request.context)
  if (!preflightParams.ok) return preflightParams
  const preflightCollisions = readInputCollisionProblems({ source, params: preflightParams.value, feed: cloneObject(request.feed) })
  if (preflightCollisions.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(preflightCollisions), "Fix the source input or parameter names.")
  let preflightSelection: ReadPolicySelection | undefined
  if (request.selection !== undefined) {
    const canonical = canonicalGrantSelection(source.scope, request.selection)
    if (!canonical.ok) return canonical
    preflightSelection = canonical.value
  } else if (source.scope === undefined) {
    preflightSelection = { kind: "whole" }
  }
  const query: ReadAuthorityQuery = {
    check: "preflight",
    plugin: request.plugin,
    package: request.package,
    version: request.version,
    manifestHash: request.manifestHash,
    ...(request.consentHash === undefined ? {} : { consentHash: request.consentHash }),
    consumer: request.consumer,
    source: source.id,
    account: request.account,
    grantId: request.grantId,
    ...(request.destinationId === undefined ? {} : { destinationId: request.destinationId }),
    ...(preflightSelection === undefined ? {} : { selection: cloneJson(preflightSelection) as ReadPolicySelection }),
    params: cloneJson(preflightParams.value) as Record<string, unknown>,
    feed: cloneObject(request.feed),
    sourceInput: cloneObject(source.input),
  }
  const asked = await askHost(authority, query)
  if (!asked.ok) return asked
  const clock = authorityClock(authority)
  if (!clock.ok) return clock
  const checked = checkAuthorityEvidence(source, query, asked.value, clock.value)
  if (!checked.ok) return checked
  const evidence = checked.value
  const resolvedSelection = resolveSelection(source.scope, evidence.selection, request.selection)
  if (!resolvedSelection.ok) return resolvedSelection
  if (preflightSelection !== undefined && !sameJson(resolvedSelection.value, preflightSelection)) {
    return refuse("PERMISSION_DENIED", "the resolved selection does not match the value the host authorised", "Re-read within the current grant.")
  }
  const resolvedParams = resolveReadPolicyParams(source, resolvedSelection.value, request.params, request.context, evidence.authorities ?? [], evidence.authorisedParams ?? {})
  if (!resolvedParams.ok) return resolvedParams
  if (!sameJson(resolvedParams.value, preflightParams.value)) {
    return refuse("PERMISSION_DENIED", "the resolved params do not match the values the host authorised", "Re-read under the current host authorisation.")
  }
  const feed = cloneObject(request.feed)
  const sourceInput = cloneObject(source.input)
  return ok(
    assemblePlan({
      source,
      evidence,
      selection: resolvedSelection.value,
      grantSelection: evidence.selection,
      params: resolvedParams.value,
      feed,
      sourceInput,
      now: clock.value,
    }),
  )
}

function planIntegrityProblem(plan: ReadPolicyPlan): string | undefined {
  const recomputed = cursorBindingFrom(plan)
  if (!sameJson(recomputed, plan.cursorBinding)) return "the read plan cursor binding does not match its fields"
  if (cursorBindingHash(plan.cursorBinding) !== plan.cursorBindingHash) return "the read plan cursor binding hash does not match its fields"
  if (sha256Hash({ selection: plan.selection, params: plan.params, feed: plan.feed }) !== plan.requestDigest) {
    return "the read plan request digest does not match its fields"
  }
  if (
    sha256Hash({
      version: READ_POLICY_CACHE_VERSION,
      binding: plan.cursorBinding,
      ...(plan.cost === undefined ? {} : { cost: plan.cost }),
      params: plan.params,
      feed: plan.feed,
    }) !== plan.cacheKey
  ) {
    return "the read plan cache key does not match its fields"
  }
  return undefined
}

/**
 * Recheck the host authority at a later boundary: dispatch, cache hit, delivery, cursor commit or persistence.
 * The current evidence must match the preflight plan exactly and remain current, authorised and unexpired. The host
 * receives immutable snapshots of the exact applied selection, resolved params, feed and source input.
 */
export async function verifyReadAt(
  host: ReadAuthorityHost,
  planInput: ReadPolicyPlan,
  checkpoint: Exclude<ReadPolicyCheckpoint, "preflight" | "direct">,
  _staleNow?: Date | number,
): Promise<PolicyResult<ReadPolicyPlan>> {
  if (!isPlainObject(planInput)) return refuse("PERMISSION_DENIED", "the read has no current policy plan", "Preflight the read with current host authority.")
  const snapshot = snapshotJson(planInput, "plan")
  if (!snapshot.ok) return snapshot
  const plan = snapshot.value
  const sourceIssues = isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"]
  const paid = sourceIssues.length === 0 && (plan.source as unknown as ReadPolicySource).cost.class !== "free"
  const usageRequired = paid && (checkpoint === "cache" || checkpoint === "delivery" || checkpoint === "cursor")
  const postFailure = (failed: ReadFailure): PolicyResult<ReadPolicyPlan> =>
    paid ? { ok: false, failure: noRetryPaidFailure(failed) } : { ok: false, failure: failed }
  if (paid && (typeof plan.invocationId !== "string" || plan.invocationId.length === 0 || plan.invocationId.length > 320)) {
    return postFailure(failure("SCHEMA_VIOLATION", "the paid read plan has no exact invocation id", "Preflight the read with current host authority."))
  }
  const integrity = planIntegrityProblem(plan)
  if (integrity !== undefined) return postFailure(failure("PERMISSION_DENIED", integrity, "Preflight the read again under current host authority."))
  const collisions = readInputCollisionProblems({ source: plan.source, params: plan.params, feed: plan.feed })
  if (collisions.length > 0) return postFailure(failure("SCHEMA_VIOLATION", joinProblems(collisions), "Fix the source input or parameter names."))
  const expected = expectationOf(plan)
  const query: ReadAuthorityQuery = {
    check: checkpoint,
    plugin: plan.plugin,
    package: plan.package,
    version: plan.version,
    manifestHash: plan.manifestHash,
    consentHash: plan.consentHash,
    consumer: plan.consumer,
    source: plan.sourceId,
    account: plan.account,
    grantId: plan.grantId,
    destinationId: plan.destination.id,
    ...(paid ? { invocationId: plan.invocationId } : {}),
    ...(usageRequired ? { usageInvocationId: plan.invocationId } : {}),
    expected: cloneJson(expected) as ReadAuthorityExpectation,
    cacheKey: plan.cacheKey,
    selection: cloneJson(plan.selection) as ReadPolicySelection,
    params: cloneJson(plan.params) as Record<string, unknown>,
    feed: cloneJson(plan.feed) as Record<string, unknown>,
    sourceInput: cloneJson(plan.sourceInput) as Record<string, unknown>,
  }
  const hostQuery: ReadAuthorityQuery = { ...query, expected: cloneJson(expected) as ReadAuthorityExpectation }
  const asked = await askHost(host, hostQuery)
  if (!asked.ok) return postFailure(asked.failure)
  const clock = authorityClock(host)
  if (!clock.ok) return postFailure(clock.failure)
  const checked = checkAuthorityEvidence(plan.source, query, asked.value, clock.value)
  if (!checked.ok) return postFailure(checked.failure)
  const evidence = checked.value
  if ((evidence.expiresAt ?? "") !== (plan.expiresAt ?? "")) {
    return postFailure(failure("PERMISSION_DENIED", "the grant expiry changed since preflight", "Re-read the source under the current grant."))
  }
  if (!sameJson(evidence.destination, plan.destination)) {
    return postFailure(failure("PERMISSION_DENIED", "the destination authority changed during the read", "Re-read under the current destination authorisation."))
  }
  if (!sameJson(evidence.selection, plan.grantSelection)) {
    return postFailure(failure("PERMISSION_DENIED", "the grant selection changed since preflight", "Re-read the source under the current grant."))
  }
  const reResolved = resolveSelection(plan.source.scope, evidence.selection, plan.selection)
  if (!reResolved.ok) return postFailure(reResolved.failure)
  if (!sameJson(reResolved.value, plan.selection)) {
    return postFailure(failure("PERMISSION_DENIED", "the read selection no longer matches the current grant", "Re-read within the current grant."))
  }
  const bindings = checkParamBindings(plan.source, plan.selection, plan.params, evidence.authorities ?? [], evidence.authorisedParams ?? {})
  if (!bindings.ok) return postFailure(bindings.failure)
  if (!sameJson(bindings.value, plan.params)) {
    return postFailure(failure("PERMISSION_DENIED", "the read params no longer match the resolved plan values", "Re-read under the current host authorisation."))
  }
  const { usage: _priorUsage, ...withoutUsage } = plan
  return ok((evidence.usage === undefined ? withoutUsage : { ...withoutUsage, usage: evidence.usage }) as ReadPolicyPlan)
}

/** Recheck a cached read's partition key and current authority before serving it. */
export async function verifyCachedRead(
  host: ReadAuthorityHost,
  plan: ReadPolicyPlan,
  cachedKey: string,
  _staleNow?: Date | number,
): Promise<PolicyResult<ReadPolicyPlan>> {
  if (cachedKey !== plan.cacheKey) {
    const sourceIssues = isPlainObject(plan) && isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"]
    const paid = sourceIssues.length === 0 && (plan.source as unknown as ReadPolicySource).cost.class !== "free"
    const failed = failure("PERMISSION_DENIED", "the cached result belongs to another binding, request or viewer", "Read again within the current binding and request.")
    return { ok: false, failure: paid ? noRetryPaidFailure(failed) : failed }
  }
  return verifyReadAt(host, plan, "cache")
}

/** The canonical cursor binding for a plan. */
export function cursorBindingOf(plan: ReadPolicyPlan): ReadCursorBinding {
  return plan.cursorBinding
}

/** The binding hash stored beside an opaque plugin cursor. */
export function cursorBindingHash(binding: ReadCursorBinding): string {
  return sha256Hash(binding)
}

/** Create the metadata record for an opaque plugin cursor under one plan. */
export function createCursorRecord(plan: ReadPolicyPlan, cursor: unknown, expiresAt?: string): PolicyResult<ReadCursorRecord> {
  if (typeof cursor !== "string" || cursor.length === 0) return refuse("CURSOR_INVALID", "the plugin cursor must be a non-empty string", "Restart the source from the beginning.")
  if (cursor.length > MAX_CURSOR_LENGTH) return refuse("CURSOR_INVALID", `the plugin cursor is over ${MAX_CURSOR_LENGTH} characters`, "Restart the source from the beginning.")
  if (expiresAt !== undefined && !isIsoTime(expiresAt)) return refuse("CURSOR_INVALID", "the cursor expiry is not an ISO date-time", "Restart the source from the beginning.")
  return ok({
    cursor,
    bindingHash: cursorBindingHash(cursorBindingOf(plan)),
    ...(plan.ownerId === undefined ? {} : { ownerId: plan.ownerId }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
  })
}

/** Check a persisted cursor record against the current binding and time. */
export function checkCursorRecord(
  binding: ReadCursorBinding,
  record: unknown,
  now: Date | number,
): PolicyResult<ReadCursorRecord> {
  if (!isPlainObject(record)) return refuse("CURSOR_INVALID", "the cursor record is missing", "Restart the source from the beginning; do not reuse an unbound cursor.")
  if (typeof record["cursor"] !== "string" || record["cursor"].length === 0 || record["cursor"].length > MAX_CURSOR_LENGTH) {
    return refuse("CURSOR_INVALID", "the opaque cursor is malformed", "Restart the source from the beginning.")
  }
  if (record["ownerId"] !== undefined) {
    const problem = textProblem(record["ownerId"], "cursor.ownerId", 320)
    if (problem !== undefined) return refuse("CURSOR_INVALID", problem, "Restart the source from the beginning.")
  }
  if ((binding.ownerId ?? null) !== ((record["ownerId"] as string | undefined) ?? null)) {
    return refuse("CURSOR_INVALID", "the cursor belongs to another account owner", "Restart the source from the beginning; never reuse a cursor across owners.")
  }
  if (record["bindingHash"] !== cursorBindingHash(binding)) {
    return refuse("CURSOR_INVALID", "the cursor belongs to another binding, account, tenant, selection or feed", "Restart the source from the beginning; never reuse a foreign cursor.")
  }
  if (record["expiresAt"] !== undefined && !isIsoTime(record["expiresAt"])) {
    return refuse("CURSOR_INVALID", "the cursor expiry is not an ISO date-time", "Restart the source from the beginning.")
  }
  const millis = now instanceof Date ? now.getTime() : now
  if (!(typeof millis === "number" && Number.isFinite(millis))) return refuse("UNAVAILABLE", "the cursor check has no valid time", "Supply the authenticated host time.")
  if (record["expiresAt"] !== undefined && Date.parse(record["expiresAt"]) <= millis) {
    return refuse("CURSOR_EXPIRED", "the cursor has expired", "Restart the source from the beginning; do not reuse the expired cursor.")
  }
  return ok({
    cursor: record["cursor"],
    bindingHash: record["bindingHash"],
    ...(record["ownerId"] === undefined ? {} : { ownerId: record["ownerId"] as string }),
    ...(record["expiresAt"] === undefined ? {} : { expiresAt: record["expiresAt"] }),
  })
}

/**
 * The inputs to `verifyCursorCommit`: the current plan, prior and next cursor records, and the mandatory expected
 * prior cursor. The expectation and prior record must match the cursor the plan's read actually used: `null` for a
 * first read with no cursor, or the exact cursor in `plan.feed.cursor`. Omission is refused.
 */
export interface CursorCommitRequest {
  readonly authority: ReadAuthorityHost
  readonly plan: ReadPolicyPlan
  readonly prior: ReadCursorRecord | null
  readonly expectedPriorCursor: string | null
  readonly next: ReadCursorRecord
  readonly _staleNow?: Date | number
}

/**
 * Verify a cursor commit with mandatory compare-and-swap on the actual read cursor, prior and next records and active
 * binding. The expectation and prior must match `plan.feed.cursor` exactly, including first-read null. Omitted or
 * mismatched expectation, missing or unexpected prior records and a changed cursor refuse with `CURSOR_INVALID`.
 * Both prior and next records are rechecked after the final async authority lookup with fresh host time; an expired
 * cursor refuses with `CURSOR_EXPIRED`; revoked or changed authority refuses with `PERMISSION_DENIED` and no next
 * record is accepted.
 */
export async function verifyCursorCommit(requestInput: CursorCommitRequest): Promise<PolicyResult<ReadCursorRecord>> {
  if (!isPlainObject(requestInput)) return refuse("CURSOR_INVALID", "the cursor commit request is missing", "Pass the plan, prior and next cursor records and the expected prior cursor.")
  if (!Object.hasOwn(requestInput, "expectedPriorCursor") || requestInput.expectedPriorCursor === undefined) {
    return refuse("CURSOR_INVALID", "the expected prior cursor is mandatory", "Pass the stored prior cursor, or null for a first read.")
  }
  if (!Object.hasOwn(requestInput, "prior") || requestInput.prior === undefined) {
    return refuse("CURSOR_INVALID", "the prior cursor record is mandatory", "Pass the stored prior cursor record, or null for a first read.")
  }
  const authority = requestInput.authority
  const planSnapshot = snapshotJson(requestInput.plan, "plan")
  if (!planSnapshot.ok) return planSnapshot
  const priorSnapshot = requestInput.prior === null ? ok(null) : snapshotJson(requestInput.prior, "prior cursor record")
  if (!priorSnapshot.ok) return priorSnapshot
  const nextSnapshot = snapshotJson(requestInput.next, "next cursor record")
  if (!nextSnapshot.ok) return nextSnapshot
  const plan = planSnapshot.value
  const sourceIssues = isPlainObject(plan.source) ? sourcePolicyProblems(plan.source) : ["source must be an object"]
  const paid = sourceIssues.length === 0 && (plan.source as unknown as ReadPolicySource).cost.class !== "free"
  const cursorFailure = (failed: ReadFailure): PolicyResult<ReadCursorRecord> =>
    paid ? { ok: false, failure: noRetryPaidFailure(failed) } : { ok: false, failure: failed }
  const cursorRefuse = (code: Parameters<typeof failure>[0], what: string, next: string): PolicyResult<ReadCursorRecord> =>
    cursorFailure(failure(code, what, next))
  const binding = cursorBindingOf(plan)
  if (plan.cursorBindingHash !== cursorBindingHash(binding)) {
    return cursorRefuse("PERMISSION_DENIED", "the read plan cursor binding is inconsistent", "Preflight the read again under current host authority.")
  }
  const feed = isPlainObject(plan.feed) ? plan.feed : {}
  const hasReadCursor = Object.hasOwn(feed, "cursor") && feed["cursor"] !== undefined
  const readCursorValue = hasReadCursor ? feed["cursor"] : null
  if (readCursorValue !== null && (typeof readCursorValue !== "string" || readCursorValue.length === 0 || readCursorValue.length > MAX_CURSOR_LENGTH)) {
    return cursorRefuse("CURSOR_INVALID", "the plan's original read cursor is malformed", "Reload the read plan and retry from the beginning.")
  }
  const readCursor: string | null = readCursorValue
  const clock = authorityClock(authority)
  if (!clock.ok) return cursorFailure(clock.failure)
  const expected = requestInput.expectedPriorCursor
  if (expected !== null && (typeof expected !== "string" || expected.length === 0)) {
    return cursorRefuse("CURSOR_INVALID", "the expected prior cursor must be a non-empty string or null", "Pass the stored prior cursor, or null for a first read.")
  }
  if (expected !== readCursor) {
    return cursorRefuse("CURSOR_INVALID", "the expected prior cursor does not match the cursor the read actually used", "Pass the original read cursor, or null for a first read.")
  }
  const priorInput = priorSnapshot.value
  if (readCursor === null) {
    if (priorInput !== null) {
      return cursorRefuse("CURSOR_INVALID", "a prior cursor record was supplied for a first read that used no cursor", "Reload the current cursor and retry; do not advance past an unexpected cursor.")
    }
  } else {
    if (priorInput === null) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor record is missing for the cursor the read used", "Reload the stored cursor before committing; restart from the beginning if none exists.")
    }
    const prior = checkCursorRecord(binding, priorInput, clock.value)
    if (!prior.ok) return cursorFailure(prior.failure)
    if (prior.value.cursor !== readCursor) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor does not match the cursor the read actually used", "Reload the current cursor and retry; do not advance past an unexpected cursor.")
    }
  }
  const next = checkCursorRecord(binding, nextSnapshot.value, clock.value)
  if (!next.ok) return cursorFailure(next.failure)
  const current = await verifyReadAt(authority, plan, "cursor")
  if (!current.ok) return cursorFailure(current.failure)
  const usageCheck = verifyReadUsage(current.value, current.value.usage)
  if (!usageCheck.ok) return cursorFailure(usageCheck.failure)
  const finalClock = authorityClock(authority)
  if (!finalClock.ok) return cursorFailure(finalClock.failure)
  if (priorInput !== null) {
    const priorAfter = checkCursorRecord(binding, priorInput, finalClock.value)
    if (!priorAfter.ok) return cursorFailure(priorAfter.failure)
    if (priorAfter.value.cursor !== readCursor) {
      return cursorRefuse("CURSOR_INVALID", "the prior cursor does not match the cursor the read actually used", "Reload the current cursor and retry; do not advance past an unexpected cursor.")
    }
  }
  const nextAfter = checkCursorRecord(binding, nextSnapshot.value, finalClock.value)
  if (!nextAfter.ok) return cursorFailure(nextAfter.failure)
  return ok(nextAfter.value)
}

/**
 * Verify one direct page ingest against host-verified provenance for its approved read binding. Provenance comes only
 * from the host resolver; a caller-supplied owner is never proof. When the host cannot prove provenance, the direct
 * route is disabled with its refusal.
 */
export async function verifyDirectIngest(requestInput: DirectIngestRequest): Promise<PolicyResult<ReadPolicyPlan>> {
  if (!isPlainObject(requestInput)) return refuse("SCHEMA_VIOLATION", "the direct ingest request must be an object", "Pass the frozen read policy request.")
  if (!isPlainObject(requestInput.context)) return refuse("SCHEMA_VIOLATION", "the direct ingest request needs the trusted host params context", "Pass the host time, time zone and signed-in account context.")
  const authority = requestInput.authority
  const sourceSnapshot = snapshotJson(requestInput.source, "source")
  if (!sourceSnapshot.ok) return sourceSnapshot
  const bindingSnapshot = snapshotJson(requestInput.binding, "binding")
  if (!bindingSnapshot.ok) return bindingSnapshot
  const paramsSnapshot = requestInput.params === undefined ? ok(undefined) : snapshotJson(requestInput.params, "params")
  if (!paramsSnapshot.ok) return paramsSnapshot
  const feedSnapshot = requestInput.feed === undefined ? ok(undefined) : snapshotJson(requestInput.feed, "feed")
  if (!feedSnapshot.ok) return feedSnapshot
  if (!Object.hasOwn(requestInput, "page") || requestInput.page === undefined) {
    return refuse("SCHEMA_VIOLATION", "direct ingest requires the actual page being ingested", "Pass the exact page and its account.")
  }
  const pageSnapshot = snapshotJson(requestInput.page, "page")
  if (!pageSnapshot.ok) return pageSnapshot
  if (!isPlainObject(pageSnapshot.value)) return refuse("SCHEMA_VIOLATION", "the direct page must be a JSON object", "Pass the page the plugin returned.")
  const page = pageSnapshot.value
  const context = snapshotContext(requestInput.context)
  const source = sourceSnapshot.value
  const binding = bindingSnapshot.value
  const provenance = requestInput["provenance"]
  const sourceProblems = sourcePolicyProblems(source)
  if (sourceProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(sourceProblems), "Fix the source declaration before ingesting.")
  for (const field of ["plugin", "package", "version", "manifestHash", "consumer", "account", "grantId"] as const) {
    const problem = textProblem(requestInput[field], field, 1024)
    if (problem !== undefined) return refuse("SCHEMA_VIOLATION", problem, "Pass the approved binding and host-verified provenance.")
  }
  const provenanceProblem = textProblem(provenance, "provenance", 1024)
  if (provenanceProblem !== undefined) return refuse("SCHEMA_VIOLATION", provenanceProblem, "Pass the approved binding and host-verified provenance.")
  if (hashProblem(requestInput.manifestHash, "manifestHash") !== undefined) return refuse("SCHEMA_VIOLATION", "manifestHash must be a sha256 hash", "Pass the installed manifest hash.")
  if (!isPlainObject(binding)) return refuse("SCHEMA_VIOLATION", "direct ingest must name its persisted binding", "Pass the stored binding id, grant revision and consent hash.")
  for (const field of ["bindingId", "grantId", "consentHash"] as const) {
    const problem = textProblem(binding[field], `binding.${field}`, 320)
    if (problem !== undefined) return refuse("SCHEMA_VIOLATION", problem, "Pass the stored binding fields.")
  }
  if (hashProblem(binding.consentHash, "binding.consentHash") !== undefined) return refuse("SCHEMA_VIOLATION", "binding.consentHash must be a sha256 hash", "Pass the stored consent hash.")
  if (!(typeof binding.grantRevision === "number" && Number.isSafeInteger(binding.grantRevision) && binding.grantRevision >= 0)) {
    return refuse("SCHEMA_VIOLATION", "binding.grantRevision must be a non-negative integer within the safe range", "Pass the stored grant revision.")
  }
  const selectionShapeResult = binding.selection === undefined ? ok(undefined) : selectionShape(binding.selection)
  if (!selectionShapeResult.ok) return selectionShapeResult
  if (feedSnapshot.value !== undefined) {
    if (!isPlainObject(feedSnapshot.value)) return refuse("SCHEMA_VIOLATION", "feed must be an object", "Pass resolved request fields only.")
    const feedProblems = jsonProblems(feedSnapshot.value, "feed")
    if (feedProblems.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(feedProblems), "Pass resolved request fields only.")
  }
  const pageAccountValue = page["account"]
  if (pageAccountValue !== undefined && (typeof pageAccountValue !== "string" || pageAccountValue.length === 0)) {
    return refuse("SCHEMA_VIOLATION", "the direct page account must be a non-empty string", "Pass the page the plugin returned.")
  }
  if (requestInput.pageAccount !== undefined && (typeof requestInput.pageAccount !== "string" || requestInput.pageAccount.length === 0)) {
    return refuse("SCHEMA_VIOLATION", "the page account must be a non-empty string", "Pass the approved account alias.")
  }
  if (typeof pageAccountValue === "string" && requestInput.pageAccount !== undefined && pageAccountValue !== requestInput.pageAccount) {
    return refuse("ACCOUNT_MISMATCH", "the direct page names two different accounts", "Ingest only pages from the verified account binding.")
  }
  const assertedAccount = typeof pageAccountValue === "string" ? pageAccountValue : requestInput.pageAccount
  if (assertedAccount === undefined) return refuse("ACCOUNT_MISMATCH", "the direct page names no account", "Ingest only pages from the verified account binding.")
  const preflightParams = resolveParamValues(source, paramsSnapshot.value, context)
  if (!preflightParams.ok) return preflightParams
  const preflightCollisions = readInputCollisionProblems({ source, params: preflightParams.value, feed: cloneObject(feedSnapshot.value) })
  if (preflightCollisions.length > 0) return refuse("SCHEMA_VIOLATION", joinProblems(preflightCollisions), "Fix the source input or parameter names.")
  let preflightSelection: ReadPolicySelection | undefined
  if (binding.selection !== undefined) {
    const canonical = canonicalGrantSelection(source.scope, binding.selection)
    if (!canonical.ok) return canonical
    preflightSelection = canonical.value
  } else if (source.scope === undefined) {
    preflightSelection = { kind: "whole" }
  }
  const postFailure = (failed: ReadFailure): PolicyResult<ReadPolicyPlan> =>
    source.cost.class === "free" ? { ok: false, failure: failed } : { ok: false, failure: noRetryPaidFailure(failed) }
  const baseQuery: ReadAuthorityQuery = {
    check: "direct",
    plugin: requestInput.plugin,
    package: requestInput.package,
    version: requestInput.version,
    manifestHash: requestInput.manifestHash,
    ...(requestInput.consentHash === undefined ? {} : { consentHash: requestInput.consentHash }),
    consumer: requestInput.consumer,
    source: source.id,
    account: requestInput.account,
    grantId: requestInput.grantId,
    provenance,
    binding: {
      bindingId: binding.bindingId,
      grantId: binding.grantId,
      grantRevision: binding.grantRevision,
      consentHash: binding.consentHash,
    },
    ...(requestInput.destinationId === undefined ? {} : { destinationId: requestInput.destinationId }),
    ...(preflightSelection === undefined ? {} : { selection: cloneJson(preflightSelection) as ReadPolicySelection }),
    params: cloneJson(preflightParams.value) as Record<string, unknown>,
    feed: cloneObject(feedSnapshot.value),
    sourceInput: cloneObject(source.input),
  }
  const asked = await askHost(authority, baseQuery)
  if (!asked.ok) return postFailure(asked.failure)
  const clock = authorityClock(authority)
  if (!clock.ok) return postFailure(clock.failure)
  const checked = checkAuthorityEvidence(source, baseQuery, asked.value, clock.value)
  if (!checked.ok) return postFailure(checked.failure)
  const evidence = checked.value
  if (
    evidence.bindingId !== binding.bindingId ||
    evidence.grantId !== binding.grantId ||
    evidence.grantRevision !== binding.grantRevision ||
    evidence.consentHash !== binding.consentHash
  ) {
    return postFailure(failure("PERMISSION_DENIED", "the host provenance does not match the active binding revision and consent", "Use the approved read binding or run a new read."))
  }
  if (assertedAccount !== evidence.account) {
    return postFailure(failure("ACCOUNT_MISMATCH", "the direct page names another account than the verified binding", "Ingest only pages from the approved account binding."))
  }
  const resolvedSelection = resolveSelection(source.scope, evidence.selection, binding.selection)
  if (!resolvedSelection.ok) return postFailure(resolvedSelection.failure)
  if (preflightSelection !== undefined && !sameJson(resolvedSelection.value, preflightSelection)) {
    return postFailure(failure("PERMISSION_DENIED", "the resolved direct selection does not match the value the host authorised", "Run a new read under the current grant."))
  }
  const resolvedParams = resolveReadPolicyParams(source, resolvedSelection.value, paramsSnapshot.value, context, evidence.authorities ?? [], evidence.authorisedParams ?? {})
  if (!resolvedParams.ok) return postFailure(resolvedParams.failure)
  if (!sameJson(resolvedParams.value, preflightParams.value)) {
    return postFailure(failure("PERMISSION_DENIED", "the resolved direct params do not match the values the host authorised", "Run a new read under the current host authorisation."))
  }
  const feed = cloneObject(feedSnapshot.value)
  const sourceInput = cloneObject(source.input)
  const candidate = assemblePlan({
    source,
    evidence,
    selection: resolvedSelection.value,
    grantSelection: evidence.selection,
    params: resolvedParams.value,
    feed,
    sourceInput,
    now: clock.value,
  })
  const pageDigest = sha256Hash(page)
  const accountDigest = sha256Hash({ account: evidence.account })
  const provenanceDigest = sha256Hash({
    provenance,
    bindingId: evidence.bindingId,
    grantId: evidence.grantId,
    grantRevision: evidence.grantRevision,
    consentHash: evidence.consentHash,
    plugin: evidence.plugin,
    package: evidence.package,
    version: evidence.version,
    source: source.id,
    account: evidence.account,
    selection: candidate.selection,
    params: candidate.params,
    feed: candidate.feed,
    sourceInput: candidate.sourceInput,
    ...(candidate.cost === undefined ? {} : { cost: candidate.cost }),
    bindingHash: candidate.cursorBindingHash,
    pageDigest,
    accountDigest,
  })
  const directPlan: ReadPolicyPlan = { ...candidate, invocationId: provenanceDigest }
  const expected = expectationOf(directPlan)
  // Fresh authority check after asynchronous resolution: the host must verify the provenance token is bound to the
  // exact resolved request, subset, feed, authenticated cost, page and account digest, not merely to the original
  // read token, and must authenticate exact measured usage for this direct invocation on a paid source.
  const verifyQuery: ReadAuthorityQuery = {
    ...baseQuery,
    selection: cloneJson(directPlan.selection) as ReadPolicySelection,
    params: cloneJson(directPlan.params) as Record<string, unknown>,
    feed: cloneJson(directPlan.feed) as Record<string, unknown>,
    sourceInput: cloneJson(directPlan.sourceInput) as Record<string, unknown>,
    bindingHash: directPlan.cursorBindingHash,
    pageDigest,
    accountDigest,
    invocationId: provenanceDigest,
    ...(source.cost.class === "free" ? {} : { usageInvocationId: provenanceDigest }),
    provenanceDigest,
    expected: cloneJson(expected) as ReadAuthorityExpectation,
  }
  const hostVerifyQuery: ReadAuthorityQuery = { ...verifyQuery, expected: cloneJson(expected) as ReadAuthorityExpectation }
  const verified = await askHost(authority, hostVerifyQuery)
  if (!verified.ok) return postFailure(verified.failure)
  const clock2 = authorityClock(authority)
  if (!clock2.ok) return postFailure(clock2.failure)
  const checked2 = checkAuthorityEvidence(source, verifyQuery, verified.value, clock2.value)
  if (!checked2.ok) return postFailure(checked2.failure)
  if ((checked2.value.expiresAt ?? "") !== (directPlan.expiresAt ?? "")) {
    return postFailure(failure("PERMISSION_DENIED", "the grant expiry changed during direct ingest verification", "Run a new read under the current grant."))
  }
  const bindings = checkParamBindings(source, directPlan.selection, directPlan.params, checked2.value.authorities ?? [], checked2.value.authorisedParams ?? {})
  if (!bindings.ok) return postFailure(bindings.failure)
  if (!sameJson(bindings.value, directPlan.params)) {
    return postFailure(failure("PERMISSION_DENIED", "the direct params no longer match the verified plan values", "Run a new read under the current host authorisation."))
  }
  if (source.cost.class !== "free") {
    const hostUsage = checked2.value.usage
    const usageCheck = verifyReadUsage(directPlan, hostUsage)
    if (!usageCheck.ok) return postFailure(usageCheck.failure)
    const reported = checkReportedUsage(source.cost, page["cost"], hostUsage!.usd_micros)
    if (reported !== undefined) return postFailure(reported)
  }
  return ok(directPlan)
}
