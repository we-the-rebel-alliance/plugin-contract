/**
 * The host-owned execution capability (contract §8, C3): one capability shared by the trusted loader's registrar
 * closure and the host-side action adapter. The registrar closure captures the capability privately and controls the
 * actual registration callback; public `register` never acquires capability from context, options, wiring or symbols.
 */
import type { HostPrincipal } from "../../credentials.js";
import type { ExecutionJournal } from "./journal.js";
import type { HostMeasurementCapability } from "./measurement.js";
/** The host-owned authority binding for one registered execution. */
export interface HostExecutionGrant {
    /** Host-authenticated stable operation id across renewals, distinct from grant jti and session id. */
    readonly operationId: string;
    /** The installed plugin package name as the host uses it. */
    readonly package: string;
    /** The authenticated principal and asker. Never null or a caller-supplied identity. */
    readonly principal: HostPrincipal;
    /** The account/credential binding the host verified for this call. */
    readonly credential: string;
    /** The host policy revision that produced this authority. Not the plugin's access setting. */
    readonly policyVersion: string;
    /** The host authority context and grant revisions. Never an access-only object. */
    readonly authority: Readonly<Record<string, unknown>>;
    /** Absolute authority expiry in epoch milliseconds. */
    readonly authorityExpiresAt: number;
    /** Optional actor expiry in epoch milliseconds. */
    readonly actorExpiresAt?: number | undefined;
    /** Optional credential expiry in epoch milliseconds. */
    readonly credentialExpiresAt?: number | undefined;
    /** Immutable resolved targets/content versions for this execution. Never empty. */
    readonly targets: Readonly<Record<string, unknown>>;
    /** Optional tenant binding. */
    readonly tenant?: string | undefined;
    /** Exact host cost ceiling in whole USD micros. Required for a spending action; never taken from caller input. */
    readonly maxCostUsdMicros?: number | undefined;
    /** True when the host has explicitly revoked this authority; every non-status operation refuses. */
    readonly revoked?: boolean | undefined;
}
/** What the host authorizes for one call, built from authoritative host state, never caller JSON. */
export interface HostExecutionRequest {
    readonly phase: "preview" | "commit" | "direct" | "status";
    readonly package: string;
    readonly plugin: string;
    readonly manifest: string;
    readonly method: string;
    readonly action?: string | undefined;
    readonly account: string;
    readonly consumer: string;
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly door: "tool" | "codemode" | "rpc";
    /** The actual immutable input for this execution, including optional selectors and intent fields. */
    readonly input: Readonly<Record<string, unknown>>;
    /** The durable plan id for a commit or status lookup, when the phase names one. */
    readonly planId?: string | undefined;
}
/**
 * The host's single execution provider: one durable journal, one fresh authority resolver and the trusted independent
 * host measurement capability for spending actions.
 */
export interface HostExecutionProvider extends HostMeasurementCapability {
    readonly journal: ExecutionJournal;
    authorize(request: HostExecutionRequest): HostExecutionGrant | undefined | Promise<HostExecutionGrant | undefined>;
}
/** A provider object created by the host; it holds no installation authority by itself. */
export interface HostExecution extends HostExecutionProvider {
}
/** What the trusted host loader authenticates for one incoming RPC invocation before the handler runs. */
export interface HostInvocationRequest {
    readonly package: string;
    readonly plugin: string;
    readonly manifest: string;
    readonly method: string;
    readonly door: "rpc";
    readonly claimedSessionID: string;
    readonly claimedConsumer?: string | undefined;
}
/** The host-authenticated invocation identity; caller JSON session/consumer values are never used as authority. */
export interface HostInvocationMetadata {
    readonly sessionID: string;
    readonly agent: string;
    readonly consumer: string;
    readonly messageID?: string | undefined;
}
/**
 * The host-controlled capability passed to the private registrar factory. A trusted loader supplies the execution
 * provider and the invocation authenticator; plugin options, context and wiring never carry this capability.
 */
export interface HostCapability {
    readonly execution?: HostExecutionProvider | undefined;
    authenticateInvocation?(request: HostInvocationRequest): HostInvocationMetadata | undefined | Promise<HostInvocationMetadata | undefined>;
}
/** The canonical logical principal binding shared by the plugin door and the host adapter. */
export declare function hostPrincipalBinding(principal: HostPrincipal | null | undefined): unknown;
/** Validate and normalise one host execution grant. Missing or weak bindings fail closed. */
export declare function validateHostExecutionGrant(input: unknown): {
    readonly ok: true;
    readonly value: HostExecutionGrant;
} | {
    readonly ok: false;
    readonly problem: string;
};
/**
 * Create the host's execution provider object (journal plus fresh authority resolver). A trusted loader passes it into
 * the private registrar closure from `createHostRegistration({ execution, authenticateInvocation })` in `register`.
 */
export declare function createHostExecution(provider: HostExecutionProvider): HostExecution;
/** Deep-freeze a JSON input object so host authorizers see the actual immutable input and planId. */
export declare function immutableHostInput(value: unknown): Readonly<Record<string, unknown>>;
/** Resolve one fresh grant from the provider, failing closed on refusal, throw, or malformed authority. */
export declare function authorizeHostExecution(provider: HostExecutionProvider, request: HostExecutionRequest): Promise<{
    readonly ok: true;
    readonly value: HostExecutionGrant;
} | {
    readonly ok: false;
    readonly problem: string;
}>;
