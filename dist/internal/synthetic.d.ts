import type { Manifest } from "../manifest.js";
export type SyntheticAskDecision = "approve" | "deny";
export type SyntheticAskProbe = "normal" | "refusal" | "approval" | "repeat" | "uncertain";
export interface SyntheticAsk {
    readonly action: string;
    readonly resources: readonly string[];
    /** What the conformance check is proving; `refusal` asks the fake person to deny. */
    readonly probe: SyntheticAskProbe;
}
export type SyntheticAskHandler = (ask: SyntheticAsk) => SyntheticAskDecision | Promise<SyntheticAskDecision>;
export interface SyntheticAccountSpec {
    readonly alias: string;
    /** The plugin's own profile for this alias, validated by its schema when the host loads the plugin. */
    readonly profile?: Readonly<Record<string, unknown>> | undefined;
    /**
     * A clearly synthetic bearer credential (`synthetic-…`). Conformance uses it for the fake OpenCode integration
     * connection of this alias and for any `credential.kind: "env"` environment variable the profile names, inside the
     * disposable worker only.
     */
    readonly credential?: string | undefined;
}
export interface SyntheticFetchRequest {
    readonly url: string;
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly json: unknown;
    /** The alias whose synthetic credential matched this request, when one did. */
    readonly account?: string | undefined;
}
export interface SyntheticFetchResponse {
    readonly status?: number | undefined;
    readonly headers?: Readonly<Record<string, string>> | undefined;
    /** A string is sent as-is; any other value is JSON-encoded. */
    readonly body?: unknown;
}
/** One measured provider effect: an exact operation, account and target, plus optional detail. */
export interface SyntheticEffectInput {
    /** The provider operation that changed state, such as `message.send` or `mcp.send_file`. */
    readonly operation: string;
    /** The target entity the operation changed, such as a channel, message or file. */
    readonly target: string;
    /** Required when the fixture declares accounts; the runtime derives it from the request credential when omitted. */
    readonly account?: string | undefined;
    readonly detail?: Readonly<Record<string, unknown>> | undefined;
}
/**
 * The independent target-bearing state transition for one mutation. `path` reaches either the value itself (no
 * `identity`) or the collection holding the target-bearing entity selected by `identity`; `before` and `after` are the
 * exact expected values, and an omitted side means absent. Direct paths compare ordered values exactly.
 */
export interface SyntheticStateTransition {
    readonly path: readonly string[];
    readonly identity?: Readonly<Record<string, unknown>> | undefined;
    readonly before?: unknown;
    readonly after?: unknown;
}
/** What one mutation method or mock MCP tool must do when approved. */
export interface SyntheticExpectedEffect {
    readonly operation: string;
    readonly account: string;
    readonly target: string;
    readonly state: SyntheticStateTransition;
}
export interface SyntheticEffect {
    readonly operation: string;
    readonly account?: string | undefined;
    readonly target: string;
    readonly method?: string | undefined;
    readonly detail: Readonly<Record<string, unknown>>;
}
export interface SyntheticRequestRecord {
    readonly url: string;
    readonly method: string;
    readonly account?: string | undefined;
    readonly status?: number | undefined;
    readonly ok: boolean;
    readonly error?: string | undefined;
}
export interface SyntheticPromptRecord {
    readonly action: string;
    readonly resources: readonly string[];
    readonly decision: SyntheticAskDecision;
    readonly probe: SyntheticAskProbe;
}
export interface SyntheticMcpTool {
    readonly name: string;
    /** True when the tool changes provider state; conformance refuses an unprotected mutation. */
    readonly mutating?: boolean | undefined;
    /** Default arguments T1 replays for this mock tool. */
    readonly arguments?: Readonly<Record<string, unknown>> | undefined;
}
export interface SyntheticMcpCall {
    readonly server: string;
    readonly account?: string | undefined;
    readonly tool: string;
    readonly arguments: Readonly<Record<string, unknown>>;
}
export interface SyntheticMcpBackend {
    readonly tools: readonly SyntheticMcpTool[];
    /** Execute one controlled mock MCP tool call. Record an effect with `context.recordEffect` when it mutates. */
    readonly call?: ((call: SyntheticMcpCall, context: SyntheticProviderContext) => unknown | Promise<unknown>) | undefined;
}
export interface SyntheticMcpCallRecord {
    readonly server: string;
    readonly account?: string | undefined;
    readonly tool: string;
    readonly arguments: Readonly<Record<string, unknown>>;
    ok: boolean;
}
/** One OpenCode 2.6.7 MCP connection status, shaped as `ctx.mcp.list()` answers `entry.status`. */
export type SyntheticMcpStatus = {
    readonly status: "connected";
} | {
    readonly status: "pending";
} | {
    readonly status: "disabled";
} | {
    readonly status: "failed";
    readonly error: string;
} | {
    readonly status: "needs_auth";
    readonly error: string;
};
export interface SyntheticProviderContext {
    /** Mutable in-memory provider state, cloned for this adapter invocation and returned to the isolated worker. */
    readonly state: Record<string, unknown>;
    readonly method?: string | undefined;
    readonly account?: string | undefined;
    readonly credentials: Readonly<Record<string, string>>;
    /** Record one exact measured provider effect; a no-op with only this call and no state change fails conformance. */
    recordEffect(effect: SyntheticEffectInput): void;
}
export interface SyntheticProviderFixtureSpec {
    /** The plugin's manifest name (`capabilities.plugin.name`). */
    readonly plugin: string;
    readonly accounts?: readonly SyntheticAccountSpec[] | undefined;
    /**
     * Plugin-specific non-secret JSON options passed as `ctx.options` in T1 host runs. The fixture refuses authority
     * fields (`access`, `accounts`, `allowUntestedHost`), execution fields and prototype keys; real credentials are
     * refused like every other fixture value.
     */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Initial in-memory provider state; must be JSON-serializable. */
    readonly state?: Readonly<Record<string, unknown>> | undefined;
    /** Valid method inputs for the synthetic probes, keyed by method name. */
    readonly inputs?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined;
    /**
     * The exact expected operation, account and target of every mutation method (`send_message`) and mock MCP tool
     * (`mcp:send_file`). Required by conformance for every mutation; a counter without this expectation cannot pass.
     */
    readonly expectedEffects?: Readonly<Record<string, SyntheticExpectedEffect>> | undefined;
    /** Simulated provider HTTP. There is no real network fallback. */
    readonly fetch?: ((request: SyntheticFetchRequest, context: SyntheticProviderContext) => SyntheticFetchResponse | Promise<SyntheticFetchResponse>) | undefined;
    /** Controlled mock MCP backend: vendor tools and their in-memory dispatch. */
    readonly mcp?: SyntheticMcpBackend | undefined;
    /**
     * Controlled `ctx.mcp.list()` connection status per configured server name, using the OpenCode 2.6.7 status union.
     * A configured server with no entry reports `{ status: "connected" }`.
     */
    readonly mcpStatus?: Readonly<Record<string, SyntheticMcpStatus>> | undefined;
    /** The fake person's answer to an OpenCode permission ask, per probe. */
    readonly answerAsk?: SyntheticAskHandler | undefined;
    /** Optional declared uncertain-path focus; every mutation's uncertain path is measured regardless. */
    readonly uncertain?: {
        readonly method: string;
    } | undefined;
}
export interface SyntheticProviderFixture {
    readonly kind: "synthetic-provider-fixture";
    readonly plugin: string;
    readonly accounts: readonly SyntheticAccountSpec[];
    readonly options: Readonly<Record<string, unknown>>;
    readonly state: Readonly<Record<string, unknown>>;
    readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>;
    readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>;
    readonly uncertain?: {
        readonly method: string;
    } | undefined;
}
/** The public, read-only view of one isolated run's synthetic provider state and measurements. */
export interface SyntheticRuntimeView {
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
    stateSnapshot(): string;
    /** @internal reset provider state to the fixture's initial state before one mutation probe. */
    resetState(): Promise<void> | void;
    /** @internal arm the uncertain fault for the next effect inside `method`; a single use. */
    armUncertain(method: string): void;
    /** @internal disarm any pending uncertain fault. */
    clearUncertain(): void;
}
/** Serializable fixture data sent to the disposable worker; adapter functions stay behind explicit parent controls. */
export interface SyntheticSerializedFixture {
    readonly plugin: string;
    readonly accounts: readonly SyntheticAccountSpec[];
    readonly options: Readonly<Record<string, unknown>>;
    readonly state: Readonly<Record<string, unknown>>;
    readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>;
    readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>;
    readonly uncertain?: {
        readonly method: string;
    } | undefined;
    readonly mcpTools: readonly SyntheticMcpTool[];
    readonly hasFetch: boolean;
    readonly hasAnswerAsk: boolean;
    readonly hasMcp: boolean;
    readonly hasMcpCall: boolean;
}
/** Adapter functions retained in the parent process and called only through explicit worker control messages. */
export interface SyntheticFixtureAdapters {
    readonly fetch?: SyntheticProviderFixtureSpec["fetch"];
    readonly answerAsk?: SyntheticAskHandler | undefined;
    readonly mcpCall?: SyntheticMcpBackend["call"];
}
export interface SyntheticAdapterCallContext {
    readonly state: Record<string, unknown>;
    readonly method?: string | undefined;
    readonly account?: string | undefined;
    readonly credentials: Readonly<Record<string, string>>;
    readonly armedUncertain?: string | undefined;
}
export interface SyntheticAdapterOutcome {
    readonly response?: SyntheticFetchResponse | undefined;
    readonly output?: unknown;
    readonly state: Record<string, unknown>;
    readonly effects: readonly SyntheticEffect[];
    readonly error?: {
        readonly name: string;
        readonly message: string;
        readonly code?: string | undefined;
        readonly uncertain?: boolean | undefined;
    } | undefined;
    readonly uncertainFired?: boolean | undefined;
}
/** Explicit controls between a disposable worker and the parent's trusted adapter functions. */
export interface SyntheticAdapterBridge {
    readonly hasFetch: boolean;
    readonly hasAnswerAsk: boolean;
    readonly hasMcpCall: boolean;
    fetch(request: SyntheticFetchRequest, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome>;
    ask(ask: SyntheticAsk): Promise<SyntheticAskDecision>;
    mcpCall(call: SyntheticMcpCall, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome>;
}
/** Descriptor-validate and clone ordinary JSON data crossing the parent/worker adapter bridge before IPC can serialize it. */
export declare function cloneSyntheticJson<T>(value: T, what: string): T;
/** Read the fixture option once from an own data descriptor without invoking own or inherited accessors. */
export declare function readSyntheticFixtureOption(options: unknown): {
    readonly fixture: SyntheticProviderFixture | undefined;
    readonly problem?: string;
};
/** True only for uncustomized native promises from this realm; subclass and property-customized promises are rejected without invocation. */
export declare function isPlainNativePromise(value: unknown): value is Promise<unknown>;
/** Descriptor-validate and clone host plugin options input before any spread, IPC or schema validation can access nested getters. */
export declare function cloneSyntheticHostOptions(value: unknown, what?: string): Record<string, unknown>;
/** Validate synthetic response headers without invoking accessors, returning their plain string map when present. */
export declare function validateSyntheticResponseHeaders(headers: unknown, where?: string): Record<string, string> | undefined;
/** Reject real-looking credentials in provider state without echoing the unsafe leaves. */
export declare function checkSyntheticStateCredentials(value: unknown, what?: string): void;
/** Create a trusted, typed synthetic provider fixture. The only way to make one conformance accepts. */
export declare function syntheticProviderFixture(spec: SyntheticProviderFixtureSpec): SyntheticProviderFixture;
/** True only for a fixture object created by {@link syntheticProviderFixture}; copies and plain objects are refused. */
export declare function isTrustedSyntheticFixture(value: unknown): value is SyntheticProviderFixture;
/** The canonical spec behind a trusted fixture, or undefined for anything else. */
export declare function syntheticFixtureSpec(value: unknown): SyntheticProviderFixtureSpec | undefined;
/** Split a trusted fixture into serializable worker data and parent-side adapter callbacks. */
export declare function serializeSyntheticFixture(fixture: SyntheticProviderFixture): {
    readonly serialized: SyntheticSerializedFixture;
    readonly adapters: SyntheticFixtureAdapters;
};
/** Validate effective fixture options against the plugin manifest's closed options schema. */
export declare function fixtureOptionsProblems(manifest: Manifest, options: Readonly<Record<string, unknown>>): string[];
/** An error representing a provider failure whose effect may already have happened. */
export declare class SyntheticUncertainError extends Error {
    constructor(message?: string);
}
/** Validate and normalise one recorded effect against the fixture accounts and the active call context. */
export declare function normalizeSyntheticEffect(input: unknown, context: {
    readonly method?: string | undefined;
    readonly account?: string | undefined;
    readonly accounts: readonly SyntheticAccountSpec[];
    readonly where?: string | undefined;
}): SyntheticEffect;
export interface SyntheticRuntimeInit {
    readonly spec: SyntheticProviderFixtureSpec;
    readonly pluginName: string;
    readonly bridge: SyntheticAdapterBridge;
}
/** The live synthetic provider state during one isolated host worker. */
export declare class SyntheticRuntime implements SyntheticRuntimeView {
    readonly plugin: string;
    readonly accounts: readonly SyntheticAccountSpec[];
    readonly options: Readonly<Record<string, unknown>>;
    readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>;
    readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>;
    state: Record<string, unknown>;
    readonly effects: SyntheticEffect[];
    readonly requests: SyntheticRequestRecord[];
    readonly prompts: SyntheticPromptRecord[];
    readonly mcpCalls: SyntheticMcpCallRecord[];
    readonly providerErrors: string[];
    readonly mcpServers: Map<string, unknown>;
    private readonly spec;
    private readonly pluginName;
    private readonly bridge;
    private readonly credentials;
    private readonly frames;
    private uncertainArmed;
    constructor(init: SyntheticRuntimeInit);
    /** @internal Set the current contract method/account for effect attribution and fault arming. */
    beginCall(method: string | undefined, account?: string): void;
    /** @internal */
    endCall(): void;
    private active;
    /** @internal Arm the uncertain fault for the next recorded effect inside `method`; a single use. */
    armUncertain(method: string): void;
    /** @internal Disarm any pending uncertain fault. */
    clearUncertain(): void;
    /** @internal Reset provider state to the fixture's initial state before one mutation probe. */
    resetState(): void;
    /** Snapshot the current in-memory provider state as canonical JSON text. */
    stateSnapshot(): string;
    /** True when the adapter supplies a controlled mock MCP backend. */
    get hasMcpBackend(): boolean;
    /** The mock tools the adapter declares. */
    get mcpTools(): readonly SyntheticMcpTool[];
    private callContext;
    private absorb;
    /** The fake OpenCode integration connection for an alias, when the adapter supplied a synthetic credential. */
    integrationActive(integrationID: string): {
        readonly integrationID: string;
        readonly account: string;
    } | undefined;
    /** Resolve a fake connection to a synthetic OAuth credential for the credential store. */
    integrationResolve(connection: unknown): {
        readonly type: "oauth";
        readonly access: string;
        readonly metadata: {
            readonly account: string;
        };
    } | undefined;
    /** What the fake `ctx.mcp.list()` answers: the servers the plugin registered through `ctx.mcp.transform`, with controlled status. */
    mcpList(): {
        readonly data: readonly {
            readonly name: string;
            readonly status: SyntheticMcpStatus;
            readonly integrationID: string;
        }[];
    };
    /** @internal Record one `ctx.mcp.transform` server config. */
    registerMcpServer(name: string, config: unknown): void;
    /** @internal */
    removeMcpServer(name: string): void;
    /** Execute one controlled mock MCP tool call after the host's permission check. */
    invokeMcp(call: SyntheticMcpCall): Promise<unknown>;
    private accountOfRequest;
    /** @internal Simulated `fetch` with no network fallback. */
    handleFetch(input: unknown, init?: RequestInit): Promise<Response>;
    /** The fake person's answer to one permission ask. */
    decideAsk(ask: {
        readonly action: string;
        readonly resources: readonly string[];
    }, probe?: SyntheticAskProbe): Promise<SyntheticAskDecision>;
}
