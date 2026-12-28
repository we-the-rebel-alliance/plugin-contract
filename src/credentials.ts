/**
 * Host-neutral service resource tokens (`decision 0055` §3; contract row 23).
 *
 * A plugin never names a host runtime in its manifest or code. It declares the service audiences it needs in
 * `capabilities.audiences` (for example `["artifacts"]` or `["models"]`) and calls `resourceToken(audience)` (or
 * `call.resourceToken(audience)` inside a `register` handler) to obtain a short-lived single-audience `resource+jwt`.
 *
 * Two transparent backends resolve the token without plugin code changes:
 * 1. Under a managed host, a host-neutral HTTP token broker (`OPENCODE_RESOURCE_TOKEN_URL` / `resourceTokenEndpoint`)
 *    or neutral `globalThis` symbol bridge (`opencode.plugin.resourceToken`) supplies short-lived single-audience
 *    tokens while keeping any long-lived host credential outside the engine process. Managed host accessors are
 *    exclusive: when active, a refusal never falls back to the user's standalone `/connect` credential.
 * 2. Under standalone OpenCode, the accessor resolves from OpenCode's own `ctx.integration.connection` credential store,
 *    an optional OIDC sign-in resolver, or configured static/file bearer token.
 */
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { DEFAULT_ALIAS, isAlias } from "./accounts/alias.ts"
import { accountName } from "./accounts/names.ts"
import type { AccountProfile } from "./accounts/profiles.ts"
import type { Checked } from "./internal/checked.ts"
import { secretKinds } from "./internal/secrets.ts"
import { AUDIENCE_NAME, type Manifest } from "./manifest/types.ts"
import { traceHeaders } from "./telemetry/subject.ts"

/** The host-neutral `globalThis` symbol name a managed host bridge registers under. */
export const DEFAULT_RESOURCE_TOKEN_SYMBOL = "opencode.plugin.resourceToken" as const

/** Host-neutral environment variable naming a local host resource-token broker HTTP endpoint. */
export const RESOURCE_TOKEN_URL_ENV = "OPENCODE_RESOURCE_TOKEN_URL" as const

/** Host-neutral environment variable carrying an optional short-lived engine token for the local broker. */
export const RESOURCE_TOKEN_AUTH_ENV = "OPENCODE_RESOURCE_TOKEN_AUTH" as const

/** The host-neutral `globalThis` symbol name a managed host bridge registers connector tokens under. */
export const DEFAULT_CONNECTOR_TOKEN_SYMBOL = "opencode.plugin.connectorToken" as const

/** Host-neutral environment variable naming a local host connector-token broker HTTP endpoint. */
export const CONNECTOR_TOKEN_URL_ENV = "OPENCODE_CONNECTOR_TOKEN_URL" as const

/** Host-neutral environment variable carrying an optional short-lived engine token for the connector broker. */
export const CONNECTOR_TOKEN_AUTH_ENV = "OPENCODE_CONNECTOR_TOKEN_AUTH" as const

/** The host-neutral `globalThis` symbol name a managed host bridge registers read proxy calls under. */
export const DEFAULT_SERVICE_READ_SYMBOL = "opencode.plugin.serviceRead" as const

/** Host-neutral environment variable naming a local host read proxy HTTP endpoint. */
export const SERVICE_READ_URL_ENV = "OPENCODE_SERVICE_READ_URL" as const

/** Host-neutral environment variable carrying an optional short-lived engine token for the local read proxy. */
export const SERVICE_READ_AUTH_ENV = "OPENCODE_SERVICE_READ_AUTH" as const

const DEFAULT_TIMEOUT_MS = 10_000
const MAX_ERROR_TEXT = 200
const CONNECTOR_KIND = /^[a-z0-9][a-z0-9_-]{0,63}$/
/** A project id (`prj_…`) as Identity issues it. */
const PROJECT_ID = /^prj_[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const strictPlain = (value: unknown): value is Record<string, unknown> => {
  if (!plain(value) || value instanceof Error) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function sameOriginBrokerToken(
  env: Readonly<Record<string, string | undefined>>,
  urlEnvKey: string,
  authEnvKey: string,
  targetUrl: URL,
  explicitBrokerToken: string | undefined,
  isExplicitOverride: boolean,
): string | undefined {
  const direct = nonEmptyString(explicitBrokerToken)
  if (direct !== undefined) return direct
  if (!isExplicitOverride) return nonEmptyString(env[authEnvKey])
  const envEndpoint = nonEmptyString(env[urlEnvKey])
  if (envEndpoint === undefined) return undefined
  try {
    return new URL(envEndpoint).origin === targetUrl.origin ? nonEmptyString(env[authEnvKey]) : undefined
  } catch {
    return undefined
  }
}

/** Error codes `resourceToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ResourceTokenCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "RATE_LIMITED" | "UNAVAILABLE"

/** Which backend supplied the token. */
export type ResourceTokenSource = "host" | "opencode"

/** One resolved short-lived or standalone service bearer token. */
export interface ResourceToken {
  readonly accessToken: string
  readonly tokenType: "Bearer"
  readonly audience: string
  readonly source: ResourceTokenSource
  readonly expiresAt?: number | undefined
  /** Project scope (`prj_…`) the host confirmed, present only for a project-scoped request (#216). */
  readonly project?: string | undefined
  /** Project role the host confirmed for a project-scoped token (`owner`, `manage`, `edit` or `view`). */
  readonly projectRole?: ProjectRole | undefined
}

/** Result of `resourceToken(audience)`. Never throws for missing credentials or host refusals. */
export type ResourceTokenResult =
  | { readonly ok: true; readonly value: ResourceToken }
  | {
      readonly ok: false
      readonly code: ResourceTokenCode
      readonly what: string
      readonly next: string
      readonly message: string
    }

/** Structural subset of OpenCode's `ctx.integration` connection API for standalone credential resolution. */
export interface ResourceTokenIntegrationContext {
  readonly connection: {
    active(integrationID: string): Promise<unknown>
    resolve(connection: never): Promise<unknown>
  }
}

/** Shape a host-injected `globalThis` resource-token bridge implements. */
export interface HostResourceTokenBridge {
  resourceToken?(
    audience: string,
    options?: {
      readonly sessionID?: string | undefined
      readonly account?: string | undefined
      readonly project?: string | undefined
      readonly forceRefresh?: boolean | undefined
      readonly traceparent?: string | undefined
      readonly tracestate?: string | undefined
    },
  ): Promise<unknown>
  token?(
    audience: string,
    options?: {
      readonly session?: string | undefined
      readonly sessionID?: string | undefined
      readonly account?: string | undefined
      readonly project?: string | undefined
      readonly forceRefresh?: boolean | undefined
      readonly traceparent?: string | undefined
      readonly tracestate?: string | undefined
    },
  ): Promise<unknown>
}

/** Value an OIDC sign-in callback may return to `resourceToken`. */
export type ResourceTokenResolution =
  | string
  | {
      readonly accessToken: string
      readonly expiresAt?: number | undefined
    }

/** Per-call overrides accepted by a bound `ResourceTokenAccessor` or `call.resourceToken`. */
export interface ResourceTokenCallOptions {
  readonly account?: string | undefined
  readonly sessionID?: string | undefined
  /** Optional project (`prj_…`) to request a project-scoped token for; the host verifies the binding and membership. */
  readonly project?: string | undefined
  readonly forceRefresh?: boolean | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** Options for `resourceToken(audience, options)` and `createResourceTokenAccessor(defaults)`. */
export interface ResourceTokenOptions extends ResourceTokenCallOptions {
  /** Plugin manifest; when supplied, `audience` must be declared in `capabilities.audiences`. */
  readonly manifest?: Manifest | undefined
  /** Plugin options from `ctx.options` (reads `accounts`, `resourceTokenEndpoint`, `resourceTokenAccessor`, `token`, `tokenFile`). */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Plugin name when `manifest` is omitted (used to derive OpenCode integration IDs). */
  readonly plugin?: string | undefined
  /** Explicit host-neutral broker endpoint URL (overrides `options.resourceTokenEndpoint` and `OPENCODE_RESOURCE_TOKEN_URL`). */
  readonly endpoint?: string | undefined
  /** Optional local bearer token for the host broker endpoint (overrides `OPENCODE_RESOURCE_TOKEN_AUTH`). */
  readonly brokerToken?: string | undefined
  /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_RESOURCE_TOKEN_SYMBOL`). */
  readonly accessorSymbol?: string | undefined
  /** OpenCode `ctx.integration` connection domain for standalone OpenCode fallback. */
  readonly integration?: ResourceTokenIntegrationContext | undefined
  /** Optional OIDC or sign-in resolver for standalone OpenCode fallback. */
  readonly oidcToken?: (
    audience: string,
    context: { readonly account: string; readonly sessionID?: string | undefined },
  ) => Promise<ResourceTokenResolution | undefined>
  /** Optional static token fallback for standalone OpenCode (ignored when a managed host accessor is active). */
  readonly staticToken?: string | undefined
  /** Custom `fetch` implementation for tests or embedded brokers. */
  readonly fetch?: typeof fetch | undefined
  /** Environment variables map (defaults to `process.env`). */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  /** Request timeout in ms for HTTP broker calls (default: 10,000). */
  readonly timeoutMs?: number | undefined
}

/** Reusable bound accessor created by `createResourceTokenAccessor`. */
export interface ResourceTokenAccessor {
  token(audience: string, callOptions?: ResourceTokenCallOptions): Promise<ResourceTokenResult>
}

function fail(
  code: ResourceTokenCode,
  what: string,
  next: string,
): {
  readonly ok: false
  readonly code: ResourceTokenCode
  readonly what: string
  readonly next: string
  readonly message: string
} {
  const cleanWhat = what.replace(/[.\s]+$/u, "")
  return {
    ok: false,
    code,
    what: cleanWhat,
    next,
    message: `${code}: ${cleanWhat}. Next step: ${next}`,
  }
}

function safeDetail(raw: unknown): string {
  const text = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : ""
  const line = text.replace(/[\u0000-\u001f\u007f]+/gu, " ").replace(/\s+/gu, " ").trim()
  if (line === "") return ""
  const secrets = secretKinds(line)
  if (secrets.length > 0) return `(redacted ${secrets.join(", ")})`
  return line.length <= MAX_ERROR_TEXT ? line : `${line.slice(0, MAX_ERROR_TEXT - 1)}…`
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed === "" ? undefined : trimmed
}

function optionValue(options: Readonly<Record<string, unknown>> | undefined, account: string, key: string): string | undefined {
  if (options === undefined) return undefined
  const accounts = options["accounts"]
  if (plain(accounts) && plain(accounts[account])) {
    const profileValue = nonEmptyString(accounts[account][key])
    if (profileValue !== undefined) return profileValue
  }
  return nonEmptyString(options[key])
}

function parseTokenPayload(
  payload: unknown,
  audience: string,
  source: ResourceTokenSource,
  nowMs: number,
): ResourceTokenResult | undefined {
  if (typeof payload === "string") {
    const token = payload.trim()
    if (token === "") return undefined
    return {
      ok: true,
      value: {
        accessToken: token,
        tokenType: "Bearer",
        audience,
        source,
      },
    }
  }
  if (!plain(payload)) return undefined
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"])
  if (rawToken === undefined) return undefined
  let expiresAt: number | undefined
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1000) : payload["expiresAt"]
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1000) : payload["expires_at"]
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1000) + Math.max(0, Math.floor(payload["expires_in"]))
  }
  const project = nonEmptyString(payload["project"]) ?? nonEmptyString(payload["project_id"])
  const rawRole = nonEmptyString(payload["projectRole"]) ?? nonEmptyString(payload["project_role"])
  const projectRole = rawRole !== undefined && (PROJECT_ROLES as readonly string[]).includes(rawRole) ? (rawRole as ProjectRole) : undefined
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      audience,
      source,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      ...(project === undefined ? {} : { project }),
      ...(projectRole === undefined ? {} : { projectRole }),
    },
  }
}

/** A project-scoped response must confirm the exact requested project; never accept a wider or unconfirmed token. */
function projectScopedResult(parsed: ResourceTokenResult, audience: string, project: string | undefined): ResourceTokenResult {
  if (project === undefined) return parsed
  if (!parsed.ok) return parsed
  if (parsed.value.project !== project) {
    return fail(
      "PERMISSION_DENIED",
      `the host did not confirm a resource token scoped to project ${project} for ${audience}`,
      "Request the project-scoped token through a host that verifies project membership, or omit project.",
    )
  }
  return parsed
}

/** Parse a broker answer: plain JSON, or an SSE (`text/event-stream`) stream whose last `data:` frame is the JSON answer. */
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

function readSymbolBridge(name: string): HostResourceTokenBridge | undefined {
  try {
    const found = (globalThis as unknown as Record<symbol, unknown>)[Symbol.for(name)]
    if (!plain(found)) return undefined
    if (typeof found["resourceToken"] !== "function" && typeof found["token"] !== "function") return undefined
    return found as unknown as HostResourceTokenBridge
  } catch {
    return undefined
  }
}

async function resolveFromEndpoint(
  endpoint: string,
  audience: string,
  account: string,
  options: ResourceTokenOptions,
  isExplicitOverride = false,
): Promise<ResourceTokenResult> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return fail("UNAVAILABLE", `the host resource token endpoint is not a valid URL`, "Configure a valid http:// or https:// resource token URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host resource token endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the resource token endpoint.")
  }

  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs)
  const signal =
    options.signal === undefined
      ? timeoutController.signal
      : AbortSignal.any([options.signal, timeoutController.signal])

  const env = options.env ?? process.env
  const envEndpoint = nonEmptyString(env[RESOURCE_TOKEN_URL_ENV])
  const sameEnvOrigin = (() => {
    if (!isExplicitOverride) return true
    if (envEndpoint === undefined) return false
    try {
      return new URL(envEndpoint).origin === url.origin
    } catch {
      return false
    }
  })()
  const brokerToken =
    nonEmptyString(options.brokerToken) ??
    (sameEnvOrigin ? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV]) : undefined)
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options),
  }
  if (brokerToken !== undefined) headers["authorization"] = `Bearer ${brokerToken}`
  if (options.project !== undefined) headers["x-opencode-project"] = options.project

  try {
    const post = async (includeForceRefresh: boolean): Promise<{ response: Response; body: unknown }> => {
      const response = await fetchImpl(url.toString(), {
        method: "POST",
        headers,
        body: JSON.stringify({
          audience,
          account,
          ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }),
          ...(options.project === undefined ? {} : { project: options.project }),
          ...(includeForceRefresh ? { force_refresh: true } : {}),
        }),
        redirect: "error",
        signal,
      })
      const text = await response.text().catch(() => "")
      const body = parseBrokerBody(text, response.headers.get("content-type"))
      return { response, body }
    }
    const wantForceRefresh = options.forceRefresh === true
    let { response, body } = await post(wantForceRefresh)
    if (wantForceRefresh && response.status === 400) {
      ;({ response, body } = await post(false))
    }
    if (response.status === 401) {
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the request for ${audience}`, "Sign in, then try again.")
    }
    if (response.status === 403 || response.status === 404) {
      const scope = options.project === undefined ? "" : ` in project ${options.project}`
      return fail(
        "PERMISSION_DENIED",
        `the host denied a resource token for ${audience}${scope}`,
        options.project === undefined
          ? "Ask the host owner or operator to allow this audience."
          : "Ask the host owner or operator to allow this audience and project membership.",
      )
    }
    if (response.status === 400 || response.status === 422) {
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body)
      return fail(
        "INPUT_INVALID",
        detail === "" ? `the host rejected the resource token request for ${audience}` : `the host rejected the resource token request for ${audience}: ${detail}`,
        "Check the declared audience and project, then try again.",
      )
    }
    if (response.status === 429) {
      return fail(
        "RATE_LIMITED",
        `the host rate-limited resource token requests for ${audience}`,
        "Wait briefly, then try again.",
      )
    }
    if (response.status < 200 || response.status >= 300) {
      const detail = safeDetail(plain(body) ? body["message"] ?? body["error"] : body)
      return fail(
        "UNAVAILABLE",
        detail === "" ? `the host resource token endpoint answered ${response.status}` : `the host resource token endpoint answered ${response.status}: ${detail}`,
        "Check the host resource token service and try again.",
      )
    }
    const parsed = parseTokenPayload(body, audience, "host", Date.now())
    if (parsed === undefined) {
      return fail("UNAVAILABLE", `the host resource token endpoint returned no access token for ${audience}`, "Check the host resource token response format and try again.")
    }
    return projectScopedResult(parsed, audience, options.project)
  } catch (error) {
    if (options.signal?.aborted) {
      return fail("UNAVAILABLE", `the resource token request for ${audience} was cancelled`, "Try again.")
    }
    const detail = safeDetail(error)
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host resource token endpoint could not be reached` : `the host resource token endpoint could not be reached: ${detail}`,
      "Check that the host resource token service is running, then try again.",
    )
  } finally {
    clearTimeout(timer)
  }
}

async function resolveFromBridge(
  bridge: HostResourceTokenBridge,
  audience: string,
  account: string,
  options: ResourceTokenOptions,
  source: ResourceTokenSource,
): Promise<ResourceTokenResult> {
  try {
    let raw: unknown
    if (typeof bridge.resourceToken === "function") {
      raw = await bridge.resourceToken(audience, {
        sessionID: options.sessionID,
        account,
        ...(options.project === undefined ? {} : { project: options.project }),
        ...(options.forceRefresh === true ? { forceRefresh: true } : {}),
        traceparent: options.traceparent,
        tracestate: options.tracestate,
      })
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(audience, {
        session: options.sessionID,
        sessionID: options.sessionID,
        account,
        ...(options.project === undefined ? {} : { project: options.project }),
        ...(options.forceRefresh === true ? { forceRefresh: true } : {}),
        traceparent: options.traceparent,
        tracestate: options.tracestate,
      })
    }
    if (plain(raw) && raw["ok"] === false) {
      const status = typeof raw["status"] === "number" ? raw["status"] : undefined
      const trimmedCode = typeof raw["code"] === "string" ? raw["code"].trim() : ""
      const upperCode = trimmedCode.toUpperCase()
      const lowerCode = trimmedCode.toLowerCase()
      const detail = safeDetail(raw["what"] ?? raw["message"] ?? raw["error"])
      const rawNext = safeDetail(raw["next"])
      const defaultNext = options.project === undefined ? "Sign in, or ask the host to grant this session access." : "Ask the host owner or operator to allow this audience and project membership."
      const isDeniedCode =
        upperCode === "PERMISSION_DENIED" ||
        lowerCode === "forbidden" ||
        lowerCode === "access_denied" ||
        lowerCode === "scope_not_allowed" ||
        lowerCode === "principal_disabled" ||
        upperCode === "PROJECT_UNBOUND" ||
        upperCode === "PROJECT_FORBIDDEN"
      if (isDeniedCode || status === 403 || status === 404) {
        return fail("PERMISSION_DENIED", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext)
      }
      if (upperCode === "INPUT_INVALID" || lowerCode === "invalid_request" || upperCode === "PROJECT_INVALID" || upperCode === "PROJECT_UNKNOWN" || status === 400 || status === 422) {
        return fail("INPUT_INVALID", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext)
      }
      if (upperCode === "NEEDS_SIGN_IN" || status === 401) {
        return fail("NEEDS_SIGN_IN", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext)
      }
      if (upperCode === "UNAVAILABLE" || lowerCode === "unavailable" || (status !== undefined && status >= 500)) {
        return fail("UNAVAILABLE", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext)
      }
      if (upperCode === "RATE_LIMITED" || lowerCode === "rate_limited" || upperCode === "OVERLOADED" || lowerCode === "overloaded" || status === 429) {
        return fail("RATE_LIMITED", detail === "" ? `the host rate-limited resource token requests for ${audience}` : detail, rawNext || "Wait briefly, then try again.")
      }
      return fail("NEEDS_SIGN_IN", detail === "" ? `the host could not issue a resource token for ${audience}` : detail, rawNext || defaultNext)
    }
    const parsed = parseTokenPayload(raw, audience, source, Date.now())
    if (parsed !== undefined) return projectScopedResult(parsed, audience, options.project)
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access.",
    )
  } catch (error) {
    // A bridge's own error text can carry a secret; classify strictly by status/code without echoing raw error messages.
    const status = plain(error) && typeof error["status"] === "number" ? error["status"] : undefined
    const rawCode = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : ""
    const upper = rawCode.toUpperCase()
    const lower = rawCode.toLowerCase()
    if (
      status === 403 ||
      status === 404 ||
      upper === "PERMISSION_DENIED" ||
      lower === "forbidden" ||
      lower === "access_denied" ||
      lower === "scope_not_allowed" ||
      lower === "principal_disabled" ||
      upper === "PROJECT_UNBOUND" ||
      upper === "PROJECT_FORBIDDEN"
    ) {
      return fail(
        "PERMISSION_DENIED",
        `the host denied a resource token for ${audience}${options.project === undefined ? "" : ` in project ${options.project}`}`,
        options.project === undefined ? "Ask your workspace administrator to allow this resource." : "Ask your workspace administrator to allow this audience and project membership.",
      )
    }
    if (status === 400 || status === 422 || upper === "INPUT_INVALID" || lower === "invalid_request" || upper === "PROJECT_INVALID" || upper === "PROJECT_UNKNOWN") {
      return fail("INPUT_INVALID", `the host rejected the resource token request for ${audience}`, "Check the declared audience and project, then try again.")
    }
    if (status === 401 || upper === "NEEDS_SIGN_IN") {
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the resource token request for ${audience}`, "Sign in, then try again.")
    }
    if ((status !== undefined && status >= 500) || upper === "UNAVAILABLE" || lower === "unavailable") {
      return fail("UNAVAILABLE", `the host resource token service is unavailable for ${audience}`, "Check the host resource token service and try again.")
    }
    if (status === 429 || upper === "RATE_LIMITED" || lower === "rate_limited" || upper === "OVERLOADED" || lower === "overloaded") {
      return fail("RATE_LIMITED", `the host rate-limited resource token requests for ${audience}`, "Wait briefly, then try again.")
    }
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access.",
    )
  }
}

function readTokenFile(filePath: string): string | undefined {
  const expanded = filePath.startsWith("~/") ? resolve(homedir(), filePath.slice(2)) : filePath
  try {
    const raw = readFileSync(expanded, "utf8").trim()
    return raw === "" ? undefined : raw
  } catch {
    return undefined
  }
}

async function resolveFromIntegration(
  integration: ResourceTokenIntegrationContext,
  pluginName: string,
  account: string,
  audience: string,
): Promise<ResourceTokenResult | undefined> {
  const integrationID = accountName(pluginName, account)
  let connection: unknown
  try {
    connection = await integration.connection.active(integrationID)
  } catch {
    return undefined
  }
  if (connection === undefined || connection === null) return undefined
  let credential: unknown
  try {
    credential = await integration.connection.resolve(connection as never)
  } catch {
    return undefined
  }
  if (!plain(credential)) return undefined
  if (credential["type"] === "oauth") {
    const access = nonEmptyString(credential["access"])
    if (access === undefined) return undefined
    const expires = typeof credential["expires"] === "number" && Number.isFinite(credential["expires"]) ? credential["expires"] : undefined
    return {
      ok: true,
      value: {
        accessToken: access,
        tokenType: "Bearer",
        audience,
        source: "opencode",
        ...(expires === undefined ? {} : { expiresAt: expires }),
      },
    }
  }
  if (credential["type"] === "key") {
    const key = nonEmptyString(credential["key"])
    if (key === undefined) return undefined
    return {
      ok: true,
      value: {
        accessToken: key,
        tokenType: "Bearer",
        audience,
        source: "opencode",
      },
    }
  }
  return undefined
}

/**
 * Resolve a short-lived single-audience bearer token for `audience` without naming a host runtime.
 *
 * When a `manifest` is provided, `audience` must be listed in `capabilities.audiences`; undeclared audiences are
 * refused with `PERMISSION_DENIED`. Managed-host backends own the call exclusively and never fall back to the local
 * `/connect` store on refusal. Standalone OpenCode falls back to `ctx.integration`, `oidcToken` or configured static
 * credentials.
 */
export async function resourceToken(audience: string, options: ResourceTokenOptions = {}): Promise<ResourceTokenResult> {
  if (typeof audience !== "string" || !AUDIENCE_NAME.test(audience)) {
    return fail(
      "INPUT_INVALID",
      `audience ${JSON.stringify(audience)} is not a valid service audience`,
      "Pass a lowercase service audience such as artifacts or models.",
    )
  }

  if (options.manifest !== undefined) {
    const declared = options.manifest.audiences ?? []
    if (!declared.includes(audience)) {
      return fail(
        "PERMISSION_DENIED",
        `${options.manifest.plugin.name} does not declare audience "${audience}" in capabilities.audiences`,
        `Add "${audience}" to capabilities.audiences in package.json.`,
      )
    }
  }

  const project = nonEmptyString(options.project)
  if (options.project !== undefined && (project === undefined || !PROJECT_ID.test(project))) {
    return fail(
      "INPUT_INVALID",
      `project ${JSON.stringify(options.project)} is not a valid project id`,
      "Pass a project id such as prj_0123456789abcdef, or omit project.",
    )
  }
  if (project !== undefined && project !== options.project) options = { ...options, project }

  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS
  const env = options.env ?? process.env

  const configuredNeutralSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "resourceTokenAccessor")
  const hasConfiguredNeutralBridge =
    configuredNeutralSymbol !== undefined &&
    readSymbolBridge(configuredNeutralSymbol) !== undefined
  const hasDefaultNeutralBridge = readSymbolBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL) !== undefined
  const hasNeutralBridge =
    configuredNeutralSymbol !== undefined
      ? hasConfiguredNeutralBridge
      : hasDefaultNeutralBridge

  // 1. Managed host backend (neutral HTTP token broker).
  // When OPENCODE_RESOURCE_TOKEN_URL is set in env without OPENCODE_RESOURCE_TOKEN_AUTH and a sealed neutral
  // globalThis bridge is present, prefer the neutral bridge instead of sending an unauthenticated HTTP POST.
  const explicitEndpoint =
    nonEmptyString(options.endpoint) ??
    optionValue(options.options, account, "resourceTokenEndpoint")
  const envEndpoint = nonEmptyString(env[RESOURCE_TOKEN_URL_ENV])
  const brokerToken = nonEmptyString(options.brokerToken) ?? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV])
  const endpoint =
    explicitEndpoint ??
    (envEndpoint !== undefined && (brokerToken !== undefined || !hasNeutralBridge) ? envEndpoint : undefined)
  if (endpoint !== undefined) {
    return resolveFromEndpoint(endpoint, audience, account, options, explicitEndpoint !== undefined)
  }

  // 2. Managed host backend (neutral globalThis symbol bridge).
  if (configuredNeutralSymbol !== undefined) {
    const bridge = readSymbolBridge(configuredNeutralSymbol)
    if (bridge === undefined) {
      return fail(
        "NEEDS_SIGN_IN",
        `the configured host resource token accessor is unavailable for ${audience}`,
        "Check that the host registered its resource token bridge, or sign in again.",
      )
    }
    return resolveFromBridge(bridge, audience, account, options, "host")
  }
  const defaultNeutralBridge = readSymbolBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL)
  if (defaultNeutralBridge !== undefined) {
    return resolveFromBridge(defaultNeutralBridge, audience, account, options, "host")
  }

  // A project-scoped request needs a host that verifies the session/agent/project binding and membership; never fall
  // back to a standalone credential that could be wider than the requested project (#216).
  if (project !== undefined) {
    return fail(
      "PERMISSION_DENIED",
      `project-scoped resource tokens for ${audience} need a host credential broker, and standalone OpenCode cannot verify ${project}`,
      "Configure a host resource token broker, or omit project.",
    )
  }

  // 3. Standalone OpenCode 2.5.1 fallback: OpenCode integration store -> OIDC resolver -> static/file token.
  const pluginName = options.manifest?.plugin.name ?? nonEmptyString(options.plugin) ?? audience
  if (options.integration !== undefined) {
    const fromIntegration = await resolveFromIntegration(options.integration, pluginName, account, audience)
    if (fromIntegration !== undefined) return fromIntegration
  }

  if (options.oidcToken !== undefined) {
    try {
      const resolved = await options.oidcToken(audience, { account, ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }) })
      const parsed = parseTokenPayload(resolved, audience, "opencode", Date.now())
      if (parsed !== undefined) return parsed
    } catch (error) {
      const detail = safeDetail(error)
      return fail(
        "NEEDS_SIGN_IN",
        detail === "" ? `sign-in for ${audience} failed` : `sign-in for ${audience} failed: ${detail}`,
        "Run /connect to sign in again.",
      )
    }
  }

  const staticToken =
    nonEmptyString(options.staticToken) ??
    optionValue(options.options, account, "token") ??
    (() => {
      const file = optionValue(options.options, account, "tokenFile")
      return file === undefined ? undefined : readTokenFile(file)
    })()
  if (staticToken !== undefined) {
    return {
      ok: true,
      value: {
        accessToken: staticToken,
        tokenType: "Bearer",
        audience,
        source: "opencode",
      },
    }
  }

  return fail(
    "NEEDS_SIGN_IN",
    `${audience} is not signed in for account ${account}`,
    "Run /connect to sign in, or configure a host resource token accessor.",
  )
}

/** Create a reusable accessor bound to setup-time manifest, options and OpenCode integration context. */
export function createResourceTokenAccessor(defaults: ResourceTokenOptions = {}): ResourceTokenAccessor {
  return {
    token(audience, callOptions = {}) {
      return resourceToken(audience, { ...defaults, ...callOptions })
    },
  }
}

/** Error codes `connectorToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ConnectorTokenCode = ResourceTokenCode

/** Which backend supplied the connector token. */
export type ConnectorTokenSource = "host" | "opencode"

/** One resolved short-lived third-party OAuth connector access token. */
export interface ConnectorToken {
  readonly accessToken: string
  readonly tokenType: "Bearer"
  readonly kind: string
  readonly source: ConnectorTokenSource
  readonly expiresAt?: number | undefined
  readonly expiresIn?: number | undefined
  readonly orgId?: string | undefined
  readonly scope?: string | undefined
  readonly grantedScopes?: readonly string[] | undefined
  readonly email?: string | undefined
  readonly domain?: string | undefined
}

/** Result of `connectorToken(kind, options)`. Never throws for missing credentials or host refusals. */
export type ConnectorTokenResult =
  | { readonly ok: true; readonly value: ConnectorToken }
  | {
      readonly ok: false
      readonly code: ConnectorTokenCode
      readonly what: string
      readonly next: string
      readonly message: string
    }

/** Shape a host-injected `globalThis` connector-token bridge implements. */
export interface HostConnectorTokenBridge {
  connectorToken?(
    kind: string,
    options?: {
      readonly orgId?: string | undefined
      readonly scope?: string | undefined
      readonly scopes?: readonly string[] | undefined
      readonly account?: string | undefined
      readonly sessionID?: string | undefined
      readonly forceRefresh?: boolean | undefined
      readonly traceparent?: string | undefined
      readonly tracestate?: string | undefined
    },
  ): Promise<unknown>
  token?(
    kind: string,
    options?: {
      readonly orgId?: string | undefined
      readonly scope?: string | undefined
      readonly scopes?: readonly string[] | undefined
      readonly account?: string | undefined
      readonly session?: string | undefined
      readonly sessionID?: string | undefined
      readonly forceRefresh?: boolean | undefined
      readonly traceparent?: string | undefined
      readonly tracestate?: string | undefined
    },
  ): Promise<unknown>
}

/** Per-call overrides accepted by `connectorToken`, `ConnectorTokenAccessor` or `call.connectorToken`. */
export interface ConnectorTokenCallOptions {
  readonly account?: string | undefined
  readonly orgId?: string | undefined
  readonly scope?: string | undefined
  readonly scopes?: readonly string[] | undefined
  readonly sessionID?: string | undefined
  readonly forceRefresh?: boolean | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** Options for `connectorToken(kind, options)` and `createConnectorTokenAccessor(defaults)`. */
export interface ConnectorTokenOptions extends ConnectorTokenCallOptions {
  readonly manifest?: Manifest | undefined
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly plugin?: string | undefined
  readonly endpoint?: string | undefined
  readonly brokerToken?: string | undefined
  readonly accessorSymbol?: string | undefined
  readonly integration?: ResourceTokenIntegrationContext | undefined
  readonly fetch?: typeof fetch | undefined
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
  readonly timeoutMs?: number | undefined
}

/** Reusable bound connector-token accessor created by `createConnectorTokenAccessor`. */
export interface ConnectorTokenAccessor {
  token(kind: string, callOptions?: ConnectorTokenCallOptions): Promise<ConnectorTokenResult>
}

function connectorScopeString(options: ConnectorTokenCallOptions): string | undefined {
  const explicit = nonEmptyString(options.scope)
  if (explicit !== undefined) return explicit
  if (Array.isArray(options.scopes) && options.scopes.length > 0) {
    const joined = options.scopes.map((item) => item.trim()).filter(Boolean).join(" ")
    return joined === "" ? undefined : joined
  }
  return undefined
}

function connectorBrokerEndpoint(options: Readonly<Record<string, unknown>> | undefined, account: string): string | undefined {
  if (options === undefined) return undefined
  const accounts = options["accounts"]
  if (plain(accounts) && plain(accounts[account])) {
    const broker = accounts[account]["broker"]
    if (plain(broker)) {
      const endpoint = nonEmptyString(broker["endpoint"])
      if (endpoint !== undefined) return endpoint
    }
  }
  return nonEmptyString(options["connectorTokenEndpoint"])
}

function parseConnectorPayload(
  payload: unknown,
  kind: string,
  source: ConnectorTokenSource,
  nowMs: number,
): ConnectorTokenResult | undefined {
  if (typeof payload === "string") {
    const token = payload.trim()
    if (token === "") return undefined
    return { ok: true, value: { accessToken: token, tokenType: "Bearer", kind, source } }
  }
  if (!plain(payload)) return undefined
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"])
  if (rawToken === undefined) return undefined
  const nowSec = Math.floor(nowMs / 1000)
  let expiresAt: number | undefined
  let expiresIn: number | undefined
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"] > 1e12 ? Math.floor(payload["expiresAt"] / 1000) : payload["expiresAt"]
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"] > 1e12 ? Math.floor(payload["expires_at"] / 1000) : payload["expires_at"]
  }
  if (typeof payload["expiresIn"] === "number" && Number.isFinite(payload["expiresIn"])) {
    expiresIn = Math.max(0, Math.floor(payload["expiresIn"]))
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresIn = Math.max(0, Math.floor(payload["expires_in"]))
  }
  if (expiresAt === undefined && expiresIn !== undefined) {
    expiresAt = nowSec + expiresIn
  } else if (expiresAt !== undefined && expiresIn === undefined) {
    const expiresSec = expiresAt > 1e12 ? Math.floor(expiresAt / 1000) : expiresAt
    expiresIn = Math.max(0, Math.floor(expiresSec - nowSec))
  }
  const orgId = nonEmptyString(payload["orgId"]) ?? nonEmptyString(payload["org_id"])
  const scope = nonEmptyString(payload["scope"])
  const rawScopes = Array.isArray(payload["grantedScopes"])
    ? payload["grantedScopes"]
    : Array.isArray(payload["scopes"])
      ? payload["scopes"]
      : undefined
  const grantedScopes =
    rawScopes !== undefined
      ? rawScopes.filter((item): item is string => typeof item === "string" && item.trim() !== "")
      : scope !== undefined
        ? scope.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean)
        : undefined
  const email = nonEmptyString(payload["email"])
  const domain = nonEmptyString(payload["domain"])
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      kind,
      source,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      ...(expiresIn === undefined ? {} : { expiresIn }),
      ...(orgId === undefined ? {} : { orgId }),
      ...(scope === undefined ? {} : { scope }),
      ...(grantedScopes === undefined ? {} : { grantedScopes }),
      ...(email === undefined ? {} : { email }),
      ...(domain === undefined ? {} : { domain }),
    },
  }
}

type CallableConnectorBridge =
  | HostConnectorTokenBridge
  | ((
      kind: string,
      options?: {
        readonly orgId?: string | undefined
        readonly scope?: string | undefined
        readonly scopes?: readonly string[] | undefined
        readonly account?: string | undefined
        readonly sessionID?: string | undefined
        readonly forceRefresh?: boolean | undefined
        readonly traceparent?: string | undefined
        readonly tracestate?: string | undefined
      },
    ) => Promise<unknown>)

function readConnectorBridge(name: string): CallableConnectorBridge | undefined {
  try {
    const found = (globalThis as unknown as Record<symbol, unknown>)[Symbol.for(name)]
    if (typeof found === "function") return found as CallableConnectorBridge
    if (!plain(found)) return undefined
    if (typeof found["connectorToken"] !== "function" && typeof found["token"] !== "function") return undefined
    return found as unknown as HostConnectorTokenBridge
  } catch {
    return undefined
  }
}

function endpointErrorDetail(body: unknown): string {
  if (plain(body)) {
    const err = safeDetail(body["error"])
    const msg = safeDetail(body["message"])
    if (err !== "" && msg !== "" && !msg.toLowerCase().includes(err.toLowerCase())) {
      return safeDetail(`${err}: ${msg}`)
    }
    if (msg !== "") return msg
    if (err !== "") return err
    return safeDetail(body["what"])
  }
  return safeDetail(body)
}

function classifyConnectorError(error: unknown, kind: string, structuredDetail = "", structuredNext = ""): ConnectorTokenResult {
  const status = plain(error) && typeof error["status"] === "number" ? error["status"] : undefined
  const codeField = plain(error) && typeof error["code"] === "string" ? error["code"].trim() : undefined
  const upperCode = codeField?.toUpperCase()
  const lowerCode = codeField?.toLowerCase()
  const notConfiguredWhat =
    upperCode === "NOT_CONFIGURED" && strictPlain(error) && structuredDetail === ""
      ? safeDetail(
          nonEmptyString(error["what"]) ??
            nonEmptyString(error["message"]) ??
            nonEmptyString(error["error"]),
        )
      : ""
  const effectiveStructured = structuredDetail !== "" ? structuredDetail : notConfiguredWhat
  const rawDetail = effectiveStructured !== "" ? effectiveStructured : safeDetail(error)
  const lower = rawDetail.toLowerCase()
  const isDeniedCode =
    upperCode === "PERMISSION_DENIED" ||
    lowerCode === "forbidden" ||
    lowerCode === "access_denied" ||
    lowerCode === "scope_not_allowed" ||
    lowerCode === "principal_disabled"
  const isInputCode = upperCode === "INPUT_INVALID" || lowerCode === "invalid_request"
  const isUnavailableCode = upperCode === "UNAVAILABLE" || lowerCode === "unavailable"
  const isNeedsSignInCode = upperCode === "NEEDS_SIGN_IN"
  const isRateLimitedCode =
    upperCode === "RATE_LIMITED" || lowerCode === "rate_limited" || upperCode === "OVERLOADED" || lowerCode === "overloaded"
  const prefix: ConnectorTokenCode =
    // Consistent precedence with resourceToken and serviceTicket: denial > input > auth > unavailable > rate limit.
    isDeniedCode || status === 403 || status === 404
      ? "PERMISSION_DENIED"
      : isInputCode || status === 400 || status === 422
        ? "INPUT_INVALID"
        : isNeedsSignInCode || status === 401
          ? "NEEDS_SIGN_IN"
          : isUnavailableCode || (status !== undefined && status >= 500)
            ? "UNAVAILABLE"
            : isRateLimitedCode || status === 429
              ? "RATE_LIMITED"
              : status !== undefined
                ? "NEEDS_SIGN_IN"
                        : rawDetail.startsWith("PERMISSION_DENIED:")
                          ? "PERMISSION_DENIED"
                          : rawDetail.startsWith("INPUT_INVALID:")
                            ? "INPUT_INVALID"
                            : rawDetail.startsWith("NEEDS_SIGN_IN:")
                              ? "NEEDS_SIGN_IN"
                              : rawDetail.startsWith("UNAVAILABLE:")
                                ? "UNAVAILABLE"
                                : rawDetail.startsWith("RATE_LIMITED:")
                                  ? "RATE_LIMITED"
                                  : lower.includes("forbidden") || lower.includes("scope_not_allowed") || lower.includes("principal_disabled") || /(?:status|http)\s*[:=]?\s*403\b/.test(lower)
                                    ? "PERMISSION_DENIED"
                                    : lower.includes("unauthorized") || /(?:status|http)\s*[:=]?\s*401\b/.test(lower)
                                      ? "NEEDS_SIGN_IN"
                                      : lower.includes("invalid") || /(?:status|http)\s*[:=]?\s*400\b/.test(lower)
                                        ? "INPUT_INVALID"
                                        : lower.includes("unavailable") || lower.includes("timeout") || lower.includes("network") || lower.includes("econn") || /(?:status|http)\s*[:=]?\s*50[23]\b/.test(lower)
                                          ? "UNAVAILABLE"
                                          : lower.includes("rate_limited") || lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("overloaded") || /(?:status|http)\s*[:=]?\s*429\b|\b429\s+too\s+many\s+requests\b/.test(lower)
                                            ? "RATE_LIMITED"
                                            : "NEEDS_SIGN_IN"
  // Echo only explicit structured ok: false details (or NOT_CONFIGURED what); never echo arbitrary thrown bridge error text.
  const safeWhat = effectiveStructured
  switch (prefix) {
    case "RATE_LIMITED":
      return fail(
        "RATE_LIMITED",
        safeWhat === "" ? `the host rate-limited connector token requests for ${kind}` : safeWhat,
        structuredNext || "Wait briefly, then try again.",
      )
    case "PERMISSION_DENIED":
      return fail(
        "PERMISSION_DENIED",
        safeWhat === "" ? `the host denied a connector token for ${kind}` : safeWhat,
        structuredNext || "Ask your workspace administrator to allow this connector.",
      )
    case "INPUT_INVALID":
      return fail(
        "INPUT_INVALID",
        safeWhat === "" ? `the connector token request for ${kind} was invalid` : safeWhat,
        structuredNext || "Check the connector kind and requested scopes.",
      )
    case "UNAVAILABLE":
      return fail(
        "UNAVAILABLE",
        safeWhat === "" ? `the host connector token service is unavailable for ${kind}` : safeWhat,
        structuredNext || "Try again; if it keeps failing, check the host connector broker.",
      )
    case "NEEDS_SIGN_IN":
      return fail(
        "NEEDS_SIGN_IN",
        safeWhat === "" ? `the host could not issue a connector token for ${kind}` : safeWhat,
        structuredNext || `Authorize ${kind} in your workspace connector settings, then try again.`,
      )
  }
}

async function resolveConnectorFromEndpoint(
  endpoint: string,
  kind: string,
  account: string,
  options: ConnectorTokenOptions,
  isExplicitOverride = false,
): Promise<ConnectorTokenResult> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return fail("UNAVAILABLE", `the host connector token endpoint is not a valid URL`, "Configure a valid http:// or https:// connector token URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("UNAVAILABLE", `the host connector token endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the connector token endpoint.")
  }

  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs)
  const signal =
    options.signal === undefined
      ? timeoutController.signal
      : AbortSignal.any([options.signal, timeoutController.signal])

  const env = options.env ?? process.env
  const brokerToken = sameOriginBrokerToken(
    env,
    CONNECTOR_TOKEN_URL_ENV,
    CONNECTOR_TOKEN_AUTH_ENV,
    url,
    options.brokerToken,
    isExplicitOverride,
  )
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options),
  }
  if (brokerToken !== undefined) headers["authorization"] = `Bearer ${brokerToken}`

  const scope = connectorScopeString(options)
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        kind,
        account,
        ...(options.orgId === undefined ? {} : { orgId: options.orgId }),
        ...(scope === undefined ? {} : { scope }),
        ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }),
        ...(options.forceRefresh === true ? { forceRefresh: true } : {}),
      }),
      redirect: "error",
      signal,
    })
    const text = await response.text().catch(() => "")
    let body: unknown = undefined
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text) as unknown
      } catch {
        body = text
      }
    }
    if (response.status === 401) {
      if (
        plain(body) &&
        typeof body["code"] === "string" &&
        body["code"].trim().toUpperCase() === "NOT_CONFIGURED"
      ) {
        const detail = safeDetail(body["what"] ?? body["message"] ?? body["error"])
        if (detail !== "") {
          return fail(
            "NEEDS_SIGN_IN",
            detail,
            safeDetail(body["next"]) || `Ask your workspace administrator to configure ${kind}, then try again.`,
          )
        }
      }
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the connector request for ${kind}`, `Authorize ${kind} in your workspace connector settings, then try again.`)
    }
    if (response.status === 403) {
      const detail = endpointErrorDetail(body)
      return fail(
        "PERMISSION_DENIED",
        detail === "" ? `the host denied a connector token for ${kind}` : `the host denied a connector token for ${kind}: ${detail}`,
        "Ask your workspace administrator to allow this connector.",
      )
    }
    if (response.status === 400 || response.status === 422) {
      const detail = endpointErrorDetail(body)
      return fail("INPUT_INVALID", detail === "" ? `the host rejected the connector token request for ${kind}` : detail, "Check the connector kind and requested scopes.")
    }
    if (response.status === 429) {
      return fail(
        "RATE_LIMITED",
        `the host rate-limited connector token requests for ${kind}`,
        "Wait briefly, then try again.",
      )
    }
    if (response.status < 200 || response.status >= 300) {
      const detail = endpointErrorDetail(body)
      return fail(
        "UNAVAILABLE",
        detail === "" ? `the host connector token endpoint answered ${response.status}` : `the host connector token endpoint answered ${response.status}: ${detail}`,
        "Check the host connector token service and try again.",
      )
    }
    const parsed = parseConnectorPayload(body, kind, "host", Date.now())
    if (parsed === undefined) {
      return fail("UNAVAILABLE", `the host connector token endpoint returned no access token for ${kind}`, "Check the host connector token response format and try again.")
    }
    return parsed
  } catch (error) {
    if (options.signal?.aborted) {
      return fail("UNAVAILABLE", `the connector token request for ${kind} was cancelled`, "Try again.")
    }
    const detail = safeDetail(error)
    return fail(
      "UNAVAILABLE",
      detail === "" ? `the host connector token endpoint could not be reached` : `the host connector token endpoint could not be reached: ${detail}`,
      "Check that the host connector token service is running, then try again.",
    )
  } finally {
    clearTimeout(timer)
  }
}

async function resolveConnectorFromBridge(
  bridge: CallableConnectorBridge,
  kind: string,
  account: string,
  options: ConnectorTokenOptions,
): Promise<ConnectorTokenResult> {
  const scope = connectorScopeString(options)
  const callInput = {
    ...(options.orgId === undefined ? {} : { orgId: options.orgId }),
    ...(scope === undefined ? {} : { scope }),
    ...(options.scopes === undefined ? {} : { scopes: options.scopes }),
    account,
    ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }),
    ...(options.forceRefresh === true ? { forceRefresh: true } : {}),
    traceparent: options.traceparent,
    tracestate: options.tracestate,
  }
  try {
    let raw: unknown
    if (typeof bridge === "function") {
      raw = await bridge(kind, callInput)
    } else if (typeof bridge.connectorToken === "function") {
      raw = await bridge.connectorToken(kind, callInput)
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(kind, { ...callInput, session: options.sessionID })
    }
    if (plain(raw) && raw["ok"] === false) {
      const detail = safeDetail(raw["what"] ?? raw["message"] ?? raw["error"])
      const rawNext = safeDetail(raw["next"])
      return classifyConnectorError({ code: raw["code"], status: raw["status"] }, kind, detail, rawNext)
    }
    const parsed = parseConnectorPayload(raw, kind, "host", Date.now())
    if (parsed !== undefined) return parsed
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a connector token for ${kind}`,
      `Authorize ${kind} in your workspace connector settings, then try again.`,
    )
  } catch (error) {
    return classifyConnectorError(error, kind)
  }
}

/**
 * Resolve a short-lived third-party OAuth connector access token for `kind` (such as `"slack"` or `"gws"`).
 *
 * When a managed host connector bridge (`Symbol.for("opencode.plugin.connectorToken")` or `.connectorToken` on
 * `Symbol.for("opencode.plugin.resourceToken")`) or HTTP broker (`OPENCODE_CONNECTOR_TOKEN_URL`) is active, the host
 * holds the `client_secret` and refresh token and issues short-lived (`<= 600`s) access tokens exclusively, never
 * falling back to OpenCode's local credential store on refusal. Standalone OpenCode falls back to `ctx.integration`.
 */
export async function connectorToken(kind: string, options: ConnectorTokenOptions = {}): Promise<ConnectorTokenResult> {
  if (typeof kind !== "string" || !CONNECTOR_KIND.test(kind)) {
    return fail(
      "INPUT_INVALID",
      `connector kind ${JSON.stringify(kind)} is not valid`,
      "Pass a lowercase connector kind such as slack or gws.",
    )
  }

  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS
  if (!isAlias(account)) {
    return fail(
      "INPUT_INVALID",
      `account ${JSON.stringify(account)} is not valid`,
      "Pass a lowercase account alias such as default or work.",
    )
  }
  const env = options.env ?? process.env

  // 1. Managed host backend (neutral HTTP connector-token broker).
  const explicitEndpoint =
    nonEmptyString(options.endpoint) ??
    connectorBrokerEndpoint(options.options, account)
  const endpoint = explicitEndpoint ?? nonEmptyString(env[CONNECTOR_TOKEN_URL_ENV])
  if (endpoint !== undefined) {
    return resolveConnectorFromEndpoint(endpoint, kind, account, options, explicitEndpoint !== undefined)
  }

  // 2. Managed host backend (neutral globalThis symbol bridge).
  const configuredSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "connectorTokenAccessor")
  if (configuredSymbol !== undefined) {
    const bridge = readConnectorBridge(configuredSymbol)
    if (bridge === undefined) {
      return fail(
        "NEEDS_SIGN_IN",
        `the configured host connector token accessor is unavailable for ${kind}`,
        `Check that the host registered its connector token bridge, or authorize ${kind} in your workspace settings.`,
      )
    }
    return resolveConnectorFromBridge(bridge, kind, account, options)
  }
  const defaultBridge = readConnectorBridge(DEFAULT_CONNECTOR_TOKEN_SYMBOL)
  if (defaultBridge !== undefined) {
    return resolveConnectorFromBridge(defaultBridge, kind, account, options)
  }
  const sharedBridge = readConnectorBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL)
  if (sharedBridge !== undefined && !isFunctionOnly(sharedBridge) && typeof sharedBridge.connectorToken === "function") {
    return resolveConnectorFromBridge(sharedBridge, kind, account, options)
  }

  // 3. Standalone OpenCode fallback when no host connector bridge is active.
  const pluginName = options.manifest?.plugin.name ?? nonEmptyString(options.plugin) ?? kind
  if (options.integration !== undefined) {
    const fromIntegration = await resolveFromIntegration(options.integration, pluginName, account, kind)
    if (fromIntegration !== undefined && fromIntegration.ok) {
      return {
        ok: true,
        value: {
          accessToken: fromIntegration.value.accessToken,
          tokenType: "Bearer",
          kind,
          source: "opencode",
          ...(fromIntegration.value.expiresAt === undefined ? {} : { expiresAt: fromIntegration.value.expiresAt }),
        },
      }
    }
  }

  return fail(
    "NEEDS_SIGN_IN",
    `${kind} connector is not authorized for account ${account}`,
    `Authorize ${kind} in your workspace connector settings, or configure a host connector token bridge.`,
  )
}

function isFunctionOnly(value: CallableConnectorBridge): value is Extract<CallableConnectorBridge, (...args: never[]) => unknown> {
  return typeof value === "function"
}

/** Create a reusable connector-token accessor bound to setup-time manifest, options and OpenCode integration context. */
export function createConnectorTokenAccessor(defaults: ConnectorTokenOptions = {}): ConnectorTokenAccessor {
  return {
    token(kind, callOptions = {}) {
      return connectorToken(kind, { ...defaults, ...callOptions })
    },
  }
}

/** Allowed actor kinds on a host-asserted principal (matching `AuditPrincipal`). */
export type PrincipalActorKind = "person" | "agent" | "service" | "operator"

/** The acting principal asserted by the host, never invented by a plugin. */
export interface PrincipalActor {
  readonly kind: PrincipalActorKind
  readonly id: string
}

/** Roles a principal may hold on a project (ADR 0001 §4, ADR 0007 `project_role`). */
export const PROJECT_ROLES = ["owner", "manage", "edit", "view"] as const
export type ProjectRole = (typeof PROJECT_ROLES)[number]

/** The owner account or organisation of an acting agent or host, distinct from the asker `onBehalfOf` (ADR 0002/0007). */
export interface PrincipalOwner {
  readonly kind: "account" | "org"
  readonly id: string
}

/** One Standing Capability Grant bound to a call (ADR 0007 `grant_id` + `grant_rev`). */
export interface PrincipalGrant {
  readonly grantId: string
  readonly grantRev: number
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
  readonly actor: PrincipalActor
  /** Agent principal (`agt_…`) when the call is agent-scoped; explicit for services. */
  readonly agent?: PrincipalActor | null | undefined
  /** Asker person/account principal (`acc_…`) only on person-initiated agent calls; null/absent otherwise. */
  readonly onBehalfOf?: { readonly kind: "person"; readonly id: string } | null | undefined
  /** Owner account (`acc_…`) or organisation (`org_…`) of the acting agent or host, distinct from asker `onBehalfOf`. */
  readonly owner?: PrincipalOwner | null | undefined
  /** Project scope (`prj_…`) when the call is project-scoped; paired with `projectRole`. */
  readonly project?: string | null | undefined
  /** The principal's role in `project` (`owner`, `manage`, `edit` or `view`); paired with `project`. */
  readonly projectRole?: ProjectRole | null | undefined
  /** Single grant binding (`grant_id`) when one grant backs the call; paired with `grantRev`. */
  readonly grantId?: string | null | undefined
  /** Single grant revision (`grant_rev`) paired with `grantId`. */
  readonly grantRev?: number | null | undefined
  /** Multiple grant bindings (`grants: [{ grant_id, grant_rev }]`); mutually exclusive with `grantId`/`grantRev`. */
  readonly grants?: readonly PrincipalGrant[] | null | undefined
  /** Token claim-contract version supplied by the host (ADR 0007 additive claims version, e.g. 2). */
  readonly claimsVersion?: number | null | undefined
  /** Session id attributed by the host when it is known in trace context; defaults to the call's session. */
  readonly session?: string | null | undefined
  /** Turn id attributed in trace context when available. */
  readonly turn?: string | null | undefined
  /** Durable ask id attributed in trace context when available. */
  readonly ask?: string | null | undefined
  readonly org?: string | undefined
  readonly plan?: string | undefined
  readonly app?: string | undefined
  readonly host?: string | undefined
}

/** How an alias's hosted workspace credential is supplied (#172). */
export type CredentialSource =
  | { readonly kind: "pasted" }
  | { readonly kind: "env"; readonly name: string }

/** Resolved hosted workspace credential at call time; never stored, never logged, never returned in outputs (#172). */
export interface AccountCredentialValue {
  readonly alias: string
  readonly secret: string
  readonly source: CredentialSource
}

const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/

/**
 * Resolve an alias's hosted workspace credential from its profile (`{ kind: "env", name }` or `{ kind: "pasted" }`).
 * Returns `undefined` when the profile declares no hosted workspace credential.
 */
export function resolveCredential(
  profile: AccountProfile,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Checked<AccountCredentialValue | undefined> {
  const rawProfile = profile.profile
  if (!plain(rawProfile)) return { ok: true, value: undefined }
  const entry = rawProfile["credential"]
  if (entry === undefined) return { ok: true, value: undefined }
  if (!plain(entry)) {
    return { ok: false, problems: [`options.accounts.${profile.alias}.credential: must be a credential descriptor`] }
  }
  if (entry["kind"] === "env") {
    const name = entry["name"]
    if (typeof name !== "string" || !ENV_NAME_RE.test(name)) {
      return { ok: false, problems: [`options.accounts.${profile.alias}.credential.name: must be an environment variable name such as ASHBY_API_KEY`] }
    }
    const secret = nonEmptyString(env[name])
    if (secret === undefined) {
      return { ok: false, problems: [`NEEDS_SIGN_IN: ${profile.alias} requires environment variable ${name}. Next step: set ${name} and retry.`] }
    }
    return { ok: true, value: { alias: profile.alias, secret, source: { kind: "env", name } } }
  }
  if (entry["kind"] === "pasted") {
    const secret = nonEmptyString(entry["value"]) ?? nonEmptyString(rawProfile["apiKey"])
    if (secret === undefined) {
      return { ok: false, problems: [`NEEDS_SIGN_IN: ${profile.alias} has no pasted credential value. Next step: supply the credential and retry.`] }
    }
    return { ok: true, value: { alias: profile.alias, secret, source: { kind: "pasted" } } }
  }
  return { ok: false, problems: [`options.accounts.${profile.alias}.credential.kind: must be "env" or "pasted"`] }
}

/** Error codes `serviceRead` returns in `CODE: What happened. Next step: What to do.` form. */
export type ServiceReadCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "RATE_LIMITED" | "UNAVAILABLE"

/** Success value returned by `serviceRead(service, method, options)`. */
export interface ServiceReadValue {
  readonly ok: true
  readonly status: number
  readonly body: unknown
  readonly contentType?: string | undefined
  readonly credentialID?: string | undefined
  readonly credentialRevision?: string | undefined
  readonly omittedCount?: number | undefined
  readonly retryAfterSeconds?: number | undefined
  readonly rateLimit?: unknown
  readonly scopes?: string | undefined
}

/** Refusal returned by `serviceRead(service, method, options)`. */
export interface ServiceReadRefusal {
  readonly ok: false
  readonly code: ServiceReadCode
  readonly status?: number | undefined
  readonly retryAfterSeconds?: number | undefined
  readonly what: string
  readonly next: string
  readonly message: string
}

/** Result of `serviceRead(service, method, options)`. Never throws for refusals or transport errors. */
export type ServiceReadResult = ServiceReadValue | ServiceReadRefusal

/** Strict host-neutral request payload passed to a `serviceRead` host bridge or endpoint. */
export interface ServiceReadRequest {
  readonly service: string
  readonly method: string
  readonly params?: Readonly<Record<string, string>> | undefined
  readonly account?: string | undefined
  readonly sessionID?: string | undefined
  readonly timeoutMs?: number | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
}

/** Shape a host-injected `globalThis` `serviceRead` bridge implements. */
export interface HostServiceReadBridge {
  serviceRead?(request: ServiceReadRequest): Promise<unknown>
}

/** Per-call overrides accepted by `serviceRead`, `ServiceReadAccessor`, or bound helpers. */
export interface ServiceReadCallOptions {
  readonly params?: Readonly<Record<string, string>> | undefined
  readonly account?: string | undefined
  readonly sessionID?: string | undefined
  readonly timeoutMs?: number | undefined
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** Options for `serviceRead(service, method, options)` and `createServiceReadAccessor(defaults)`. */
export interface ServiceReadOptions extends ServiceReadCallOptions {
  /** Plugin options from `ctx.options` (reads `serviceReadEndpoint` and `serviceReadAccessor`). */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Explicit host-neutral read proxy HTTP endpoint URL (overrides `options.serviceReadEndpoint` and `OPENCODE_SERVICE_READ_URL`). */
  readonly endpoint?: string | undefined
  /** Optional local bearer token for the host read proxy endpoint (overrides `OPENCODE_SERVICE_READ_AUTH`). */
  readonly brokerToken?: string | undefined
  /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_SERVICE_READ_SYMBOL`). */
  readonly accessorSymbol?: string | undefined
  /** Custom `fetch` implementation for tests or embedded proxies. */
  readonly fetch?: typeof fetch | undefined
  /** Environment variables map (defaults to `process.env`). */
  readonly env?: Readonly<Record<string, string | undefined>> | undefined
}

/** Reusable bound accessor created by `createServiceReadAccessor`. */
export interface ServiceReadAccessor {
  read(service: string, method: string, callOptions?: ServiceReadCallOptions): Promise<ServiceReadResult>
}

type CallableServiceReadBridge = HostServiceReadBridge | ((request: ServiceReadRequest) => Promise<unknown>)

const SERVICE_READ_METHOD_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const SERVICE_READ_MAX_TIMEOUT_MS = 15_000
const SERVICE_READ_DEFAULT_TIMEOUT_MS = 15_000
const SERVICE_READ_MAX_PARAM_COUNT = 16
const SERVICE_READ_MAX_PARAM_KEY = 64
const SERVICE_READ_MAX_PARAM_VALUE = 1024
const SERVICE_READ_MAX_RETRY_AFTER = 300
const SERVICE_READ_RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"])

function serviceReadFail(
  code: ServiceReadCode,
  what: string,
  next: string,
  extra?: { readonly status?: number | undefined; readonly retryAfterSeconds?: number | undefined },
): ServiceReadRefusal {
  const cleanWhat = what.replace(/[.\s]+$/u, "")
  return {
    ok: false,
    code,
    ...(extra?.status === undefined ? {} : { status: extra.status }),
    ...(extra?.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: extra.retryAfterSeconds }),
    what: cleanWhat,
    next,
    message: `${code}: ${cleanWhat}. Next step: ${next}`,
  }
}

function clampRetryAfter(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.min(SERVICE_READ_MAX_RETRY_AFTER, Math.max(1, Math.ceil(raw)))
  }
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10)
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(SERVICE_READ_MAX_RETRY_AFTER, Math.max(1, parsed))
    }
  }
  return undefined
}

function readServiceReadBridge(symbolName: string): CallableServiceReadBridge | undefined {
  try {
    const found = (globalThis as Record<PropertyKey, unknown>)[Symbol.for(symbolName)]
    if (typeof found === "function") return found as (request: ServiceReadRequest) => Promise<unknown>
    if (plain(found) && typeof found["serviceRead"] === "function") {
      return found as unknown as HostServiceReadBridge
    }
    return undefined
  } catch {
    return undefined
  }
}

function serviceReadExplicitEndpointOf(options: ServiceReadOptions, account: string): string | undefined {
  return (
    nonEmptyString(options.endpoint) ??
    optionValue(options.options, account, "serviceReadEndpoint")
  )
}

function serviceReadEndpointOf(options: ServiceReadOptions, account: string): string | undefined {
  const env = options.env ?? process.env
  return serviceReadExplicitEndpointOf(options, account) ?? nonEmptyString(env[SERVICE_READ_URL_ENV])
}

function serviceReadSymbolOf(options: ServiceReadOptions, account: string): string | undefined {
  return nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "serviceReadAccessor")
}

/**
 * Return true when an optional host-side `serviceRead` endpoint or bridge is configured.
 *
 * When absent, a plugin keeps its existing path. Once present, any refusal or failure from
 * `serviceRead` is final and must not fall back to raw credentials.
 */
export function hasServiceRead(options: ServiceReadOptions = {}): boolean {
  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS
  if (serviceReadEndpointOf(options, account) !== undefined) return true
  const configuredSymbol = serviceReadSymbolOf(options, account)
  if (configuredSymbol !== undefined) return true
  if (readServiceReadBridge(DEFAULT_SERVICE_READ_SYMBOL) !== undefined) return true
  const shared = readServiceReadBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL)
  return shared !== undefined && typeof shared !== "function" && typeof shared.serviceRead === "function"
}

function parseServiceReadParams(raw: unknown): { readonly ok: true; readonly value: Record<string, string> | undefined } | ServiceReadRefusal {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!strictPlain(raw)) {
    return serviceReadFail("INPUT_INVALID", "serviceRead params must be a plain object of string values", "Pass a flat map of string parameters.")
  }
  const entries = Object.entries(raw)
  if (entries.length > SERVICE_READ_MAX_PARAM_COUNT) {
    return serviceReadFail(
      "INPUT_INVALID",
      `serviceRead accepts at most ${SERVICE_READ_MAX_PARAM_COUNT} parameters`,
      "Remove unused parameters and try again.",
    )
  }
  for (const ownKey of Object.getOwnPropertyNames(raw)) {
    if (SERVICE_READ_RESERVED_KEYS.has(ownKey)) {
      return serviceReadFail("INPUT_INVALID", "serviceRead parameter key is not valid", "Use short plain parameter names.")
    }
  }
  const clean: Record<string, string> = {}
  for (const [key, value] of entries) {
    if (SERVICE_READ_RESERVED_KEYS.has(key) || key.length === 0 || key.length > SERVICE_READ_MAX_PARAM_KEY) {
      return serviceReadFail("INPUT_INVALID", "serviceRead parameter key is not valid", "Use short plain parameter names.")
    }
    if (typeof value !== "string" || value.length > SERVICE_READ_MAX_PARAM_VALUE) {
      return serviceReadFail("INPUT_INVALID", `serviceRead parameter "${key}" must be a bounded string`, "Pass string parameter values within the limit.")
    }
    clean[key] = value
  }
  return { ok: true, value: clean }
}

function classifyServiceReadCode(rawCode: unknown, status: number | undefined): ServiceReadCode {
  const upper = typeof rawCode === "string" ? rawCode.trim().toUpperCase() : undefined
  if (upper === "PERMISSION_DENIED" || upper === "FORBIDDEN" || upper === "ACCESS_DENIED" || status === 403 || status === 404) {
    return "PERMISSION_DENIED"
  }
  if (upper === "INPUT_INVALID" || upper === "INVALID_REQUEST" || status === 400 || status === 422) {
    return "INPUT_INVALID"
  }
  if (upper === "NEEDS_SIGN_IN" || status === 401) {
    return "NEEDS_SIGN_IN"
  }
  if (upper === "RATE_LIMITED" || upper === "OVERLOADED" || status === 429) {
    return "RATE_LIMITED"
  }
  if (upper === "UNAVAILABLE" || (status !== undefined && status >= 500)) {
    return "UNAVAILABLE"
  }
  return "UNAVAILABLE"
}

function parseServiceReadPayload(
  payload: unknown,
  service: string,
  method: string,
  fallbackStatus?: number,
  fallbackRetryAfter?: number,
): ServiceReadResult {
  if (plain(payload) && payload["ok"] === true && typeof payload["status"] === "number" && Object.hasOwn(payload, "body")) {
    const retryAfterSeconds = clampRetryAfter(payload["retryAfterSeconds"]) ?? fallbackRetryAfter
    return {
      ok: true,
      status: payload["status"],
      body: payload["body"],
      ...(typeof payload["contentType"] === "string" ? { contentType: payload["contentType"] } : {}),
      ...(typeof payload["credentialID"] === "string" ? { credentialID: payload["credentialID"] } : {}),
      ...(typeof payload["credentialRevision"] === "string" ? { credentialRevision: payload["credentialRevision"] } : {}),
      ...(typeof payload["omittedCount"] === "number" && Number.isFinite(payload["omittedCount"]) && payload["omittedCount"] >= 0
        ? { omittedCount: Math.trunc(payload["omittedCount"]) }
        : {}),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
      ...(Object.hasOwn(payload, "rateLimit") && payload["rateLimit"] !== undefined ? { rateLimit: payload["rateLimit"] } : {}),
      ...(typeof payload["scopes"] === "string" ? { scopes: payload["scopes"] } : {}),
    }
  }
  if (plain(payload) && payload["ok"] === false) {
    const status = typeof payload["status"] === "number" ? payload["status"] : fallbackStatus
    const code = classifyServiceReadCode(payload["code"], status)
    const retryAfterSeconds = clampRetryAfter(payload["retryAfterSeconds"]) ?? fallbackRetryAfter
    const what =
      safeDetail(payload["what"] ?? payload["message"] ?? payload["error"]) ||
      `host read proxy refused ${service}.${method}`
    const next =
      safeDetail(payload["next"]) ||
      (code === "RATE_LIMITED"
        ? "Retry after retryAfterSeconds."
        : code === "PERMISSION_DENIED"
          ? "Check the service read policy and allowed operations."
          : code === "NEEDS_SIGN_IN"
            ? `Authorize ${service} in your workspace connector settings, then try again.`
            : code === "INPUT_INVALID"
              ? "Check the service, method and parameters."
              : "Check the host read proxy and try again.")
    return serviceReadFail(code, what, next, { status, retryAfterSeconds })
  }
  if (fallbackStatus !== undefined && (fallbackStatus < 200 || fallbackStatus >= 300)) {
    const code = classifyServiceReadCode(undefined, fallbackStatus)
    const detail = endpointErrorDetail(payload)
    return serviceReadFail(
      code,
      detail === "" ? `host read proxy answered ${fallbackStatus} for ${service}.${method}` : detail,
      code === "RATE_LIMITED" ? "Retry after retryAfterSeconds." : "Check the host read proxy and try again.",
      { status: fallbackStatus, retryAfterSeconds: fallbackRetryAfter },
    )
  }
  return serviceReadFail(
    "UNAVAILABLE",
    `host read proxy returned an invalid response for ${service}.${method}`,
    "Check the host read proxy response format and try again.",
    { status: fallbackStatus },
  )
}

async function callServiceReadEndpoint(
  endpoint: string,
  request: ServiceReadRequest,
  options: ServiceReadOptions,
  isExplicitOverride = false,
): Promise<ServiceReadResult> {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return serviceReadFail("UNAVAILABLE", "the host read proxy endpoint is not a valid URL", "Configure a valid http:// or https:// read proxy URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return serviceReadFail("UNAVAILABLE", `the host read proxy endpoint uses unsupported scheme ${url.protocol}`, "Use http:// or https:// for the read proxy endpoint.")
  }
  const fetchImpl = options.fetch ?? globalThis.fetch
  const timeoutMs = request.timeoutMs ?? SERVICE_READ_DEFAULT_TIMEOUT_MS
  const timeoutController = new AbortController()
  const timer = setTimeout(() => timeoutController.abort(new Error("timeout")), timeoutMs)
  const signal =
    options.signal === undefined
      ? timeoutController.signal
      : AbortSignal.any([options.signal, timeoutController.signal])
  const env = options.env ?? process.env
  const brokerToken = sameOriginBrokerToken(
    env,
    SERVICE_READ_URL_ENV,
    SERVICE_READ_AUTH_ENV,
    url,
    options.brokerToken,
    isExplicitOverride,
  )
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
    ...traceHeaders(options),
  }
  if (brokerToken !== undefined) headers["authorization"] = `Bearer ${brokerToken}`
  try {
    const response = await fetchImpl(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify(request),
      redirect: "error",
      signal,
    })
    const retryAfterHeader = clampRetryAfter(response.headers.get("retry-after") ?? undefined)
    const text = await response.text().catch(() => "")
    let body: unknown = undefined
    if (text.trim() !== "") {
      try {
        body = JSON.parse(text) as unknown
      } catch {
        body = text
      }
    }
    return parseServiceReadPayload(body, request.service, request.method, response.status, retryAfterHeader)
  } catch (error) {
    if (options.signal?.aborted) {
      return serviceReadFail("UNAVAILABLE", `the serviceRead request for ${request.service}.${request.method} was cancelled`, "Try again.")
    }
    const detail = safeDetail(error)
    return serviceReadFail(
      "UNAVAILABLE",
      detail === "" ? "the host read proxy endpoint could not be reached" : `the host read proxy endpoint could not be reached: ${detail}`,
      "Check that the host read proxy is running, then try again.",
    )
  } finally {
    clearTimeout(timer)
  }
}

async function callServiceReadBridge(
  bridge: CallableServiceReadBridge,
  request: ServiceReadRequest,
): Promise<ServiceReadResult> {
  try {
    const raw = typeof bridge === "function" ? await bridge(request) : await bridge.serviceRead?.(request)
    return parseServiceReadPayload(raw, request.service, request.method)
  } catch (error) {
    const status = plain(error) && typeof error["status"] === "number" ? error["status"] : undefined
    const rawCode = plain(error) ? error["code"] : undefined
    const retryAfterSeconds = plain(error) ? clampRetryAfter(error["retryAfterSeconds"]) : undefined
    const code = classifyServiceReadCode(rawCode, status)
    return serviceReadFail(
      code,
      `host read proxy call failed for ${request.service}.${request.method}`,
      code === "RATE_LIMITED" ? "Retry after retryAfterSeconds." : "Check the host read proxy and try again.",
      { status, retryAfterSeconds },
    )
  }
}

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
export async function serviceRead(
  service: string,
  method: string,
  options: ServiceReadOptions = {},
): Promise<ServiceReadResult> {
  if (typeof service !== "string" || !CONNECTOR_KIND.test(service)) {
    return serviceReadFail("INPUT_INVALID", `service ${JSON.stringify(service)} is not valid`, "Pass a lowercase service identifier.")
  }
  if (typeof method !== "string" || !SERVICE_READ_METHOD_RE.test(method) || method.includes("..")) {
    return serviceReadFail("INPUT_INVALID", `method ${JSON.stringify(method)} is not valid`, "Pass an allow-listed read method name.")
  }
  const account = options.account === undefined ? DEFAULT_ALIAS : nonEmptyString(options.account)
  if (account === undefined || !isAlias(account)) {
    return serviceReadFail("INPUT_INVALID", `account ${JSON.stringify(options.account)} is not valid`, "Pass a lowercase account alias such as default or work.")
  }
  const checkedParams = parseServiceReadParams(options.params)
  if (!checkedParams.ok) return checkedParams
  const timeoutMs =
    options.timeoutMs === undefined
      ? undefined
      : Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? Math.min(SERVICE_READ_MAX_TIMEOUT_MS, Math.max(1, Math.trunc(options.timeoutMs)))
        : SERVICE_READ_DEFAULT_TIMEOUT_MS
  const request: ServiceReadRequest = {
    service,
    method,
    ...(checkedParams.value === undefined ? {} : { params: checkedParams.value }),
    ...(options.account === undefined ? {} : { account }),
    ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(options.traceparent === undefined ? {} : { traceparent: options.traceparent }),
    ...(options.tracestate === undefined ? {} : { tracestate: options.tracestate }),
  }

  // 1. Managed host HTTP read proxy.
  const explicitEndpoint = serviceReadExplicitEndpointOf(options, account)
  const env = options.env ?? process.env
  const endpoint = explicitEndpoint ?? nonEmptyString(env[SERVICE_READ_URL_ENV])
  if (endpoint !== undefined) {
    return callServiceReadEndpoint(endpoint, request, options, explicitEndpoint !== undefined)
  }

  // 2. Managed host neutral globalThis symbol bridge.
  const configuredSymbol = serviceReadSymbolOf(options, account)
  if (configuredSymbol !== undefined) {
    const bridge = readServiceReadBridge(configuredSymbol)
    if (bridge === undefined) {
      return serviceReadFail(
        "UNAVAILABLE",
        `the configured host serviceRead accessor is unavailable for ${service}`,
        "Check that the host registered its serviceRead bridge, then try again.",
      )
    }
    return callServiceReadBridge(bridge, request)
  }
  const defaultBridge = readServiceReadBridge(DEFAULT_SERVICE_READ_SYMBOL)
  if (defaultBridge !== undefined) {
    return callServiceReadBridge(defaultBridge, request)
  }
  const sharedBridge = readServiceReadBridge(DEFAULT_RESOURCE_TOKEN_SYMBOL)
  if (sharedBridge !== undefined && typeof sharedBridge !== "function" && typeof sharedBridge.serviceRead === "function") {
    return callServiceReadBridge(sharedBridge, request)
  }

  return serviceReadFail(
    "UNAVAILABLE",
    `no host serviceRead capability is configured for ${service}`,
    "Configure a host serviceRead endpoint or bridge before calling serviceRead.",
  )
}

/** Create a reusable `serviceRead` accessor bound to setup-time defaults. */
export function createServiceReadAccessor(defaults: ServiceReadOptions = {}): ServiceReadAccessor {
  return {
    read(service, method, callOptions = {}) {
      return serviceRead(service, method, { ...defaults, ...callOptions })
    },
  }
}
