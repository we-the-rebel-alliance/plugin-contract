/** Minimal host shape needed by `resolveActiveConnectionId`. */
export interface ActiveConnectionHost {
    readonly mcp?: {
        list?(): Promise<unknown>;
    } | undefined;
    readonly integration?: {
        readonly connection?: {
            active?(integrationID: string): Promise<unknown>;
        } | undefined;
    } | undefined;
}
/** Optional fallback and timeout settings for `resolveActiveConnectionId`. */
export interface ResolveActiveConnectionOptions {
    readonly aliases?: readonly string[] | undefined;
    readonly manifestAuthId?: string | undefined;
    readonly timeoutMs?: number | undefined;
}
/**
 * Look up the active host sign-in/connection ID for `(pluginName, account)` via
 * `host.mcp.list()` (array or `{ data }`) -> `integrationID` -> `host.integration.connection.active(integrationID)`
 * (string or `{ id }`). Falls back to `serverOf`/`manifestAuthId`/`pluginName` when no MCP entry matches.
 * Contains no plugin or service names; times out cleanly and returns `undefined` when unavailable or invalid.
 */
export declare function resolveActiveConnectionId(host: ActiveConnectionHost, pluginName: string, account: string, options?: ResolveActiveConnectionOptions): Promise<string | undefined>;
