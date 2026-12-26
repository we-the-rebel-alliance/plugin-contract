/**
 * The host-side action adapter (contract §8, C3): logical authorisation across distinct fenced preview and commit
 * sessions. Each session is opened and closed by `act`; this adapter authenticates the session's fresh host context
 * before the preview or commit call, binds the plan to that logical context and the preview digest, verifies the
 * grant, atomically claims single use and execution intent in the durable journal, and records the outcome.
 * `executionStatus` is the independent authorised lookup; it never runs a handler.
 */
import { type ActHost, type ActOutcome, type ActRequest } from "../../act.js";
import { type InstalledManifest } from "../../manifest.js";
import { type GrantKeys } from "../../grant.js";
import { type HostExecutionGrant } from "./host.js";
import { type HostMeasurementCapability } from "./measurement.js";
import { type ExecutionJournal, type ExecutionStatusOutcome } from "./journal.js";
/** Freshly authenticated host context for one preview, commit or status lookup. Never taken from caller JSON. */
export interface AuthenticatedExecution {
    readonly operationId: string;
    readonly package: string;
    readonly manifest: string;
    readonly action: string;
    readonly consumer: string;
    readonly account: string;
    readonly principal: unknown;
    readonly plugin?: string | undefined;
    readonly previewMethod?: string | undefined;
    readonly commitMethod?: string | undefined;
    readonly capability?: string | undefined;
    readonly tenant?: string | undefined;
    readonly credential?: string | undefined;
    readonly policyVersion?: string | undefined;
    readonly authority?: Readonly<Record<string, unknown>> | undefined;
    readonly targets?: Readonly<Record<string, unknown>> | undefined;
    readonly effects?: readonly string[] | undefined;
    /** Exact host cost ceiling in whole USD micros from the authenticated execution context. */
    readonly maxCostUsdMicros?: number | undefined;
    readonly actorExpiresAt?: number | undefined;
    readonly credentialExpiresAt?: number | undefined;
    readonly authorityExpiresAt?: number | undefined;
    readonly revoked?: boolean | undefined;
}
/** The request `authenticate` receives: the live fenced session and the method it is about to call. */
export interface AuthenticationRequest {
    readonly phase: "preview" | "commit" | "status";
    readonly package: string;
    readonly action: string;
    readonly method: string;
    readonly sessionID?: string | undefined;
    readonly consumer?: string | undefined;
    readonly account?: string | undefined;
    /** Actual immutable method input for this fenced session. */
    readonly input: Readonly<Record<string, unknown>>;
    /** Durable plan id for a commit or status lookup. */
    readonly planId?: string | undefined;
}
/** An `ActHost` whose server-side authority answers a fresh authenticated context for each fenced session. */
export interface AuthenticatedActHost extends ActHost, HostMeasurementCapability {
    authenticate(request: AuthenticationRequest): Promise<AuthenticatedExecution | undefined>;
}
/** The host's trusted action-grant verification keys and clock. */
export interface ExecutionGrantWiring {
    readonly keys: GrantKeys;
    readonly audience?: string | undefined;
    /** Current time in whole or fractional seconds since the Unix epoch. Default `Date.now() / 1000`. */
    readonly now?: (() => number) | undefined;
    readonly clockSkewSec?: number | undefined;
    readonly maxLifetimeSec?: number | undefined;
}
export interface ExecuteActRequest extends ActRequest {
    readonly journal: ExecutionJournal;
    readonly grants: ExecutionGrantWiring;
}
export interface ExecutionStatusRequest {
    readonly journal: ExecutionJournal;
    readonly installed: InstalledManifest;
    readonly action: string;
    readonly planId: string;
    readonly consumer?: string | undefined;
}
/** Build the host adapter's authenticated context from the same host execution grant installed on plugins. */
export declare function authenticatedFromHostExecution(input: HostExecutionGrant, request: {
    readonly installed: InstalledManifest;
    readonly action: string;
    readonly consumer: string;
    readonly account: string;
}): AuthenticatedExecution | undefined;
/**
 * Preview or commit an act with fresh per-session authentication, durable logical binding and verified grants.
 * A preview is effect-free. A commit authenticates first, verifies the grant, atomically consumes its single use and
 * records execution intent before dispatch, and records succeeded, failed or uncertain after the call.
 */
export declare function executeAct(host: AuthenticatedActHost, request: ExecuteActRequest): Promise<ActOutcome>;
/** An independent, freshly authenticated status lookup. It never runs a handler. */
export declare function executionStatus(host: AuthenticatedActHost, request: ExecutionStatusRequest): Promise<ExecutionStatusOutcome>;
