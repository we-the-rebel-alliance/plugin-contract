import { type BusReader, type CallEnvironment, type HostToolEntry } from "./invoke.js";
import { type RpcContext } from "./rpc.js";
/** The tool context an executor receives, as much of OpenCode's `ToolContext` as this module uses. */
export interface ToolCallContext {
    readonly sessionID: string;
    readonly agent: string;
    readonly messageID: string;
    readonly id: string;
    readonly signal: AbortSignal;
    readonly codemode?: boolean;
    readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly _meta?: Readonly<Record<string, unknown>> | undefined;
}
export interface ToolRegistration {
    readonly name: string;
    readonly description: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly output: Readonly<Record<string, unknown>>;
    readonly options: {
        readonly namespace: string;
        readonly permission: string;
        readonly codemode: boolean | {
            readonly pinned?: boolean;
            readonly description?: string;
            readonly input?: unknown;
            readonly output?: unknown;
        };
    };
    execute(input: unknown, context: ToolCallContext): Promise<{
        readonly output: unknown;
        readonly content: string;
        readonly metadata?: Readonly<Record<string, unknown>>;
    }>;
}
export interface ToolEditor {
    namespace(namespace: {
        readonly name: string;
        readonly description: string;
    }): void;
    add(tool: ToolRegistration): void;
}
export interface ToolContext {
    readonly permission: {
        assert(input: {
            readonly sessionID: string;
            readonly agent?: string;
            readonly action: string;
            readonly resources: readonly string[];
            readonly save?: readonly string[];
            readonly metadata?: Readonly<Record<string, unknown>>;
            readonly source?: {
                readonly type: "tool";
                readonly messageID: string;
                readonly id: string;
            };
        }): Promise<void>;
    };
    readonly session: RpcContext["session"];
    readonly agent: RpcContext["agent"];
    readonly tool: {
        readonly transform: (callback: (editor: unknown) => void) => Promise<{
            dispose(): Promise<void>;
        }>;
        /** OpenCode 2.6.7 `ToolDomain.list`: currently registered tools, used to gate the friction nudge (#207). */
        readonly list?: () => Promise<readonly HostToolEntry[]>;
    };
}
/** The tool registrations, built once, so a test can inspect them before OpenCode runs them. */
export declare function toolRegistrations(environment: CallEnvironment, context: ToolContext, bus: BusReader): readonly ToolRegistration[];
/** Register every tool in the plugin's namespace, and return the registration to dispose. */
export declare function installTools(context: ToolContext, environment: CallEnvironment, bus: BusReader): Promise<{
    dispose(): Promise<void>;
}>;
