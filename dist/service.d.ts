/**
 * Host-neutral service embedding: declarations, service tickets and renewal (#217, ADR 0004/0007).
 *
 * A service plugin declares its host-embedding capabilities in `capabilities.service` and obtains a short-lived
 * service ticket keyed to its stable agent principal (`agt_…`) and service address name (never an OpenCode session id)
 * through a neutral `globalThis` bridge (`Symbol.for("opencode.plugin.services")`) or HTTP broker
 * (`OPENCODE_SERVICE_TICKET_URL`). Renewal re-requests the same stable identity. No host product name appears here.
 */
import type { ResourceTokenCode } from "./credentials.js";
import type { Manifest } from "./manifest.js";
export { SERVICE_CAPABILITIES, SERVICE_HOST_CAPABILITIES, SERVICE_PROTOCOL } from "./manifest/types.js";
export type { HostServiceCapability, ServiceCapability, ServiceInfo } from "./manifest/types.js";
/** The host-neutral `globalThis` symbol name a host service bridge registers under. */
export declare const DEFAULT_SERVICE_BRIDGE_SYMBOL: "opencode.plugin.services";
/** Host-neutral environment variable naming a local host service-ticket broker HTTP endpoint. */
export declare const SERVICE_TICKET_URL_ENV: "OPENCODE_SERVICE_TICKET_URL";
/** Host-neutral environment variable carrying an optional short-lived engine token for the service-ticket broker. */
export declare const SERVICE_TICKET_AUTH_ENV: "OPENCODE_SERVICE_TICKET_AUTH";
/** Error codes `serviceTicket` returns in `CODE: What happened. Next step: What to do.` form. */
export type ServiceTicketCode = ResourceTokenCode | "HOST_UNTESTED";
/** One stable service-address ticket request, keyed to the agent principal and address name (never a session id). */
export interface ServiceTicketRequest {
    /** Target service id, such as `messaging`; a lowercase audience name. */
    readonly service: string;
    /** Stable address name for this agent on the service. */
    readonly name: string;
    /** Agent principal id (`agt_…`) that owns the ticket identity. */
    readonly agent: string;
    /** Optional project scope (`prj_…`) the ticket is bound to. */
    readonly project?: string | undefined;
    /** Optional scope or permission request within the service boundary. */
    readonly scope?: string | undefined;
    /** Ask the bridge for a renewal of the stable identity (same request, fresh ticket). */
    readonly renew?: boolean | undefined;
    readonly traceparent?: string | undefined;
    readonly tracestate?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
/** One resolved short-lived service ticket. */
export interface ServiceTicket {
    readonly ticket: string;
    readonly tokenType: "Bearer";
    readonly service: string;
    readonly name: string;
    readonly agent: string;
    readonly project?: string | undefined;
    readonly scope?: string | undefined;
    readonly expiresAt?: number | undefined;
}
/** Result of `serviceTicket(request)`. Never throws for a missing host bridge or a refusal. */
export type ServiceTicketResult = {
    readonly ok: true;
    readonly value: ServiceTicket;
} | {
    readonly ok: false;
    readonly code: ServiceTicketCode;
    readonly what: string;
    readonly next: string;
    readonly message: string;
};
/** Shape a host-injected `globalThis` service bridge implements. */
export interface HostServiceBridge {
    /** Service-embedding protocol version the host supports; a mismatch refuses with HOST_UNTESTED. */
    readonly protocol?: number | undefined;
    /** Host service capabilities (`SERVICE_HOST_CAPABILITIES`) the host advertises. */
    readonly capabilities?: readonly string[] | (() => readonly string[] | Promise<readonly string[]>) | undefined;
    serviceTicket?(request: ServiceTicketRequest): Promise<unknown>;
    ticket?(request: ServiceTicketRequest): Promise<unknown>;
    renew?(request: ServiceTicketRequest): Promise<unknown>;
}
/** Options for `serviceTicket(request, options)`. */
export interface ServiceTicketOptions {
    /** Plugin manifest; when supplied, its `service.requires` capabilities are checked against the host. */
    readonly manifest?: Manifest | undefined;
    /** Plugin options from `ctx.options` (reads `serviceTicketEndpoint`, `serviceTicketAccessor`). */
    readonly options?: Readonly<Record<string, unknown>> | undefined;
    /** Explicit host-neutral broker endpoint URL (overrides `options.serviceTicketEndpoint` and the env variable). */
    readonly endpoint?: string | undefined;
    /** Optional local bearer token for the host broker endpoint (overrides the env variable). */
    readonly brokerToken?: string | undefined;
    /** Explicit `globalThis` symbol name for a host-injected neutral bridge. */
    readonly accessorSymbol?: string | undefined;
    /** Custom `fetch` implementation for tests or embedded brokers. */
    readonly fetch?: typeof fetch | undefined;
    /** Environment variables map (defaults to `process.env`). */
    readonly env?: Readonly<Record<string, string | undefined>> | undefined;
    /** Request timeout in ms for HTTP broker calls (default: 10,000). */
    readonly timeoutMs?: number | undefined;
}
/** Bound defaults for `createServiceTicketAccessor`. */
export interface ServiceTicketDefaults extends ServiceTicketOptions {
    readonly service?: string | undefined;
    readonly name?: string | undefined;
    readonly agent?: string | undefined;
    readonly project?: string | undefined;
    readonly scope?: string | undefined;
}
/** Reusable bound accessor created by `createServiceTicketAccessor`. */
export interface ServiceTicketAccessor {
    /** Request a ticket for the bound stable identity, optionally overriding request fields. */
    ticket(request?: Partial<ServiceTicketRequest>): Promise<ServiceTicketResult>;
    /** Renew the ticket for the same stable identity (a fresh request, never a wider identity). */
    renew(request?: Partial<ServiceTicketRequest>): Promise<ServiceTicketResult>;
}
/**
 * Obtain a short-lived service ticket keyed to the stable agent principal and service address name (#217).
 *
 * A host-neutral `globalThis` bridge (`Symbol.for("opencode.plugin.services")`) or HTTP broker
 * (`OPENCODE_SERVICE_TICKET_URL`) supplies tickets; a host without service embedding refuses with `HOST_UNTESTED`.
 * Renewal re-requests the same stable identity. A project-scoped request must be confirmed by the host and never
 * falls back to a wider ticket.
 */
export declare function serviceTicket(request: ServiceTicketRequest, options?: ServiceTicketOptions): Promise<ServiceTicketResult>;
/** Create a reusable accessor bound to the stable service identity, agent principal and optional project. */
export declare function createServiceTicketAccessor(defaults?: ServiceTicketDefaults): ServiceTicketAccessor;
