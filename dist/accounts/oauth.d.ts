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
/** Minimal storage shape used to persist a dynamically registered OAuth client id. */
export interface OAuthClientMetadataStorage {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
}
/** Stored record for an RFC 7591 public client registered from a Client ID Metadata Document. */
export interface StoredOAuthClientRegistration {
    readonly clientId: string;
    readonly registrationEndpoint: string;
    readonly clientMetadataUrl: string;
    readonly redirectUri: string;
    readonly registeredAt: string;
}
/** Request for {@link registerOAuthClientFromMetadata}. */
export interface OAuthClientRegistrationRequest {
    /** Validated `options.oauth` carrying `redirectUri` and the HTTPS `clientId` metadata document URL. */
    readonly oauth: OAuthClientOptions;
    /** Authorization server's RFC 7591 HTTPS `registration_endpoint`. */
    readonly registrationEndpoint: string;
    /** Plugin storage where the issued `client_id` is saved so registration runs once. */
    readonly storage: OAuthClientMetadataStorage;
    /** Optional storage key override (defaults to `oauth.dcr.v1:<registrationEndpoint>`). */
    readonly storageKey?: string | undefined;
    /** Optional `fetch` implementation (defaults to `globalThis.fetch`). */
    readonly fetch?: typeof globalThis.fetch | undefined;
    /** Optional clock (defaults to `Date.now`). */
    readonly now?: (() => number) | undefined;
    /** Optional abort signal combined with the built-in 10 s request timeout. */
    readonly signal?: AbortSignal | undefined;
}
/**
 * For services that only support RFC 7591 dynamic client registration (not Client ID Metadata Documents):
 * fetch the app's metadata document from `options.oauth.clientId`, register once at `registrationEndpoint` using the
 * document's `client_name`, `logo_uri`, and `client_uri` (never a hardcoded name), store the issued `client_id`, and
 * return `{ client_id, redirect_uri }` ready for OpenCode's MCP `oauth` configuration.
 *
 * Reuses the stored `client_id` on subsequent calls for the same endpoint, metadata document URL, and redirect URI.
 * Any `client_secret` returned by the authorization server is ignored and never stored or forwarded.
 */
export declare function registerOAuthClientFromMetadata(request: OAuthClientRegistrationRequest): Promise<OAuthClientConfig>;
