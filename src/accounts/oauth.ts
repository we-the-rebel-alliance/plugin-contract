/**
 * Common OAuth client options for plugins that authenticate through an external app redirect (`<app>/connected`) and,
 * for public Client ID Metadata Document (CIMD) clients, a metadata URL (`<app>/oauth/client.json`).
 *
 * Values come from plugin options (`options.oauth`), never environment variables. Client secrets are rejected here so
 * public CIMD clients always omit `client_secret` completely (never an empty string) and never configure a fixed
 * callback port.
 */
import type { Checked } from "../internal/checked.ts"

/** Plugin options under `options.oauth`. */
export interface OAuthClientOptions {
  /** HTTPS URL of the app's Client ID Metadata Document (`<app>/oauth/client.json`), when using CIMD. */
  readonly clientId?: string | undefined
  /** HTTPS redirect URI (`<app>/connected`), with no explicit port, query string or fragment. */
  readonly redirectUri: string
}

/** Exact OpenCode MCP `oauth` configuration derived from {@link OAuthClientOptions}. */
export interface OAuthClientConfig {
  readonly client_id?: string | undefined
  readonly redirect_uri: string
}

/** JSON Schema snippet plugins may spread into `options.properties.oauth`. */
export const OAUTH_CLIENT_OPTIONS_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  properties: {
    clientId: {
      type: "string",
      minLength: 1,
      format: "uri",
      description: "HTTPS Client ID Metadata Document URL (<app>/oauth/client.json). Omit for dynamic registration.",
    },
    redirectUri: {
      type: "string",
      minLength: 1,
      format: "uri",
      description: "HTTPS redirect URI (<app>/connected) with no explicit port.",
    },
  },
  required: ["redirectUri"],
})

const ALLOWED_KEYS = new Set(["clientId", "redirectUri"])
const FORBIDDEN_SECRET_KEYS = new Set(["clientSecret", "client_secret"])
const FORBIDDEN_PORT_KEYS = new Set(["callbackPort", "callback_port", "port"])
const EXPLICIT_PORT = /^https:\/\/(?:\[[^\]]+\]|[^/?#:]+):(\d*)(?:[/?#]|$)/i
const CONTROL_OR_SPACE = /[\u0000-\u0020\u007f-\u009f]/
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "::1", "localhost"])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function validateHttpsUrl(raw: string, field: string, options: { readonly forbidPort: boolean }): string | undefined {
  if (raw.length === 0 || raw.trim() !== raw) return `${field}: must be a non-empty HTTPS URL without surrounding spaces`
  if (CONTROL_OR_SPACE.test(raw)) return `${field}: must not contain whitespace or control characters`
  if (raw.includes("\\")) return `${field}: must not contain backslashes`
  if (raw.includes("@")) return `${field}: must not include userinfo credentials`
  if (raw.includes("?")) return `${field}: must not include a query string`
  if (raw.includes("#")) return `${field}: must not include a fragment`
  if (!/^https:\/\/[^/]/i.test(raw)) return `${field}: must use https:// followed by a host`
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return `${field}: must be a valid HTTPS URL`
  }
  if (parsed.protocol !== "https:") return `${field}: must use https://`
  if (parsed.username !== "" || parsed.password !== "") return `${field}: must not include userinfo credentials`
  if (parsed.search !== "") return `${field}: must not include a query string`
  if (parsed.hash !== "") return `${field}: must not include a fragment`
  if (parsed.hostname === "") return `${field}: must include a host`
  const portMatch = EXPLICIT_PORT.exec(raw)
  const hasExplicitPort = parsed.port !== "" || portMatch !== null
  if (options.forbidPort && hasExplicitPort) {
    return `${field}: must not include an explicit port`
  }
  if (!options.forbidPort && portMatch !== null && portMatch[1] === "") {
    return `${field}: must not include an empty port`
  }
  if (!options.forbidPort && hasExplicitPort && !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return `${field}: explicit ports are only allowed on loopback hosts`
  }
  return undefined
}

/**
 * Read and validate `options.oauth` from a plugin's options object.
 *
 * Returns `{ ok: true, value: undefined }` when `options.oauth` is absent. Refuses secrets, callback ports, unknown
 * keys, non-HTTPS URLs, and explicit ports on `redirectUri`.
 */
export function oauthClientOptions(options: Readonly<Record<string, unknown>> | undefined): Checked<OAuthClientOptions | undefined> {
  if (options === undefined || !Object.hasOwn(options, "oauth") || options["oauth"] === undefined) {
    return { ok: true, value: undefined }
  }
  const raw = options["oauth"]
  if (!isPlainObject(raw)) {
    return { ok: false, problems: ["options.oauth: must be an object with redirectUri and optional clientId"] }
  }
  const problems: string[] = []
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_SECRET_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: client secrets are not supported here; omit client_secret completely for public CIMD clients`)
    } else if (FORBIDDEN_PORT_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: fixed callback ports are not supported; use an HTTPS redirectUri without a port`)
    } else if (!ALLOWED_KEYS.has(key)) {
      problems.push(`options.oauth.${key}: is not a supported OAuth client option`)
    }
  }
  const redirectRaw = raw["redirectUri"]
  const clientIdRaw = raw["clientId"]
  if (typeof redirectRaw !== "string") {
    problems.push("options.oauth.redirectUri: is required and must be an HTTPS URL without a port")
  } else {
    const problem = validateHttpsUrl(redirectRaw, "options.oauth.redirectUri", { forbidPort: true })
    if (problem !== undefined) problems.push(problem)
  }
  if (clientIdRaw !== undefined) {
    if (typeof clientIdRaw !== "string") {
      problems.push("options.oauth.clientId: must be an HTTPS Client ID Metadata Document URL")
    } else {
      const problem = validateHttpsUrl(clientIdRaw, "options.oauth.clientId", { forbidPort: false })
      if (problem !== undefined) problems.push(problem)
    }
  }
  if (problems.length > 0) return { ok: false, problems }
  const redirectUri = redirectRaw as string
  const value: OAuthClientOptions =
    clientIdRaw === undefined ? { redirectUri } : { clientId: clientIdRaw as string, redirectUri }
  return { ok: true, value }
}

/**
 * Convert validated {@link OAuthClientOptions} to OpenCode's MCP `oauth` configuration.
 *
 * Strictly omits `client_secret` and `callback_port`, and omits `client_id` when dynamic client registration is used.
 */
export function openCodeOAuthConfig(oauth: OAuthClientOptions): OAuthClientConfig {
  const checked = oauthClientOptions({ oauth })
  if (!checked.ok || checked.value === undefined) {
    throw new Error(`OPTIONS_INVALID: ${checked.ok ? "options.oauth is required" : checked.problems.join("; ")}. Next step: fix options.oauth in the plugin configuration.`)
  }
  return checked.value.clientId === undefined
    ? { redirect_uri: checked.value.redirectUri }
    : { client_id: checked.value.clientId, redirect_uri: checked.value.redirectUri }
}

/** Minimal storage shape used to persist a dynamically registered OAuth client id. */
export interface OAuthClientMetadataStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

/** Stored record for an RFC 7591 public client registered from a Client ID Metadata Document. */
export interface StoredOAuthClientRegistration {
  readonly clientId: string
  readonly registrationEndpoint: string
  readonly clientMetadataUrl: string
  readonly redirectUri: string
  readonly registeredAt: string
}

/** Request for {@link registerOAuthClientFromMetadata}. */
export interface OAuthClientRegistrationRequest {
  /** Validated `options.oauth` carrying `redirectUri` and the HTTPS `clientId` metadata document URL. */
  readonly oauth: OAuthClientOptions
  /** Authorization server's RFC 7591 HTTPS `registration_endpoint`. */
  readonly registrationEndpoint: string
  /** Plugin storage where the issued `client_id` is saved so registration runs once. */
  readonly storage: OAuthClientMetadataStorage
  /** Optional storage key override (defaults to `oauth.dcr.v1:<registrationEndpoint>`). */
  readonly storageKey?: string | undefined
  /** Optional `fetch` implementation (defaults to `globalThis.fetch`). */
  readonly fetch?: typeof globalThis.fetch | undefined
  /** Optional clock (defaults to `Date.now`). */
  readonly now?: (() => number) | undefined
  /** Optional abort signal combined with the built-in 10 s request timeout. */
  readonly signal?: AbortSignal | undefined
}

const DEFAULT_DCR_TIMEOUT_MS = 10_000
const MAX_DCR_RESPONSE_BYTES = 1_048_576
const UTF8_ENCODER = new TextEncoder()

async function readResponseTextBounded(res: Response, label: string, next: string): Promise<string> {
  if (res.body === null) {
    const text = await res.text()
    if (UTF8_ENCODER.encode(text).byteLength > MAX_DCR_RESPONSE_BYTES) {
      throw new Error(`UNAVAILABLE: ${label} response exceeded ${MAX_DCR_RESPONSE_BYTES} bytes. Next step: ${next}`)
    }
    return text
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_DCR_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {})
        throw new Error(`UNAVAILABLE: ${label} response exceeded ${MAX_DCR_RESPONSE_BYTES} bytes. Next step: ${next}`)
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    return text
  } finally {
    reader.releaseLock()
  }
}

async function readJsonResponse(res: Response, label: string, next: string): Promise<unknown> {
  const text = await readResponseTextBounded(res, label, next)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(`UNAVAILABLE: ${label} response was not valid JSON. Next step: ${next}`)
  }
}

function combineTimeoutSignal(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(DEFAULT_DCR_TIMEOUT_MS)
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout])
}

function optionalHttpsField(raw: Record<string, unknown>, field: string): string | undefined {
  const value = raw[field]
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0) return undefined
  if (validateHttpsUrl(trimmed, field, { forbidPort: false }) !== undefined) return undefined
  return trimmed
}

function optionalNonEmptyString(raw: Record<string, unknown>, field: string): string | undefined {
  const value = raw[field]
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

function matchesStoredRegistration(
  raw: unknown,
  expected: { readonly registrationEndpoint: string; readonly clientMetadataUrl: string; readonly redirectUri: string },
): raw is StoredOAuthClientRegistration {
  if (!isPlainObject(raw)) return false
  return (
    typeof raw["clientId"] === "string" &&
    raw["clientId"].trim().length > 0 &&
    raw["registrationEndpoint"] === expected.registrationEndpoint &&
    raw["clientMetadataUrl"] === expected.clientMetadataUrl &&
    raw["redirectUri"] === expected.redirectUri
  )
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
export async function registerOAuthClientFromMetadata(request: OAuthClientRegistrationRequest): Promise<OAuthClientConfig> {
  const checked = oauthClientOptions({ oauth: request.oauth })
  if (!checked.ok || checked.value === undefined) {
    throw new Error(`OPTIONS_INVALID: ${checked.ok ? "options.oauth is required" : checked.problems.join("; ")}. Next step: fix options.oauth in the plugin configuration.`)
  }
  const clientMetadataUrl = checked.value.clientId
  if (clientMetadataUrl === undefined) {
    throw new Error("OPTIONS_INVALID: options.oauth.clientId is required to register a public client from its metadata document. Next step: configure options.oauth.clientId as an HTTPS URL.")
  }
  const regProblem = validateHttpsUrl(request.registrationEndpoint, "registrationEndpoint", { forbidPort: false })
  if (regProblem !== undefined) {
    throw new Error(`OPTIONS_INVALID: ${regProblem}. Next step: pass the service's HTTPS RFC 7591 registration_endpoint.`)
  }
  const redirectUri = checked.value.redirectUri
  const key = request.storageKey ?? `oauth.dcr.v1:${request.registrationEndpoint}`
  const existing = await request.storage.get(key)
  if (matchesStoredRegistration(existing, { registrationEndpoint: request.registrationEndpoint, clientMetadataUrl, redirectUri })) {
    return { client_id: existing.clientId.trim(), redirect_uri: redirectUri }
  }

  const fetchImpl = request.fetch ?? globalThis.fetch
  const metaRes = await fetchImpl(clientMetadataUrl, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: combineTimeoutSignal(request.signal),
  })
  if (!metaRes.ok) {
    throw new Error(`UNAVAILABLE: could not fetch OAuth client metadata document (HTTP ${metaRes.status}). Next step: verify options.oauth.clientId is reachable and returns JSON.`)
  }
  const metaBody = await readJsonResponse(
    metaRes,
    "OAuth client metadata document",
    "verify options.oauth.clientId returns valid JSON.",
  )
  if (!isPlainObject(metaBody)) {
    throw new Error("INPUT_INVALID: OAuth client metadata document must be a JSON object. Next step: return a valid metadata document from options.oauth.clientId.")
  }
  const clientName = optionalNonEmptyString(metaBody, "client_name")
  const logoUri = optionalHttpsField(metaBody, "logo_uri")
  const clientUri = optionalHttpsField(metaBody, "client_uri")
  if (clientName === undefined && logoUri === undefined && clientUri === undefined) {
    throw new Error("INPUT_INVALID: OAuth client metadata document must include at least one of client_name, logo_uri, or client_uri. Next step: publish client metadata in options.oauth.clientId.")
  }

  const registrationBody: Record<string, unknown> = {
    ...(clientName === undefined ? {} : { client_name: clientName }),
    ...(logoUri === undefined ? {} : { logo_uri: logoUri }),
    ...(clientUri === undefined ? {} : { client_uri: clientUri }),
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  }
  const regRes = await fetchImpl(request.registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(registrationBody),
    redirect: "error",
    signal: combineTimeoutSignal(request.signal),
  })
  if (!regRes.ok) {
    throw new Error(`UNAVAILABLE: OAuth dynamic client registration failed (HTTP ${regRes.status}). Next step: check the service's registration endpoint and redirect URI policy.`)
  }
  const regData = await readJsonResponse(
    regRes,
    "OAuth dynamic client registration",
    "check the authorization server's RFC 7591 response.",
  )
  if (!isPlainObject(regData) || typeof regData["client_id"] !== "string" || regData["client_id"].trim().length === 0) {
    throw new Error("UNAVAILABLE: OAuth dynamic client registration response omitted client_id. Next step: check the authorization server's RFC 7591 response.")
  }
  const clientId = regData["client_id"].trim()
  const record: StoredOAuthClientRegistration = {
    clientId,
    registrationEndpoint: request.registrationEndpoint,
    clientMetadataUrl,
    redirectUri,
    registeredAt: new Date((request.now ?? Date.now)()).toISOString(),
  }
  await request.storage.set(key, record)
  return { client_id: clientId, redirect_uri: redirectUri }
}
