/**
 * Zero-dependency lazy-entry helpers so disconnected plugins cost near-zero cold start, RAM, prompt tokens, and
 * warm per-question latency while staying ordinary OpenCode plugins:
 *
 * - Listed in the catalogue with full sources/actions from `package.json`.
 * - `status` RPC answered straight from the small stub without importing `./plugin.js`.
 * - `via: "mcp"` servers registered with `disabled: true` (zero HTTP probes; `/api/integration` OAuth Connect works).
 * - `via: "integration"` entries registered with static OAuth methods whose `authorize()` wakes `./plugin.js`.
 * - Static `options.accounts` and dynamic `accounts.dynamic.v1` storage records both reload across restarts.
 * - Non-local plugins (unless `accountsRpc: false`) register `accounts_add` / `accounts_remove` with stub-level
 *   envelope validation, waking `./plugin.js` once and forwarding `(input, rpcContext)` on the same call.
 * - First connected account, credential event, `authorize()`, or account RPC wakes `./plugin.js` once:
 *   - While `real.setup()` runs, live MCP enables (`mcp.transform` / `mcp.reload`) are deferred behind `disabled: true`
 *     until `real.setup()` returns cleanly, so agent rules and the MCP guard are always installed before any MCP tool
 *     can run (even if a plugin calls `manager.sync()` before `register()`).
 *   - After `real.setup()` finishes, `ctx.mcp.reload()` re-runs the plugin's own transforms live with no stale
 *     wake-time snapshot transform left registered.
 *   - If `real.setup()` fails halfway, all partial registrations created during the failed wake are disposed in reverse
 *     order, the sleeping stubs are restored before `wakePromise` clears, and the next attempt starts cleanly.
 */
/** How a lazy plugin stores its credentials. */
export type LazyAccountVia = "mcp" | "integration" | "local";
/**
 * Which `options.oauth` fields a sleeping `via: "mcp"` plugin passes to OpenCode:
 * - `"none"`: forward `{}` (service uses its own built-in client).
 * - `"redirect"`: forward only `{ redirect_uri }` (dynamic client registration).
 * - `"client"`: forward `{ redirect_uri, client_id }` (Client ID Metadata Document URL + return address).
 */
export type LazyMcpOAuthMode = "none" | "redirect" | "client";
/** Static integration method descriptor registered while a `via: "integration"` plugin sleeps (OpenCode 2.6.7 shape). */
export type LazyIntegrationMethod = {
    readonly id: string;
    readonly type: "oauth";
    readonly label: string;
    readonly form?: readonly Record<string, unknown>[] | undefined;
} | {
    readonly type: "key";
    readonly label?: string | undefined;
    readonly form?: readonly Record<string, unknown>[] | undefined;
};
/** Static metadata embedded in a plugin's small `dist/index.js` lazy entry. */
export interface LazyPluginSpec {
    readonly name: string;
    readonly title: string;
    readonly version: string;
    readonly hostRange: string;
    readonly testedHosts: readonly string[];
    readonly via: LazyAccountVia;
    /** Remote MCP URL for `via: "mcp"` plugins. */
    readonly mcpUrl?: string | undefined;
    /**
     * Required for `via: "mcp"`: which `options.oauth` fields the sleeping stub forwards to OpenCode (`"none"`,
     * `"redirect"`, or `"client"`). No silent default: omitting it throws in `createLazyEntry` and `buildLazyStubSource`.
     */
    readonly mcpOAuth?: LazyMcpOAuthMode | undefined;
    /** Optional static headers for `via: "mcp"` plugins (never secrets). */
    readonly mcpHeaders?: Readonly<Record<string, string>> | undefined;
    /** Optional static auth methods for `via: "integration"` plugins. */
    readonly integrationMethods?: readonly LazyIntegrationMethod[] | undefined;
    /** Relative path to the real bundled plugin module (default `"./plugin.js"`). */
    readonly pluginEntry?: string | undefined;
    /** Storage key for dynamic accounts (default `"accounts.dynamic.v1"`). */
    readonly dynamicStorageKey?: string | undefined;
    /** Set `false` to omit `accounts_add` / `accounts_remove` from the sleeping stub (defaults to `via !== "local"`). */
    readonly accountsRpc?: boolean | undefined;
}
/** Minimal plugin module shape loaded when a lazy entry wakes. */
export interface LazyPluginModule {
    readonly id?: string | undefined;
    setup(context: unknown): Promise<(() => Promise<void> | void) | void> | (() => Promise<void> | void) | void;
}
/**
 * Host context shape read by the lazy entry, checked at compile time against `@opencode/plugin` 2.6.7's
 * `Plugin.Context` without leaking `@opencode/plugin` imports into published declarations.
 */
export interface LazyEntryContext {
    readonly app?: {
        readonly version?: string | undefined;
    } | undefined;
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    readonly storage?: {
        get(key: string): Promise<unknown>;
    } | undefined;
    readonly mcp?: {
        transform(callback: (editor: unknown) => void): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
        reload?(): Promise<unknown> | unknown;
        list?(): Promise<unknown>;
    } | undefined;
    readonly integration?: {
        transform(callback: (editor: unknown) => void): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
        reload?(): Promise<unknown> | unknown;
        list?(): Promise<unknown>;
        readonly connection?: {
            active?(id: string): Promise<unknown>;
        } | undefined;
    } | undefined;
    readonly agent?: {
        transform?(callback: (editor: unknown) => void): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
    } | undefined;
    readonly tool?: {
        transform?(callback: (editor: unknown) => void): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
    } | undefined;
    readonly skill?: {
        transform?(callback: unknown): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
    } | undefined;
    readonly permission?: {
        hook?(name: string, callback: unknown): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
    } | undefined;
    readonly event?: {
        subscribe?(options?: {
            readonly types?: readonly ("credential.updated" | "credential.switched" | "integration.updated" | "mcp.status.changed")[];
            readonly signal?: AbortSignal;
        }): AsyncIterable<{
            readonly type: string;
        }>;
    } | undefined;
    readonly rpc?: {
        register(definition: unknown, handlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>): Promise<{
            dispose?(): Promise<void> | void;
        } | unknown>;
    } | undefined;
}
/**
 * Create a lightweight plugin entry that keeps `./plugin.js` unloaded until an account is connected, a sign-in
 * starts, or a non-`status` RPC runs. Defers live MCP activation until `real.setup()` finishes and rolls back
 * partial registrations back to the sleeping state if `real.setup()` fails halfway.
 */
export declare function createLazyEntry(spec: LazyPluginSpec, load: () => Promise<LazyPluginModule | {
    readonly default: LazyPluginModule;
}>): LazyPluginModule;
/**
 * Emit a standalone, zero-import ESM module string suitable for writing directly as a plugin's `dist/index.js`
 * (with its original bundle moved to `dist/plugin.js`).
 */
export declare function buildLazyStubSource(spec: LazyPluginSpec): string;
