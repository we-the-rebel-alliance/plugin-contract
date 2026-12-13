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
 *
 * `metal.identity` (`LEGACY_IDENTITY_ACCESSOR_SYMBOL`) is kept solely as a temporary deprecated alias during the
 * migration window so upgraded plugins continue to work before Protocol 8 is retired.
 */
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { DEFAULT_ALIAS } from "./accounts/alias.ts"
import { accountName } from "./accounts/names.ts"
import type { AccountProfile } from "./accounts/profiles.ts"
import type { Checked } from "./internal/checked.ts"
import { secretKinds } from "./internal/secrets.ts"
import { AUDIENCE_NAME, type Manifest } from "./manifest/types.ts"
import { traceHeaders } from "./telemetry/subject.ts"

/** The host-neutral `globalThis` symbol name a managed host bridge registers under. */
export const DEFAULT_RESOURCE_TOKEN_SYMBOL = "opencode.plugin.resourceToken" as const

/** Temporary deprecated `globalThis` symbol alias retained during Protocol-8 retirement. */
export const LEGACY_IDENTITY_ACCESSOR_SYMBOL = "metal.identity" as const

/** Host-neutral environment variable naming a local host resource-token broker HTTP endpoint. */
export const RESOURCE_TOKEN_URL_ENV = "OPENCODE_RESOURCE_TOKEN_URL" as const

/** Host-neutral environment variable carrying an optional short-lived engine token for the local broker. */
export const RESOURCE_TOKEN_AUTH_ENV = "OPENCODE_RESOURCE_TOKEN_AUTH" as const

const DEFAULT_TIMEOUT_MS = 10_000
const MAX_ERROR_TEXT = 200

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Error codes `resourceToken` returns in `CODE: What happened. Next step: What to do.` form. */
export type ResourceTokenCode = "INPUT_INVALID" | "PERMISSION_DENIED" | "NEEDS_SIGN_IN" | "UNAVAILABLE"

/** Which backend supplied the token. */
export type ResourceTokenSource = "host" | "opencode" | "legacy-alias"

/** One resolved short-lived or standalone service bearer token. */
export interface ResourceToken {
  readonly accessToken: string
  readonly tokenType: "Bearer"
  readonly audience: string
  readonly source: ResourceTokenSource
  readonly expiresAt?: number | undefined
  /** Set only when resolved via the temporary deprecated `metal.identity` alias. */
  readonly deprecated?: true | undefined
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
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly signal?: AbortSignal | undefined
}

/** Options for `resourceToken(audience, options)` and `createResourceTokenAccessor(defaults)`. */
export interface ResourceTokenOptions extends ResourceTokenCallOptions {
  /** Plugin manifest; when supplied, `audience` must be declared in `capabilities.audiences`. */
  readonly manifest?: Manifest | undefined
  /** Plugin options from `ctx.options` (reads `accounts`, `resourceTokenEndpoint`, `resourceTokenAccessor`, `identityAccessor`, `token`, `tokenFile`). */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Plugin name when `manifest` is omitted (used to derive OpenCode integration IDs). */
  readonly plugin?: string | undefined
  /** Explicit host-neutral broker endpoint URL (overrides `options.resourceTokenEndpoint` and `OPENCODE_RESOURCE_TOKEN_URL`). */
  readonly endpoint?: string | undefined
  /** Optional local bearer token for the host broker endpoint (overrides `OPENCODE_RESOURCE_TOKEN_AUTH`). */
  readonly brokerToken?: string | undefined
  /** Explicit `globalThis` symbol name for a host-injected neutral bridge (defaults to `DEFAULT_RESOURCE_TOKEN_SYMBOL`). */
  readonly accessorSymbol?: string | undefined
  /** Allow consulting the temporary deprecated `metal.identity` alias when no neutral host backend is present. Default: `true`. */
  readonly allowLegacyAlias?: boolean | undefined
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

function fail(code: ResourceTokenCode, what: string, next: string): ResourceTokenResult {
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
  deprecated?: true,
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
        ...(deprecated === true ? { deprecated: true } : {}),
      },
    }
  }
  if (!plain(payload)) return undefined
  const rawToken = nonEmptyString(payload["accessToken"]) ?? nonEmptyString(payload["access_token"]) ?? nonEmptyString(payload["token"])
  if (rawToken === undefined) return undefined
  let expiresAt: number | undefined
  if (typeof payload["expiresAt"] === "number" && Number.isFinite(payload["expiresAt"])) {
    expiresAt = payload["expiresAt"]
  } else if (typeof payload["expires_at"] === "number" && Number.isFinite(payload["expires_at"])) {
    expiresAt = payload["expires_at"]
  } else if (typeof payload["expires_in"] === "number" && Number.isFinite(payload["expires_in"])) {
    expiresAt = Math.floor(nowMs / 1000) + Math.max(0, Math.floor(payload["expires_in"]))
  }
  return {
    ok: true,
    value: {
      accessToken: rawToken,
      tokenType: "Bearer",
      audience,
      source,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      ...(deprecated === true ? { deprecated: true } : {}),
    },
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
  const brokerToken = options.brokerToken ?? nonEmptyString(env[RESOURCE_TOKEN_AUTH_ENV])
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
      body: JSON.stringify({
        audience,
        account,
        ...(options.sessionID === undefined ? {} : { sessionID: options.sessionID }),
      }),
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
      return fail("NEEDS_SIGN_IN", `the host could not authenticate the request for ${audience}`, "Sign in, then try again.")
    }
    if (response.status === 403) {
      return fail("PERMISSION_DENIED", `the host denied a resource token for ${audience}`, "Ask the host owner or operator to allow this audience.")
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
    return parsed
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
  deprecated?: true,
): Promise<ResourceTokenResult> {
  try {
    let raw: unknown
    if (typeof bridge.resourceToken === "function") {
      raw = await bridge.resourceToken(audience, {
        sessionID: options.sessionID,
        account,
        traceparent: options.traceparent,
        tracestate: options.tracestate,
      })
    } else if (typeof bridge.token === "function") {
      raw = await bridge.token(audience, {
        session: options.sessionID,
        sessionID: options.sessionID,
        account,
        traceparent: options.traceparent,
        tracestate: options.tracestate,
      })
    }
    const parsed = parseTokenPayload(raw, audience, source, Date.now(), deprecated)
    if (parsed !== undefined) return parsed
    return fail(
      "NEEDS_SIGN_IN",
      `the host could not issue a resource token for ${audience}`,
      "Sign in, or ask the host to grant this session access.",
    )
  } catch {
    // A bridge's own error text can carry a secret; return a clean contract refusal without leaking it.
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

  const account = nonEmptyString(options.account) ?? DEFAULT_ALIAS
  const env = options.env ?? process.env

  // 1. Managed host backend (neutral HTTP token broker).
  const endpoint =
    nonEmptyString(options.endpoint) ??
    optionValue(options.options, account, "resourceTokenEndpoint") ??
    nonEmptyString(env[RESOURCE_TOKEN_URL_ENV])
  if (endpoint !== undefined) {
    return resolveFromEndpoint(endpoint, audience, account, options)
  }

  // 2. Managed host backend (neutral globalThis symbol bridge).
  const configuredNeutralSymbol = nonEmptyString(options.accessorSymbol) ?? optionValue(options.options, account, "resourceTokenAccessor")
  if (configuredNeutralSymbol !== undefined && configuredNeutralSymbol !== LEGACY_IDENTITY_ACCESSOR_SYMBOL) {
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

  // 3. Temporary deprecated migration alias (`metal.identity`).
  if (options.allowLegacyAlias !== false) {
    const legacyName =
      optionValue(options.options, account, "identityAccessor") ??
      (configuredNeutralSymbol === LEGACY_IDENTITY_ACCESSOR_SYMBOL ? LEGACY_IDENTITY_ACCESSOR_SYMBOL : LEGACY_IDENTITY_ACCESSOR_SYMBOL)
    const legacyBridge = readSymbolBridge(legacyName)
    if (legacyBridge !== undefined) {
      return resolveFromBridge(legacyBridge, audience, account, options, "legacy-alias", true)
    }
  }

  // 4. Standalone OpenCode 2.5.1 fallback: OpenCode integration store -> OIDC resolver -> static/file token.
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

/** Allowed actor kinds on a host-asserted principal (matching `AuditPrincipal`). */
export type PrincipalActorKind = "person" | "agent" | "service" | "operator"

/** The acting principal asserted by the host, never invented by a plugin. */
export interface PrincipalActor {
  readonly kind: PrincipalActorKind
  readonly id: string
}

/**
 * Host-asserted principal for a plugin call (`decision 0057`, `#186`).
 *
 * Only the host supplies `actor`, `onBehalfOf`, `org`, `plan`, `app` and `host`; a plugin cannot fabricate or override
 * them. Audit `actor`, `on_behalf_of` and `cost.line@2` `payer` derive strictly from this value.
 */
export interface HostPrincipal {
  readonly actor: PrincipalActor
  readonly onBehalfOf?: { readonly kind: "person"; readonly id: string } | null | undefined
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
