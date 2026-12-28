/**
 * Zero-dependency lazy-entry helpers so disconnected plugins cost near-zero cold start, RAM, prompt tokens, and
 * warm per-question latency while staying ordinary OpenCode plugins:
 *
 * - Listed in the catalogue with full sources/actions from `package.json`.
 * - `status` RPC answered straight from the small stub without importing `./plugin.js`.
 * - `via: "mcp"` servers registered with `disabled: true` (zero HTTP probes; `/api/integration` OAuth Connect works).
 * - `via: "integration"` entries registered with static OAuth methods whose `authorize()` wakes `./plugin.js`.
 * - Static `options.accounts` and dynamic `accounts.dynamic.v1` storage records both reload across restarts.
 * - Non-local plugins (unless `accountsRpc: false`) register `accounts_add` / `accounts_remove` with stub-level
 *   envelope validation, waking `./plugin.js` once and forwarding `(input, rpcContext)` on the same call.
 * - First connected account, credential event, `authorize()`, or account RPC wakes `./plugin.js` once:
 *   - While `real.setup()` runs, live MCP enables (`mcp.transform` / `mcp.reload`) are deferred behind `disabled: true`
 *     until `real.setup()` returns cleanly, so agent rules and the MCP guard are always installed before any MCP tool
 *     can run (even if a plugin calls `manager.sync()` before `register()`).
 *   - After `real.setup()` finishes, `ctx.mcp.reload()` re-runs the plugin's own transforms live with no stale
 *     wake-time snapshot transform left registered.
 *   - If `real.setup()` fails halfway, all partial registrations created during the failed wake are disposed in reverse
 *     order, the sleeping stubs are restored before `wakePromise` clears, and the next attempt starts cleanly.
 */

import type { Plugin } from "@opencode/plugin"

// Kept inline (matching src/accounts/dynamic.ts) so dist/lazy.js stays strictly zero-import.
const DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY = "accounts.dynamic.v1"

/** OpenCode 2.6.7 events that can signal an account connected or changed state. */
const WAKE_EVENT_TYPES = ["credential.updated", "credential.switched", "integration.updated", "mcp.status.changed"] as const

/** How a lazy plugin stores its credentials. */
export type LazyAccountVia = "mcp" | "integration" | "local"

/**
 * Which `options.oauth` fields a sleeping `via: "mcp"` plugin passes to OpenCode:
 * - `"none"`: forward `{}` (service uses its own built-in client).
 * - `"redirect"`: forward only `{ redirect_uri }` (dynamic client registration).
 * - `"client"`: forward `{ redirect_uri, client_id }` (Client ID Metadata Document URL + return address).
 */
export type LazyMcpOAuthMode = "none" | "redirect" | "client"

const VALID_MCP_OAUTH_MODES: readonly LazyMcpOAuthMode[] = ["none", "redirect", "client"]

/**
 * Subset of OpenCode 2.6.7 `Mcp.OAuthConfig` allowed in a sleeping `via: "mcp"` stub's static `oauth` block.
 * `client_secret` is intentionally disallowed so secrets are never embedded in generated stubs.
 * Any unknown field throws immediately during `createLazyEntry` and `buildLazyStubSource`, naming the field.
 */
export interface LazyMcpOAuthConfig {
  readonly client_id?: string | undefined
  readonly scope?: string | undefined
  readonly callback_port?: number | undefined
  readonly redirect_uri?: string | undefined
  readonly auth_server_metadata_url?: string | undefined
}

const KNOWN_MCP_OAUTH_KEYS = new Set([
  "client_id",
  "scope",
  "callback_port",
  "redirect_uri",
  "auth_server_metadata_url",
])

/** Subset of OpenCode 2.6.7 `Mcp.TimeoutConfig` allowed in a sleeping `via: "mcp"` stub (positive safe integers). */
export interface LazyMcpTimeoutConfig {
  readonly startup?: number | undefined
  readonly catalog?: number | undefined
  readonly execution?: number | undefined
}

const KNOWN_MCP_TIMEOUT_KEYS = new Set(["startup", "catalog", "execution"])

/** Optional environment variable names read as fallbacks for sleeping `via: "mcp"` OAuth fields. */
export interface LazyMcpOAuthEnv {
  readonly redirectUri?: string | undefined
  readonly callbackPort?: string | undefined
}

const KNOWN_MCP_OAUTH_ENV_KEYS = new Set(["redirectUri", "callbackPort"])
const ENV_VAR_NAME_RE = /^[A-Z_][A-Z0-9_]*$/
const WEBSEARCH_DEFAULT_RE = /^[a-z][a-z0-9-]{0,63}$/
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])
const CONTROL_OR_SPACE_RE = /[\u0000-\u0020\u007f-\u009f]/
const FORBIDDEN_OAUTH_SECRET_KEYS = ["clientSecret", "client_secret"] as const

const KNOWN_LAZY_SPEC_KEYS = new Set([
  "name",
  "title",
  "version",
  "hostRange",
  "testedHosts",
  "via",
  "mcpUrl",
  "mcpOAuth",
  "mcpOAuthConfig",
  "mcpOAuthEnv",
  "mcpHeaders",
  "timeout",
  "websearchDefault",
  "integrationMethods",
  "pluginEntry",
  "dynamicStorageKey",
  "accountsRpc",
])

/** Static integration method descriptor registered while a `via: "integration"` plugin sleeps (OpenCode 2.6.7 shape). */
export type LazyIntegrationMethod =
  | {
      readonly id: string
      readonly type: "oauth"
      readonly label: string
      readonly form?: readonly Record<string, unknown>[] | undefined
    }
  | {
      readonly type: "key"
      readonly label?: string | undefined
      readonly form?: readonly Record<string, unknown>[] | undefined
    }

/** Static metadata embedded in a plugin's small `dist/index.js` lazy entry. */
export interface LazyPluginSpec {
  readonly name: string
  readonly title: string
  readonly version: string
  readonly hostRange: string
  readonly testedHosts: readonly string[]
  readonly via: LazyAccountVia
  /** Remote MCP URL for `via: "mcp"` plugins. */
  readonly mcpUrl?: string | undefined
  /**
   * Required for `via: "mcp"`: which `options.oauth` fields the sleeping stub forwards to OpenCode (`"none"`,
   * `"redirect"`, or `"client"`). No silent default: omitting it throws in `createLazyEntry` and `buildLazyStubSource`.
   */
  readonly mcpOAuth?: LazyMcpOAuthMode | undefined
  /**
   * Optional static `oauth` block forwarded by sleeping `via: "mcp"` stubs (matching OpenCode 2.6.7 `Mcp.OAuthConfig`,
   * or `false` to disable OAuth). Runtime values derived from `options.oauth` via `mcpOAuth` fill `redirect_uri` and
   * `client_id` when not already pinned here. Unknown fields and `client_secret` throw immediately, naming the field.
   */
  readonly mcpOAuthConfig?: LazyMcpOAuthConfig | false | undefined
  /** Optional static headers for `via: "mcp"` plugins (never secrets). */
  readonly mcpHeaders?: Readonly<Record<string, string>> | undefined
  /**
   * Optional environment variable names (`redirectUri`, `callbackPort`) read as fallbacks when absent in
   * `options.accounts.<alias>.oauth` and `options.oauth` for `via: "mcp"` plugins.
   */
  readonly mcpOAuthEnv?: LazyMcpOAuthEnv | undefined
  /** Optional MCP timeout config (`startup`, `catalog`, `execution`, positive safe integers) for `via: "mcp"` plugins. */
  readonly timeout?: LazyMcpTimeoutConfig | undefined
  /** Optional default websearch provider ID set while sleeping only when `editor.default.get() === undefined`. */
  readonly websearchDefault?: string | undefined
  /** Optional static auth methods for `via: "integration"` plugins. */
  readonly integrationMethods?: readonly LazyIntegrationMethod[] | undefined
  /** Relative path to the real bundled plugin module (default `"./plugin.js"`). */
  readonly pluginEntry?: string | undefined
  /** Storage key for dynamic accounts (default `"accounts.dynamic.v1"`). */
  readonly dynamicStorageKey?: string | undefined
  /** Set `false` to omit `accounts_add` / `accounts_remove` from the sleeping stub (defaults to `via !== "local"`). */
  readonly accountsRpc?: boolean | undefined
}

/** Minimal plugin module shape loaded when a lazy entry wakes. */
export interface LazyPluginModule {
  readonly id?: string | undefined
  setup(context: unknown, ...extraArgs: unknown[]): Promise<(() => Promise<void> | void) | void> | (() => Promise<void> | void) | void
}

/**
 * Host context shape read by the lazy entry, checked at compile time against `@opencode/plugin` 2.6.7's
 * `Plugin.Context` without leaking `@opencode/plugin` imports into published declarations.
 */
export interface LazyEntryContext {
  readonly app?: { readonly version?: string | undefined } | undefined
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly storage?: { get(key: string): Promise<unknown> } | undefined
  readonly mcp?: {
    transform(callback: (editor: unknown) => void): Promise<{ dispose?(): Promise<void> | void } | unknown>
    reload?(): Promise<unknown> | unknown
    list?(): Promise<unknown>
  } | undefined
  readonly integration?: {
    transform(callback: (editor: unknown) => void): Promise<{ dispose?(): Promise<void> | void } | unknown>
    reload?(): Promise<unknown> | unknown
    list?(): Promise<unknown>
    readonly connection?: {
      active?(id: string): Promise<unknown>
    } | undefined
  } | undefined
  readonly agent?: {
    transform?(callback: (editor: unknown) => void): Promise<{ dispose?(): Promise<void> | void } | unknown>
  } | undefined
  readonly tool?: {
    transform?(callback: (editor: unknown) => void): Promise<{ dispose?(): Promise<void> | void } | unknown>
  } | undefined
  readonly skill?: {
    transform?(callback: unknown): Promise<{ dispose?(): Promise<void> | void } | unknown>
  } | undefined
  readonly permission?: {
    hook?(name: string, callback: unknown): Promise<{ dispose?(): Promise<void> | void } | unknown>
  } | undefined
  readonly websearch?: {
    transform?(callback: (editor: unknown) => void): Promise<{ dispose?(): Promise<void> | void } | unknown>
    reload?(): Promise<unknown> | unknown
  } | undefined
  readonly event?: {
    subscribe?(options?: {
      readonly types?: readonly ("credential.updated" | "credential.switched" | "integration.updated" | "mcp.status.changed")[]
      readonly signal?: AbortSignal
    }): AsyncIterable<{ readonly type: string }>
  } | undefined
  readonly rpc?: {
    register(definition: unknown, handlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>): Promise<{ dispose?(): Promise<void> | void } | unknown>
  } | undefined
}

/**
 * Compile-time proof that OpenCode 2.6.7's real `Plugin.Context` satisfies `LazyEntryContext` without putting
 * `@opencode/plugin` in the published `.d.ts` files (`npm run check:dist`).
 */
const hostContextIsLazyContext = (context: Plugin.Context): LazyEntryContext => context
void hostContextIsLazyContext

const ALIAS_RE = /^[a-z][a-z0-9]{0,31}$/
const ENVELOPE_OPT_KEYS = ["grant", "consumer", "traceparent", "tracestate"] as const
const ALLOWED_ENVELOPE_KEYS = new Set<string>(["sessionID", "input", ...ENVELOPE_OPT_KEYS])

const SHORTFALL_FIX_ENUM = Object.freeze(["sign_in", "settings", "provider_admin", "none"])

const FAILED_ERROR_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
    retryAfterSec: { type: "number", minimum: 0 },
    account: { type: "string", minLength: 1 },
    shortfall: {
      type: "object",
      properties: {
        what: { type: "string", minLength: 1 },
        fix: { type: "string", enum: SHORTFALL_FIX_ENUM },
        signIn: { type: "object", additionalProperties: true },
      },
      required: ["what", "fix"],
      additionalProperties: false,
    },
  },
  required: ["code", "next"],
  additionalProperties: false,
})

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isObjectLike(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function withStandardValidator(
  schema: Readonly<Record<string, unknown>>,
  validate: (value: unknown) => { readonly value: unknown } | { readonly issues: readonly { readonly message: string }[] },
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...schema }
  Object.defineProperty(out, "~standard", {
    enumerable: false,
    value: { version: 1, vendor: "plugin-contract", validate },
  })
  return out
}

function validateEnvelope(value: unknown, emptyInput: boolean): { readonly value: unknown } | { readonly issues: readonly { readonly message: string }[] } {
  if (!isPlainRecord(value)) return { issues: [{ message: "expected RPC envelope object" }] }
  const sessionID = value["sessionID"]
  if (typeof sessionID !== "string" || sessionID.length === 0) {
    return { issues: [{ message: "sessionID must be a non-empty string" }] }
  }
  const input = value["input"]
  if (!isPlainRecord(input)) {
    return { issues: [{ message: "input must be an object" }] }
  }
  for (const key of Object.keys(value)) {
    if (!ALLOWED_ENVELOPE_KEYS.has(key)) {
      return { issues: [{ message: `unexpected field "${key}" in RPC envelope` }] }
    }
  }
  for (const key of ENVELOPE_OPT_KEYS) {
    const v = value[key]
    if (v !== undefined && (typeof v !== "string" || v.length === 0)) {
      return { issues: [{ message: `${key} must be a non-empty string` }] }
    }
  }
  if (emptyInput && Object.keys(input).length > 0) {
    return { issues: [{ message: "status input must be empty" }] }
  }
  return { value }
}

function statusEnvelopeSchema(): Record<string, unknown> {
  return withStandardValidator(
    {
      type: "object",
      properties: {
        sessionID: { type: "string", minLength: 1 },
        input: { type: "object", properties: {}, additionalProperties: false },
        grant: { type: "string", minLength: 1 },
        consumer: { type: "string", minLength: 1 },
        traceparent: { type: "string", minLength: 1 },
        tracestate: { type: "string", minLength: 1 },
      },
      required: ["sessionID", "input"],
      additionalProperties: false,
    },
    (value) => validateEnvelope(value, true),
  )
}

function accountRpcEnvelopeSchema(): Record<string, unknown> {
  return withStandardValidator(
    {
      type: "object",
      properties: {
        sessionID: { type: "string", minLength: 1 },
        input: { type: "object", additionalProperties: true },
        grant: { type: "string", minLength: 1 },
        consumer: { type: "string", minLength: 1 },
        traceparent: { type: "string", minLength: 1 },
        tracestate: { type: "string", minLength: 1 },
      },
      required: ["sessionID", "input"],
      additionalProperties: false,
    },
    (value) => validateEnvelope(value, false),
  )
}

function objectOutputSchema(): Record<string, unknown> {
  return withStandardValidator({ type: "object" }, (value) =>
    isPlainRecord(value) ? { value } : { issues: [{ message: "expected object output" }] },
  )
}

function serverOrIntegrationName(pluginName: string, alias: string): string {
  return alias === "default" ? pluginName : `${pluginName}-${alias}`
}

function labelFor(title: string, alias: string): string {
  return alias === "default" ? title : `${title} (${alias})`
}

function validateMcpOAuthMode(spec: LazyPluginSpec): LazyMcpOAuthMode | undefined {
  if (spec.via === "mcp") {
    if (spec.mcpOAuth === undefined || !VALID_MCP_OAUTH_MODES.includes(spec.mcpOAuth)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuth is required for via: "mcp" plugins and must be "none", "redirect", or "client" (got ${JSON.stringify(spec.mcpOAuth)}). Choose the mode that matches what the awake plugin passes to OpenCode.`,
      )
    }
    return spec.mcpOAuth
  }
  if (spec.mcpOAuth !== undefined && !VALID_MCP_OAUTH_MODES.includes(spec.mcpOAuth)) {
    throw new Error(
      `LazyPluginSpec.mcpOAuth must be "none", "redirect", or "client" when provided (got ${JSON.stringify(spec.mcpOAuth)}).`,
    )
  }
  return spec.mcpOAuth
}

const UNSAFE_SPEC_KEYS = new Set(["__proto__", "constructor", "prototype"])

function assertSafeNestedObject(value: unknown, label: string): void {
  if (!isPlainRecord(value)) {
    throw new Error(`${label} must be a plain object.`)
  }
  const check = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) check(node[i], `${path}[${i}]`)
      return
    }
    if (!isPlainRecord(node)) return
    for (const key of Object.keys(node)) {
      if (UNSAFE_SPEC_KEYS.has(key)) {
        throw new Error(`${path} does not allow key ${JSON.stringify(key)}.`)
      }
      check(node[key], `${path}.${key}`)
    }
  }
  check(value, label)
}

function validateLazySpecKeys(spec: LazyPluginSpec): void {
  if (!isPlainRecord(spec)) {
    throw new Error("LazyPluginSpec must be a plain object.")
  }
  for (const key of Object.keys(spec)) {
    if (!KNOWN_LAZY_SPEC_KEYS.has(key)) {
      throw new Error(
        `LazyPluginSpec contains unsupported field ${JSON.stringify(key)}. Add support to plugin-contract/lazy before sleeping this plugin.`,
      )
    }
  }
  if (spec.via !== "mcp" && spec.via !== "integration") {
    throw new Error(`LazyPluginSpec.via must be "mcp" or "integration" (got ${JSON.stringify(spec.via)}).`)
  }
  if (spec.accountsRpc !== undefined && typeof spec.accountsRpc !== "boolean") {
    throw new Error(`LazyPluginSpec.accountsRpc must be a boolean when provided (got ${JSON.stringify(spec.accountsRpc)}).`)
  }
  if (spec.mcpHeaders !== undefined) {
    assertSafeNestedObject(spec.mcpHeaders, "LazyPluginSpec.mcpHeaders")
    for (const [k, v] of Object.entries(spec.mcpHeaders)) {
      if (typeof v !== "string") {
        throw new Error(`LazyPluginSpec.mcpHeaders.${k} must be a string (got ${JSON.stringify(v)}).`)
      }
    }
  }
  if (spec.integrationMethods !== undefined) {
    if (!Array.isArray(spec.integrationMethods)) {
      throw new Error("LazyPluginSpec.integrationMethods must be an array.")
    }
    for (let i = 0; i < spec.integrationMethods.length; i += 1) {
      assertSafeNestedObject(spec.integrationMethods[i], `LazyPluginSpec.integrationMethods[${i}]`)
    }
  }
}

function validateMcpOAuthConfig(
  spec: LazyPluginSpec,
  mcpOAuth: LazyMcpOAuthMode | undefined,
): LazyMcpOAuthConfig | false | undefined {
  const cfg = spec.mcpOAuthConfig
  if (cfg === undefined) return undefined
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.mcpOAuthConfig is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`)
  }
  if (cfg === false) {
    if (mcpOAuth !== "none") {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig: false requires mcpOAuth: "none" (got ${JSON.stringify(mcpOAuth)}).`,
      )
    }
    return false
  }
  if (!isPlainRecord(cfg)) {
    throw new Error("LazyPluginSpec.mcpOAuthConfig must be a plain object or false.")
  }
  const out: Record<string, string | number> = {}
  for (const key of Object.keys(cfg)) {
    if (key === "client_secret") {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig does not allow field "client_secret" because sleeping stubs must never embed secrets.`,
      )
    }
    if (!KNOWN_MCP_OAUTH_KEYS.has(key)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig contains unsupported field ${JSON.stringify(key)}. Add support to plugin-contract/lazy before sleeping this plugin.`,
      )
    }
    const value = cfg[key]
    if (value === undefined) continue
    if (key === "callback_port") {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) {
        throw new Error(
          `LazyPluginSpec.mcpOAuthConfig.callback_port must be an integer between 1 and 65535 (got ${JSON.stringify(value)}).`,
        )
      }
      out[key] = value
      continue
    }
    if (typeof value !== "string" || value.length === 0 || value.trim() !== value || /[\x00-\x1f\x7f]/.test(value)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthConfig.${key} must be a non-empty string with no leading or trailing whitespace or control characters (got ${JSON.stringify(value)}).`,
      )
    }
    out[key] = value
  }
  return out as LazyMcpOAuthConfig
}

function validateMcpTimeout(spec: LazyPluginSpec): LazyMcpTimeoutConfig | undefined {
  const timeout = spec.timeout
  if (timeout === undefined) return undefined
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.timeout is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`)
  }
  if (!isPlainRecord(timeout)) {
    throw new Error("LazyPluginSpec.timeout must be a plain object.")
  }
  const out: Record<string, number> = {}
  for (const key of Object.keys(timeout)) {
    if (!KNOWN_MCP_TIMEOUT_KEYS.has(key)) {
      throw new Error(`LazyPluginSpec.timeout contains unsupported field ${JSON.stringify(key)}.`)
    }
    const value = timeout[key]
    if (value === undefined) continue
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`LazyPluginSpec.timeout.${key} must be a positive safe integer (got ${JSON.stringify(value)}).`)
    }
    out[key] = value
  }
  return Object.keys(out).length > 0 ? (out as LazyMcpTimeoutConfig) : undefined
}

function validateMcpOAuthEnv(spec: LazyPluginSpec): LazyMcpOAuthEnv | undefined {
  const envSpec = spec.mcpOAuthEnv
  if (envSpec === undefined) return undefined
  if (spec.via !== "mcp") {
    throw new Error(`LazyPluginSpec.mcpOAuthEnv is only valid for via: "mcp" plugins (got via: ${JSON.stringify(spec.via)}).`)
  }
  if (!isPlainRecord(envSpec)) {
    throw new Error("LazyPluginSpec.mcpOAuthEnv must be a plain object.")
  }
  const out: Record<string, string> = {}
  for (const key of Object.keys(envSpec)) {
    if (!KNOWN_MCP_OAUTH_ENV_KEYS.has(key)) {
      throw new Error(`LazyPluginSpec.mcpOAuthEnv contains unsupported field ${JSON.stringify(key)}.`)
    }
    const value = envSpec[key]
    if (value === undefined) continue
    if (typeof value !== "string" || !ENV_VAR_NAME_RE.test(value)) {
      throw new Error(
        `LazyPluginSpec.mcpOAuthEnv.${key} must be a valid environment variable name matching /^[A-Z_][A-Z0-9_]*$/ (got ${JSON.stringify(value)}).`,
      )
    }
    out[key] = value
  }
  return Object.keys(out).length > 0 ? (out as LazyMcpOAuthEnv) : undefined
}

function validateWebsearchDefault(spec: LazyPluginSpec): string | undefined {
  const value = spec.websearchDefault
  if (value === undefined) return undefined
  if (typeof value !== "string" || !WEBSEARCH_DEFAULT_RE.test(value)) {
    throw new Error(
      `LazyPluginSpec.websearchDefault must match /^[a-z][a-z0-9-]{0,63}$/ (got ${JSON.stringify(value)}).`,
    )
  }
  return value
}

function assertNoOAuthSecret(raw: unknown, label: string): void {
  if (!isPlainRecord(raw)) return
  for (const key of FORBIDDEN_OAUTH_SECRET_KEYS) {
    if (Object.hasOwn(raw, key) && raw[key] !== undefined) {
      throw new Error(
        `OPTIONS_INVALID: ${label}.${key} is forbidden in sleeping stubs because secrets must never be forwarded.`,
      )
    }
  }
}

function isValidRedirectUri(raw: string): boolean {
  if (raw.length === 0 || raw.trim() !== raw) return false
  if (CONTROL_OR_SPACE_RE.test(raw) || raw.includes("\\") || raw.includes("@") || raw.includes("?") || raw.includes("#")) {
    return false
  }
  if (!/^https?:\/\/[^/]/i.test(raw)) return false
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return false
  }
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "" || parsed.hostname === "") {
    return false
  }
  if (parsed.protocol === "https:") return true
  if (parsed.protocol === "http:") return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  return false
}

function readEnvString(name: string | undefined): string | undefined {
  if (name === undefined) return undefined
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  if (!env) return undefined
  const raw = env[name]
  return typeof raw === "string" && raw.length > 0 ? raw : undefined
}

function parseEnvPort(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d+$/.test(raw)) return undefined
  const port = Number(raw)
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : undefined
}

function oauthFromOptions(
  options: Readonly<Record<string, unknown>> | undefined,
  alias: string,
  mode: LazyMcpOAuthMode | undefined,
  staticConfig: LazyMcpOAuthConfig | false | undefined,
  envSpec: LazyMcpOAuthEnv | undefined,
): Record<string, string | number> | false {
  const topOauth = options?.["oauth"]
  assertNoOAuthSecret(topOauth, "options.oauth")
  const accounts = options?.["accounts"]
  const aliasEntry = isPlainRecord(accounts) && Object.hasOwn(accounts, alias) ? accounts[alias] : undefined
  const aliasOauth = isPlainRecord(aliasEntry) ? aliasEntry["oauth"] : undefined
  assertNoOAuthSecret(aliasOauth, `options.accounts.${alias}.oauth`)
  if (staticConfig === false) return false
  const out: Record<string, string | number> = {}
  const pickField = (key: string): unknown => {
    if (isPlainRecord(aliasOauth) && Object.hasOwn(aliasOauth, key) && aliasOauth[key] !== undefined) {
      return aliasOauth[key]
    }
    if (isPlainRecord(topOauth) && Object.hasOwn(topOauth, key) && topOauth[key] !== undefined) {
      return topOauth[key]
    }
    return undefined
  }
  if (mode !== "none" && mode !== undefined) {
    const redirectCandidate = pickField("redirectUri")
    const redirectUri = redirectCandidate !== undefined ? redirectCandidate : readEnvString(envSpec?.redirectUri)
    if (typeof redirectUri === "string" && isValidRedirectUri(redirectUri)) out["redirect_uri"] = redirectUri
    const portCandidate = pickField("callbackPort")
    const port = portCandidate !== undefined ? portCandidate : parseEnvPort(readEnvString(envSpec?.callbackPort))
    if (typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535) {
      out["callback_port"] = port
    }
    if (mode === "client") {
      const clientId = pickField("clientId")
      if (typeof clientId === "string" && clientId.startsWith("https://")) out["client_id"] = clientId
    }
  }
  if (staticConfig !== undefined) {
    for (const [k, v] of Object.entries(staticConfig)) {
      if (v !== undefined) out[k] = v
    }
  }
  return out
}

function unwrapList(raw: unknown): readonly Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw as readonly Record<string, unknown>[]
  if (isObjectLike(raw) && Array.isArray(raw["data"])) return raw["data"] as readonly Record<string, unknown>[]
  return []
}

async function activeAliases(ctx: LazyEntryContext, storageKey: string): Promise<readonly string[]> {
  const found = new Set<string>()
  const opts = ctx.options?.["accounts"]
  if (isPlainRecord(opts)) {
    for (const key of Object.keys(opts)) {
      if (ALIAS_RE.test(key)) found.add(key)
    }
  }
  if (found.size === 0) found.add("default")
  try {
    const stored = await ctx.storage?.get(storageKey)
    if (Array.isArray(stored)) {
      for (const entry of stored) {
        const alias = isPlainRecord(entry) ? entry["alias"] : undefined
        if (typeof alias === "string" && ALIAS_RE.test(alias)) found.add(alias)
      }
    }
  } catch {
    // Missing or unreadable storage falls back to static/default aliases.
  }
  return [...found]
}

async function isActiveConnection(ctx: LazyEntryContext, id: string): Promise<boolean> {
  const active = ctx.integration?.connection?.active
  if (typeof active !== "function") return false
  try {
    const res = await active.call(ctx.integration?.connection, id)
    if (res === undefined || res === null || res === false) return false
    if (typeof res === "object" && "ok" in res && (res as { ok?: unknown }).ok === false) return false
    return true
  } catch {
    return false
  }
}

async function hasAnyConnectedAccount(ctx: LazyEntryContext, spec: LazyPluginSpec, aliases: readonly string[]): Promise<boolean> {
  if (spec.via === "local") return false
  const names = new Set(aliases.map((alias) => serverOrIntegrationName(spec.name, alias)))
  if (spec.via === "integration") {
    for (const id of names) {
      if (await isActiveConnection(ctx, id)) return true
    }
    return false
  }
  try {
    const listed = unwrapList(await ctx.integration?.list?.())
    for (const item of listed) {
      if (!isPlainRecord(item)) continue
      const id = item["id"]
      const itemName = item["name"]
      if (typeof id === "string" && typeof itemName === "string" && names.has(itemName)) {
        if (await isActiveConnection(ctx, id)) return true
      }
    }
  } catch {
    // Stay dormant if host integration listing is unavailable at setup.
  }
  return false
}

async function disposeHandle(handle: unknown): Promise<void> {
  try {
    if (typeof handle === "function") await (handle as () => Promise<void> | void)()
    else if (typeof handle === "object" && handle !== null && typeof (handle as { dispose?: unknown }).dispose === "function") {
      await (handle as { dispose(): Promise<void> | void }).dispose()
    }
  } catch {
    // Best-effort teardown of stub or rolled-back handles.
  }
}

function defaultExportOf(mod: unknown): LazyPluginModule {
  const candidate = (typeof mod === "object" && mod !== null && "default" in mod ? (mod as { default: unknown }).default : mod) as LazyPluginModule | undefined
  if (!candidate || typeof candidate.setup !== "function") {
    throw new Error("LAZY_ENTRY_INVALID: real plugin module has no setup(ctx) export")
  }
  return candidate
}

function dormantMcpConfig(config: unknown): Record<string, unknown> {
  if (!isPlainRecord(config)) return { disabled: true }
  const { enabled: _enabled, ...rest } = config
  return { ...rest, disabled: true }
}

function isLiveMcpConfig(config: unknown): config is Record<string, unknown> {
  return isPlainRecord(config) && config["disabled"] !== true && config["enabled"] !== false
}

function validateRelativePluginEntry(entry: string): string {
  const reject = () => {
    throw new Error(`OPTIONS_INVALID: pluginEntry "${entry}" must be a relative "./" path without traversal, encoding, query, fragment, or URL scheme`)
  }
  if (
    !entry.startsWith("./") ||
    entry.length <= 2 ||
    entry.trim() !== entry ||
    entry.startsWith(".//") ||
    entry.includes("://") ||
    entry.includes("\\") ||
    // eslint-disable-next-line no-control-regex
    /[\x00-\x1f\x7f]/.test(entry) ||
    entry.includes("%") ||
    entry.includes("?") ||
    entry.includes("#")
  ) {
    reject()
  }
  const segments = entry.slice(2).split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    reject()
  }
  const resolved = new URL(entry, "file:///pkg/")
  if (
    resolved.protocol !== "file:" ||
    !resolved.pathname.startsWith("/pkg/") ||
    resolved.pathname.length <= 5 ||
    resolved.search !== "" ||
    resolved.hash !== ""
  ) {
    reject()
  }
  return entry
}

function createWakeContext(
  ctx: LazyEntryContext,
  pluginName: string,
  onRpcHandlers: (handlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>) => void,
  onAuthorize: (key: string, fn: (answer: unknown) => Promise<unknown>) => void,
): {
  readonly wakeCtx: LazyEntryContext
  readonly trackDispose: (handle: unknown) => void
  readonly rollback: () => Promise<void>
  readonly finalizeMcp: () => Promise<void>
} {
  const wakeHandles: unknown[] = []
  const pendingMcpEnables = new Set<string>()
  let pendingMcpReload = false
  let pendingIntegrationReload = false
  let waking = true

  const track = async <T>(promise: Promise<T> | T): Promise<T> => {
    const handle = await promise
    wakeHandles.push(handle)
    return handle
  }

  const wrapMethod = <T extends object>(obj: T | undefined, method: string, custom?: (orig: Function) => Function): T | undefined => {
    if (obj === undefined || typeof (obj as Record<string, unknown>)[method] !== "function") return obj
    const orig = ((obj as Record<string, unknown>)[method] as Function).bind(obj)
    return new Proxy(obj, {
      get(target, prop) {
        if (prop === method) return custom ? custom(orig) : (...args: unknown[]) => track(orig(...args))
        const value = Reflect.get(target, prop, target)
        return typeof value === "function" ? value.bind(target) : value
      },
    })
  }

  const wrappedMcp = ctx.mcp
    ? new Proxy(ctx.mcp, {
        get(target, prop) {
          if (prop === "transform") {
            return (callback: (editor: unknown) => void) =>
              track(
                target.transform((rawEditor: unknown) => {
                  if (!waking) return callback(rawEditor)
                  const editor = rawEditor as Record<string, unknown>
                  const proxyEditor = new Proxy(editor, {
                    get(edTarget, edProp) {
                      if (edProp === "set") {
                        return (name: string, config: unknown) => {
                          if (isLiveMcpConfig(config)) pendingMcpEnables.add(name)
                          else pendingMcpEnables.delete(name)
                          return (edTarget["set"] as Function).call(edTarget, name, dormantMcpConfig(config))
                        }
                      }
                      if (edProp === "remove") {
                        return (name: string) => {
                          pendingMcpEnables.delete(name)
                          return (edTarget["remove"] as Function).call(edTarget, name)
                        }
                      }
                      const v = Reflect.get(edTarget, edProp, edTarget)
                      return typeof v === "function" ? v.bind(edTarget) : v
                    },
                  })
                  return callback(proxyEditor)
                }),
              )
          }
          if (prop === "reload") {
            return async () => {
              if (waking) {
                pendingMcpReload = true
                return undefined
              }
              return typeof target.reload === "function" ? target.reload() : undefined
            }
          }
          const value = Reflect.get(target, prop, target)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    : undefined

  const wrappedIntegration = ctx.integration
    ? new Proxy(ctx.integration, {
        get(target, prop) {
          if (prop === "transform") {
            return (callback: (editor: unknown) => void) => {
              if (waking) pendingIntegrationReload = true
              return track(
                target.transform((rawEditor) => {
                  const editor = rawEditor as Record<string, unknown>
                  const proxyEditor = new Proxy(editor, {
                    get(edTarget, edProp) {
                      if (edProp === "method" && isObjectLike(edTarget["method"])) {
                        const methodObj = edTarget["method"]
                        return new Proxy(methodObj, {
                          get(mt, mk) {
                            if (mk === "update" && typeof mt["update"] === "function") {
                              return (input: unknown) => {
                                if (
                                  isPlainRecord(input) &&
                                  typeof input["integrationID"] === "string" &&
                                  isPlainRecord(input["method"]) &&
                                  input["method"]["type"] === "oauth" &&
                                  typeof input["method"]["id"] === "string" &&
                                  typeof input["authorize"] === "function"
                                ) {
                                  onAuthorize(
                                    `${input["integrationID"]}\0${input["method"]["id"]}`,
                                    input["authorize"] as (answer: unknown) => Promise<unknown>,
                                  )
                                }
                                return (mt["update"] as Function).call(mt, input)
                              }
                            }
                            const mv = Reflect.get(mt, mk, mt)
                            return typeof mv === "function" ? mv.bind(mt) : mv
                          },
                        })
                      }
                      const v = Reflect.get(edTarget, edProp, edTarget)
                      return typeof v === "function" ? v.bind(edTarget) : v
                    },
                  })
                  return callback(proxyEditor)
                }),
              )
            }
          }
          const value = Reflect.get(target, prop, target)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    : undefined
  const wrappedAgent = wrapMethod(ctx.agent, "transform")
  const wrappedTool = wrapMethod(ctx.tool, "transform")
  const wrappedSkill = wrapMethod(ctx.skill, "transform")
  const wrappedPermission = wrapMethod(ctx.permission, "hook")
  const wrappedWebsearch = wrapMethod(ctx.websearch, "transform")
  const wrappedRpc = wrapMethod(
    ctx.rpc,
    "register",
    (orig) => async (def: unknown, handlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>) => {
      const handle = await track(orig(def, handlers))
      const defId = isPlainRecord(def) ? def["id"] : undefined
      if (defId === pluginName && isPlainRecord(handlers)) {
        onRpcHandlers(handlers as Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>>)
      }
      return handle
    },
  )

  const wakeCtx = new Proxy(ctx, {
    get(target, prop) {
      if (prop === "mcp") return wrappedMcp
      if (prop === "integration") return wrappedIntegration
      if (prop === "agent") return wrappedAgent
      if (prop === "tool") return wrappedTool
      if (prop === "skill") return wrappedSkill
      if (prop === "permission") return wrappedPermission
      if (prop === "websearch") return wrappedWebsearch
      if (prop === "rpc") return wrappedRpc
      const value = Reflect.get(target, prop, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })

  return {
    wakeCtx,
    trackDispose: (handle: unknown) => wakeHandles.push(handle),
    async rollback() {
      waking = false
      pendingMcpEnables.clear()
      pendingMcpReload = false
      pendingIntegrationReload = false
      while (wakeHandles.length > 0) {
        await disposeHandle(wakeHandles.pop())
      }
    },
    async finalizeMcp() {
      waking = false
      const needsMcpReload = pendingMcpReload || pendingMcpEnables.size > 0
      const needsIntegrationReload = pendingIntegrationReload
      pendingMcpEnables.clear()
      pendingMcpReload = false
      pendingIntegrationReload = false
      if (needsIntegrationReload && typeof ctx.integration?.reload === "function") {
        await ctx.integration.reload()
      }
      // OpenCode 2.6.7 batches State.notify() inside CurrentBatch; calling list() forces State.get() so captured
      // real authorize() callbacks are populated before a sleeping stub's authorize() resumes.
      if (needsIntegrationReload && typeof ctx.integration?.list === "function") {
        await ctx.integration.list()
      }
      if (needsMcpReload && typeof ctx.mcp?.reload === "function") {
        await ctx.mcp.reload()
      }
    },
  }
}

function rpcFailedError(rawContext: unknown, code: string, message: string, next: string): unknown {
  const errFn = isObjectLike(rawContext) ? rawContext["error"] : undefined
  if (typeof errFn === "function") {
    return (errFn as Function).call(rawContext, "failed", message, { code, next })
  }
  throw new Error(`${code}: ${message} Next step: ${next}`)
}

/**
 * Create a lightweight plugin entry that keeps `./plugin.js` unloaded until an account is connected, a sign-in
 * starts, or a non-`status` RPC runs. Defers live MCP activation until `real.setup()` finishes and rolls back
 * partial registrations back to the sleeping state if `real.setup()` fails halfway.
 */
export function createLazyEntry(
  spec: LazyPluginSpec,
  load: () => Promise<LazyPluginModule | { readonly default: LazyPluginModule }>,
): LazyPluginModule {
  validateLazySpecKeys(spec)
  const mcpOAuth = validateMcpOAuthMode(spec)
  const mcpOAuthConfig = validateMcpOAuthConfig(spec, mcpOAuth)
  const mcpOAuthEnv = validateMcpOAuthEnv(spec)
  const timeout = validateMcpTimeout(spec)
  const websearchDefault = validateWebsearchDefault(spec)
  const storageKey = spec.dynamicStorageKey ?? DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY
  const exposeAccountsRpc = spec.accountsRpc ?? spec.via !== "local"
  return {
    id: spec.name,
    async setup(rawContext: unknown, ...extraArgs: unknown[]) {
      const ctx = rawContext as LazyEntryContext
      const aliases = await activeAliases(ctx, storageKey)
      let realDispose: (() => Promise<void> | void) | undefined
      let realRpcHandlers: Readonly<Record<string, (input: unknown, context?: unknown) => Promise<unknown>>> | undefined
      const realAuthorize = new Map<string, (answer: unknown) => Promise<unknown>>()
      let wakePromise: Promise<void> | undefined
      let disposed = false
      const stubs: unknown[] = []

      const disposeStubs = async () => {
        while (stubs.length > 0) {
          await disposeHandle(stubs.pop())
        }
      }

      const installStubs = async () => {
        if (disposed || stubs.length > 0) return
        const pushOrDispose = async (handle: unknown): Promise<boolean> => {
          if (disposed) {
            await disposeHandle(handle)
            return false
          }
          stubs.push(handle)
          return true
        }
        try {
          if (spec.via === "mcp" && spec.mcpUrl && ctx.mcp) {
            const oauthByAlias = new Map<string, Record<string, string | number> | false>()
            for (const alias of aliases) {
              oauthByAlias.set(alias, oauthFromOptions(ctx.options, alias, mcpOAuth, mcpOAuthConfig, mcpOAuthEnv))
            }
            const handle = await ctx.mcp.transform((rawEditor) => {
              const editor = rawEditor as {
                get?(name: string): unknown
                set(name: string, config: Record<string, unknown>): void
              }
              for (const alias of aliases) {
                const name = serverOrIntegrationName(spec.name, alias)
                // Preserve pre-existing adopted or conflicting MCP entries while sleeping.
                if (typeof editor.get === "function" && editor.get(name) !== undefined) continue
                const cfg: Record<string, unknown> = {
                  type: "remote",
                  url: spec.mcpUrl,
                  oauth: oauthByAlias.get(alias),
                  disabled: true,
                  ...(spec.mcpHeaders ? { headers: spec.mcpHeaders } : {}),
                  ...(timeout !== undefined ? { timeout: { ...timeout } } : {}),
                }
                editor.set(name, cfg)
              }
            })
            if (!(await pushOrDispose(handle))) return
          } else if (spec.via === "integration" && ctx.integration) {
            const methods = spec.integrationMethods ?? [{ id: "oauth", type: "oauth" as const, label: spec.title }]
            const handle = await ctx.integration.transform((rawEditor) => {
              const editor = rawEditor as {
                update(id: string, fn: (item: { id: string; name: string }) => void): void
                method: { update(input: Record<string, unknown>): void }
              }
              for (const alias of aliases) {
                const id = serverOrIntegrationName(spec.name, alias)
                editor.update(id, (item) => {
                  item.name = labelFor(spec.title, alias)
                })
                for (const method of methods) {
                  if (method.type === "key") {
                    editor.method.update({
                      integrationID: id,
                      method: {
                        type: "key",
                        ...(method.label === undefined ? {} : { label: method.label }),
                        ...(method.form === undefined ? {} : { form: method.form }),
                      },
                    })
                    continue
                  }
                  const methodKey = `${id}\0${method.id}`
                  editor.method.update({
                    integrationID: id,
                    method: {
                      id: method.id,
                      type: "oauth",
                      label: method.label,
                      ...(method.form === undefined ? {} : { form: method.form }),
                    },
                    async authorize(answer: unknown) {
                      await wake()
                      if (disposed) {
                        throw new Error(`UNAVAILABLE: ${spec.title} has been stopped.`)
                      }
                      const realFn = realAuthorize.get(methodKey)
                      if (typeof realFn !== "function") {
                        throw new Error(`UNSUPPORTED: ${spec.title} did not register oauth method "${method.id}" for "${id}".`)
                      }
                      return realFn(answer)
                    },
                  })
                }
              }
            })
            if (!(await pushOrDispose(handle))) return
          }

          if (websearchDefault !== undefined && typeof ctx.websearch?.transform === "function") {
            const wsHandle = await ctx.websearch.transform((rawEditor) => {
              const editor = rawEditor as { default?: { get?(): unknown; set?(selection: string | false): void } }
              if (typeof editor.default?.get === "function" && typeof editor.default?.set === "function") {
                if (editor.default.get() === undefined) editor.default.set(websearchDefault)
              }
            })
            if (!(await pushOrDispose(wsHandle))) return
          }

          if (ctx.rpc) {
            const version = ctx.app?.version ?? "unknown"
            const tested = spec.testedHosts.includes(version) ? [version] : []
            const forwardAccountCall = (methodName: "accounts_add" | "accounts_remove") => async (rawInput: unknown, rawContext?: unknown) => {
              if (disposed) {
                return rpcFailedError(rawContext, "UNAVAILABLE", `${spec.name} is disposed.`, `Reload ${spec.name} before calling ${methodName}.`)
              }
              const validated = validateEnvelope(rawInput, false)
              if ("issues" in validated) {
                return rpcFailedError(rawContext, "INPUT_INVALID", validated.issues[0]?.message ?? "invalid RPC envelope", `Pass a valid RPC envelope to ${methodName}.`)
              }
              await wake()
              if (disposed) {
                return rpcFailedError(rawContext, "UNAVAILABLE", `${spec.name} is disposed.`, `Reload ${spec.name} before calling ${methodName}.`)
              }
              const target = realRpcHandlers?.[methodName]
              if (typeof target !== "function") {
                return rpcFailedError(
                  rawContext,
                  "UNSUPPORTED",
                  `${spec.name} does not declare ${methodName}.`,
                  `Upgrade ${spec.name} or omit ${methodName} for plugins without dynamic account management.`,
                )
              }
              return target(rawInput, rawContext)
            }
            const methods: Record<string, unknown> = {
              status: {
                input: statusEnvelopeSchema(),
                output: objectOutputSchema(),
                errors: { failed: FAILED_ERROR_SCHEMA },
              },
            }
            const handlers: Record<string, (input: unknown, context?: unknown) => Promise<unknown>> = {
              status: async () => ({
                name: spec.name,
                version: spec.version,
                state: "needs_sign_in",
                host: { version, range: spec.hostRange, tested },
                accounts: aliases.map((alias) => ({
                  alias,
                  state: "needs_sign_in",
                  ...(spec.via === "mcp"
                    ? { server: serverOrIntegrationName(spec.name, alias) }
                    : spec.via === "integration"
                      ? { integrationID: serverOrIntegrationName(spec.name, alias) }
                      : {}),
                  reason: "Not signed in yet.",
                })),
                unguardedAgents: [],
                nextStep: `Connect an account for ${spec.title} to enable it.`,
              }),
            }
            if (exposeAccountsRpc) {
              const acctMethod = {
                input: accountRpcEnvelopeSchema(),
                output: objectOutputSchema(),
                errors: { failed: FAILED_ERROR_SCHEMA },
              }
              methods["accounts_add"] = acctMethod
              methods["accounts_remove"] = acctMethod
              handlers["accounts_add"] = forwardAccountCall("accounts_add")
              handlers["accounts_remove"] = forwardAccountCall("accounts_remove")
            }
            const rpcHandle = await ctx.rpc.register({ id: spec.name, methods, events: {} }, handlers)
            if (!(await pushOrDispose(rpcHandle))) return
          }

          if (spec.via !== "local" && typeof ctx.event?.subscribe === "function") {
            const controller = new AbortController()
            if (!(await pushOrDispose(() => controller.abort()))) return
            void (async () => {
              let checking = false
              try {
                const stream = ctx.event!.subscribe!({ types: [...WAKE_EVENT_TYPES], signal: controller.signal })
                for await (const _rawEvent of stream) {
                  if (controller.signal.aborted || disposed || wakePromise !== undefined) return
                  if (checking) continue
                  checking = true
                  try {
                    if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
                      await wake().catch(() => {})
                      if (controller.signal.aborted || disposed || realDispose !== undefined || wakePromise !== undefined) return
                    }
                  } finally {
                    checking = false
                  }
                }
              } catch {
                // Stream aborted on wake/dispose or unavailable on host.
              }
            })()
          }
        } catch (error) {
          await disposeStubs()
          throw error
        }
      }

      const wake = (restoreStubs = true): Promise<void> => {
        if (disposed) return Promise.resolve()
        if (wakePromise !== undefined) return wakePromise
        const current = (async () => {
          const real = defaultExportOf(await load())
          if (disposed) return
          await disposeStubs()
          if (disposed) return
          realAuthorize.clear()
          const guard = createWakeContext(
            ctx,
            spec.name,
            (handlers) => {
              realRpcHandlers = handlers
            },
            (key, fn) => {
              realAuthorize.set(key, fn)
            },
          )
          try {
            const stop = await real.setup(guard.wakeCtx, ...extraArgs)
            if (typeof stop === "function") guard.trackDispose(stop)
            if (disposed) {
              await guard.rollback()
              realRpcHandlers = undefined
              realAuthorize.clear()
              return
            }
            await guard.finalizeMcp()
            if (disposed) {
              await guard.rollback()
              realRpcHandlers = undefined
              realAuthorize.clear()
              return
            }
            if (typeof stop === "function") realDispose = stop
          } catch (error) {
            await guard.rollback()
            realRpcHandlers = undefined
            realAuthorize.clear()
            realDispose = undefined
            if (restoreStubs && !disposed) await installStubs()
            throw error
          }
        })().catch((error) => {
          if (wakePromise === current) wakePromise = undefined
          throw error
        })
        wakePromise = current
        return current
      }

      if (await hasAnyConnectedAccount(ctx, spec, aliases)) {
        await wake(false)
      } else {
        await installStubs()
        // For via: "mcp", OpenCode only registers the mcp_<hash> integration after mcp.transform() runs, so re-check
        // once the stub is installed (this never probes the remote server; connection.active reads local state only).
        if (spec.via === "mcp" && !disposed && (await hasAnyConnectedAccount(ctx, spec, aliases))) {
          await wake(false)
        }
      }

      return async () => {
        disposed = true
        realRpcHandlers = undefined
        realAuthorize.clear()
        await disposeStubs()
        await disposeHandle(realDispose)
        realDispose = undefined
      }
    },
  }
}

/**
 * Emit a standalone, zero-import ESM module string suitable for writing directly as a plugin's `dist/index.js`
 * (with its original bundle moved to `dist/plugin.js`).
 */
export function buildLazyStubSource(spec: LazyPluginSpec): string {
  validateLazySpecKeys(spec)
  const mcpOAuth = validateMcpOAuthMode(spec)
  const mcpOAuthConfig = validateMcpOAuthConfig(spec, mcpOAuth)
  const mcpOAuthEnv = validateMcpOAuthEnv(spec)
  const timeout = validateMcpTimeout(spec)
  const websearchDefault = validateWebsearchDefault(spec)
  const entry = validateRelativePluginEntry(spec.pluginEntry ?? "./plugin.js")
  const storageKey = spec.dynamicStorageKey ?? DEFAULT_DYNAMIC_ACCOUNTS_STORAGE_KEY
  const exposeAccountsRpc = spec.accountsRpc ?? spec.via !== "local"
  const embedded = {
    name: spec.name,
    title: spec.title,
    version: spec.version,
    hostRange: spec.hostRange,
    testedHosts: [...spec.testedHosts],
    via: spec.via,
    accountsRpc: exposeAccountsRpc,
    ...(spec.mcpUrl === undefined ? {} : { mcpUrl: spec.mcpUrl }),
    ...(mcpOAuth === undefined ? {} : { mcpOAuth }),
    ...(mcpOAuthConfig === undefined ? {} : { mcpOAuthConfig }),
    ...(mcpOAuthEnv === undefined ? {} : { mcpOAuthEnv }),
    ...(spec.mcpHeaders === undefined ? {} : { mcpHeaders: spec.mcpHeaders }),
    ...(timeout === undefined ? {} : { timeout }),
    ...(websearchDefault === undefined ? {} : { websearchDefault }),
    ...(spec.integrationMethods === undefined ? {} : { integrationMethods: spec.integrationMethods }),
    storageKey,
    pluginEntry: entry,
  }
  return `// @plugin-contract/lazy-entry
// Zero-dependency lazy entry generated by @we-the-rebel-alliance/plugin-contract/lazy.
const SPEC = ${JSON.stringify(embedded)};
const ALIAS_RE = /^[a-z][a-z0-9]{0,31}$/;
const ENV_OPT = ["grant", "consumer", "traceparent", "tracestate"];
const ENV_KEYS = new Set(["sessionID", "input", ...ENV_OPT]);
const FAILED = {
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
    retryAfterSec: { type: "number", minimum: 0 },
    account: { type: "string", minLength: 1 },
    shortfall: {
      type: "object",
      properties: {
        what: { type: "string", minLength: 1 },
        fix: { type: "string", enum: ${JSON.stringify(SHORTFALL_FIX_ENUM)} },
        signIn: { type: "object", additionalProperties: true },
      },
      required: ["what", "fix"],
      additionalProperties: false,
    },
  },
  required: ["code", "next"],
  additionalProperties: false,
};
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isRec = (v) => isObj(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
function withStd(schema, validate) {
  const out = { ...schema };
  Object.defineProperty(out, "~standard", { enumerable: false, value: { version: 1, vendor: "plugin-contract", validate } });
  return out;
}
function checkEnv(v, empty) {
  if (!isRec(v)) return { issues: [{ message: "expected RPC envelope object" }] };
  if (typeof v.sessionID !== "string" || !v.sessionID) return { issues: [{ message: "sessionID must be a non-empty string" }] };
  if (!isRec(v.input)) return { issues: [{ message: "input must be an object" }] };
  for (const k of Object.keys(v)) if (!ENV_KEYS.has(k)) return { issues: [{ message: 'unexpected field "' + k + '" in RPC envelope' }] };
  for (const k of ENV_OPT) if (v[k] !== undefined && (typeof v[k] !== "string" || !v[k])) return { issues: [{ message: k + " must be a non-empty string" }] };
  if (empty && Object.keys(v.input).length) return { issues: [{ message: "status input must be empty" }] };
  return { value: v };
}
const mkEnv=(empty)=>withStd({type:"object",properties:{sessionID:{type:"string",minLength:1},input:empty?{type:"object",properties:{},additionalProperties:false}:{type:"object",additionalProperties:true},grant:{type:"string",minLength:1},consumer:{type:"string",minLength:1},traceparent:{type:"string",minLength:1},tracestate:{type:"string",minLength:1}},required:["sessionID","input"],additionalProperties:false},(v)=>checkEnv(v,empty));
const objectOut = () => withStd({ type: "object" }, (v) => isRec(v) ? { value: v } : { issues: [{ message: "expected object output" }] });
function rpcFail(rctx, code, message, next) {
  if (rctx && typeof rctx.error === "function") return rctx.error("failed", message, { code, next });
  throw new Error(code + ": " + message + " Next step: " + next);
}
const targetName = (alias) => alias === "default" ? SPEC.name : SPEC.name + "-" + alias;
const labelFor = (alias) => alias === "default" ? SPEC.title : SPEC.title + " (" + alias + ")";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const CTRL_SP = /[\\u0000-\\u0020\\u007f-\\u009f]/;
const BAD_SECRET = ["clientSecret", "client_secret"];
function assertNoSecret(raw, label) {
  if (!isRec(raw)) return;
  for (const k of BAD_SECRET) {
    if (Object.hasOwn(raw, k) && raw[k] !== undefined) {
      throw new Error("OPTIONS_INVALID: " + label + "." + k + " is forbidden in sleeping stubs because secrets must never be forwarded.");
    }
  }
}
function isValidRedirect(raw) {
  if (!raw || raw.trim() !== raw || CTRL_SP.test(raw) || raw.includes("\\\\") || raw.includes("@") || raw.includes("?") || raw.includes("#")) return false;
  if (!/^https?:\\/\\/[^/]/i.test(raw)) return false;
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.username || u.password || u.search || u.hash || !u.hostname) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && LOOPBACK.has(u.hostname.toLowerCase());
}
function readEnv(name) {
  if (!name) return undefined;
  const p = globalThis.process;
  const v = p && p.env ? p.env[name] : undefined;
  return typeof v === "string" && v.length > 0 ? v : undefined;
}
function parseEnvPort(raw) {
  if (raw === undefined || !/^\\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : undefined;
}
function oauthFromOptions(options, alias, mode, staticCfg, envSpec) {
  const topOauth = options && options.oauth;
  assertNoSecret(topOauth, "options.oauth");
  const accts = options && options.accounts;
  const entry = isRec(accts) && Object.hasOwn(accts, alias) ? accts[alias] : undefined;
  const aliasOauth = isRec(entry) ? entry.oauth : undefined;
  assertNoSecret(aliasOauth, "options.accounts." + alias + ".oauth");
  if (staticCfg === false) return false;
  const out = {};
  const pick = (k) => {
    if (isRec(aliasOauth) && Object.hasOwn(aliasOauth, k) && aliasOauth[k] !== undefined) return aliasOauth[k];
    if (isRec(topOauth) && Object.hasOwn(topOauth, k) && topOauth[k] !== undefined) return topOauth[k];
    return undefined;
  };
  if (mode !== "none" && mode) {
    const rCand = pick("redirectUri");
    const rUri = rCand !== undefined ? rCand : readEnv(envSpec && envSpec.redirectUri);
    if (typeof rUri === "string" && isValidRedirect(rUri)) out.redirect_uri = rUri;
    const pCand = pick("callbackPort");
    const port = pCand !== undefined ? pCand : parseEnvPort(readEnv(envSpec && envSpec.callbackPort));
    if (typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535) out.callback_port = port;
    if (mode === "client") {
      const cid = pick("clientId");
      if (typeof cid === "string" && cid.startsWith("https://")) out.client_id = cid;
    }
  }
  if (isRec(staticCfg)) {
    for (const [k, v] of Object.entries(staticCfg)) {
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}
const unwrapList = (raw) => Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.data) ? raw.data : [];
async function activeAliases(ctx) {
  const found = new Set();
  const opts = ctx.options && ctx.options.accounts;
  if (isRec(opts)) for (const k of Object.keys(opts)) if (ALIAS_RE.test(k)) found.add(k);
  if (!found.size) found.add("default");
  try {
    const stored = await ctx.storage?.get(SPEC.storageKey);
    if (Array.isArray(stored)) for (const r of stored) if (isRec(r) && typeof r.alias === "string" && ALIAS_RE.test(r.alias)) found.add(r.alias);
  } catch {}
  return [...found];
}
async function isActive(ctx, id) {
  const fn = ctx.integration && ctx.integration.connection && ctx.integration.connection.active;
  if (typeof fn !== "function") return false;
  try {
    const res = await fn.call(ctx.integration.connection, id);
    if (res === undefined || res === null || res === false) return false;
    if (typeof res === "object" && "ok" in res && res.ok === false) return false;
    return true;
  } catch { return false; }
}
async function anyConnected(ctx, aliases) {
  if (SPEC.via === "local") return false;
  const names = new Set(aliases.map(targetName));
  if (SPEC.via === "integration") { for (const id of names) if (await isActive(ctx, id)) return true; return false; }
  try {
    for (const item of unwrapList(await ctx.integration?.list?.())) {
      if (isRec(item) && typeof item.id === "string" && typeof item.name === "string" && names.has(item.name) && await isActive(ctx, item.id)) return true;
    }
  } catch {}
  return false;
}
async function disposeOne(h) {
  try { if (typeof h === "function") await h(); else if (h && typeof h.dispose === "function") await h.dispose(); } catch {}
}
function dormantMcp(cfg) {
  if (!isRec(cfg)) return { disabled: true };
  const { enabled: _e, ...rest } = cfg;
  return { ...rest, disabled: true };
}
const isLiveMcp = (cfg) => isRec(cfg) && cfg.disabled !== true && cfg.enabled !== false;
const WAKE_EVENTS = ${JSON.stringify(WAKE_EVENT_TYPES)};
function createWakeCtx(ctx, onRpcHandlers, onAuthorize) {
  const handles = [];
  const pending = new Set();
  let reload = false;
  let integReload = false;
  let waking = true;
  const track = async (p) => { const h = await p; handles.push(h); return h; };
  const wrap = (obj, m) => obj && typeof obj[m] === "function"
    ? new Proxy(obj, { get(t, k) { if (k === m) return (...a) => track(t[m](...a)); const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } })
    : obj;
  const mcp = ctx.mcp ? new Proxy(ctx.mcp, {
    get(t, k) {
      if (k === "transform") return (cb) => track(t.transform((ed) => {
        if (!waking) return cb(ed);
        return cb(new Proxy(ed, { get(et, ek) {
          if (ek === "set") return (n, c) => { if (isLiveMcp(c)) pending.add(n); else pending.delete(n); return et.set(n, dormantMcp(c)); };
          if (ek === "remove") return (n) => { pending.delete(n); return et.remove(n); };
          const v = Reflect.get(et, ek, et); return typeof v === "function" ? v.bind(et) : v;
        } }));
      }));
      if (k === "reload") return async () => { if (waking) { reload = true; return; } return t.reload && t.reload(); };
      const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v;
    },
  }) : undefined;
  const integration = ctx.integration ? new Proxy(ctx.integration, {
    get(t, k) {
      if (k === "transform") return (cb) => {
        if (waking) integReload = true;
        return track(t.transform((ed) => cb(new Proxy(ed, {
        get(et, ek) {
          if (ek === "method" && isObj(et.method)) return new Proxy(et.method, {
            get(mt, mk) {
              if (mk === "update" && typeof mt.update === "function") return (inp) => {
                if (isRec(inp) && typeof inp.integrationID === "string" && isRec(inp.method) && inp.method.type === "oauth" && typeof inp.method.id === "string" && typeof inp.authorize === "function") {
                  onAuthorize(inp.integrationID + "\\0" + inp.method.id, inp.authorize);
                }
                return mt.update(inp);
              };
              const mv = Reflect.get(mt, mk, mt); return typeof mv === "function" ? mv.bind(mt) : mv;
            },
          });
          const v = Reflect.get(et, ek, et); return typeof v === "function" ? v.bind(et) : v;
        },
      }))));
      };
      const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v;
    },
  }) : undefined;
  const rpc = ctx.rpc && typeof ctx.rpc.register === "function"
    ? new Proxy(ctx.rpc, { get(t, k) { if (k === "register") return async (d, h) => { const out = await track(t.register(d, h)); if (isRec(d) && d.id === SPEC.name && isRec(h)) onRpcHandlers(h); return out; }; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } })
    : ctx.rpc;
  const overrides = { mcp, integration, agent: wrap(ctx.agent, "transform"), tool: wrap(ctx.tool, "transform"), skill: wrap(ctx.skill, "transform"), permission: wrap(ctx.permission, "hook"), websearch: wrap(ctx.websearch, "transform"), rpc };
  return {
    wakeCtx: new Proxy(ctx, { get(t, k) { if (Object.hasOwn(overrides, k)) return overrides[k]; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } }),
    trackDispose: (h) => handles.push(h),
    async rollback() { waking = false; pending.clear(); reload = false; integReload = false; while (handles.length) await disposeOne(handles.pop()); },
    async finalize() {
      waking = false;
      const needs = reload || pending.size > 0;
      const needsInteg = integReload;
      pending.clear(); reload = false; integReload = false;
      if (needsInteg && ctx.integration && typeof ctx.integration.reload === "function") await ctx.integration.reload();
      if (needsInteg && ctx.integration && typeof ctx.integration.list === "function") await ctx.integration.list();
      if (needs && ctx.mcp && typeof ctx.mcp.reload === "function") await ctx.mcp.reload();
    },
  };
}
${["exp", "ort"].join("")} default {
  id: SPEC.name,
  async setup(ctx, ...extraArgs) {
    const aliases = await activeAliases(ctx);
    const stubs = [];
    let realDispose;
    let realRpcHandlers;
    const realAuthorize = new Map();
    let wakePromise;
    let disposed = false;
    const disposeStubs = async () => { while (stubs.length) await disposeOne(stubs.pop()); };
    const installStubs = async () => {
      if (disposed || stubs.length) return;
      const pushOrDispose = async (h) => { if (disposed) { await disposeOne(h); return false; } stubs.push(h); return true; };
      try {
        if (SPEC.via === "mcp" && SPEC.mcpUrl && ctx.mcp) {
          const oauthByAlias = new Map();
          for (const alias of aliases) {
            oauthByAlias.set(alias, oauthFromOptions(ctx.options, alias, SPEC.mcpOAuth, SPEC.mcpOAuthConfig, SPEC.mcpOAuthEnv));
          }
          const h = await ctx.mcp.transform((editor) => {
            for (const alias of aliases) {
              const name = targetName(alias);
              if (typeof editor.get === "function" && editor.get(name) !== undefined) continue;
              const cfg = { type: "remote", url: SPEC.mcpUrl, oauth: oauthByAlias.get(alias), disabled: true };
              if (SPEC.mcpHeaders) cfg.headers = SPEC.mcpHeaders;
              if (SPEC.timeout !== undefined) cfg.timeout = { ...SPEC.timeout };
              editor.set(name, cfg);
            }
          });
          if (!(await pushOrDispose(h))) return;
        } else if (SPEC.via === "integration" && ctx.integration) {
          const methods = SPEC.integrationMethods || [{ id: "oauth", type: "oauth", label: SPEC.title }];
          const h = await ctx.integration.transform((editor) => {
            for (const alias of aliases) {
              const id = targetName(alias);
              editor.update(id, (item) => { item.name = labelFor(alias); });
              for (const m of methods) {
                if (m.type === "key") {
                  const method = { type: "key" };
                  if (m.label !== undefined) method.label = m.label;
                  if (m.form !== undefined) method.form = m.form;
                  editor.method.update({ integrationID: id, method });
                  continue;
                }
                const key = id + "\\0" + m.id;
                const method = { id: m.id, type: "oauth", label: m.label };
                if (m.form !== undefined) method.form = m.form;
                editor.method.update({
                  integrationID: id,
                  method,
                  async authorize(answer) {
                    await wake();
                    if (disposed) throw new Error("UNAVAILABLE: " + SPEC.title + " has been stopped.");
                    const realFn = realAuthorize.get(key);
                    if (typeof realFn !== "function") throw new Error('UNSUPPORTED: ' + SPEC.title + ' did not register oauth method "' + m.id + '" for "' + id + '".');
                    return realFn(answer);
                  },
                });
              }
            }
          });
          if (!(await pushOrDispose(h))) return;
        }
        if (SPEC.websearchDefault !== undefined && ctx.websearch && typeof ctx.websearch.transform === "function") {
          const wsHandle = await ctx.websearch.transform((editor) => {
            if (editor && editor.default && typeof editor.default.get === "function" && typeof editor.default.set === "function") {
              if (editor.default.get() === undefined) editor.default.set(SPEC.websearchDefault);
            }
          });
          if (!(await pushOrDispose(wsHandle))) return;
        }
        if (ctx.rpc) {
          const version = (ctx.app && ctx.app.version) || "unknown";
          const tested = SPEC.testedHosts.includes(version) ? [version] : [];
          const forward = (m) => async (inp, rctx) => {
            if (disposed) return rpcFail(rctx, "UNAVAILABLE", SPEC.name + " is disposed.", "Reload " + SPEC.name + " before calling " + m + ".");
            const v = checkEnv(inp, false);
            if (v.issues) return rpcFail(rctx, "INPUT_INVALID", v.issues[0].message, "Pass a valid RPC envelope to " + m + ".");
            await wake();
            if (disposed) return rpcFail(rctx, "UNAVAILABLE", SPEC.name + " is disposed.", "Reload " + SPEC.name + " before calling " + m + ".");
            const fn = realRpcHandlers && realRpcHandlers[m];
            if (typeof fn !== "function") {
              const next = "Upgrade " + SPEC.name + " or omit " + m + " for plugins without dynamic account management.";
              return rpcFail(rctx, "UNSUPPORTED", SPEC.name + " does not declare " + m + ".", next);
            }
            return fn(inp, rctx);
          };
          const methods = { status: { input: mkEnv(true), output: objectOut(), errors: { failed: FAILED } } };
          const handlers = {
            status: async () => ({
              name: SPEC.name, version: SPEC.version, state: "needs_sign_in",
              host: { version, range: SPEC.hostRange, tested },
              accounts: aliases.map((alias) => {
                const row = { alias, state: "needs_sign_in", reason: "Not signed in yet." };
                if (SPEC.via === "mcp") row.server = targetName(alias);
                else if (SPEC.via === "integration") row.integrationID = targetName(alias);
                return row;
              }),
              unguardedAgents: [],
              nextStep: "Connect an account for " + SPEC.title + " to enable it.",
            }),
          };
          if (SPEC.accountsRpc) {
            const def = { input: mkEnv(false), output: objectOut(), errors: { failed: FAILED } };
            methods.accounts_add = def;
            methods.accounts_remove = def;
            handlers.accounts_add = forward("accounts_add");
            handlers.accounts_remove = forward("accounts_remove");
          }
          const rh = await ctx.rpc.register({ id: SPEC.name, methods, events: {} }, handlers);
          if (!(await pushOrDispose(rh))) return;
        }
        if (SPEC.via !== "local" && ctx.event && typeof ctx.event.subscribe === "function") {
          const controller = new AbortController();
          if (!(await pushOrDispose(() => controller.abort()))) return;
          void (async () => {
            let checking = false;
            try {
              const stream = ctx.event.subscribe({ types: WAKE_EVENTS, signal: controller.signal });
              for await (const _ev of stream) {
                if (controller.signal.aborted || disposed || wakePromise) return;
                if (checking) continue;
                checking = true;
                try {
                  if (await anyConnected(ctx, aliases)) {
                    await wake().catch(() => {});
                    if (controller.signal.aborted || disposed || realDispose || wakePromise) return;
                  }
                } finally { checking = false; }
              }
            } catch {}
          })();
        }
      } catch (err) {
        await disposeStubs();
        throw err;
      }
    };
    const wake = (restoreStubs = true) => {
      if (disposed) return Promise.resolve();
      if (wakePromise) return wakePromise;
      const current = (async () => {
        const mod = await import(${JSON.stringify(entry)});
        const real = mod && typeof mod === "object" && "default" in mod ? mod.default : mod;
        if (!real || typeof real !== "object" || !("setup" in real) || typeof real.setup !== "function") throw new Error("LAZY_ENTRY_INVALID: real plugin module has no setup(ctx) export");
        if (disposed) return;
        await disposeStubs();
        if (disposed) return;
        realAuthorize.clear();
        const guard = createWakeCtx(ctx, (h) => { realRpcHandlers = h; }, (k, fn) => { realAuthorize.set(k, fn); });
        try {
          const stop = await real.setup(guard.wakeCtx, ...extraArgs);
          if (typeof stop === "function") guard.trackDispose(stop);
          if (disposed) { await guard.rollback(); realRpcHandlers = undefined; realAuthorize.clear(); return; }
          await guard.finalize();
          if (disposed) { await guard.rollback(); realRpcHandlers = undefined; realAuthorize.clear(); return; }
          if (typeof stop === "function") realDispose = stop;
        } catch (err) {
          await guard.rollback();
          realRpcHandlers = undefined;
          realAuthorize.clear();
          realDispose = undefined;
          if (restoreStubs && !disposed) await installStubs();
          throw err;
        }
      })().catch((err) => { if (wakePromise === current) wakePromise = undefined; throw err; });
      wakePromise = current;
      return current;
    };
    if (await anyConnected(ctx, aliases)) await wake(false);
    else {
      await installStubs();
      if (SPEC.via === "mcp" && !disposed && (await anyConnected(ctx, aliases))) await wake(false);
    }
    return async () => {
      disposed = true;
      realRpcHandlers = undefined;
      realAuthorize.clear();
      await disposeStubs();
      await disposeOne(realDispose);
      realDispose = undefined;
    };
  },
};
`.replace(/^[ \t]+/gm, "")
}

/** Input for {@link assertLazySignInParity}. */
export interface LazySignInParityInput {
  /** The sleeping plugin entry (typically default export of `dist/index.js`). */
  readonly asleepEntry: LazyPluginModule
  /** The awake plugin entry (typically default export of `dist/plugin.js`). */
  readonly awakeEntry: LazyPluginModule
  /** Exact plugin `options` passed to both entries (e.g. `{ oauth: { redirectUri, clientId } }`). */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Optional storage entries keyed by storage key. */
  readonly storage?: Readonly<Record<string, unknown>> | undefined
  /** Optional label shown in assertion errors. */
  readonly label?: string | undefined
  /** When true, require the awake MCP config not to set `disabled: true` (use with connected storage). */
  readonly expectAwakeEnabled?: boolean | undefined
}

/** Captured MCP, integration, and optional default websearch registrations from one plugin `setup()` call. */
export interface LazySignInSnapshot {
  readonly mcp: Readonly<Record<string, Record<string, unknown>>>
  readonly integrations: Readonly<Record<string, { readonly name?: string | undefined; readonly methods: readonly Record<string, unknown>[] }>>
  readonly websearchDefault?: string | false | undefined
}

function collectParityDiffs(asleep: unknown, awake: unknown, path: string, diffs: string[]): void {
  if (Object.is(asleep, awake)) return
  if (Array.isArray(asleep) && Array.isArray(awake)) {
    const len = Math.max(asleep.length, awake.length)
    for (let i = 0; i < len; i += 1) {
      if (i >= asleep.length) {
        diffs.push(`${path}[${i}]: asleep=<missing> vs awake=${JSON.stringify(awake[i])}`)
      } else if (i >= awake.length) {
        diffs.push(`${path}[${i}]: asleep=${JSON.stringify(asleep[i])} vs awake=<missing>`)
      } else {
        collectParityDiffs(asleep[i], awake[i], `${path}[${i}]`, diffs)
      }
    }
    return
  }
  if (isPlainRecord(asleep) && isPlainRecord(awake)) {
    const keys = new Set([...Object.keys(asleep), ...Object.keys(awake)])
    for (const key of [...keys].sort()) {
      const hasA = Object.hasOwn(asleep, key) && asleep[key] !== undefined
      const hasB = Object.hasOwn(awake, key) && awake[key] !== undefined
      if (hasA !== hasB) {
        diffs.push(
          `${path}.${key}: asleep=${hasA ? JSON.stringify(asleep[key]) : "<missing>"} vs awake=${hasB ? JSON.stringify(awake[key]) : "<missing>"}`,
        )
      } else if (hasA && hasB) {
        collectParityDiffs(asleep[key], awake[key], `${path}.${key}`, diffs)
      }
    }
    return
  }
  diffs.push(`${path}: asleep=${JSON.stringify(asleep)} vs awake=${JSON.stringify(awake)}`)
}

function methodSortKey(method: Record<string, unknown>): string {
  const type = typeof method["type"] === "string" ? method["type"] : ""
  const id = typeof method["id"] === "string" ? method["id"] : ""
  return `${type}:${id}`
}

async function captureSignInSnapshot(
  entry: LazyPluginModule,
  options: Readonly<Record<string, unknown>> | undefined,
  storage: Readonly<Record<string, unknown>> | undefined,
): Promise<LazySignInSnapshot> {
  const mcp = new Map<string, Record<string, unknown>>()
  const integNames = new Map<string, string | undefined>()
  const integMethods = new Map<string, Map<string, Record<string, unknown>>>()
  let websearchDefault: string | false | undefined
  const store = new Map<string, unknown>(Object.entries(storage ?? {}))
  const noopHandle = { dispose: async () => undefined }
  const ctx = {
    options,
    storage: {
      get: async (key: string) => store.get(key),
      set: async (key: string, value: unknown) => {
        store.set(key, value)
      },
      remove: async (key: string) => {
        store.delete(key)
      },
    },
    mcp: {
      transform: async (fn: (editor: unknown) => void) => {
        fn({
          get: (name: string) => mcp.get(name),
          set: (name: string, cfg: Record<string, unknown>) => {
            mcp.set(name, structuredClone(cfg))
          },
          remove: (name: string) => {
            mcp.delete(name)
          },
        })
        return noopHandle
      },
      list: async () => ({ data: [] }),
      reload: async () => undefined,
    },
    integration: {
      transform: async (fn: (editor: unknown) => void) => {
        fn({
          update: (id: string, mutate: (item: { id: string; name?: string | undefined }) => void) => {
            const item: { id: string; name?: string | undefined } = { id, name: integNames.get(id) }
            mutate(item)
            integNames.set(id, item.name)
            if (!integMethods.has(id)) integMethods.set(id, new Map())
          },
          remove: (id: string) => {
            integNames.delete(id)
            integMethods.delete(id)
          },
          method: {
            update: (input: { integrationID: string; method: Record<string, unknown> }) => {
              const id = input.integrationID
              let map = integMethods.get(id)
              if (!map) {
                map = new Map()
                integMethods.set(id, map)
              }
              const cloned = structuredClone(input.method)
              map.set(methodSortKey(cloned), cloned)
            },
          },
        })
        return noopHandle
      },
      list: async () => ({ data: [] }),
      reload: async () => undefined,
      connection: { active: async () => undefined },
    },
    rpc: { register: async () => noopHandle },
    tool: { transform: async () => noopHandle },
    skill: { transform: async () => noopHandle },
    agent: { transform: async () => noopHandle },
    permission: { hook: async () => noopHandle },
    websearch: {
      transform: async (fn: (editor: unknown) => void) => {
        fn({
          add: () => undefined,
          default: {
            get: () => websearchDefault,
            set: (selection: string | false) => {
              websearchDefault = selection
            },
          },
        })
        return noopHandle
      },
      reload: async () => undefined,
    },
    session: { hook: async () => noopHandle },
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          // Never yields during parity capture.
        },
      }),
    },
  }
  const stop = await entry.setup(ctx)
  try {
    const mcpOut: Record<string, Record<string, unknown>> = {}
    for (const [name, cfg] of [...mcp.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      mcpOut[name] = cfg
    }
    const integIds = new Set([...integNames.keys(), ...integMethods.keys()])
    const integOut: Record<string, { name?: string | undefined; methods: Record<string, unknown>[] }> = {}
    for (const id of [...integIds].sort()) {
      const methods = [...(integMethods.get(id)?.values() ?? [])].sort((a, b) =>
        methodSortKey(a).localeCompare(methodSortKey(b)),
      )
      integOut[id] = { ...(integNames.get(id) === undefined ? {} : { name: integNames.get(id) }), methods }
    }
    return {
      mcp: mcpOut,
      integrations: integOut,
      ...(websearchDefault === undefined ? {} : { websearchDefault }),
    }
  } finally {
    await disposeHandle(stop)
  }
}

/**
 * Compare the sign-in surface registered by a sleeping entry against its awake plugin with identical `options`.
 * Returns a list of exact field-path diffs (empty when identical). For sleeping MCP entries, `disabled: true` is
 * required and ignored during the field-by-field comparison against the awake config (pass `expectAwakeEnabled: true`
 * when testing with connected storage to also reject `disabled: true` on the awake entry).
 */
export async function diffLazySignIn(input: LazySignInParityInput): Promise<readonly string[]> {
  const asleep = await captureSignInSnapshot(input.asleepEntry, input.options, input.storage)
  const awake = await captureSignInSnapshot(input.awakeEntry, input.options, input.storage)
  const diffs: string[] = []
  const mcpNames = new Set([...Object.keys(asleep.mcp), ...Object.keys(awake.mcp)])
  for (const name of [...mcpNames].sort()) {
    const a = asleep.mcp[name]
    const b = awake.mcp[name]
    if (a === undefined) {
      diffs.push(`mcp[${JSON.stringify(name)}]: missing while asleep`)
      continue
    }
    if (b === undefined) {
      diffs.push(`mcp[${JSON.stringify(name)}]: extra while asleep`)
      continue
    }
    if (a["disabled"] !== true) {
      diffs.push(`mcp[${JSON.stringify(name)}].disabled: expected true while asleep, got ${JSON.stringify(a["disabled"])}`)
    }
    const aNormalized = { ...a }
    delete aNormalized["disabled"]
    const bNormalized = { ...b }
    if (input.expectAwakeEnabled !== true || bNormalized["disabled"] !== true) delete bNormalized["disabled"]
    collectParityDiffs(aNormalized, bNormalized, `mcp[${JSON.stringify(name)}]`, diffs)
  }
  const integIds = new Set([...Object.keys(asleep.integrations), ...Object.keys(awake.integrations)])
  for (const id of [...integIds].sort()) {
    const a = asleep.integrations[id]
    const b = awake.integrations[id]
    if (a === undefined) {
      diffs.push(`integrations[${JSON.stringify(id)}]: missing while asleep`)
      continue
    }
    if (b === undefined) {
      diffs.push(`integrations[${JSON.stringify(id)}]: extra while asleep`)
      continue
    }
    collectParityDiffs(a, b, `integrations[${JSON.stringify(id)}]`, diffs)
  }
  if (asleep.websearchDefault !== awake.websearchDefault) {
    diffs.push(
      `websearch.default: asleep=${JSON.stringify(asleep.websearchDefault)} vs awake=${JSON.stringify(awake.websearchDefault)}`,
    )
  }
  return diffs
}

/**
 * Assert that a sleeping entry registers the exact same MCP and integration sign-in fields as the awake plugin
 * for the same `options`. Throws with every differing field path when they diverge.
 */
export async function assertLazySignInParity(input: LazySignInParityInput): Promise<void> {
  const diffs = await diffLazySignIn(input)
  if (diffs.length > 0) {
    const prefix = input.label ? `${input.label}: ` : ""
    throw new Error(`${prefix}sleeping sign-in differs from awake registration:\n${diffs.map((d) => `  - ${d}`).join("\n")}`)
  }
}
