import { type AccountProfile } from "../accounts.js";
import { type AccessRegistration, type AgentLike } from "../access/agents.js";
import { type HostPrincipal, type ResourceTokenIntegrationContext } from "../credentials.js";
import type { Bus } from "../bus.js";
import { type Manifest } from "../manifest.js";
import { type ExecutionBinding, type ExecutionJournal, type ExecutionReservation, type HostExecutionGrant, type HostExecutionProvider } from "../execution.js";
import { type HostInvocationMetadata, type HostInvocationRequest } from "../internal/execution/host.js";
import type { ErrorCode } from "../internal/events.js";
import type { GrantClaims } from "../grant.js";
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
    /** Optional live account list reader so runtime-added or removed dynamic accounts apply without a restart. */
    readonly getAccounts?: (() => readonly AccountProfile[]) | undefined;
    /** The durable execution journal: plans, single-use grant consumption and outcomes survive a restart. */
    readonly execution: ExecutionJournal;
    /** The package name the execution binding records (the grant audience when wired). */
    readonly executionPackage: string;
    /** The host-owned execution provider installed outside plugin user config. */
    readonly hostExecution?: HostExecutionProvider | undefined;
    /** Host-controlled RPC invocation authenticator bound before setup; absent means RPC fails closed. */
    readonly authenticateInvocation?: ((request: HostInvocationRequest) => HostInvocationMetadata | undefined | Promise<HostInvocationMetadata | undefined>) | undefined;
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
    /** Explicit local-machine opt-in from `manifest.plugin.localMachine` or register wiring. */
    readonly localMachine: boolean;
    /** Setup-time OpenCode integration context for standalone `call.resourceToken` resolution. */
    readonly integration?: ResourceTokenIntegrationContext | undefined;
    /** Host-asserted principal source from `RegisterContext`, never settable by a plugin. */
    readonly principal?: HostPrincipalSource | undefined;
    /** Canonical JSON binding context for a direct write, folded into the durable record only as a digest. */
    readonly bindingContext?: DirectBindingContext | undefined;
    /** Host tool list reader, when the host exposes one, for host-gated friction wording (#207). */
    readonly hostTools?: HostToolList | undefined;
    /** Consecutive eligible refusal count per `(session, method)` for second-error friction nudges (decision 0060). */
    readonly consecutiveFrictionRefusals: Map<string, {
        readonly code: ErrorCode;
        readonly count: number;
    }>;
    /** Call ids whose RPC/tool gate requires a fresh one-call ask (effect: ask, metered/billed read, or a fresh RPC ask), shared with the permission evaluate hook. */
    readonly freshAsks: Set<string>;
    /** Reference counts of session/action/resource scopes of fresh asks, so Code Mode's rewritten outer source id cannot skip one. */
    readonly freshAskScopes: Map<string, number>;
    /** Call ids carrying a verified action grant, whose verified session ask becomes allow for OpenCode policies. */
    readonly grantedCalls: Set<string>;
    /** One-time in-process plan secrets (never written to disk); keyed by planId. */
    readonly planSecrets: Map<string, {
        readonly value: unknown;
        readonly expiresAt: number;
        readonly timer?: ReturnType<typeof setTimeout> | undefined;
    }>;
}
export declare function deletePlanSecret(environment: CallEnvironment, planId: string): void;
export declare function clearPlanSecrets(planSecrets: Map<string, {
    readonly value: unknown;
    readonly expiresAt: number;
    readonly timer?: ReturnType<typeof setTimeout> | undefined;
}>): void;
export type BusReader = () => Bus;
/** What a plugin's direct binding context reader sees for one call. */
export interface DirectBindingContextCall {
    readonly method: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly account: string;
    readonly consumer: string;
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly door: Door;
}
/**
 * Canonical JSON binding context for a direct write, either declared once or read per call from the plugin's own
 * display/screen/control state. The contract folds only its digest into the journal and never stores the raw value.
 */
export type DirectBindingContext = Readonly<Record<string, unknown>> | ((call: DirectBindingContextCall) => Readonly<Record<string, unknown>> | undefined | Promise<Readonly<Record<string, unknown>> | undefined>);
/** The handler table and account set, validated once at setup. */
export declare function prepare(manifest: Manifest, handlers: HandlerTable, accounts: readonly AccountProfile[], access: AccessRegistration, agents: () => Promise<readonly AgentLike[]>, telemetry: RegisterTelemetry, telemetryWiring: import("./telemetry.js").TelemetryWiring | undefined, options: Readonly<Record<string, unknown>> | undefined, integration: ResourceTokenIntegrationContext | undefined, principal: HostPrincipalSource | undefined, hostTools: HostToolList | undefined, execution: ExecutionJournal, executionPackage: string, hostExecution?: HostExecutionProvider | undefined, authenticateInvocation?: CallEnvironment["authenticateInvocation"], localMachine?: boolean, planSecrets?: Map<string, {
    readonly value: unknown;
    readonly expiresAt: number;
    readonly timer?: ReturnType<typeof setTimeout> | undefined;
}>, getAccounts?: CallEnvironment["getAccounts"], bindingContext?: CallEnvironment["bindingContext"]): CallEnvironment;
/** The scope key a fresh ask shares with the permission evaluate hook, independent of Code Mode's rewritten source id. */
export declare function freshAskScopeKey(sessionID: string, action: string, resources: readonly string[]): string;
/** Hold one fresh-ask scope; concurrent calls sharing the key keep it active until every holder releases it. */
export declare function holdFreshAskScope(environment: CallEnvironment, key: string): void;
/** Release one fresh-ask scope, deleting it only when its last holder finishes. */
export declare function releaseFreshAskScope(environment: CallEnvironment, key: string): void;
/**
 * Track consecutive `INPUT_INVALID`, `SCHEMA_VIOLATION` and `SOURCE_UNKNOWN` refusals per `(session, method)` and
 * append the concise friction nudge on the second consecutive refusal of the same code, naming `report_friction` only
 * when the host exposes that tool (decision 0060, #207). Never modifies `PERMISSION_DENIED` or any other code.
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
    /** Actual immutable caller input, including optional account and intent, for host authorisation and grant digests. */
    readonly executionInput?: Readonly<Record<string, unknown>> | undefined;
    readonly account: string;
    readonly intent?: string | undefined;
    readonly reservation?: ExecutionReservation;
    readonly plan?: unknown;
    readonly planId?: string | undefined;
    readonly replay?: boolean | undefined;
    readonly executionBinding?: ExecutionBinding | undefined;
}
/** The authenticated logical context carried beside one register call. */
export interface CallAuthorization {
    readonly consumer: string;
    readonly principal?: HostPrincipal | undefined;
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly door: "tool" | "codemode" | "rpc";
}
/** The canonical logical principal binding: identity and authority fields, never session or turn ids. */
export declare function principalBinding(principal: HostPrincipal | undefined): unknown;
/** The action whose commit method is `method`, or whose preview and commit pair is this entry. */
export declare function actionForEntry(manifest: Manifest, entry: MethodEntry): Manifest["actions"][number] | undefined;
/** The truthful authority marker for a stock-OpenCode call with no host execution provider. */
export interface PluginLocalExecutionGrant {
    readonly authoritySource: "plugin-local";
    readonly package: string;
    readonly plugin: string;
    readonly manifest: string;
}
export type ResolvedExecutionAuthority = HostExecutionGrant | PluginLocalExecutionGrant;
/** The logical authorisation binding for one method call under fresh host context or the plugin's own stock check. */
export declare function bindingFor(environment: CallEnvironment, entry: MethodEntry, account: string, authorization: CallAuthorization, authority: ResolvedExecutionAuthority): ExecutionBinding;
/**
 * Resolve one fresh host-owned execution grant for a method call. When the host installed no execution provider,
 * stock OpenCode runs through its own permission check and the plugin's durable plan store, marked `plugin-local`.
 * When a provider is installed, every existing authority check stays and mismatched proof fails closed.
 */
export declare function resolveHostExecutionGrant(environment: CallEnvironment, entry: MethodEntry, account: string, authorization: CallAuthorization, execution: {
    readonly input: Readonly<Record<string, unknown>>;
    readonly planId?: string | undefined;
}): Promise<ResolvedExecutionAuthority>;
export declare function prepareCall(environment: CallEnvironment, entry: MethodEntry, raw: unknown, authorization: CallAuthorization, forceExecutionBinding?: boolean): Promise<PreparedCall>;
export declare function checkedOutput(entry: MethodEntry, value: unknown): unknown;
export declare function postDispatchFailure(entry: MethodEntry, error?: unknown, secret?: string | undefined, completed?: {
    readonly code: string;
    readonly what: string;
}): Refusal;
export interface ExecuteResult {
    readonly value: unknown;
    readonly replayed: boolean;
    /** Durable execution status handle (the planId or deterministic direct key) when this call was recorded. */
    readonly statusHandle?: string | undefined;
}
/** Run a prepared call's handler, checking its answer and mapping its failure. */
export declare function execute(environment: CallEnvironment, entry: MethodEntry, prepared: PreparedCall, call: Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">, bus: BusReader, hostPrincipal: HostPrincipal | undefined, authorization: CallAuthorization, grantClaims?: GrantClaims | undefined, options?: {
    readonly asked?: boolean | undefined;
    readonly fencedSourceOperations?: readonly string[] | undefined;
}): Promise<ExecuteResult>;
/** The door's call context from an OpenCode tool context and resolved CallTrace. */
export declare function toolCall(context: {
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly id: string;
    readonly signal: AbortSignal;
    readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>;
}, door: Exclude<Door, "rpc">, trace: CallTrace): Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">;
