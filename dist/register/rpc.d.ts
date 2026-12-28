import { type AccessLevel, type PermissionRule } from "../access.js";
import { type GrantKeys, type GrantScope } from "../grant.js";
import { type BusReader, type CallEnvironment } from "./invoke.js";
import type { McpPermissionEvaluation } from "./mcp-guard.js";
export interface GrantWiring {
    readonly keys: GrantKeys;
    readonly audience: string;
    /** Unused when the execution journal records single use atomically; kept only for callers that still pass it. */
    readonly store?: import("../grant.js").GrantStore | undefined;
    readonly scope?: GrantScope;
    readonly now?: () => number;
}
export interface RpcCallContext {
    readonly signal: AbortSignal;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly _meta?: Readonly<Record<string, unknown>> | undefined;
    readonly headers?: Readonly<Record<string, string | undefined>> | Headers | undefined;
    error(type: "failed", message: string, data: {
        readonly code: string;
        readonly next: string;
        readonly account?: string | undefined;
        readonly shortfall?: unknown;
        readonly retryAfterSec?: number | undefined;
    }): unknown;
}
export interface RpcContext {
    readonly session: {
        get(input: {
            readonly sessionID: string;
        }): Promise<{
            readonly agent?: string;
            readonly permissions?: readonly {
                readonly action: string;
                readonly resource: string;
                readonly effect: "allow" | "deny" | "ask";
            }[];
        }>;
    };
    readonly agent: {
        get(input: {
            readonly agentID: string;
        }): Promise<{
            readonly data: {
                readonly permissions: readonly {
                    readonly action: string;
                    readonly resource: string;
                    readonly effect: "allow" | "deny" | "ask";
                }[];
            };
        }>;
    };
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
        hook(name: "evaluate", callback: (event: McpPermissionEvaluation) => void | Promise<void>): Promise<{
            dispose(): Promise<void>;
        }>;
        list?(input: {
            readonly sessionID: string;
        }): Promise<readonly {
            readonly id: string;
            readonly source?: {
                readonly type: "tool";
                readonly messageID: string;
                readonly id: string;
            } | undefined;
        }[]>;
        reply?(input: {
            readonly sessionID: string;
            readonly requestID: string;
            readonly decision: "reject";
            readonly message?: string | undefined;
        }): Promise<void>;
    };
    readonly rpc: {
        register(definition: unknown, handlers: Readonly<Record<string, (input: unknown, context: RpcCallContext) => Promise<unknown>>>): Promise<RpcRegistration>;
    };
}
export interface RpcRegistration {
    readonly events: {
        emit(name: string, data: unknown): Promise<void>;
    };
    dispose(): Promise<void>;
}
export interface RulesContext {
    readonly session: RpcContext["session"];
    readonly agent: RpcContext["agent"];
}
export interface ResolvedRules {
    readonly agent: string;
    readonly rules: readonly PermissionRule[];
    /** The session's own rules (without agent rules), used to verify a fenced background source session. */
    readonly sessionRules: readonly PermissionRule[];
}
export declare function rulesOf(context: RulesContext, sessionID: string): Promise<ResolvedRules>;
export declare function installRpc(context: RpcContext, environment: CallEnvironment, level: AccessLevel, wiring: GrantWiring | undefined, bus: BusReader): Promise<RpcRegistration>;
