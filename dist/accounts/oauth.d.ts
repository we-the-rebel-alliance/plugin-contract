/**
 * Common OAuth client options for plugins that authenticate through an external app redirect (`<app>/connected`) and,
 * for public Client ID Metadata Document (CIMD) clients, a metadata URL (`<app>/oauth/client.json`).
 *
 * Values come from plugin options (`options.oauth`), never environment variables. Client secrets are rejected here so
 * public CIMD clients always omit `client_secret` completely (never an empty string) and never configure a fixed
 * callback port.
 */
import type { Checked } from "../internal/checked.js";
/** Plugin options under `options.oauth`. */
export interface OAuthClientOptions {
    /** HTTPS URL of the app's Client ID Metadata Document (`<app>/oauth/client.json`), when using CIMD. */
    readonly clientId?: string | undefined;
    /** HTTPS redirect URI (`<app>/connected`), with no explicit port, query string or fragment. */
    readonly redirectUri: string;
}
/** Exact OpenCode MCP `oauth` configuration derived from {@link OAuthClientOptions}. */
export interface OAuthClientConfig {
    readonly client_id?: string | undefined;
    readonly redirect_uri: string;
}
/** JSON Schema snippet plugins may spread into `options.properties.oauth`. */
export declare const OAUTH_CLIENT_OPTIONS_SCHEMA: Readonly<{
    type: "object";
    additionalProperties: false;
    properties: {
        clientId: {
            type: string;
            minLength: number;
            format: string;
            description: string;
        };
        redirectUri: {
            type: string;
            minLength: number;
            format: string;
            description: string;
        };
    };
    required: string[];
}>;
/**
 * Read and validate `options.oauth` from a plugin's options object.
 *
 * Returns `{ ok: true, value: undefined }` when `options.oauth` is absent. Refuses secrets, callback ports, unknown
 * keys, non-HTTPS URLs, and explicit ports on `redirectUri`.
 */
export declare function oauthClientOptions(options: Readonly<Record<string, unknown>> | undefined): Checked<OAuthClientOptions | undefined>;
/**
 * Convert validated {@link OAuthClientOptions} to OpenCode's MCP `oauth` configuration.
 *
 * Strictly omits `client_secret` and `callback_port`, and omits `client_id` when dynamic client registration is used.
 */
export declare function openCodeOAuthConfig(oauth: OAuthClientOptions): OAuthClientConfig;
