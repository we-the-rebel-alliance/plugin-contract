import type { GrantClaims, GrantStore } from "../../grant.js";
import { type Manifest } from "../../manifest.js";
import { type ReadFailure } from "../failure.js";
import { type UsdMicros } from "./cost.js";
import { type HostMeasurementRequest } from "./measurement.js";
/** Internal in-memory hint for a plugin-local caller operation id recorded before opaque identity derivation. Never persisted. */
export declare const PRIOR_DIRECT_OPERATION_ID: unique symbol;
/** The plan limit: fifteen minutes, the longest an unanswered preview stays committable. */
export declare const PLAN_TTL_MS: number;
/** The bytes in every minted plan id: 128 random bits, so consent binds to a value nobody can guess. */
export declare const PLAN_ID_BYTES = 16;
/** The most bytes of JSON a stored plan answer or commit result may take: 64 KB. */
export declare const PLAN_MAX_BYTES = 65536;
/** The most bytes of JSON a stored commit result may take. */
export declare const RESULT_MAX_BYTES = 65536;
/** Parse macOS `sysctl -n kern.boottime` output (`{ sec = 1735500000, usec = 123456 } ...`) into a stable boot token. */
export declare function parseDarwinBootTime(output: string): string | undefined;
/** Parse macOS `ps -p <pid> -o lstart=` output into a normalised start timestamp token. */
export declare function parseDarwinPsStart(output: string): string | undefined;
export declare function processIsAlive(pid: number, start: string | null, readStart?: (pid: number) => string | undefined): boolean;
/** How long terminal records stay as tombstones by default: seven days, the replay and reconciliation window. */
export declare const DEFAULT_TOMBSTONE_MS: number;
/** Every execution state, in the contract's order. */
export declare const EXECUTION_STATES: readonly ["planned", "reserved", "executing", "succeeded", "failed", "uncertain"];
export type ExecutionState = (typeof EXECUTION_STATES)[number];
/** The authoritative durable owner of one plan: the plugin door or the host adapter executing alone. */
export type ExecutionOwner = "door" | "host";
/** Every action consequence in v2. `local` is exclusive. */
export declare const EXECUTION_EFFECTS: readonly ["local", "notify", "spend", "irreversible"];
export type ExecutionEffect = (typeof EXECUTION_EFFECTS)[number];
/** A refusal in the contract's form, with the code and both sentences. */
export interface ExecutionRefusal extends ReadFailure {
    readonly ok: false;
    readonly what: string;
}
/** A portable canonical JSON digest (`sha256:` and 64 lowercase hex digits). */
export declare function digestValue(value: unknown): string;
/** The public preview digest: the fields a person sees, never the register-minted planId or private plan data. */
export declare function previewDigestOf(answer: Readonly<Record<string, unknown>>): string;
/** A fresh plan id: 16 random bytes as base64url. */
export declare function mintPlanId(): string;
/** Validate the v2 effects list: non-empty, unique, known, and local exclusive. */
export declare function checkEffects(effects: unknown): {
    readonly ok: true;
    readonly value: readonly ExecutionEffect[];
} | ExecutionRefusal;
/** The confirmation rule for one method: whether a person's confirmation (`cfm: true`) is required. */
export type ExecutionConfirmationRule = "required" | "optional";
/** True when a method is denied outright and must be refused before any approval or dispatch. */
export declare function isDeniedMethod(manifest: Manifest, method: string): boolean;
/**
 * Whether a method is confirmation-sensitive on every route: a non-read class, an action commit with a non-local
 * effect, a read-class commit, `effect: ask`, or a metered/billed source read. A preview (`plans: true`) stays a read.
 * A method not declared is refused as requiring confirmation, never treated as safe.
 */
export declare function confirmationRule(manifest: Manifest, method: string): ExecutionConfirmationRule;
/** The conservative effects list for a method when no action declares it. */
export declare function effectsForMethod(manifest: Manifest, method: string): readonly ExecutionEffect[];
/** Whether a binding came from the host's execution authority or the plugin's own stock-OpenCode check. */
export declare const EXECUTION_AUTHORITY_SOURCES: readonly ["host", "plugin-local"];
export type ExecutionAuthoritySource = (typeof EXECUTION_AUTHORITY_SOURCES)[number];
/** The logical authorisation binding of one plan or execution. No secret, token or credential is ever stored. */
export interface ExecutionBinding {
    /** Truthful authority marker: the host's grant (`host`) or the plugin's own stock-OpenCode check (`plugin-local`). */
    readonly authoritySource?: ExecutionAuthoritySource | undefined;
    /** Host-authenticated stable operation id, distinct from any grant jti or session id. */
    readonly operationId?: string | undefined;
    /** The plugin package name as the host uses it. */
    readonly package: string;
    /** The plugin id (`manifest.plugin.name`), when distinct from the package string. */
    readonly plugin?: string | undefined;
    /** The full canonical manifest hash. */
    readonly manifest: string;
    /** The action id (`<name>.<action>`), when the operation is an action. */
    readonly action?: string | undefined;
    /** The method id `<name>.<method>` a grant names, when distinct from the bare method names. */
    readonly capability?: string | undefined;
    readonly previewMethod: string;
    readonly commitMethod: string;
    readonly consumer: string;
    readonly account: string;
    /** Canonical stable identity of the authenticated principal/asker; session/turn ids are not part of it. */
    readonly principal: unknown;
    readonly tenant?: string | undefined;
    readonly credential?: string | undefined;
    readonly policyVersion?: string | undefined;
    readonly authority?: Readonly<Record<string, unknown>> | undefined;
    readonly targets?: Readonly<Record<string, unknown>> | undefined;
    readonly effects: readonly string[];
    /** Absolute actor or principal expiry in milliseconds, when the host authority has one. */
    readonly actorExpiresAt?: number | undefined;
    /** Absolute credential expiry in milliseconds, when the credential binding has one. */
    readonly credentialExpiresAt?: number | undefined;
    /** Absolute authority expiry in milliseconds, when the host authority has one. */
    readonly authorityExpiresAt?: number | undefined;
    /** True when the caller's fresh authority has been revoked. */
    readonly revoked?: boolean | undefined;
    /** Exact host cost ceiling in whole USD micros, from authenticated execution context. */
    readonly maxCostUsdMicros?: UsdMicros | undefined;
}
/** The fields a fresh authenticated caller must prove to reserve or inspect an execution. */
export type ExecutionClaimContext = Partial<Omit<ExecutionBinding, "effects" | "revoked">> & Pick<ExecutionBinding, "principal" | "consumer"> & {
    readonly effects?: readonly string[] | undefined;
    readonly revoked?: boolean | undefined;
};
/** Input to record a new plan. The plan id is minted unless supplied (tests and vectors). */
export interface NewExecutionPlan extends ExecutionBinding {
    readonly planId?: string | undefined;
    readonly input: unknown;
    /** Optional JSON Schema for `input`; if it marks any field `writeOnly: true`, the whole input enters `input_digest` only under the journal's key. */
    readonly inputSchema?: unknown;
    readonly plan: unknown;
    /** True when the register holds an in-process `secret` for this plan (the value itself is never stored). */
    readonly hasSecret?: boolean | undefined;
    readonly ttlMs?: number | undefined;
    readonly expiresAt?: number | undefined;
}
/** One fresh reservation of a plan. */
export interface ExecutionReservation {
    readonly planId: string;
    readonly claimant: string;
    readonly epoch: number;
    readonly account: string;
    readonly plan: unknown;
    readonly replay: boolean;
    readonly replayedResult?: unknown;
}
/** One claimed execution, after the atomic single-use grant consumption and intent record. */
export interface ExecutionClaim {
    readonly planId: string;
    readonly claimant: string;
    readonly epoch: number;
    readonly account: string;
    readonly plan?: unknown | undefined;
    readonly effects: readonly string[];
    readonly action?: string | undefined;
    readonly capability?: string | undefined;
    readonly consumedGrantJti?: string | undefined;
}
/** One stored failure. */
export interface ExecutionFailure {
    readonly code?: string | undefined;
    readonly reason: string;
    readonly next?: string | undefined;
    readonly at: number;
}
/** What a status lookup answers for the authorised caller. */
export interface ExecutionStatus {
    readonly planId: string;
    readonly state: ExecutionState;
    readonly account: string;
    readonly action?: string | undefined;
    readonly capability?: string | undefined;
    readonly consumer: string;
    readonly effects: readonly string[];
    readonly authoritySource?: ExecutionAuthoritySource | undefined;
    readonly result?: unknown;
    readonly failure?: ExecutionFailure | undefined;
    /** True when authority was revoked or changed, so the stored result is withheld. */
    readonly restricted: boolean;
    readonly expiresAt: number;
    readonly actorExpiresAt?: number | undefined;
    readonly credentialExpiresAt?: number | undefined;
    readonly authorityExpiresAt?: number | undefined;
    readonly createdAt: number;
    readonly updatedAt: number;
}
export type ExecutionStatusOutcome = {
    readonly ok: true;
    readonly status: ExecutionStatus;
} | ExecutionRefusal;
export type ExecutionRecordOutcome = {
    readonly ok: true;
    readonly planId: string;
    readonly expiresAt: number;
} | ExecutionRefusal;
export type ExecutionJoinOutcome = {
    readonly ok: true;
    readonly planId: string;
    readonly owner: ExecutionOwner;
    readonly joined: boolean;
} | ExecutionRefusal;
export type ExecutionReserveOutcome = {
    readonly ok: true;
    readonly reservation: ExecutionReservation;
} | ExecutionRefusal;
export type ExecutionClaimOutcome = {
    readonly ok: true;
    readonly kind: "executing";
    readonly claim: ExecutionClaim;
} | {
    readonly ok: true;
    readonly kind: "replayed";
    readonly planId: string;
    readonly result: unknown;
} | ExecutionRefusal;
export type ExecutionOk = {
    readonly ok: true;
} | ExecutionRefusal;
/** Options for the durable journal. `path` is required and may not be an in-memory database. */
export interface ExecutionJournalOptions {
    readonly path: string;
    /** Set the journal directory mode to 0700 even when the directory already exists (default paths and newly created directories). */
    readonly hardenDir?: boolean | undefined;
    readonly now?: () => number;
    readonly workerId?: string;
    readonly planTtlMs?: number;
    readonly resultMaxBytes?: number;
    readonly tombstoneMs?: number;
}
/**
 * Input to claim a direct execution, without a plan. A grant-backed execution needs a host-authenticated stable
 * operation id and a single-use grant; a grantless direct mutation on stock OpenCode or a host authority uses a fresh
 * durable record for that one confirmed call.
 */
export type NewDirectExecution = Omit<ExecutionBinding, "operationId"> & {
    readonly operationId?: string | undefined;
    readonly input: unknown;
    /** Optional JSON Schema for `input`; if it marks any field `writeOnly: true`, the whole input enters `input_digest` only under the journal's key. */
    readonly inputSchema?: unknown;
    /** Optional canonical JSON binding context for a direct write; only its digest is stored, never the raw value. */
    readonly bindingContext?: unknown;
    readonly grant?: GrantClaims | undefined;
};
/** The durable execution journal. All methods are synchronous transactions over SQLite. */
export interface ExecutionJournal {
    readonly path: string;
    readonly workerId: string;
    /** The journal's clock in epoch milliseconds, when provided. */
    readonly now?: (() => number) | undefined;
    /** The durable single-use grant ledger, as the `grant` module's `GrantStore`. */
    readonly grantStore: GrantStore;
    recordPlan(record: NewExecutionPlan): ExecutionRecordOutcome;
    /** Join an existing matching plan idempotently, or create it for the given owner when absent. */
    joinPlan(record: NewExecutionPlan, options?: {
        readonly owner?: ExecutionOwner | undefined;
    }): ExecutionJoinOutcome;
    /** The authoritative durable owner of a plan, or undefined when the plan is unknown. */
    planOwner(planId: string): ExecutionOwner | undefined;
    reserve(planId: string, context: ExecutionClaimContext): ExecutionReserveOutcome;
    /** The stored account alias for a plan, or undefined when the plan is unknown. */
    accountOf(planId: string): string | undefined;
    /** True when the plan was recorded with an in-process `secret` (which is never persisted). */
    planHasSecret(planId: string): boolean;
    /** Recheck the full fresh binding against a stored plan without changing its state. */
    check(planId: string, context: ExecutionClaimContext): ExecutionOk;
    release(reservation: ExecutionReservation): void;
    /** Permanently close an exact pending reservation without claiming, consuming a grant or dispatching. */
    refuse(reservation: ExecutionReservation): ExecutionOk;
    claim(reservation: ExecutionReservation, options?: {
        readonly grant?: GrantClaims | undefined;
    }): ExecutionClaimOutcome;
    /** Build the exact host measurement request bound to this claim, plan, binding, approved bound and ceiling. */
    measurementRequest(claim: ExecutionClaim, phase?: "preflight" | "result"): {
        readonly ok: true;
        readonly request: HostMeasurementRequest;
    } | ExecutionRefusal;
    beginDispatch(claim: ExecutionClaim, options?: {
        readonly measurementAvailable?: boolean | undefined;
    }): ExecutionOk;
    complete(claim: ExecutionClaim, result: unknown, options?: {
        readonly measurement?: unknown;
    }): ExecutionOk;
    fail(claim: ExecutionClaim, error: {
        readonly code?: string | undefined;
        readonly what?: string | undefined;
        readonly next?: string | undefined;
    }, options: {
        readonly dispatched: boolean;
        readonly nothingWritten?: boolean | undefined;
    }): ExecutionOk;
    beginDirect(record: NewDirectExecution): ExecutionClaimOutcome;
    /** Consume one grant jti without a plan record; for `verifyGrant`'s `GrantStore` contract. */
    consumeGrant(claims: GrantClaims): boolean;
    /** Fence prior claimants on startup: stale reservations fail, started dispatches become uncertain. */
    recover(options?: {
        readonly now?: number | undefined;
        readonly planId?: string | undefined;
    }): {
        readonly expired: number;
        readonly reservationsFenced: number;
        readonly nonDispatchFailed: number;
        readonly uncertain: number;
    };
    status(planId: string, context: ExecutionClaimContext): ExecutionStatusOutcome;
    /** Delete terminal tombstones past the retention window and expired grant receipts. */
    prune(options?: {
        readonly now?: number | undefined;
    }): {
        readonly records: number;
        readonly grants: number;
    };
    close(): void;
}
export declare function openUnavailableExecutionJournal(path: string, reason: string, next?: string): ExecutionJournal;
export declare function openExecutionJournal(options: ExecutionJournalOptions): ExecutionJournal;
