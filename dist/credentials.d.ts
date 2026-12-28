import type { AccountProfile } from "./accounts/profiles.js";
import type { Checked } from "./internal/checked.js";
import { type Manifest } from "./manifest/types.js";
/** The host-neutral `globalThis` symbol name a managed host bridge registers under. */
export declare const DEFAULT_RESOURCE_TOKEN_SYMBOL: "opencode.plugin.resourceToken";
/** Host-neutral environment variable naming a local host resource-token broker HTTP endpoint. */
export declare const RESOURCE_TOKEN_URL_ENV: "OPENCODE_RESOURCE_TOKEN_URL";
/** Host-neutral environment variable carrying an optional short-lived engine token for the local broker. */
export declare const RESOURCE_TOKEN_AUTH_ENV: "OPENCODE_RESOURCE_TOKEN_AUTH";
/** The host-neutral `globalThis` symbol name a managed host bridge registers connector tokens under. */
export declare const DEFAULT_CONNECTOR_TOKEN_SYMBOL: "opencode.plugin.connectorToken";
/** Host-neutral environment variable naming a local host connector-token broker HTTP endpoint. */
export declare const CONNECTOR_TOKEN_URL_ENV: "OPENCODE_CONNECTOR_TOKEN_URL";
/** Host-neutral environment variable carrying an optional short-lived engine token for the connector broker. */
export declare const CONNECTOR_TOKEN_AUTH_ENV: "OPENCODE_CONNECTOR_TOKEN_AUTH";
/** The host-neutral `globalThis` symbol name a managed host bridge registers read proxy calls under. */
export declare const DEFAULT_SERVICE_READ_SYMBOL: "opencode.plugin.serviceRead";
/** Host-neutral environment variable naming a local host read proxy HTTP endpoint. */
export declare const SERVICE_READ_URL_ENV: "OPENCODE_SERVICE_READ_URL";
/** Host-neutral environment variable carrying an optional short-lived engine token for the local read proxy. */
export declare const SERVICE_READ_AUTH_ENV: "OPENCODE_SERVICE_READ_AUTH";
/** Error codes `resourceToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ResourceTokenCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "RATE_LIMITED" | "UNAVAILABLE";
/** Which backend supplied the token. */
export type ResourceTokenSource = "host" | "opencode";
/** One resolved short-lived or standalone service bearer token. */
export interface ResourceToken {
    readonly accessToken: string;
    readonly tokenType: "Bearer";
    readonly audience: string;
    readonly source: ResourceTokenSource;
    readonly expiresAt?: number | undefined;
    /** Project scope (`prj_…`) the host confirmed, present only for a project-scoped request (#216). */
    readonly project?: string | undefined;
    /** Project role the host confirmed for a project-scoped token (`owner`, `manage`, `edit` or `view`). */
    readonly projectRole?: ProjectRole | undefined;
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
        readonly project?: string | undefined;
        readonly forceRefresh?: boolean | undefined;
        readonly traceparent?: string | undefined;
        readonly tracestate?: string | undefined;
    }): Promise<unknown>;
    token?(audience: string, options?: {
        readonly session?: string | undefined;
        readonly sessionID?: string | undefined;
        readonly account?: string | undefined;
        readonly project?: string | undefined;
        readonly forceRefresh?: boolean | undefined;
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
    /** Optional project (`prj_…`) to request a project-scoped token for; the host verifies the binding and membership. */
    readonly project?: string | undefined;
    readonly forceRefresh?: boolean | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
/** Options for `resourceToken(audience, options)` and `createResourceTokenAccessor(defaults)`. */
export interface ResourceTokenOptions extends ResourceTokenCallOptions {
    /** Plugin manifest; when supplied, `audience` must be declared in `capabilities.audiences`. */
    readonly manifest?: Manifest | undefined;
    /** Plugin options from `ctx.options` (reads `accounts`, `resourceTokenEndpoint`, `resourceTokenAccessor`, `token`, `tokenFile`). */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Plugin name when `manifest` is omitted (used to derive OpenCode integration IDs). */
    readonly plugin?: string | undefined;
    /** Explicit host-neutral broker endpoint URL (overrides `options.resourceTokenEndpoint` and `OPENCODE_RESOURCE_TOKEN_URL`). */
    readonly endpoint?: string | undefined;
    /** Optional local bearer token for the host broker endpoint (overrides `OPENCODE_RESOURCE_TOKEN_AUTH`). */
    readonly brokerToken?: string | undefined;
    /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_RESOURCE_TOKEN_SYMBOL`). */
    readonly accessorSymbol?: string | undefined;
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
/** Error codes `connectorToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ConnectorTokenCode = ResourceTokenCode;
/** Which backend supplied the connector token. */
export type ConnectorTokenSource = "host" | "opencode";
/** One resolved short-lived third-party OAuth connector access token. */
export interface ConnectorToken {
    readonly accessToken: string;
    readonly tokenType: "Bearer";
    readonly kind: string;
    readonly source: ConnectorTokenSource;
    readonly expiresAt?: number | undefined;
    readonly expiresIn?: number | undefined;
    readonly orgId?: string | undefined;
    readonly scope?: string | undefined;
    readonly grantedScopes?: readonly string[] | undefined;
    readonly email?: string | undefined;
    readonly domain?: string | undefined;
}
/** Result of `connectorToken(kind, options)`. Never throws for missing credentials or host refusals. */
export type ConnectorTokenResult = {
    readonly ok: true;
    readonly value: ConnectorToken;
} | {
    readonly ok: false;
    readonly code: ConnectorTokenCode;
    readonly what: string;
    readonly next: string;
    readonly message: string;
};
/** Shape a host-injected `globalThis` connector-token bridge implements. */
export interface HostConnectorTokenBridge {
    connectorToken?(kind: string, options?: {
        readonly orgId?: string | undefined;
        readonly scope?: string | undefined;
        readonly scopes?: readonly string[] | undefined;
        readonly account?: string | undefined;
        readonly sessionID?: string | undefined;
        readonly forceRefresh?: boolean | undefined;
        readonly traceparent?: string | undefined;
        readonly tracestate?: string | undefined;
    }): Promise<unknown>;
    token?(kind: string, options?: {
        readonly orgId?: string | undefined;
        readonly scope?: string | undefined;
        readonly scopes?: readonly string[] | undefined;
        readonly account?: string | undefined;
        readonly session?: string | undefined;
        readonly sessionID?: string | undefined;
        readonly forceRefresh?: boolean | undefined;
        readonly traceparent?: string | undefined;
        readonly tracestate?: string | undefined;
    }): Promise<unknown>;
}
/** Per-call overrides accepted by `connectorToken`, `ConnectorTokenAccessor` or `call.connectorToken`. */
export interface ConnectorTokenCallOptions {
    readonly account?: string | undefined;
    readonly orgId?: string | undefined;
    readonly scope?: string | undefined;
    readonly scopes?: readonly string[] | undefined;
    readonly sessionID?: string | undefined;
    readonly forceRefresh?: boolean | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
/** Options for `connectorToken(kind, options)` and `createConnectorTokenAccessor(defaults)`. */
export interface ConnectorTokenOptions extends ConnectorTokenCallOptions {
    readonly manifest?: Manifest | undefined;
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    readonly plugin?: string | undefined;
    readonly endpoint?: string | undefined;
    readonly brokerToken?: string | undefined;
    readonly accessorSymbol?: string | undefined;
    readonly integration?: ResourceTokenIntegrationContext | undefined;
    readonly fetch?: typeof fetch | undefined;
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    readonly timeoutMs?: number | undefined;
}
/** Reusable bound connector-token accessor created by `createConnectorTokenAccessor`. */
export interface ConnectorTokenAccessor {
    token(kind: string, callOptions?: ConnectorTokenCallOptions): Promise<ConnectorTokenResult>;
}
/**
 * Resolve a short-lived third-party OAuth connector access token for `kind` (such as `"slack"` or `"gws"`).
 *
 * When a managed host connector bridge (`Symbol.for("opencode.plugin.connectorToken")` or `.connectorToken` on
 * `Symbol.for("opencode.plugin.resourceToken")`) or HTTP broker (`OPENCODE_CONNECTOR_TOKEN_URL`) is active, the host
 * holds the `client_secret` and refresh token and issues short-lived (`<= 600`s) access tokens exclusively, never
 * falling back to OpenCode's local credential store on refusal. Standalone OpenCode falls back to `ctx.integration`.
 */
export declare function connectorToken(kind: string, options?: ConnectorTokenOptions): Promise<ConnectorTokenResult>;
/** Create a reusable connector-token accessor bound to setup-time manifest, options and OpenCode integration context. */
export declare function createConnectorTokenAccessor(defaults?: ConnectorTokenOptions): ConnectorTokenAccessor;
/** Allowed actor kinds on a host-asserted principal (matching `AuditPrincipal`). */
export type PrincipalActorKind = "person" | "agent" | "service" | "operator";
/** The acting principal asserted by the host, never invented by a plugin. */
export interface PrincipalActor {
    readonly kind: PrincipalActorKind;
    readonly id: string;
}
/** Roles a principal may hold on a project (ADR 0001 §4, ADR 0007 `project_role`). */
export declare const PROJECT_ROLES: readonly ["owner", "manage", "edit", "view"];
export type ProjectRole = (typeof PROJECT_ROLES)[number];
/** The owner account or organisation of an acting agent or host, distinct from the asker `onBehalfOf` (ADR 0002/0007). */
export interface PrincipalOwner {
    readonly kind: "account" | "org";
    readonly id: string;
}
/** One Standing Capability Grant bound to a call (ADR 0007 `grant_id` + `grant_rev`). */
export interface PrincipalGrant {
    readonly grantId: string;
    readonly grantRev: number;
}
/**
 * Host-asserted principal for a plugin call (`decision 0057`, ADR 0004/0007, `#186`, `#215`).
 *
 * Only the host supplies the principal; a plugin cannot fabricate or override `actor`, agent principal (`agent`),
 * asker `onBehalfOf`, `owner`, `project`/`projectRole`, grant bindings, claims version, trace ids, `org`, `plan`, `app`
 * or `host`. Audit `actor`, `on_behalf_of`, `agent_id`, `project_id`, `project_role` and `cost.line@2` `payer` derive
 * strictly from this value.
 *
 * - Person call: `actor` is the person; `onBehalfOf` is absent.
 * - Personal agent acting for its owner / org shared agent acting for an asker: `actor` (and/or explicit `agent`) is
 *   the `agt_…` principal, `onBehalfOf` is the asker `acc_…`, and `owner` names the owning account or org.
 * - Agent-initiated/unattended call: `actor`/`agent` is the `agt_…` principal, `onBehalfOf` is null or absent, and
 *   authority is the agent's own granted context.
 */
export interface HostPrincipal {
    readonly actor: PrincipalActor;
    /** Agent principal (`agt_…`) when the call is agent-scoped; explicit for services. */
    readonly agent?: PrincipalActor | null | undefined;
    /** Asker person/account principal (`acc_…`) only on person-initiated agent calls; null/absent otherwise. */
    readonly onBehalfOf?: {
        readonly kind: "person";
        readonly id: string;
    } | null | undefined;
    /** Owner account (`acc_…`) or organisation (`org_…`) of the acting agent or host, distinct from asker `onBehalfOf`. */
    readonly owner?: PrincipalOwner | null | undefined;
    /** Project scope (`prj_…`) when the call is project-scoped; paired with `projectRole`. */
    readonly project?: string | null | undefined;
    /** The principal's role in `project` (`owner`, `manage`, `edit` or `view`); paired with `project`. */
    readonly projectRole?: ProjectRole | null | undefined;
    /** Single grant binding (`grant_id`) when one grant backs the call; paired with `grantRev`. */
    readonly grantId?: string | null | undefined;
    /** Single grant revision (`grant_rev`) paired with `grantId`. */
    readonly grantRev?: number | null | undefined;
    /** Multiple grant bindings (`grants: [{ grant_id, grant_rev }]`); mutually exclusive with `grantId`/`grantRev`. */
    readonly grants?: readonly PrincipalGrant[] | null | undefined;
    /** Token claim-contract version supplied by the host (ADR 0007 additive claims version, e.g. 2). */
    readonly claimsVersion?: number | null | undefined;
    /** Session id attributed by the host when it is known in trace context; defaults to the call's session. */
    readonly session?: string | null | undefined;
    /** Turn id attributed in trace context when available. */
    readonly turn?: string | null | undefined;
    /** Durable ask id attributed in trace context when available. */
    readonly ask?: string | null | undefined;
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
/** Error codes `serviceRead` returns in `CODE: What happened. Next step: What to do.` form. */
export type ServiceReadCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "RATE_LIMITED" | "UNAVAILABLE";
/** Success value returned by `serviceRead(service, method, options)`. */
export interface ServiceReadValue {
    readonly ok: true;
    readonly status: number;
    readonly body: unknown;
    readonly contentType?: string | undefined;
    readonly credentialID?: string | undefined;
    readonly credentialRevision?: string | undefined;
    readonly omittedCount?: number | undefined;
    readonly retryAfterSeconds?: number | undefined;
    readonly rateLimit?: unknown;
    readonly scopes?: string | undefined;
}
/** Refusal returned by `serviceRead(service, method, options)`. */
export interface ServiceReadRefusal {
    readonly ok: false;
    readonly code: ServiceReadCode;
    readonly status?: number | undefined;
    readonly retryAfterSeconds?: number | undefined;
    readonly what: string;
    readonly next: string;
    readonly message: string;
}
/** Result of `serviceRead(service, method, options)`. Never throws for refusals or transport errors. */
export type ServiceReadResult = ServiceReadValue | ServiceReadRefusal;
/** Strict host-neutral request payload passed to a `serviceRead` host bridge or endpoint. */
export interface ServiceReadRequest {
    readonly service: string;
    readonly method: string;
    readonly params?: Readonly<Record<string, string>> | undefined;
    readonly account?: string | undefined;
    readonly sessionID?: string | undefined;
    readonly timeoutMs?: number | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
}
/** Shape a host-injected `globalThis` `serviceRead` bridge implements. */
export interface HostServiceReadBridge {
    serviceRead?(request: ServiceReadRequest): Promise<unknown>;
}
/** Per-call overrides accepted by `serviceRead`, `ServiceReadAccessor`, or bound helpers. */
export interface ServiceReadCallOptions {
    readonly params?: Readonly<Record<string, string>> | undefined;
    readonly account?: string | undefined;
    readonly sessionID?: string | undefined;
    readonly timeoutMs?: number | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
/** Options for `serviceRead(service, method, options)` and `createServiceReadAccessor(defaults)`. */
export interface ServiceReadOptions extends ServiceReadCallOptions {
    /** Plugin options from `ctx.options` (reads `serviceReadEndpoint` and `serviceReadAccessor`). */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Explicit host-neutral read proxy HTTP endpoint URL (overrides `options.serviceReadEndpoint` and `OPENCODE_SERVICE_READ_URL`). */
    readonly endpoint?: string | undefined;
    /** Optional local bearer token for the host read proxy endpoint (overrides `OPENCODE_SERVICE_READ_AUTH`). */
    readonly brokerToken?: string | undefined;
    /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_SERVICE_READ_SYMBOL`). */
    readonly accessorSymbol?: string | undefined;
    /** Custom `fetch` implementation for tests or embedded proxies. */
    readonly fetch?: typeof fetch | undefined;
    /** Environment variables map (defaults to `process.env`). */
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
}
/** Reusable bound accessor created by `createServiceReadAccessor`. */
export interface ServiceReadAccessor {
    read(service: string, method: string, callOptions?: ServiceReadCallOptions): Promise<ServiceReadResult>;
}
/**
 * Return true when an optional host-side `serviceRead` endpoint or bridge is configured.
 *
 * When absent, a plugin keeps its existing path. Once present, any refusal or failure from
 * `serviceRead` is final and must not fall back to raw credentials.
 */
export declare function hasServiceRead(options?: ServiceReadOptions): boolean;
/**
 * Perform a host-proxied read for an unnarrowable connector without placing the raw token in the engine process.
 *
 * The request payload is strictly vendor-neutral (`service`, `method`, optional `params`, `account`, `sessionID`,
 * `timeoutMs`, `traceparent`, `tracestate`) and never includes `orgId`, URLs, headers, or HTTP verbs.
 *
 * Until OpenCode tells the host which plugin is calling, every plugin on the same host can ask for the host's
 * allow-listed read methods. That is still strictly narrower than obtaining the full connector token.
 *
 * Call `hasServiceRead(options)` before choosing a fallback path: once a host `serviceRead` endpoint or bridge
 * is configured, any refusal or failure returned here is final and must not fall back to raw credentials.
 */
export declare function serviceRead(service: string, method: string, options?: ServiceReadOptions): Promise<ServiceReadResult>;
/** Create a reusable `serviceRead` accessor bound to setup-time defaults. */
export declare function createServiceReadAccessor(defaults?: ServiceReadOptions): ServiceReadAccessor;
