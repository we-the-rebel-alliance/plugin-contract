import { type AccountProfile } from "../accounts.js";
import { type AccessRegistration, type AgentLike } from "../access/agents.js";
import { type HostPrincipal, type ResourceTokenIntegrationContext } from "../credentials.js";
import type { Bus } from "../bus.js";
import { type Manifest } from "../manifest.js";
import { type PlanReservation, type PlanStore } from "./plans.js";
import { type Refusal } from "./errors.js";
import { type Door, type HandlerTable, type MethodCall, type MethodEntry } from "./handlers.js";
import type { CallTrace, RegisterTelemetry } from "./telemetry.js";
/** Host-asserted principal or per-call resolver passed on `RegisterContext` by the host. */
export type HostPrincipalSource = HostPrincipal | ((input: {
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
}) => HostPrincipal | undefined | Promise<HostPrincipal | undefined>);
/** One tool the host lists, as much as the friction nudge gate reads (#207). */
export interface HostToolEntry {
    readonly id?: unknown;
    readonly name?: unknown;
}
/** Reads the host's currently registered tools, when the host exposes them. */
export type HostToolList = () => Promise<readonly HostToolEntry[]>;
/** The environment one call runs in, resolved once by `register`. */
export interface CallEnvironment {
    readonly name: string;
    readonly manifest: Manifest;
    /** The manifest's hash, as a grant stores it. */
    readonly hash: string;
    readonly entries: readonly MethodEntry[];
    readonly accounts: readonly AccountProfile[];
    /** The plans this plugin instance made: a commit runs as the account its plan recorded. */
    readonly plans: PlanStore;
    /** The rules `register` generated into every agent, and what status reads them from. */
    readonly access: AccessRegistration;
    /** The host's agents as they are when the call asks, so status reads no state kept at setup. */
    readonly agents: () => Promise<readonly AgentLike[]>;
    /** The one recorder every door writes its call's events, cost lines and audit records through. */
    readonly telemetry: RegisterTelemetry;
    /** Static telemetry wiring from setup. */
    readonly telemetryWiring?: import("./telemetry.js").TelemetryWiring | undefined;
    /** Setup-time plugin options, forwarded to `call.resourceToken`. */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Setup-time OpenCode integration context for standalone `call.resourceToken` resolution. */
    readonly integration?: ResourceTokenIntegrationContext | undefined;
    /** Host-asserted principal source from `RegisterContext`, never settable by a plugin. */
    readonly principal?: HostPrincipalSource | undefined;
    /** Host tool list reader, when the host exposes one, for host-gated friction wording (#207). */
    readonly hostTools?: HostToolList | undefined;
    /** Consecutive `INPUT_INVALID` count per `(session, method)` for second-error friction nudges. */
    readonly consecutiveInputInvalid: Map<string, number>;
}
export type BusReader = () => Bus;
/** The handler table and account set, validated once at setup. */
export declare function prepare(manifest: Manifest, handlers: HandlerTable, accounts: readonly AccountProfile[], access: AccessRegistration, agents: () => Promise<readonly AgentLike[]>, telemetry: RegisterTelemetry, telemetryWiring?: import("./telemetry.js").TelemetryWiring | undefined, options?: Readonly<Record<string, unknown>> | undefined, integration?: ResourceTokenIntegrationContext | undefined, principal?: HostPrincipalSource | undefined, hostTools?: HostToolList | undefined): CallEnvironment;
/**
 * Track consecutive `INPUT_INVALID` refusals per `(session, method)` and append the concise friction nudge on the
 * second consecutive `INPUT_INVALID`, naming `report_friction` only when the host exposes that tool (#207). Never
 * modifies `PERMISSION_DENIED`.
 */
export declare function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: undefined): Promise<undefined>;
export declare function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: Refusal): Promise<Refusal>;
/** Resolve the host-asserted principal for a call, strictly from the host context. */
export declare function resolveHostPrincipal(environment: CallEnvironment, input: {
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
}): Promise<HostPrincipal | undefined>;
/** A call's input and the account it resolves to, before any handler runs. */
export interface PreparedCall {
    readonly input: Record<string, unknown>;
    readonly account: string;
    readonly intent?: string | undefined;
    readonly reservation?: PlanReservation;
    readonly plan?: unknown;
}
export declare function prepareCall(entry: MethodEntry, raw: unknown, accounts: readonly AccountProfile[], plans: PlanStore): PreparedCall;
export declare function checkedOutput(entry: MethodEntry, value: unknown): unknown;
export interface ExecuteResult {
    readonly value: unknown;
    readonly replayed: boolean;
}
/** Run a prepared call's handler, checking its answer and mapping its failure. */
export declare function execute(environment: CallEnvironment, entry: MethodEntry, prepared: PreparedCall, call: Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">, bus: BusReader, hostPrincipal?: HostPrincipal | undefined): Promise<ExecuteResult>;
/** The door's call context from an OpenCode tool context and resolved CallTrace. */
export declare function toolCall(context: {
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly id: string;
    readonly signal: AbortSignal;
    readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>;
}, door: Exclude<Door, "rpc">, trace: CallTrace): Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">;
