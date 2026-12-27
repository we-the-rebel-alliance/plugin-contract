import type { AccountProfile } from "../accounts.js";
import { type AccessLevel } from "../access.js";
import { type Manifest, type MethodClass } from "../manifest.js";
/** One mutable permission evaluation, matching `@opencode/plugin` 2.6.7 `PermissionEvaluation`. */
export interface McpPermissionEvaluation {
    readonly sessionID: string;
    readonly agent?: string | undefined;
    readonly action: string;
    readonly resources: readonly string[];
    readonly metadata?: Record<string, unknown> | undefined;
    readonly source?: {
        readonly type: "tool";
        readonly messageID: string;
        readonly id: string;
    } | undefined;
    effect: "allow" | "deny" | "ask";
    message?: string | undefined;
}
/** How one action-backed raw MCP tool names the matching preview and commit methods. */
export interface McpActionRoute {
    /** The preview method, for example `plan_issue_create`. */
    readonly plan?: string | undefined;
    /** The commit method, for example `commit_issue_create`. */
    readonly commit?: string | undefined;
    /** The exact next-step sentence, used instead of `plan` and `commit` when present. */
    readonly guidance?: string | undefined;
    /** A complete refusal sentence, when the plugin needs its own wording. */
    readonly message?: string | undefined;
}
/** A route value: a guidance sentence, an explicit route, or a manifest action id when `manifest` is supplied. */
export type McpActionRouteInput = string | McpActionRoute;
/** What `createMcpActionAllowance` reads. */
export interface McpActionAllowanceOptions {
    /** The plugin's name, used to derive each alias's `<server>_<tool>` action. */
    readonly plugin: string;
    /** The configured account aliases; `default` when absent. */
    readonly aliases?: readonly string[] | undefined;
    /** Optional manifest actions, so a string route can name an action id and derive its preview and commit. */
    readonly manifest?: Pick<Manifest, "plugin" | "actions"> | undefined;
    /** Per raw vendor tool name (or full action) route; a string names an action id when `manifest` is given, else guidance. */
    readonly routes: Readonly<Record<string, McpActionRouteInput>>;
}
/** The shared allowance a plugin's commit uses to allow one fresh inner vendor `call_<uuid>`. */
export interface McpActionAllowance {
    /** Allow one raw vendor call for one in-flight commit call id; the returned function ends the allowance. */
    dispatch(callId: string, action: string): () => void;
    /** True while `callId` may run `action`. */
    allows(callId: string, action: string): boolean;
    /** The route for an action or raw tool name, when declared. */
    routeFor(actionOrTool: string): McpActionRoute | undefined;
    /** Every full MCP tool action the allowance covers. */
    readonly actions: readonly string[];
}
/** A per-call classification: a class alone, or a class and explicit forced flag. */
export type McpCallClassification = MethodClass | {
    readonly class?: MethodClass | undefined;
    readonly forced?: boolean | undefined;
};
/** A plugin callback that classifies one vendor MCP call from its tool name and raw input. */
export type McpCallClassifier = (toolName: string, input: unknown) => McpCallClassification | undefined;
/** Wiring accepted by `register` as `mcpGuard` or `mcpAllowance`. */
export interface McpGuardWiring {
    /** Routes for action-backed raw MCP tools: an allowance, or the options to create one. */
    readonly actions?: McpActionAllowance | McpActionAllowanceOptions | undefined;
    /** Explicit local-machine opt-in override; defaults to whether `manifest.plugin.localMachine` is true. */
    readonly localMachine?: boolean | undefined;
    /** Kept as an alias of `localMachine`. */
    readonly localMachineMcp?: boolean | undefined;
    /** Per-call MCP classifier, also accepted directly on `register` wiring. */
    readonly classifyMcpCall?: McpCallClassifier | undefined;
}
/** The register wiring fields the shared MCP guard reads. */
export interface McpGuardWiringSources {
    readonly localMachine?: boolean | undefined;
    readonly classifyMcpCall?: McpCallClassifier | undefined;
    readonly mcpGuard?: McpGuardWiring | McpActionAllowance | undefined;
    readonly mcpAllowance?: McpGuardWiring | McpActionAllowance | undefined;
}
/** Resolved options for one installed guard. */
export interface McpGuardOptions {
    readonly wiring?: McpGuardWiring | McpActionAllowance | undefined;
    readonly accessLevel: AccessLevel;
    readonly localMachine: boolean;
    readonly classifyMcpCall?: McpCallClassifier | undefined;
    /** Optional live account list reader so dynamically added MCP accounts are guarded without a plugin restart. */
    readonly getAccounts?: (() => readonly AccountProfile[]) | undefined;
}
/** The scope key shared by the forced question map and the evaluate hook. */
export declare function forcedScopeOf(sessionID: string | undefined, action: string, resources?: readonly string[]): string;
/** One shared allowance over configured account aliases and raw tool routes. */
export declare function createMcpActionAllowance(options: McpActionAllowanceOptions): McpActionAllowance;
/** Whether the explicit local-machine opt-in applies. It is never inferred from a missing `accounts` block. */
export declare function localMachineOf(manifest: Pick<Manifest, "plugin">, wiring: McpGuardWiringSources | undefined): boolean;
/** The per-call MCP classifier from the top-level register wiring or inside `mcpGuard`. */
export declare function classifyMcpCallOf(wiring: McpGuardWiringSources | undefined): McpCallClassifier | undefined;
export interface McpGuardContext {
    readonly permission: {
        assert(input: {
            readonly sessionID: string;
            readonly agent?: string | undefined;
            readonly action: string;
            readonly resources: readonly string[];
            readonly save?: readonly string[] | undefined;
            readonly metadata?: Readonly<Record<string, unknown>> | undefined;
            readonly source?: {
                readonly type: "tool";
                readonly messageID: string;
                readonly id: string;
            } | undefined;
        }): Promise<void>;
        hook(name: "evaluate", callback: (event: McpPermissionEvaluation) => void | Promise<void>): Promise<{
            dispose(): Promise<void>;
        }>;
    };
    readonly tool: {
        transform(callback: (editor: unknown) => void): Promise<{
            dispose(): Promise<void>;
        }>;
    };
}
/**
 * Install the shared MCP guard for one registered plugin. Returns a no-op when no declared row needs enforcement.
 */
export declare function installMcpGuard(context: McpGuardContext, manifest: Manifest, accounts: readonly AccountProfile[], options: McpGuardOptions): Promise<{
    dispose(): Promise<void>;
}>;
