import { type HostPrincipal, type PrincipalGrant, type PrincipalOwner, type ProjectRole } from "../credentials.js";
import { defaultEventLogPath } from "../internal/data-path.js";
import type { Manifest } from "../manifest.js";
import { type AuditPrincipal } from "../telemetry.js";
import { type InputProblem } from "./errors.js";
import type { Door, MethodEntry } from "./handlers.js";
export { defaultEventLogPath };
/** How a call was allowed. */
export type AllowedBy = "grant" | "ask" | "rule" | "none";
/** Fail-closed mode for spool writes: `"acts"` (default) refuses acts only; `"all"` refuses reads and plans too. */
export type TelemetryFailClosed = "acts" | "all";
/** The telemetry spool wiring a plugin passes: spool path, component version, optional deployment and fail-closed mode. */
export interface TelemetryWiring {
    /** The JSON Lines spool. Default: `$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl`. */
    readonly path?: string | undefined;
    /** The component version in the event's source. Default: `unknown`. */
    readonly version?: string | undefined;
    /** Optional deployment label in the event's source. Omitted unless provided. */
    readonly deployment?: string | undefined;
    /** Whether reads fail when the spool is unwritable (`"acts"` by default). */
    readonly failClosed?: TelemetryFailClosed | undefined;
}
/** What one call knows while it runs; trace, account, confirmation and host-asserted principal attributes. */
export interface CallTrace {
    sessionID: string;
    agent: string;
    account: string;
    consumer: string;
    allowedBy: AllowedBy;
    traceparent: string;
    tracestate?: string | undefined;
    actor?: AuditPrincipal | undefined;
    onBehalfOf?: {
        readonly kind: "person";
        readonly id: string;
    } | null | undefined;
    /** Host-asserted agent principal (`agt_…`), when the call is agent-scoped. */
    agentPrincipal?: string | undefined;
    /** Host-asserted owner account/org context, distinct from the asker `onBehalfOf`. */
    owner?: PrincipalOwner | undefined;
    project?: string | undefined;
    projectRole?: ProjectRole | undefined;
    grants?: readonly PrincipalGrant[] | undefined;
    claimsVersion?: number | undefined;
    payer?: string | undefined;
    org?: string | undefined;
    plan?: string | undefined;
    app?: string | undefined;
    host?: string | undefined;
    turn?: string | undefined;
    ask?: string | undefined;
    requestId?: string | undefined;
    intent?: string | undefined;
}
/** One finished call, as the recorder takes it. */
export interface CallEvent {
    readonly entry: MethodEntry;
    readonly door: Door;
    readonly trace: CallTrace;
    /** `ok`, or the contract error code that refused the call. */
    readonly outcome: string;
    readonly durationMs: number;
    /** The call's answer, read for read count and provider-reported monetary cost. */
    readonly value?: unknown;
    /** True when returning a cached idempotent replay of an already-completed commit. */
    readonly replayed?: boolean | undefined;
    /** Sanitized Zod/contract input validation details when `outcome` is an input refusal. */
    readonly problem?: InputProblem | undefined;
}
/** The recorder one registration holds. */
export interface RegisterTelemetry {
    /** Ensure the spool can be written before executing a mutating act (or any call when `failClosed === "all"`). */
    requireWritable(entry: MethodEntry): void;
    /** Record call telemetry, provider `cost.line@2` charges, and chained `audit.record@1` entries. */
    record(event: CallEvent): void;
}
/** Resolve initial `CallTrace` for one incoming tool, Code Mode or RPC call. */
export declare function resolveCallTrace(defaults: {
    readonly sessionID: string;
    readonly agent: string;
    readonly consumer: string;
}, _wiring: TelemetryWiring | undefined, carriers: readonly unknown[], fallbackCallId?: string): CallTrace;
/** Apply a host-asserted principal strictly from the host context onto `CallTrace`. */
export declare function applyHostPrincipal(trace: CallTrace, principal: HostPrincipal | undefined): void;
/**
 * Build the recorder for one registration.
 *
 * Acts and refusals write chained `audit.record@1` entries in the same spool; acts fail closed when the spool cannot
 * be written (`UNAVAILABLE`), while reads succeed unless `failClosed: "all"` is configured.
 */
export declare function createRegisterTelemetry(manifest: Manifest, wiring: TelemetryWiring | undefined): RegisterTelemetry;
