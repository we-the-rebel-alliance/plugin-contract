import type { AccountProfile } from "./accounts/profiles.js";
import type { Checked } from "./internal/checked.js";
import { type Manifest } from "./manifest/types.js";
/** The host-neutral `globalThis` symbol name a managed host bridge registers under. */
export declare const DEFAULT_RESOURCE_TOKEN_SYMBOL: "opencode.plugin.resourceToken";
/** Temporary deprecated `globalThis` symbol alias retained during Protocol-8 retirement. */
export declare const LEGACY_IDENTITY_ACCESSOR_SYMBOL: "metal.identity";
/** Host-neutral environment variable naming a local host resource-token broker HTTP endpoint. */
export declare const RESOURCE_TOKEN_URL_ENV: "OPENCODE_RESOURCE_TOKEN_URL";
/** Host-neutral environment variable carrying an optional short-lived engine token for the local broker. */
export declare const RESOURCE_TOKEN_AUTH_ENV: "OPENCODE_RESOURCE_TOKEN_AUTH";
/** Error codes `resourceToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ResourceTokenCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "UNAVAILABLE";
/** Which backend supplied the token. */
export type ResourceTokenSource = "host" | "opencode" | "legacy-alias";
/** One resolved short-lived or standalone service bearer token. */
export interface ResourceToken {
    readonly accessToken: string;
    readonly tokenType: "Bearer";
    readonly audience: string;
    readonly source: ResourceTokenSource;
    readonly expiresAt?: number | undefined;
    /** Set only when resolved via the temporary deprecated `metal.identity` alias. */
    readonly deprecated?: true | undefined;
}
/** Result of `resourceToken(audience)`. Never throws for missing credentials or host refusals. */
export type ResourceTokenResult = {
    readonly ok: true;
    readonly value: ResourceToken;
} | {
    readonly ok: false;
    readonly code: ResourceTokenCode;
    readonly what: string;
    readonly next: string;
    readonly message: string;
};
/** Structural subset of OpenCode's `ctx.integration` connection API for standalone credential resolution. */
export interface ResourceTokenIntegrationContext {
    readonly connection: {
        active(integrationID: string): Promise<unknown>;
        resolve(connection: never): Promise<unknown>;
    };
}
/** Shape a host-injected `globalThis` resource-token bridge implements. */
export interface HostResourceTokenBridge {
    resourceToken?(audience: string, options?: {
        readonly sessionID?: string | undefined;
        readonly account?: string | undefined;
        readonly traceparent?: string | undefined;
        readonly tracestate?: string | undefined;
    }): Promise<unknown>;
    token?(audience: string, options?: {
        readonly session?: string | undefined;
        readonly sessionID?: string | undefined;
        readonly account?: string | undefined;
        readonly traceparent?: string | undefined;
        readonly tracestate?: string | undefined;
    }): Promise<unknown>;
}
/** Value an OIDC sign-in callback may return to `resourceToken`. */
export type ResourceTokenResolution = string | {
    readonly accessToken: string;
    readonly expiresAt?: number | undefined;
};
/** Per-call overrides accepted by a bound `ResourceTokenAccessor` or `call.resourceToken`. */
export interface ResourceTokenCallOptions {
    readonly account?: string | undefined;
    readonly sessionID?: string | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
/** Options for `resourceToken(audience, options)` and `createResourceTokenAccessor(defaults)`. */
export interface ResourceTokenOptions extends ResourceTokenCallOptions {
    /** Plugin manifest; when supplied, `audience` must be declared in `capabilities.audiences`. */
    readonly manifest?: Manifest | undefined;
    /** Plugin options from `ctx.options` (reads `accounts`, `resourceTokenEndpoint`, `resourceTokenAccessor`, `identityAccessor`, `token`, `tokenFile`). */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Plugin name when `manifest` is omitted (used to derive OpenCode integration IDs). */
    readonly plugin?: string | undefined;
    /** Explicit host-neutral broker endpoint URL (overrides `options.resourceTokenEndpoint` and `OPENCODE_RESOURCE_TOKEN_URL`). */
    readonly endpoint?: string | undefined;
    /** Optional local bearer token for the host broker endpoint (overrides `OPENCODE_RESOURCE_TOKEN_AUTH`). */
    readonly brokerToken?: string | undefined;
    /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_RESOURCE_TOKEN_SYMBOL`). */
    readonly accessorSymbol?: string | undefined;
    /** Allow consulting the temporary deprecated `metal.identity` alias when no neutral host backend is present. Default: `true`. */
    readonly allowLegacyAlias?: boolean | undefined;
    /** OpenCode `ctx.integration` connection domain for standalone OpenCode fallback. */
    readonly integration?: ResourceTokenIntegrationContext | undefined;
    /** Optional OIDC or sign-in resolver for standalone OpenCode fallback. */
    readonly oidcToken?: (audience: string, context: {
        readonly account: string;
        readonly sessionID?: string | undefined;
    }) => Promise<ResourceTokenResolution | undefined>;
    /** Optional static token fallback for standalone OpenCode (ignored when a managed host accessor is active). */
    readonly staticToken?: string | undefined;
    /** Custom `fetch` implementation for tests or embedded brokers. */
    readonly fetch?: typeof fetch | undefined;
    /** Environment variables map (defaults to `process.env`). */
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    /** Request timeout in ms for HTTP broker calls (default: 10,000). */
    readonly timeoutMs?: number | undefined;
}
/** Reusable bound accessor created by `createResourceTokenAccessor`. */
export interface ResourceTokenAccessor {
    token(audience: string, callOptions?: ResourceTokenCallOptions): Promise<ResourceTokenResult>;
}
/**
 * Resolve a short-lived single-audience bearer token for `audience` without naming a host runtime.
 *
 * When a `manifest` is provided, `audience` must be listed in `capabilities.audiences`; undeclared audiences are
 * refused with `PERMISSION_DENIED`. Managed-host backends own the call exclusively and never fall back to the local
 * `/connect` store on refusal. Standalone OpenCode falls back to `ctx.integration`, `oidcToken` or configured static
 * credentials.
 */
export declare function resourceToken(audience: string, options?: ResourceTokenOptions): Promise<ResourceTokenResult>;
/** Create a reusable accessor bound to setup-time manifest, options and OpenCode integration context. */
export declare function createResourceTokenAccessor(defaults?: ResourceTokenOptions): ResourceTokenAccessor;
/** Allowed actor kinds on a host-asserted principal (matching `AuditPrincipal`). */
export type PrincipalActorKind = "person" | "agent" | "service" | "operator";
/** The acting principal asserted by the host, never invented by a plugin. */
export interface PrincipalActor {
    readonly kind: PrincipalActorKind;
    readonly id: string;
}
/**
 * Host-asserted principal for a plugin call (`decision 0057`, `#186`).
 *
 * Only the host supplies `actor`, `onBehalfOf`, `org`, `plan`, `app` and `host`; a plugin cannot fabricate or override
 * them. Audit `actor`, `on_behalf_of` and `cost.line@2` `payer` derive strictly from this value.
 */
export interface HostPrincipal {
    readonly actor: PrincipalActor;
    readonly onBehalfOf?: {
        readonly kind: "person";
        readonly id: string;
    } | null | undefined;
    readonly org?: string | undefined;
    readonly plan?: string | undefined;
    readonly app?: string | undefined;
    readonly host?: string | undefined;
}
/** How an alias's hosted workspace credential is supplied (#172). */
export type CredentialSource = {
    readonly kind: "pasted";
} | {
    readonly kind: "env";
    readonly name: string;
};
/** Resolved hosted workspace credential at call time; never stored, never logged, never returned in outputs (#172). */
export interface AccountCredentialValue {
    readonly alias: string;
    readonly secret: string;
    readonly source: CredentialSource;
}
/**
 * Resolve an alias's hosted workspace credential from its profile (`{ kind: "env", name }` or `{ kind: "pasted" }`).
 * Returns `undefined` when the profile declares no hosted workspace credential.
 */
export declare function resolveCredential(profile: AccountProfile, env?: Readonly<Record<string, string | undefined>>): Checked<AccountCredentialValue | undefined>;
