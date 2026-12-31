import { type AccountProfile } from "../accounts.js";
import { type Manifest } from "../manifest.js";
import { type AccessContext, type AgentLike } from "../access/agents.js";
import type { ResourceTokenIntegrationContext } from "../credentials.js";
import { type GrantWiring, type RpcContext } from "./rpc.js";
import { type ToolContext } from "./tools.js";
import { type McpActionAllowance, type McpCallClassifier, type McpGuardWiring } from "./mcp-guard.js";
import { type DirectBindingContext, type HostPrincipalSource } from "./invoke.js";
import type { HandlerTable } from "./handlers.js";
import { type TelemetryWiring } from "./telemetry.js";
import { type ExecutionJournal } from "../execution.js";
import type { HostCapability } from "../internal/execution/host.js";
import { type Bus } from "../bus.js";
export type { HostCapability, HostInvocationMetadata, HostInvocationRequest } from "../internal/execution/host.js";
export type { DirectBindingContext, DirectBindingContextCall } from "./invoke.js";
/**
 * A private host-side registrar closure created at construction. It carries the host-controlled capability in its
 * closure and performs the actual registration callback itself; there is no public install-on-context step and public
 * `register` never consults a context, symbol, option or wiring key for authority.
 */
export interface HostRegistration {
    /** The trusted loader invokes this actual registration callback with the plugin's context, manifest and handlers. */
    register(context: RegisterContext, manifest: Manifest, handlers: HandlerTable, wiring?: RegisterWiring): Promise<Registration>;
}
/**
 * Bundle-specific registrar factory for a trusted loader. The capability is captured privately in the returned
 * closure; it is never installed on a context or exposed through plugin user configuration. Existing plugin imports of
 * public `register` remain unprivileged and refuse protected calls unless the loader controls this callback explicitly.
 */
export declare function createHostRegistration(capability: HostCapability): HostRegistration;
/** The plugin context the register needs: `ctx`, as OpenCode passes it to `setup`, narrowed structurally. */
export interface RegisterContext {
    /** The plugin's options, from `opencode.json(c)`. */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    readonly agent: AccessContext["agent"] & RpcContext["agent"] & {
        list(): Promise<{
            readonly data: readonly AgentLike[];
        }>;
    };
    readonly tool: ToolContext["tool"];
    readonly session: RpcContext["session"];
    readonly permission: RpcContext["permission"];
    readonly rpc: RpcContext["rpc"];
    readonly integration?: ResourceTokenIntegrationContext | undefined;
    /** Host-asserted principal or per-call resolver supplied by the host; never settable by a plugin. */
    readonly principal?: HostPrincipalSource | undefined;
}
/** The durable execution journal wiring: explicit path or shared journal, package name, clock and recovery. */
export interface ExecutionWiring {
    /** A journal opened by the caller (shared with the host adapter or tests); the register does not close it. */
    readonly journal?: ExecutionJournal | undefined;
    /** SQLite file path. Default `<data root>/opencode/plugin-data/<name>/execution.sqlite`; never in memory. */
    readonly path?: string | undefined;
    /** The package name recorded in each execution binding. Default the grant audience, else the plugin name. */
    readonly package?: string | undefined;
    readonly now?: (() => number) | undefined;
    readonly planTtlMs?: number | undefined;
    readonly resultMaxBytes?: number | undefined;
    readonly tombstoneMs?: number | undefined;
    readonly workerId?: string | undefined;
    /** Fence prior claimants at setup. Default true for a journal the register opens itself. */
    readonly recover?: boolean | undefined;
}
/** What a plugin may wire into the register beyond the host context: the action-grant verifier and the event log. */
export interface RegisterWiring {
    readonly grant?: GrantWiring | undefined;
    /** The local event log and its source; the host's path when it gives one. */
    readonly telemetry?: TelemetryWiring | undefined;
    /** The durable execution journal for plans and actions; default opens the plugin's durable SQLite file. */
    readonly execution?: ExecutionWiring | undefined;
    /** Vendor MCP tool guard wiring: action-backed route allowance, local-machine opt-in and per-call classifier. */
    readonly mcpGuard?: McpGuardWiring | McpActionAllowance | undefined;
    /** Alias of `mcpGuard`. */
    readonly mcpAllowance?: McpGuardWiring | McpActionAllowance | undefined;
    /** Explicit local-machine opt-in; overrides `manifest.plugin.localMachine`. Never inferred from missing accounts. */
    readonly localMachine?: boolean | undefined;
    /** Per-call vendor MCP tool classifier, also accepted inside `mcpGuard`. */
    readonly classifyMcpCall?: McpCallClassifier | undefined;
    /** Optional live account list reader so runtime-added or removed dynamic accounts apply without a restart. */
    readonly getAccounts?: (() => readonly AccountProfile[]) | undefined;
    /** Canonical JSON binding context for direct writes, or a per-call reader; only its digest enters the journal. */
    readonly bindingContext?: DirectBindingContext | undefined;
    /**
     * When false, `register` skips tool and Code Mode namespace registration until `registration.setConnected(true)`
     * is called. Defaults to true for backwards compatibility.
     */
    readonly connected?: boolean | undefined;
}
/** The live registration: the bus over it, and disposing it removes the tools, the RPC id and the rules. */
export interface Registration {
    readonly name: string;
    /** The typed bus writer, built from the one RPC registration; every handler call reads the same writer as `call.bus`. */
    readonly bus: Bus;
    /** Activate or deactivate tool and Code Mode namespace registration as connection state changes. */
    setConnected(connected: boolean): Promise<void>;
    dispose(): Promise<void>;
}
/**
 * Wire the plugin's methods through doors 1–3 and generate its access rules.
 *
 * The table and the manifest must name the same methods; a declared method without a handler is refused at setup, as
 * is a handler the manifest does not declare. The returned registration always carries the bus writer, built from the
 * one RPC registration, and every handler call carries it as `call.bus`.
 */
export declare function register(context: RegisterContext, manifest: Manifest, handlers: HandlerTable, wiring?: RegisterWiring): Promise<Registration>;
