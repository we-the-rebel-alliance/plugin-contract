import { type AccountMechanism, type Manifest } from "../manifest.js";
import type { AccountProfile } from "./profiles.js";
/**
 * The editor inside `ctx.integration.transform`, as this module uses it. The host's own type is wider; the
 * compile-time proof below keeps this shape assignable to it.
 */
export interface IntegrationEditor {
    update(id: string, update: (integration: {
        id: string;
        name: string;
    }) => void): void;
    remove?(id: string): void;
    readonly method: {
        update(input: IntegrationMethodRegistration): void;
    };
}
/** One auth method registration, as `editor.method.update` takes it. The host validates the method's own shape. */
export interface IntegrationMethodRegistration {
    readonly integrationID: string;
    readonly [key: string]: unknown;
}
/** The editor inside `ctx.mcp.transform`, as this module uses it. */
export interface MCPEditor {
    set(name: string, config: MCPServerConfig): void;
    remove?(name: string): void;
}
/** One MCP server config, passed through to the host. */
export interface MCPServerConfig {
    readonly [key: string]: unknown;
}
/**
 * Mark an MCP server config as dormant so OpenCode registers its `/api/integration` OAuth Connect entry with zero
 * startup HTTP probes. Removes `enabled: false`, which still triggers HTTP 401 probes in OpenCode 2.6.7.
 */
export declare function disableMcpConfig(config: MCPServerConfig): MCPServerConfig;
/**
 * The part of a plugin context registration uses: the two transforms and optional reload hooks, and nothing else. The
 * editor is `unknown` here, because the host's types are wider than this module needs; `registerAccounts` narrows each
 * one.
 */
export interface AccountsContext {
    readonly integration: {
        readonly transform: (callback: (editor: unknown) => void) => Promise<unknown>;
        readonly reload?: (() => Promise<unknown>) | undefined;
    };
    readonly mcp: {
        readonly transform: (callback: (editor: unknown) => void) => Promise<unknown>;
        readonly reload?: (() => Promise<unknown>) | undefined;
    };
}
/** What to register: the manifest, the plugin's options, and its own sign-in wiring. */
export interface RegisterAccountsRequest {
    readonly manifest: Manifest;
    /** The plugin's options, including `accounts`. */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Dynamically added account profiles, merged after `options.accounts`; static `options.accounts` wins on duplicates. */
    readonly dynamic?: readonly AccountProfile[] | undefined;
    /** Aliases removed from dynamic storage; each alias not in the active set is passed to `editor.remove?.(name)`. */
    readonly removed?: readonly string[] | undefined;
    /** The auth methods for one integration, named by the id the account gets. */
    readonly auth?: ((account: AccountProfile, integrationID: string) => readonly IntegrationMethodRegistration[]) | undefined;
    /** The MCP server config for one alias, named by the server the account gets. */
    readonly server?: ((account: AccountProfile, name: string) => MCPServerConfig) | undefined;
}
/** One account as registered: its alias and the integration or server name it uses. */
export interface RegisteredAccount {
    readonly alias: string;
    readonly name: string;
}
/** What registration did, and what it could not. Never throws for a plugin's own wiring. */
export interface AccountsRegistration {
    readonly mechanism: AccountMechanism | undefined;
    readonly accounts: readonly RegisteredAccount[];
    readonly problems: readonly string[];
}
/**
 * Registers every account through `ctx.integration.transform` or `ctx.mcp.transform`. A local plugin registers
 * nothing: its one account is the machine's identity. Dynamic accounts are merged after `options.accounts` (static
 * wins on duplicate alias), and `removed` aliases not in the active set are passed to `editor.remove?.(name)`.
 */
export declare function registerAccounts(context: AccountsContext, request: RegisterAccountsRequest): Promise<AccountsRegistration>;
