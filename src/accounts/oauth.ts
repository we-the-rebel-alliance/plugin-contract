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
