import { type Cost } from "./manifest/types.js";
import { type ReadFailure } from "./internal/failure.js";
import { type ParamsContext } from "./params.js";
/** The frozen read policy wire version. */
export declare const READ_POLICY_VERSION: 2;
/** The cursor binding version for a v2 read policy cursor record. */
export declare const READ_POLICY_CURSOR_VERSION: 1;
/** The cache partition version for a v2 read policy cache key. */
export declare const READ_POLICY_CACHE_VERSION: 1;
/** A checked read-policy value, or a read failure in the contract's sentence form. */
export type PolicyResult<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly failure: ReadFailure;
};
/** One declared scope key. */
export interface ReadPolicyScopeKey {
    /** The key a person confirms, such as `channels` or `query`. */
    readonly key: string;
    /** `set`: a non-empty list of exact strings; `scalar`: one JSON scalar; `opaque`: any JSON value. */
    readonly kind: "set" | "scalar" | "opaque";
    /** Only on a set: true declares an independent dimension where a request may narrow within the grant. */
    readonly independent?: boolean | undefined;
    /** True when membership can change over time; dynamic dimensions require exact equality. */
    readonly dynamic?: boolean | undefined;
    /** Published cardinality of a set or array. */
    readonly cardinality?: {
        readonly min?: number | undefined;
        readonly max?: number | undefined;
    } | undefined;
    /** Published default value; omission of a request selection still inherits the grant. */
    readonly default?: unknown;
    /** Human meaning shown at consent. */
    readonly describe: string;
}
/** The filters a source declares. Absent: only whole-source consent is possible. */
export interface ReadPolicyScope {
    readonly describe: string;
    readonly keys: readonly ReadPolicyScopeKey[];
    readonly suggest?: {
        readonly method: string;
        readonly operations?: readonly string[] | undefined;
    } | undefined;
}
/** How a read-time param is authorised. */
export type ReadPolicyParamBinding = {
    readonly kind: "scope";
    readonly key: string;
} | {
    readonly kind: "trusted";
} | {
    readonly kind: "authority";
    readonly capability: string;
};
/** One snapshot param in the frozen v2 read declaration. */
export interface ReadPolicyParam {
    /** JSON Schema 2020-12 of the resolved value. */
    readonly schema: Readonly<Record<string, unknown>>;
    readonly relative?: boolean | undefined;
    readonly me?: boolean | undefined;
    readonly required?: boolean | readonly string[] | undefined;
    readonly describe?: string | undefined;
    readonly default?: unknown;
    readonly binding: ReadPolicyParamBinding;
}
/** The frozen v2 source fields the read policy reads. */
export interface ReadPolicySource {
    readonly id: string;
    readonly kind: "events" | "snapshot";
    readonly method: string;
    readonly input?: Readonly<Record<string, unknown>> | undefined;
    /** Required in v2; a missing value is not inferred. */
    readonly private: boolean;
    /** Required in v2; the policy never infers a category from ids or labels. */
    readonly category: string;
    /** Provider operations the source may assert; non-empty. */
    readonly operations: readonly string[];
    /** Required cost declaration: free states no units, billed states priced units, metered may omit units (unknown price). */
    readonly cost: Cost;
    readonly maxBytes?: number | undefined;
    readonly scope?: ReadPolicyScope | undefined;
    readonly params?: Readonly<Record<string, ReadPolicyParam>> | undefined;
    readonly signals?: readonly string[] | undefined;
    readonly reads?: string | undefined;
    readonly output?: string | undefined;
    readonly thumbnails?: true | undefined;
    readonly details?: readonly {
        readonly id: string;
        readonly method: string;
    }[] | undefined;
}
/** A persisted grant selection: discriminated whole-source or restricted selection. */
export type ReadPolicySelection = {
    readonly kind: "whole";
} | {
    readonly kind: "restricted";
    readonly values: Readonly<Record<string, unknown>>;
};
/** Where a read delivers. The host authenticates the destination and its audience authority. */
export interface ReadPolicyDestination {
    readonly id: string;
    readonly kind: "personal" | "shared" | "unknown";
    readonly authorized: boolean;
    readonly audiences?: readonly string[];
}
/** Verified identity evidence, when the account has one. Exact issuer and subject bytes are preserved. */
export interface ReadVerifiedIdentity {
    readonly issuer: string;
    readonly subject: string;
}
/** One measured count per declared price unit. */
export interface ReadCostUnitCount {
    /** The declared unit name, such as `call` or `company`. */
    readonly per: string;
    /** The authoritative measured count, a non-negative integer within the safe range. */
    readonly count: number;
}
/**
 * A cost amount the host can enforce: exact USD micros, exact decimal USD, or measured unit counts converted through
 * the source's declared price units. Anything that cannot convert exactly to whole USD micros is refused.
 */
export type ReadCostAmount = {
    readonly usd_micros: number;
} | {
    readonly usd: number;
} | {
    readonly units: readonly ReadCostUnitCount[];
};
/** The authenticated host-authorised bound for one paid read and the current host ceiling. */
export interface ReadCostAuthority {
    readonly bound: ReadCostAmount;
    readonly ceiling: ReadCostAmount;
}
/** Exact checked USD micros for one completed paid read. */
export interface ReadCostUsage {
    readonly usd_micros: number;
}
/** Host-authenticated exact total measured usage for one exact read invocation. */
export interface ReadAuthenticatedUsage extends ReadCostUsage {
    /** The exact invocation the host verified this total for. */
    readonly invocationId: string;
}
/** Measured usage reported by a completed read: an authoritative USD amount, declared unit counts, or both. */
export interface ReadMeasuredUsage {
    readonly usd_micros?: number;
    readonly usd?: number;
    readonly units?: readonly ReadCostUnitCount[];
}
/** The current host-verified read authority. Never assembled from caller JSON. */
export interface ReadAuthorityBinding {
    readonly principal: string;
    readonly consumer: string;
    readonly tenant: string;
    readonly destination: ReadPolicyDestination;
    readonly bindingId: string;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly source: string;
    readonly account: string;
    readonly credentialId?: string;
    readonly ownerId?: string | undefined;
    readonly identity?: ReadVerifiedIdentity;
    readonly manifestHash: string;
    readonly consentHash: string;
    readonly packageHash: string;
    readonly grantId: string;
    readonly grantRevision: number;
    readonly selection: ReadPolicySelection;
    /** Paid reads only: the host-authorised bound and current ceiling, normalised to exact USD micros. */
    readonly cost?: ReadCostAuthority | undefined;
    /** Paid reads only: authenticated host-verified exact usage for the queried invocation. */
    readonly usage?: ReadAuthenticatedUsage | undefined;
    readonly expiresAt?: string;
    readonly revoked?: boolean;
    readonly disabled?: boolean;
    readonly feedParameters?: Readonly<Record<string, unknown>>;
    readonly authorities?: readonly string[];
    /** Host-verified exact values for authority-bound params, keyed by the manifest param name. */
    readonly authorisedParams?: Readonly<Record<string, unknown>>;
}
/** The bindings a later checkpoint must still match. */
export interface ReadAuthorityExpectation {
    readonly principal: string;
    readonly consumer: string;
    readonly tenant: string;
    readonly destination: ReadPolicyDestination;
    readonly bindingId: string;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly source: string;
    readonly account: string;
    readonly credentialId?: string;
    readonly ownerId?: string | undefined;
    readonly identity?: ReadVerifiedIdentity;
    readonly manifestHash: string;
    readonly consentHash: string;
    readonly packageHash: string;
    readonly grantId: string;
    readonly grantRevision: number;
    readonly selection: ReadPolicySelection;
    /** Paid reads only: the checked bound and ceiling that later checkpoints must still match. */
    readonly cost?: ReadCostAuthority | undefined;
    readonly feedParameters?: Readonly<Record<string, unknown>>;
    readonly authorities?: readonly string[];
    readonly authorisedParams?: Readonly<Record<string, unknown>>;
}
/** Which boundary asks the host for current evidence. */
export type ReadPolicyCheckpoint = "preflight" | "dispatch" | "cache" | "delivery" | "cursor" | "direct";
/** What the host authority resolver receives. It uses its authenticated transport context for identity and tenant. */
export interface ReadAuthorityQuery {
    readonly check: ReadPolicyCheckpoint;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly manifestHash: string;
    /** Current installed consent projection hash, when the caller has it. */
    readonly consentHash?: string | undefined;
    readonly consumer: string;
    readonly source: string;
    readonly account: string;
    readonly grantId: string;
    readonly destinationId?: string;
    readonly expected?: ReadAuthorityExpectation;
    readonly provenance?: string;
    /** Direct ingest binding evidence: the persisted active binding and exact resolved request. */
    readonly binding?: {
        readonly bindingId: string;
        readonly grantId: string;
        readonly grantRevision: number;
        readonly consentHash: string;
    };
    /** Exact applied canonical selection. Preflight includes it when known before lookup; later checks always do. */
    readonly selection?: ReadPolicySelection;
    /** Immutable resolved params, including published defaults, relative times and trusted `$me` values. */
    readonly params?: Readonly<Record<string, unknown>>;
    /** Immutable resolved request feed, such as since, limit, cursor, thumbnails and pick. */
    readonly feed?: Readonly<Record<string, unknown>>;
    /** Immutable fixed source input that selects the source. */
    readonly sourceInput?: Readonly<Record<string, unknown>>;
    readonly bindingHash?: string;
    readonly provenanceDigest?: string;
    readonly pageDigest?: string;
    readonly accountDigest?: string;
    readonly cacheKey?: string;
    readonly cursor?: string;
    /** Exact paid invocation sent to the trusted transport at dispatch and later checkpoints. */
    readonly invocationId?: string;
    /** When set, the evidence must include authenticated exact usage for this exact invocation. */
    readonly usageInvocationId?: string;
}
/** The host resolver's answer: current verified evidence, or a coded refusal. */
export type ReadAuthorityResult = {
    readonly ok: true;
    readonly evidence: ReadAuthorityBinding;
} | {
    readonly ok: false;
    readonly code?: string;
    readonly what?: string;
    readonly next?: string;
};
/** The trusted server-side authority source. Every call resolves current state; no naked revision or identity is proof. */
export interface ReadAuthorityHost {
    resolve(query: ReadAuthorityQuery): Promise<ReadAuthorityResult>;
    /** Optional trusted host clock; when absent each authority checkpoint uses a fresh local time. */
    now?(): Date | number;
}
/** The trusted server-side policy attachment a read host provides. Caller request JSON never supplies these fields. */
export interface ReadPolicyHost {
    readonly authority: ReadAuthorityHost;
    /** Optional compatibility metadata; may only exactly restate manifest-declared scope and paramBindings. */
    readonly metadata?: ReadPolicyCompileMetadata | ((source: ReadPolicyManifestSource) => ReadPolicyCompileMetadata | undefined) | undefined;
}
/** The frozen v2 input to `beginReadPolicy`. */
export interface ReadPolicyRequest {
    readonly source: ReadPolicySource;
    readonly authority: ReadAuthorityHost;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly manifestHash: string;
    /** The current installed consent projection hash, when the host has it. */
    readonly consentHash?: string | undefined;
    readonly consumer: string;
    readonly account: string;
    readonly grantId: string;
    readonly destinationId?: string;
    /** Omitted inherits the full grant selection. Explicit `{}` is refused. */
    readonly selection?: unknown;
    readonly params?: Readonly<Record<string, unknown>>;
    readonly context: ParamsContext;
    /** Resolved request fields for cache partitioning, such as since, limit and thumbnails. */
    readonly feed?: Readonly<Record<string, unknown>>;
}
/**
 * The request-side v2 policy attachment on `ReadRequest`. It carries only request choices; the authority resolver and
 * reviewed source metadata are trusted server-side fields on `ReadHost.policy`, never caller JSON.
 */
export interface ReadPolicyAttachment {
    readonly grantId: string;
    readonly destinationId?: string;
    readonly selection?: unknown;
    /** Stored opaque cursor record; required when a v2 events request supplies a cursor. */
    readonly cursor?: ReadCursorRecord;
}
/** The installed v2 manifest source shape `compileReadPolicySource` reads. */
export interface ReadPolicyManifestSource {
    readonly id: string;
    readonly kind: "events" | "snapshot";
    readonly method: string;
    readonly input?: Readonly<Record<string, unknown>> | undefined;
    readonly private: boolean;
    readonly category: string;
    readonly operations: readonly string[];
    readonly cost: Cost;
    readonly maxBytes?: number | undefined;
    readonly scope?: {
        readonly keys: readonly (string | ReadPolicyScopeKey)[];
        readonly describe: string;
        readonly suggest?: {
            readonly method: string;
            readonly operations?: readonly string[] | undefined;
        } | undefined;
    } | undefined;
    readonly params?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
    readonly signals?: readonly string[] | undefined;
    readonly reads?: string | undefined;
    readonly output?: string | undefined;
    readonly thumbnails?: true | undefined;
    readonly details?: readonly {
        readonly id: string;
        readonly method: string;
    }[] | undefined;
}
/** Compatibility metadata the compiler accepts only as an exact restatement of manifest-declared semantics. */
export interface ReadPolicyCompileMetadata {
    readonly scope?: ReadPolicyScope | undefined;
    readonly paramBindings?: Readonly<Record<string, ReadPolicyParamBinding>> | undefined;
}
/** A cursor binding for one exact v2 read binding and selection. */
export interface ReadCursorBinding {
    readonly policyVersion: typeof READ_POLICY_VERSION;
    readonly cursorVersion: typeof READ_POLICY_CURSOR_VERSION;
    readonly bindingId: string;
    readonly grantId: string;
    readonly grantRevision: number;
    readonly consentHash: string;
    readonly manifestHash: string;
    readonly packageHash: string;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly source: string;
    readonly account: string;
    readonly credentialId?: string;
    readonly ownerId?: string | undefined;
    readonly identity?: ReadVerifiedIdentity;
    readonly principal: string;
    readonly consumer: string;
    readonly tenant: string;
    readonly destinationId: string;
    readonly selection: ReadPolicySelection;
    readonly feedParameters: Readonly<Record<string, unknown>>;
    readonly sourceInput: Readonly<Record<string, unknown>>;
}
/** The persisted metadata beside an opaque plugin cursor. */
export interface ReadCursorRecord {
    /** The plugin's opaque cursor string, never parsed by the policy. */
    readonly cursor: string;
    /** The binding hash this cursor was issued under. */
    readonly bindingHash: string;
    /** Optional owner identifier bound to this cursor. */
    readonly ownerId?: string | undefined;
    /** Optional cursor expiry, ISO 8601. */
    readonly expiresAt?: string;
}
/** The preflight plan every later checkpoint rechecks. */
export interface ReadPolicyPlan {
    readonly policyVersion: typeof READ_POLICY_VERSION;
    readonly source: ReadPolicySource;
    readonly plugin: string;
    readonly package: string;
    readonly version: string;
    readonly manifestHash: string;
    readonly consentHash: string;
    readonly packageHash: string;
    readonly principal: string;
    readonly consumer: string;
    readonly tenant: string;
    readonly destination: ReadPolicyDestination;
    readonly bindingId: string;
    readonly sourceId: string;
    readonly account: string;
    readonly credentialId?: string;
    readonly ownerId?: string | undefined;
    readonly identity?: ReadVerifiedIdentity;
    readonly grantId: string;
    readonly grantRevision: number;
    readonly grantSelection: ReadPolicySelection;
    readonly selection: ReadPolicySelection;
    readonly cost?: ReadCostAuthority | undefined;
    readonly params: Readonly<Record<string, unknown>>;
    readonly feed: Readonly<Record<string, unknown>>;
    readonly feedParameters: Readonly<Record<string, unknown>>;
    readonly sourceInput: Readonly<Record<string, unknown>>;
    readonly authorities: readonly string[];
    readonly authorisedParams: Readonly<Record<string, unknown>>;
    readonly expiresAt?: string;
    readonly issuedAt: string;
    /** Unique id of this exact read invocation; host usage evidence must echo it. */
    readonly invocationId: string;
    /** Set on a checkpoint result after host-authenticated usage verification. */
    readonly usage?: ReadAuthenticatedUsage | undefined;
    readonly cacheKey: string;
    readonly cursorBinding: ReadCursorBinding;
    readonly cursorBindingHash: string;
    readonly requestDigest: string;
}
/** A direct page's claim to belong to one approved binding; the host provenance is still required. */
export interface DirectIngestRequest extends Omit<ReadPolicyRequest, "selection"> {
    readonly provenance: string;
    readonly binding: {
        readonly bindingId: string;
        readonly grantId: string;
        readonly grantRevision: number;
        readonly consentHash: string;
        readonly selection?: unknown;
    };
    /** The actual page being ingested; its exact canonical page and account digests bind the provenance. */
    readonly page: unknown;
    /** A caller's page account is only compared after the host evidence; it is never proof. */
    readonly pageAccount?: string;
}
/** True unless a source is explicitly classified non-personal. Old/unclassified data is treated as personal. */
export declare function sourceIsPersonal(source: {
    readonly private?: unknown;
}): boolean;
/**
 * Compile an installed v2 manifest source into the frozen read-policy interface. The manifest itself publishes the
 * classification, category, operations, cost, fixed input, scope descriptors and param bindings; those declarations
 * are part of the reviewed manifest and consent hash. A bare scope key is the shorthand for an exact non-independent
 * set. `metadata` is kept only for API compatibility: it may repeat the manifest declaration exactly as a no-op, but
 * it cannot add, rename, change or widen scope or param policy.
 */
export declare function compileReadPolicySource(source: ReadPolicyManifestSource, metadata?: ReadPolicyCompileMetadata): PolicyResult<ReadPolicySource>;
/** Every reason a frozen read-policy source declaration is invalid; empty when it is valid. */
export declare function sourcePolicyProblems(source: unknown): readonly string[];
/**
 * Resolve one request selection against its grant selection and source descriptor.
 *
 * Omission inherits the full grant. Explicit `{}` and empty lists are refused. A restricted request must keep every
 * grant key; only a declared independent static set dimension accepts a subset. Dynamic, non-independent set, scalar
 * and opaque dimensions require exact equality. The returned selection is canonical (sorted unique sets, preserved
 * scalar types and order-sensitive opaque values).
 */
export declare function resolveSelection(scope: ReadPolicyScope | undefined, grant: unknown, requested: unknown): PolicyResult<ReadPolicySelection>;
/** The canonical JSON bytes of a canonical selection. */
export declare function canonicalSelectionJson(selection: ReadPolicySelection): string;
/** `sha256:` over the canonical selection JSON, shared across languages. */
export declare function selectionDigest(selection: ReadPolicySelection): string;
/**
 * Resolve a snapshot source's params through trusted host context and enforce every frozen param binding.
 * A scope-bound param must be present (or resolved from its published default) and remain within the restricted
 * selection; an authority-bound param needs a host-verified capability and an exact name/value proof in
 * `authorisedParams`; trusted params are relative or `$me`.
 */
export declare function resolveReadPolicyParams(source: ReadPolicySource, selection: ReadPolicySelection, requested: unknown, context: ParamsContext, authorities?: readonly string[], authorisedParams?: Readonly<Record<string, unknown>>): PolicyResult<Record<string, unknown>>;
type UsagePlan = Pick<ReadPolicyPlan, "source" | "cost"> & {
    readonly invocationId?: string | undefined;
};
/**
 * Check host-authenticated measured usage for one exact invocation against the plan's authorised bound and current
 * ceiling. A free source keeps its ordinary behaviour and needs no usage. A paid source needs the host's exact
 * `{ invocationId, usd_micros }` proof matching the plan's invocation; self-reported handler or provider JSON is not
 * proof. Absent, wrongly attributed, unconvertible or over-bound usage refuses and never invites a retry.
 */
export declare function verifyReadUsage(planInput: UsagePlan, usage: unknown): PolicyResult<ReadCostUsage>;
/**
 * Check one host evidence snapshot against the query and source classification. It validates the evidence shape,
 * binding fields, expiry, revocation, destination/privacy and expected checkpoint equality. It never accepts caller
 * JSON as proof; callers obtain the snapshot from `ReadAuthorityHost.resolve`.
 */
export declare function checkAuthorityEvidence(source: ReadPolicySource, query: ReadAuthorityQuery, evidence: unknown, now: Date | number): PolicyResult<ReadAuthorityBinding>;
/**
 * Preflight one v2 read: validate the frozen source, resolve current host authority, resolve the selection and params,
 * and return a plan whose binding every later checkpoint rechecks.
 */
export declare function beginReadPolicy(requestInput: ReadPolicyRequest): Promise<PolicyResult<ReadPolicyPlan>>;
/**
 * Recheck the host authority at a later boundary: dispatch, cache hit, delivery, cursor commit or persistence.
 * The current evidence must match the preflight plan exactly and remain current, authorised and unexpired. The host
 * receives immutable snapshots of the exact applied selection, resolved params, feed and source input.
 */
export declare function verifyReadAt(host: ReadAuthorityHost, planInput: ReadPolicyPlan, checkpoint: Exclude<ReadPolicyCheckpoint, "preflight" | "direct">, _staleNow?: Date | number): Promise<PolicyResult<ReadPolicyPlan>>;
/** Recheck a cached read's partition key and current authority before serving it. */
export declare function verifyCachedRead(host: ReadAuthorityHost, plan: ReadPolicyPlan, cachedKey: string, _staleNow?: Date | number): Promise<PolicyResult<ReadPolicyPlan>>;
/** The canonical cursor binding for a plan. */
export declare function cursorBindingOf(plan: ReadPolicyPlan): ReadCursorBinding;
/** The binding hash stored beside an opaque plugin cursor. */
export declare function cursorBindingHash(binding: ReadCursorBinding): string;
/** Create the metadata record for an opaque plugin cursor under one plan. */
export declare function createCursorRecord(plan: ReadPolicyPlan, cursor: unknown, expiresAt?: string): PolicyResult<ReadCursorRecord>;
/** Check a persisted cursor record against the current binding and time. */
export declare function checkCursorRecord(binding: ReadCursorBinding, record: unknown, now: Date | number): PolicyResult<ReadCursorRecord>;
/**
 * The inputs to `verifyCursorCommit`: the current plan, prior and next cursor records, and the mandatory expected
 * prior cursor. The expectation and prior record must match the cursor the plan's read actually used: `null` for a
 * first read with no cursor, or the exact cursor in `plan.feed.cursor`. Omission is refused.
 */
export interface CursorCommitRequest {
    readonly authority: ReadAuthorityHost;
    readonly plan: ReadPolicyPlan;
    readonly prior: ReadCursorRecord | null;
    readonly expectedPriorCursor: string | null;
    readonly next: ReadCursorRecord;
    readonly _staleNow?: Date | number;
}
/**
 * Verify a cursor commit with mandatory compare-and-swap on the actual read cursor, prior and next records and active
 * binding. The expectation and prior must match `plan.feed.cursor` exactly, including first-read null. Omitted or
 * mismatched expectation, missing or unexpected prior records and a changed cursor refuse with `CURSOR_INVALID`.
 * Both prior and next records are rechecked after the final async authority lookup with fresh host time; an expired
 * cursor refuses with `CURSOR_EXPIRED`; revoked or changed authority refuses with `PERMISSION_DENIED` and no next
 * record is accepted.
 */
export declare function verifyCursorCommit(requestInput: CursorCommitRequest): Promise<PolicyResult<ReadCursorRecord>>;
/**
 * Verify one direct page ingest against host-verified provenance for its approved read binding. Provenance comes only
 * from the host resolver; a caller-supplied owner is never proof. When the host cannot prove provenance, the direct
 * route is disabled with its refusal.
 */
export declare function verifyDirectIngest(requestInput: DirectIngestRequest): Promise<PolicyResult<ReadPolicyPlan>>;
export {};
