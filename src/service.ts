/**
 * Host-neutral service embedding: declarations, service tickets and renewal (#217, ADR 0004/0007).
 *
 * A service plugin declares its host-embedding capabilities in `capabilities.service` and obtains a short-lived
 * service ticket keyed to its stable agent principal (`agt_…`) and service address name (never an OpenCode session id)
 * through a neutral `globalThis` bridge (`Symbol.for("opencode.plugin.services")`) or HTTP broker
 * (`OPENCODE_SERVICE_TICKET_URL`). Renewal re-requests the same stable identity. No host product name appears here.
 */
import type { ResourceTokenCode } from "./credentials.ts"
import { secretKinds } from "./internal/secrets.ts"
import { AUDIENCE_NAME, SERVICE_HOST_CAPABILITIES, SERVICE_PROTOCOL } from "./manifest/types.ts"
import type { Manifest } from "./manifest.ts"
import { traceHeaders } from "./telemetry/subject.ts"

export { SERVICE_CAPABILITIES, SERVICE_HOST_CAPABILITIES, SERVICE_PROTOCOL } from "./manifest/types.ts"
export type { HostServiceCapability, ServiceCapability, ServiceInfo } from "./manifest/types.ts"

/** The host-neutral `globalThis` symbol name a host service bridge registers under. */
export const DEFAULT_SERVICE_BRIDGE_SYMBOL = "opencode.plugin.services" as const

/** Host-neutral environment variable naming a local host service-ticket broker HTTP endpoint. */
export const SERVICE_TICKET_URL_ENV = "OPENCODE_SERVICE_TICKET_URL" as const

/** Host-neutral environment variable carrying an optional short-lived engine token for the service-ticket broker. */
export const SERVICE_TICKET_AUTH_ENV = "OPENCODE_SERVICE_TICKET_AUTH" as const

const ADDRESS_NAME = /^[a-z][a-z0-9._-]{0,63}$/
const AGENT_PRINCIPAL = /^agt_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const PROJECT_ID = /^prj_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const DEFAULT_TIMEOUT_MS = 10_000
const MAX_ERROR_TEXT = 200

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed === "" ? undefined : trimmed
}

/** Error codes `serviceTicket` returns in `CODE: What happened. Next step: What to do.` form. */
export type ServiceTicketCode = ResourceTokenCode | "HOST_UNTESTED"

/** One stable service-address ticket request, keyed to the agent principal and address name (never a session id). */
export interface ServiceTicketRequest {
  /** Target service id, such as `messaging`; a lowercase audience name. */
  readonly service: string
  /** Stable address name for this agent on the service. */
  readonly name: string
  /** Agent principal id (`agt_…`) that owns the ticket identity. */
  readonly agent: string
  /** Optional project scope (`prj_…`) the ticket is bound to. */
  readonly project?: string | undefined
  /** Optional scope or permission request within the service boundary. */
  readonly scope?: string | undefined
  /** Ask the bridge for a renewal of the stable identity (same request, fresh ticket). */
  readonly renew?: boolean | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** One resolved short-lived service ticket. */
export interface ServiceTicket {
  readonly ticket: string
  readonly tokenType: "Bearer"
  readonly service: string
  readonly name: string
  readonly agent: string
  readonly project?: string | undefined
  readonly scope?: string | undefined
  readonly expiresAt?: number | undefined
}

/** Result of `serviceTicket(request)`. Never throws for a missing host bridge or a refusal. */
export type ServiceTicketResult =
  | { readonly ok: true; readonly value: ServiceTicket }
  | {
      readonly ok: false
      readonly code: ServiceTicketCode
      readonly what: string
      readonly next: string
      readonly message: string
    }

/** Shape a host-injected `globalThis` service bridge implements. */
export interface HostServiceBridge {
  /** Service-embedding protocol version the host supports; a mismatch refuses with HOST_UNTESTED. */
  readonly protocol?: number | undefined
  /** Host service capabilities (`SERVICE_HOST_CAPABILITIES`) the host advertises. */
  readonly capabilities?: readonly string[] | (() => readonly string[] | Promise<readonly string[]>) | undefined
  serviceTicket?(request: ServiceTicketRequest): Promise<unknown>
  ticket?(request: ServiceTicketRequest): Promise<unknown>
  renew?(request: ServiceTicketRequest): Promise<unknown>
}

/** Options for `serviceTicket(request, options)`. */
export interface ServiceTicketOptions {
  /** Plugin manifest; when supplied, its `service.requires` capabilities are checked against the host. */
  readonly manifest?: Manifest | undefined
  /** Plugin options from `ctx.options` (reads `serviceTicketEndpoint`, `serviceTicketAccessor`). */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Explicit host-neutral broker endpoint URL (overrides `options.serviceTicketEndpoint` and the env variable). */
  readonly endpoint?: string | undefined
  /** Optional local bearer token for the host broker endpoint (overrides the env variable). */
  readonly brokerToken?: string | undefined
  /** Explicit `globalThis` symbol name for a host-injected neutral bridge. */
  readonly accessorSymbol?: string | undefined
  /** Custom `fetch` implementation for tests or embedded brokers. */
  readonly fetch?: typeof fetch | undefined
  /** Environment variables map (defaults to `process.env`). */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  /** Request timeout in ms for HTTP broker calls (default: 10,000). */
  readonly timeoutMs?: number | undefined
}

/** Bound defaults for `createServiceTicketAccessor`. */
export interface ServiceTicketDefaults extends ServiceTicketOptions {
  readonly service?: string | undefined
  readonly name?: string | undefined
  readonly agent?: string | undefined
  readonly project?: string | undefined
  readonly scope?: string | undefined
}

/** Reusable bound accessor created by `createServiceTicketAccessor`. */
export interface ServiceTicketAccessor {
  /** Request a ticket for the bound stable identity, optionally overriding request fields. */
  ticket(request?: Partial<ServiceTicketRequest>): Promise<ServiceTicketResult>
  /** Renew the ticket for the same stable identity (a fresh request, never a wider identity). */
  renew(request?: Partial<ServiceTicketRequest>): Promise<ServiceTicketResult>
}

function fail(code: ServiceTicketCode, what: string, next: string): ServiceTicketResult {
  const cleanWhat = what.replace(/[.\s]+$/u, "")
  return { ok: false, code, what: cleanWhat, next, message: `${code}: ${cleanWhat}. Next step: ${next}` }
}

function safeDetail(raw: unknown): string {
  const text = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : ""
  const line = text.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim()
  if (line === "") return ""
  const secrets = secretKinds(line)
  if (secrets.length > 0) return `(redacted ${secrets.join(", ")})`
  return line.length <= MAX_ERROR_TEXT ? line : `${line.slice(0, MAX_ERROR_TEXT - 1)}…`
}

function optionValue(options: Readonly<Record<string, unknown>> | undefined, key: string): string | undefined {
  if (options === undefined) return undefined
  return nonEmptyString(options[key])
}

function readServiceBridge(name: string): HostServiceBridge | undefined {
  try {
    const found = (globalThis as unknown as Record<symbol, unknown>)[Symbol.for(name)]
    if (!plain(found)) return undefined
    if (typeof found["serviceTicket"] !== "function" && typeof found["ticket"] !== "function" && typeof found["renew"] !== "function") return undefined
    return found as unknown as HostServiceBridge
  } catch {
    return undefined
  }
}

function requestProblem(request: ServiceTicketRequest): string | undefined {
  if (typeof request.service !== "string" || !AUDIENCE_NAME.test(request.service)) return "service must be a lowercase service id such as messaging"
  if (typeof request.name !== "string" || !ADDRESS_NAME.test(request.name)) return "name must be a stable lowercase address name of at most 64 characters"
  if (typeof request.agent !== "string" || !AGENT_PRINCIPAL.test(request.agent)) return "agent must be an agent principal id such as agt_0123456789abcdef"
  if (request.project !== undefined && (nonEmptyString(request.project) === undefined || !PROJECT_ID.test(nonEmptyString(request.project)!))) return "project must be a project id such as prj_0123456789abcdef"
  if (request.scope !== undefined && nonEmptyString(request.scope) === undefined) return "scope must be a non-empty string when supplied"
  return undefined
}

function normalisedRequest(request: ServiceTicketRequest): ServiceTicketRequest {
  const project = nonEmptyString(request.project)
  const scope = nonEmptyString(request.scope)
  return {
    service: request.service.trim(),
    name: request.name.trim(),
    agent: request.agent.trim(),
    ...(project === undefined ? {} : { project }),
    ...(scope === undefined ? {} : { scope }),
    ...(request.renew === true ? { renew: true } : {}),
    ...(request.traceparent === undefined ? {} : { traceparent: request.traceparent }),
    ...(request.tracestate === undefined ? {} : { tracestate: request.tracestate }),
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  }
}

function parseTicketPayload(payload: unknown, request: ServiceTicketRequest, nowMs: number): ServiceTicketResult | undefined {
  if (typeof payload === "string") {
    const ticket = payload.trim()
    if (ticket === "") return undefined
    return { ok: true, value: { ticket, tokenType: "Bearer", service: request.service, name: request.name, agent: request.agent } }
  }
  if (!plain(payload)) return undefined
  const rawTicket = nonEmptyString(payload["ticket"]) ?? nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"])
  if (rawTicket === undefined) return undefined
  let expiresAt: number | undefined
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1000) : payload["expiresAt"]
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1000) : payload["expires_at"]
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1000) + Math.max(0, Math.floor(payload["expires_in"]))
  }
  const service = nonEmptyString(payload["service"])
  const name = nonEmptyString(payload["name"])
  const agent = nonEmptyString(payload["agent"])
  const project = nonEmptyString(payload["project"])
  const scope = nonEmptyString(payload["scope"])
  return {
    ok: true,
    value: {
      ticket: rawTicket,
      tokenType: "Bearer",
      service: service ?? request.service,
      name: name ?? request.name,
      agent: agent ?? request.agent,
      ...(project === undefined ? {} : { project }),
      ...(scope === undefined ? {} : { scope }),
      ...(expiresAt === undefined ? {} : { expiresAt }),
    },
  }
}

/** A ticket must keep the requested stable identity and project; never accept a wider or mismatched ticket. */
function confirmTicket(parsed: ServiceTicketResult, request: ServiceTicketRequest): ServiceTicketResult {
  if (!parsed.ok) return parsed
  const value = parsed.value
  if (value.service !== request.service || value.name !== request.name || value.agent !== request.agent) {
    return fail(
      "PERMISSION_DENIED",
      `the host issued a service ticket for another identity than ${request.service}/${request.name} for ${request.agent}`,
      "Ask the host owner or operator to issue tickets for the declared service address and agent principal.",
    )
  }
  if (request.project !== undefined && value.project !== request.project) {
    return fail(
      "PERMISSION_DENIED",
      `the host did not confirm a service ticket scoped to project ${request.project} for ${request.service}`,
      "Request the project-scoped ticket through a host that verifies project membership, or omit project.",
    )
  }
  return parsed
}

function parseBrokerBody(text: string, contentType: string | null): unknown {
  const trimmed = text.trim()
  if (trimmed === "") return undefined
  if (contentType !== null && contentType.toLowerCase().includes("text/event-stream")) {
    let last: string | undefined
    for (const line of text.split(/\r?\n/)) {
      const match = /^data:\s?(.*)$/.exec(line)
      if (match === null) continue
      const value = match[1]!.trim()
      if (value !== "" && value !== "[DONE]") last = value
    }
    if (last === undefined) return undefined
    try {
      return JSON.parse(last) as unknown
    } catch {
      return last
    }
  }
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return trimmed
  }
}

function classifyHostError(error: unknown, request: ServiceTicketRequest, fromBridge: boolean, allowStructuredDetail = false): ServiceTicketResult {
  const status = plain(error) && typeof error["status"] === "number" ? error["status"] : undefined
  const rawCode = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : ""
  const upper = rawCode.toUpperCase()
  const lower = rawCode.toLowerCase()
  const isStructuredFailure = allowStructuredDetail && plain(error) && error["ok"] === false
  const detail = isStructuredFailure ? safeDetail(error["what"] ?? error["message"] ?? error["error"]) : ""
  const rawNext = isStructuredFailure ? safeDetail(error["next"]) : ""
  const defaultNext = "Ask the host owner or operator to allow this service ticket."
  const isDenied =
    status === 403 ||
    status === 404 ||
    upper === "PERMISSION_DENIED" ||
    lower === "forbidden" ||
    lower === "access_denied" ||
    lower === "scope_not_allowed" ||
    lower === "principal_disabled" ||
    upper === "PROJECT_UNBOUND" ||
    upper === "PROJECT_FORBIDDEN"
  if (isDenied) {
    return fail(
      "PERMISSION_DENIED",
      detail === "" ? `the host denied a service ticket for ${request.service}` : detail,
      rawNext || (isStructuredFailure ? defaultNext : "Ask the host owner or operator to allow this service address and project membership."),
    )
  }
  if (status === 400 || status === 422 || upper === "INPUT_INVALID" || lower === "invalid_request" || upper === "PROJECT_INVALID" || upper === "PROJECT_UNKNOWN") {
    return fail(
      "INPUT_INVALID",
      detail === "" ? `the host rejected the service ticket request for ${request.service}` : detail,
      rawNext || "Check the service, address name, agent principal and project, then try again.",
    )
  }
  if (status === 401 || upper === "NEEDS_SIGN_IN") {
    return fail(
      "NEEDS_SIGN_IN",
      detail === "" ? `the host could not authenticate the service ticket request for ${request.service}` : detail,
      rawNext || "Sign in, then try again.",
    )
  }
  if (status === 501 || upper === "HOST_UNTESTED" || upper === "PROTOCOL_UNSUPPORTED") {
    return fail(
      "HOST_UNTESTED",
      detail === "" ? `the host does not support service embedding for ${request.service}` : detail,
      rawNext || "Run this service plugin under a host that embeds it, or use its standalone mode.",
    )
  }
  if ((status !== undefined && status >= 500) || upper === "UNAVAILABLE" || lower === "unavailable") {
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host service ticket service is unavailable for ${request.service}` : detail,
      rawNext || "Check the host service ticket broker and try again.",
    )
  }
  if (status === 429 || upper === "RATE_LIMITED" || lower === "rate_limited" || upper === "OVERLOADED" || lower === "overloaded") {
    return fail(
      "RATE_LIMITED",
      detail === "" ? `the host rate-limited service ticket requests for ${request.service}` : detail,
      rawNext || "Wait briefly, then try again.",
    )
  }
  if (fromBridge) {
    return fail("PERMISSION_DENIED", `the host denied a service ticket for ${request.service}`, "Ask the host owner or operator to allow this service address and project membership.")
  }
  return fail("UNAVAILABLE", `the host service ticket endpoint could not be reached`, "Check that the host service ticket broker is running, then try again.")
}

async function resolveFromEndpoint(
  endpoint: string,
  request: ServiceTicketRequest,
  options: ServiceTicketOptions,
): Promise<ServiceTicketResult> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return fail("UNAVAILABLE", "the host service ticket endpoint is not a valid URL", "Configure a valid http:// or https:// service ticket URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host service ticket endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the service ticket endpoint.")
  }
  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs)
  const signal = request.signal === undefined ? timeoutController.signal : AbortSignal.any([request.signal, timeoutController.signal])
  const env = options.env ?? process.env
  const brokerToken = nonEmptyString(options.brokerToken) ?? nonEmptyString(env[SERVICE_TICKET_AUTH_ENV])
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(request),
  }
  if (brokerToken !== undefined) headers["authorization"] = `Bearer ${brokerToken}`
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        service: request.service,
        name: request.name,
        agent: request.agent,
        ...(request.project === undefined ? {} : { project: request.project }),
        ...(request.scope === undefined ? {} : { scope: request.scope }),
      }),
      redirect: "error",
      signal,
    })
    const text = await response.text().catch(() => "")
    const body = parseBrokerBody(text, response.headers.get("content-type"))
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 400 || response.status === 422) {
        const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body)
        return fail("INPUT_INVALID", detail === "" ? `the host rejected the service ticket request for ${request.service}` : `the host rejected the service ticket request for ${request.service}: ${detail}`, "Check the service, address name, agent principal and project, then try again.")
      }
      if (response.status === 401) return fail("NEEDS_SIGN_IN", `the host could not authenticate the service ticket request for ${request.service}`, "Sign in, then try again.")
      if (response.status === 403 || response.status === 404) {
        return fail("PERMISSION_DENIED", `the host denied a service ticket for ${request.service}${request.project === undefined ? "" : ` in project ${request.project}`}`, "Ask the host owner or operator to allow this service address and project membership.")
      }
      if (response.status === 429) {
        return fail("RATE_LIMITED", `the host rate-limited service ticket requests for ${request.service}`, "Wait briefly, then try again.")
      }
      if (response.status === 501) return fail("HOST_UNTESTED", `the host does not support service embedding for ${request.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.")
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body)
      return fail("UNAVAILABLE", detail === "" ? `the host service ticket endpoint answered ${response.status}` : `the host service ticket endpoint answered ${response.status}: ${detail}`, "Check the host service ticket broker and try again.")
    }
    const parsed = parseTicketPayload(body, request, Date.now())
    if (parsed === undefined) return fail("UNAVAILABLE", `the host service ticket endpoint returned no ticket for ${request.service}`, "Check the host service ticket response format and try again.")
    return confirmTicket(parsed, request)
  } catch (error) {
    if (request.signal?.aborted) return fail("UNAVAILABLE", `the service ticket request for ${request.service} was cancelled`, "Try again.")
    const detail = safeDetail(error)
    return fail("UNAVAILABLE", detail === "" ? "the host service ticket endpoint could not be reached" : `the host service ticket endpoint could not be reached: ${detail}`, "Check that the host service ticket broker is running, then try again.")
  } finally {
    clearTimeout(timer)
  }
}

async function resolveFromBridge(bridge: HostServiceBridge, request: ServiceTicketRequest, options: ServiceTicketOptions): Promise<ServiceTicketResult> {
  try {
    const bridgeCapabilities = typeof bridge.capabilities === "function" ? await bridge.capabilities() : bridge.capabilities
    if (bridge.protocol !== undefined && bridge.protocol !== SERVICE_PROTOCOL) {
      return fail("HOST_UNTESTED", `the host service bridge speaks protocol ${String(bridge.protocol)}, and this contract requires ${SERVICE_PROTOCOL}`, "Update the host or the plugin so their service-embedding protocols match.")
    }
    const requires = options.manifest?.service?.requires ?? []
    if (bridgeCapabilities !== undefined && requires.length > 0) {
      const supported = new Set(bridgeCapabilities)
      const missing = (SERVICE_HOST_CAPABILITIES as readonly string[]).filter((capability) => requires.includes(capability as never) && !supported.has(capability))
      if (missing.length > 0) {
        return fail("HOST_UNTESTED", `the host service bridge lacks required capabilities: ${missing.join(", ")}`, "Run this service plugin under a host that offers those capabilities, or use its standalone mode.")
      }
    }
    let raw: unknown
    if (request.renew === true && typeof bridge.renew === "function") raw = await bridge.renew(request)
    else if (typeof bridge.serviceTicket === "function") raw = await bridge.serviceTicket(request)
    else if (typeof bridge.ticket === "function") raw = await bridge.ticket(request)
    else return fail("HOST_UNTESTED", "the host service bridge offers neither serviceTicket nor ticket", "Run this service plugin under a host that embeds it, or use its standalone mode.")
    if (plain(raw) && raw["ok"] === false) return classifyHostError(raw, request, true, true)
    const parsed = parseTicketPayload(raw, request, Date.now())
    if (parsed === undefined) return classifyHostError(raw, request, true, false)
    return confirmTicket(parsed, request)
  } catch (error) {
    return classifyHostError(error, request, true, false)
  }
}

function endpointOption(options: Readonly<Record<string, unknown>> | undefined): string | undefined {
  return optionValue(options, "serviceTicketEndpoint")
}

/**
 * Obtain a short-lived service ticket keyed to the stable agent principal and service address name (#217).
 *
 * A host-neutral `globalThis` bridge (`Symbol.for("opencode.plugin.services")`) or HTTP broker
 * (`OPENCODE_SERVICE_TICKET_URL`) supplies tickets; a host without service embedding refuses with `HOST_UNTESTED`.
 * Renewal re-requests the same stable identity. A project-scoped request must be confirmed by the host and never
 * falls back to a wider ticket.
 */
export async function serviceTicket(request: ServiceTicketRequest, options: ServiceTicketOptions = {}): Promise<ServiceTicketResult> {
  if (!plain(request)) return fail("INPUT_INVALID", "the service ticket request must be an object", "Pass { service, name, agent } and optional project or scope.")
  const problem = requestProblem(request)
  if (problem !== undefined) return fail("INPUT_INVALID", problem, "Pass a lowercase service id, a stable address name and an agt_ agent principal.")
  const normalised = normalisedRequest(request)
  const configuredSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, "serviceTicketAccessor")
  const endpoint = nonEmptyString(options.endpoint) ?? endpointOption(options.options) ?? nonEmptyString((options.env ?? process.env)[SERVICE_TICKET_URL_ENV])
  if (endpoint !== undefined) return resolveFromEndpoint(endpoint, normalised, options)
  if (configuredSymbol !== undefined) {
    const bridge = readServiceBridge(configuredSymbol)
    if (bridge === undefined) return fail("HOST_UNTESTED", `the configured host service bridge is unavailable for ${normalised.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.")
    return resolveFromBridge(bridge, normalised, options)
  }
  const defaultBridge = readServiceBridge(DEFAULT_SERVICE_BRIDGE_SYMBOL)
  if (defaultBridge !== undefined) return resolveFromBridge(defaultBridge, normalised, options)
  return fail("HOST_UNTESTED", `the host does not offer a neutral service ticket bridge for ${normalised.service}`, "Run this service plugin under a host that embeds it, or use its standalone mode.")
}

/** Create a reusable accessor bound to the stable service identity, agent principal and optional project. */
export function createServiceTicketAccessor(defaults: ServiceTicketDefaults = {}): ServiceTicketAccessor {
  const { service, name, agent, project, scope, ...options } = defaults
  const requestFor = (overrides: Partial<ServiceTicketRequest> = {}): ServiceTicketRequest =>
    ({
      service: overrides.service ?? service,
      name: overrides.name ?? name,
      agent: overrides.agent ?? agent,
      ...(overrides.project ?? project ? { project: overrides.project ?? project } : {}),
      ...(overrides.scope ?? scope ? { scope: overrides.scope ?? scope } : {}),
      ...(overrides.renew === true ? { renew: true } : {}),
      ...(overrides.traceparent === undefined ? {} : { traceparent: overrides.traceparent }),
      ...(overrides.tracestate === undefined ? {} : { tracestate: overrides.tracestate }),
      ...(overrides.signal === undefined ? {} : { signal: overrides.signal }),
    }) as ServiceTicketRequest
  return {
    ticket(overrides = {}) {
      return serviceTicket(requestFor(overrides), options)
    },
    renew(overrides = {}) {
      return serviceTicket(requestFor({ ...overrides, renew: true }), options)
    },
  }
}
