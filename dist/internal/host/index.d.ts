import { type PermissionRule } from "../../access.js";
import type { HostPrincipal } from "../../credentials.js";
import { type Manifest } from "../../manifest.js";
import type { HostRegistration } from "../../register.js";
import { SyntheticRuntime, type SyntheticAccountSpec, type SyntheticAskProbe, type SyntheticEffect, type SyntheticExpectedEffect, type SyntheticMcpCallRecord, type SyntheticMcpStatus, type SyntheticMcpTool, type SyntheticPromptRecord, type SyntheticProviderFixture, type SyntheticRequestRecord, type SyntheticRuntimeView, type SyntheticSerializedFixture } from "../synthetic.js";
export { waitForActivation, type ActivationOptions } from "./activation.js";
export { createCodeMode, type CodeModeHarness, type CodeModeSession, type ToolCall, type ToolCallInput, type ToolCallLike } from "./codemode.js";
export { connectMcpServer, mcpAddress, type McpConnection, type McpProtocol, type McpServerConfig, type McpTransport } from "./mcp.js";
export { automationApi, createAutomation, runAutomation, type AutomationAction, type AutomationApi, type AutomationClient, type AutomationHost, type AutomationResult, type AutomationRunResult, type AutomationSpec, type AutomationTrigger, type HostKind } from "./automation.js";
export { TurnLog, type TurnEvent } from "./turn.js";
export { HostError } from "./errors.js";
/** The plugin definition OpenCode loads: `Plugin.define({ id, setup })`. */
export interface PluginDefinition {
    readonly id: string;
    /** The conformance host may pass its trusted loader callback as a second argument; a stock host passes none. */
    setup(context: unknown, hostRegister?: HostRegistration["register"]): unknown;
}
/** One tool the real context registered, as the proxy saw it. */
export interface RecordedTool {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly namespace: string;
    readonly permission: string;
    readonly input: unknown;
    readonly output: unknown;
    readonly codemode: boolean | {
        readonly pinned?: boolean;
        readonly description?: string;
        readonly input?: unknown;
        readonly output?: unknown;
    };
}
/** The real RPC registration, as the proxy saw it. */
export interface RecordedRpc {
    readonly id: string;
    readonly methods: readonly string[];
    readonly events: readonly string[];
}
/** One agent's real rules after the plugin's transforms. */
export interface RecordedAgent {
    readonly id: string;
    readonly permissions: readonly PermissionRule[];
}
/** One RPC call the run made, and whether it returned or was refused. */
export interface HostCall {
    readonly method: string;
    readonly ok: boolean;
    /** Which door made the call; older recorded callers may omit it. */
    readonly door?: "rpc" | "tool";
}
/** One permission ask the embedded host actually prompted, and the fake answer used. */
export interface PromptedAsk {
    readonly action: string;
    readonly resources: readonly string[];
    readonly decision: "approve" | "deny";
    readonly probe: SyntheticAskProbe;
}
/** One raw MCP tool dispatch to the controlled mock backend. */
export interface InvokeMcpInput {
    readonly server: string;
    readonly account?: string | undefined;
    readonly tool: string;
    readonly arguments?: Readonly<Record<string, unknown>> | undefined;
    readonly sessionID?: string | undefined;
    readonly rules?: readonly PermissionRule[] | undefined;
    readonly askProbe?: SyntheticAskProbe | undefined;
}
/** What one real-host run recorded. */
export interface HostRun {
    readonly host: "embedded-sdk";
    readonly version: string;
    readonly entry?: string | undefined;
    readonly definition?: PluginDefinition | undefined;
    readonly namespace?: {
        readonly name: string;
        readonly description: string;
    } | undefined;
    readonly tools: readonly RecordedTool[];
    readonly rpc?: RecordedRpc | undefined;
    readonly agents: readonly RecordedAgent[];
    readonly asks: readonly {
        readonly action: string;
        readonly resources: readonly string[];
    }[];
    /** Every RPC call the run made, in order. */
    readonly calls: readonly HostCall[];
    /** Host-asserted principal attached to the host context during this run. */
    readonly principal?: HostPrincipal | undefined;
    /** A clean `HOST_UNTESTED` refusal, when the host is outside the plugin's range. */
    readonly refusal?: string | undefined;
    /** Any other error `setup` threw, or the host failed with. */
    readonly failure?: string | undefined;
    /** The session the host created for activation. */
    readonly sessionID?: string | undefined;
    /** Synthetic provider state and measurements, when a trusted fixture was supplied. */
    readonly synthetic?: SyntheticRuntimeView | undefined;
    /** The disposable data directory of an isolated worker run, when one was created. */
    readonly dataHome?: string | undefined;
    /** Permission asks the embedded host actually prompted during this run. */
    readonly promptedAsks: readonly PromptedAsk[];
    /** Provider fetches refused because no trusted synthetic fixture was supplied. */
    readonly providerRefusals: readonly string[];
    /** Call one RPC method under a session; a refusal is returned, not thrown. */
    call(method: string, input: unknown, options?: {
        readonly sessionID?: string | undefined;
        readonly rules?: readonly PermissionRule[] | undefined;
        readonly askProbe?: SyntheticAskProbe | undefined;
    }): Promise<RpcAnswer>;
    /** Invoke a registered tool directly through Door 1 (`codemode: false`) or Door 2 (`codemode: true`). */
    invokeTool(permission: string, input: unknown, options?: {
        readonly sessionID?: string | undefined;
        readonly rules?: readonly PermissionRule[] | undefined;
        readonly codemode?: boolean | undefined;
        readonly askProbe?: SyntheticAskProbe | undefined;
    }): Promise<RpcAnswer>;
    /** Invoke one raw MCP tool against the controlled mock backend under the session's permissions. */
    invokeMcp?(input: InvokeMcpInput): Promise<RpcAnswer>;
    /** A session whose rules are exactly `rules`; the plugin's own rules still apply through its agents. */
    session(rules: readonly PermissionRule[]): Promise<string>;
    /**
     * Assert one action through the real `ctx.permission.assert` and answer its result: `{ ok: true }` when the host
     * allowed it, or `{ ok: false, code, message }` with the contract code (`PERMISSION_DENIED` for the host's deny and
     * rejection, `UNAVAILABLE` for anything unrecognised). It never throws, so a check can bound its own wait.
     */
    assert(input: {
        readonly sessionID: string;
        readonly action: string;
        readonly resources?: readonly string[] | undefined;
        readonly askProbe?: SyntheticAskProbe | undefined;
    }): Promise<AssertResult>;
    close(): Promise<void>;
}
/** One RPC answer or refusal, with the contract code the host reported. */
export type RpcAnswer = {
    readonly ok: true;
    readonly output: unknown;
} | {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
};
/** What one permission assert answered: allowed, or refused with a contract code and the host's line. */
export type AssertResult = {
    readonly ok: true;
} | {
    readonly ok: false;
    readonly code: string;
    readonly message: string;
};
/** The one failure shape, with the host's own line: a secret is named by kind and never printed, and a long line is cut. */
export declare function assertFailure(error: unknown): AssertResult;
/** What `createHost` needs. */
export interface HostOptions {
    /** The plugin directory on disk. */
    readonly directory: string;
    /** Optional entry file relative to `directory` (for example `dist/plugin.js` when `dist/index.js` is a lazy stub). */
    readonly entry?: string | undefined;
    readonly version: string;
    readonly pluginId: string;
    /** The plugin's options, as a person's configuration would give them. */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** The rules of the activation session. Default: none, so the agent's rules decide. */
    readonly sessionRules?: readonly PermissionRule[] | undefined;
    /** The agent the activation session names. Default: `build`. */
    readonly agent?: string | undefined;
    /** OpenCode `policies` statements configured on the embedded host. */
    readonly policies?: readonly {
        readonly action: string;
        readonly resource: string;
        readonly effect: "allow" | "deny";
    }[] | undefined;
    /** Host-asserted principal attached to `ctx.principal`. Default: conformance agent + person principal. */
    readonly principal?: HostPrincipal | null | undefined;
    /** The installed manifest, used to classify raw MCP mock tools; never executed. */
    readonly manifest?: Manifest | undefined;
    /** A trusted synthetic provider fixture created by `syntheticProviderFixture`; plain objects are refused. */
    readonly fixture?: SyntheticProviderFixture | undefined;
    readonly timeoutMs?: number | undefined;
}
/** The entry the real OpenCode resolver names, or an explicit `overrideEntry` inside `directory` for lazy-split plugins. */
export declare function pluginEntry(directory: string, overrideEntry?: string): Promise<{
    readonly entry: string;
    readonly module: unknown;
}>;
/** The plugin definition a loaded module exports. */
export declare function definitionOf(module: unknown): PluginDefinition | undefined;
/**
 * Run the plugin in the real host inside the disposable worker and record what it registered. The worker entry owns
 * all process-wide state (environment credentials and the fetch/network guards), installs them before importing the
 * plugin, and restores them on every exit path; the parent process never mutates its own globals.
 */
export declare function createHostCore(options: HostOptions, synthetic?: SyntheticRuntime): Promise<HostRun>;
/** Serializable synthetic state and measurements updated after every isolated worker command. */
export interface SyntheticWorkerSnapshot {
    readonly plugin: string;
    readonly accounts: readonly SyntheticAccountSpec[];
    readonly options: Readonly<Record<string, unknown>>;
    readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>;
    readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>;
    readonly state: Record<string, unknown>;
    readonly effects: readonly SyntheticEffect[];
    readonly requests: readonly SyntheticRequestRecord[];
    readonly prompts: readonly SyntheticPromptRecord[];
    readonly mcpCalls: readonly SyntheticMcpCallRecord[];
    readonly providerErrors: readonly string[];
    readonly mcpTools: readonly SyntheticMcpTool[];
    readonly hasMcpBackend: boolean;
}
/** The parent-side snapshot of one isolated host worker. */
export interface HostWorkerSnapshot {
    readonly host: "embedded-sdk";
    readonly version: string;
    readonly entry?: string | undefined;
    readonly definitionId?: string | undefined;
    readonly namespace?: {
        readonly name: string;
        readonly description: string;
    } | undefined;
    readonly tools: readonly RecordedTool[];
    readonly rpc?: RecordedRpc | undefined;
    readonly agents: readonly RecordedAgent[];
    readonly asks: readonly {
        readonly action: string;
        readonly resources: readonly string[];
    }[];
    readonly calls: readonly HostCall[];
    readonly principal?: HostPrincipal | undefined;
    readonly refusal?: string | undefined;
    readonly failure?: string | undefined;
    readonly sessionID?: string | undefined;
    readonly promptedAsks: readonly PromptedAsk[];
    readonly providerRefusals: readonly string[];
    readonly synthetic?: SyntheticWorkerSnapshot | undefined;
}
export interface HostWorkerInit {
    readonly options: Omit<HostOptions, "fixture">;
    readonly synthetic?: SyntheticSerializedFixture | undefined;
}
/**
 * Run one host in a fresh disposable worker. The worker owns all environment/fetch/network state; parent-side adapter
 * functions are explicit control messages, and terminating the worker guarantees cleanup on every early failure.
 */
export declare function createHost(options: HostOptions): Promise<HostRun>;
