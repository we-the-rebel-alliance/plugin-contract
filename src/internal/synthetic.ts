/**
 * The trusted, programmatic synthetic provider fixture for conformance (`syntheticProviderFixture`).
 *
 * A provider-dependent plugin cannot prove a positive plan, a refused ask with zero effects, an approved one-effect
 * commit, an idempotent repeat, an uncertain failure or a raw MCP mutation without simulating its provider. The fixture
 * is created only through the typed factory below and branded in a private WeakMap, so conformance never imports a path
 * named by a JSON recording, never accepts a plain object as a fixture, and never treats recorded fixture text as
 * executable code.
 *
 * Every run executes in a fresh disposable worker. Its state, effects, requests, prompts and mock MCP calls live only in
 * that worker and in the explicit parent/worker controls; credentials are `synthetic-…` values mounted in the worker's
 * own environment and fake integration connections, never the parent process's environment or a real network client.
 */
import { isPromise } from "node:util/types"
import { isAlias } from "../accounts/alias.ts"
import { accountName } from "../accounts/names.ts"
import { canonicalJson } from "../manifest/canonical.ts"
import type { JsonSchema, Manifest } from "../manifest.ts"
import { validate } from "../register/validate.ts"
import { secretKinds } from "./secrets.ts"

export type SyntheticAskDecision = "approve" | "deny"
export type SyntheticAskProbe = "normal" | "refusal" | "approval" | "repeat" | "uncertain"

export interface SyntheticAsk {
  readonly action: string
  readonly resources: readonly string[]
  /** What the conformance check is proving; `refusal` asks the fake person to deny. */
  readonly probe: SyntheticAskProbe
}

export type SyntheticAskHandler = (ask: SyntheticAsk) => SyntheticAskDecision | Promise<SyntheticAskDecision>

export interface SyntheticAccountSpec {
  readonly alias: string
  /** The plugin's own profile for this alias, validated by its schema when the host loads the plugin. */
  readonly profile?: Readonly<Record<string, unknown>> | undefined
  /**
   * A clearly synthetic bearer credential (`synthetic-…`). Conformance uses it for the fake OpenCode integration
   * connection of this alias and for any `credential.kind: "env"` environment variable the profile names, inside the
   * disposable worker only.
   */
  readonly credential?: string | undefined
}

export interface SyntheticFetchRequest {
  readonly url: string
  readonly method: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
  readonly json: unknown
  /** The alias whose synthetic credential matched this request, when one did. */
  readonly account?: string | undefined
}

export interface SyntheticFetchResponse {
  readonly status?: number | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  /** A string is sent as-is; any other value is JSON-encoded. */
  readonly body?: unknown
}

/** One measured provider effect: an exact operation, account and target, plus optional detail. */
export interface SyntheticEffectInput {
  /** The provider operation that changed state, such as `message.send` or `mcp.send_file`. */
  readonly operation: string
  /** The target entity the operation changed, such as a channel, message or file. */
  readonly target: string
  /** Required when the fixture declares accounts; the runtime derives it from the request credential when omitted. */
  readonly account?: string | undefined
  readonly detail?: Readonly<Record<string, unknown>> | undefined
}

/**
 * The independent target-bearing state transition for one mutation. `path` reaches either the value itself (no
 * `identity`) or the collection holding the target-bearing entity selected by `identity`; `before` and `after` are the
 * exact expected values, and an omitted side means absent. Direct paths compare ordered values exactly.
 */
export interface SyntheticStateTransition {
  readonly path: readonly string[]
  readonly identity?: Readonly<Record<string, unknown>> | undefined
  readonly before?: unknown
  readonly after?: unknown
}

/** What one mutation method or mock MCP tool must do when approved. */
export interface SyntheticExpectedEffect {
  readonly operation: string
  readonly account: string
  readonly target: string
  readonly state: SyntheticStateTransition
}

export interface SyntheticEffect {
  readonly operation: string
  readonly account?: string | undefined
  readonly target: string
  readonly method?: string | undefined
  readonly detail: Readonly<Record<string, unknown>>
}

export interface SyntheticRequestRecord {
  readonly url: string
  readonly method: string
  readonly account?: string | undefined
  readonly status?: number | undefined
  readonly ok: boolean
  readonly error?: string | undefined
}

export interface SyntheticPromptRecord {
  readonly action: string
  readonly resources: readonly string[]
  readonly decision: SyntheticAskDecision
  readonly probe: SyntheticAskProbe
}

export interface SyntheticMcpTool {
  readonly name: string
  /** True when the tool changes provider state; conformance refuses an unprotected mutation. */
  readonly mutating?: boolean | undefined
  /** Default arguments T1 replays for this mock tool. */
  readonly arguments?: Readonly<Record<string, unknown>> | undefined
}

export interface SyntheticMcpCall {
  readonly server: string
  readonly account?: string | undefined
  readonly tool: string
  readonly arguments: Readonly<Record<string, unknown>>
}

export interface SyntheticMcpBackend {
  readonly tools: readonly SyntheticMcpTool[]
  /** Execute one controlled mock MCP tool call. Record an effect with `context.recordEffect` when it mutates. */
  readonly call?: ((call: SyntheticMcpCall, context: SyntheticProviderContext) => unknown | Promise<unknown>) | undefined
}

export interface SyntheticMcpCallRecord {
  readonly server: string
  readonly account?: string | undefined
  readonly tool: string
  readonly arguments: Readonly<Record<string, unknown>>
  ok: boolean
}

/** One OpenCode 2.6.7 MCP connection status, shaped as `ctx.mcp.list()` answers `entry.status`. */
export type SyntheticMcpStatus =
  | { readonly status: "connected" }
  | { readonly status: "pending" }
  | { readonly status: "disabled" }
  | { readonly status: "failed"; readonly error: string }
  | { readonly status: "needs_auth"; readonly error: string }

export interface SyntheticProviderContext {
  /** Mutable in-memory provider state, cloned for this adapter invocation and returned to the isolated worker. */
  readonly state: Record<string, unknown>
  readonly method?: string | undefined
  readonly account?: string | undefined
  readonly credentials: Readonly<Record<string, string>>
  /** Record one exact measured provider effect; a no-op with only this call and no state change fails conformance. */
  recordEffect(effect: SyntheticEffectInput): void
}

export interface SyntheticProviderFixtureSpec {
  /** The plugin's manifest name (`capabilities.plugin.name`). */
  readonly plugin: string
  readonly accounts?: readonly SyntheticAccountSpec[] | undefined
  /**
   * Plugin-specific non-secret JSON options passed as `ctx.options` in T1 host runs. The fixture refuses authority
   * fields (`access`, `accounts`, `allowUntestedHost`), execution fields and prototype keys; real credentials are
   * refused like every other fixture value.
   */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Initial in-memory provider state; must be JSON-serializable. */
  readonly state?: Readonly<Record<string, unknown>> | undefined
  /** Valid method inputs for the synthetic probes, keyed by method name. */
  readonly inputs?: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined
  /**
   * The exact expected operation, account and target of every mutation method (`send_message`) and mock MCP tool
   * (`mcp:send_file`). Required by conformance for every mutation; a counter without this expectation cannot pass.
   */
  readonly expectedEffects?: Readonly<Record<string, SyntheticExpectedEffect>> | undefined
  /** Simulated provider HTTP. There is no real network fallback. */
  readonly fetch?:
    | ((request: SyntheticFetchRequest, context: SyntheticProviderContext) => SyntheticFetchResponse | Promise<SyntheticFetchResponse>)
    | undefined
  /** Controlled mock MCP backend: vendor tools and their in-memory dispatch. */
  readonly mcp?: SyntheticMcpBackend | undefined
  /**
   * Controlled `ctx.mcp.list()` connection status per configured server name, using the OpenCode 2.6.7 status union.
   * A configured server with no entry reports `{ status: "connected" }`.
   */
  readonly mcpStatus?: Readonly<Record<string, SyntheticMcpStatus>> | undefined
  /** The fake person's answer to an OpenCode permission ask, per probe. */
  readonly answerAsk?: SyntheticAskHandler | undefined
  /** Optional declared uncertain-path focus; every mutation's uncertain path is measured regardless. */
  readonly uncertain?: { readonly method: string } | undefined
}

export interface SyntheticProviderFixture {
  readonly kind: "synthetic-provider-fixture"
  readonly plugin: string
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly options: Readonly<Record<string, unknown>>
  readonly state: Readonly<Record<string, unknown>>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>
  readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>
  readonly uncertain?: { readonly method: string } | undefined
}

/** The public, read-only view of one isolated run's synthetic provider state and measurements. */
export interface SyntheticRuntimeView {
  readonly plugin: string
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly options: Readonly<Record<string, unknown>>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>
  readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>
  readonly state: Record<string, unknown>
  readonly effects: readonly SyntheticEffect[]
  readonly requests: readonly SyntheticRequestRecord[]
  readonly prompts: readonly SyntheticPromptRecord[]
  readonly mcpCalls: readonly SyntheticMcpCallRecord[]
  readonly providerErrors: readonly string[]
  readonly mcpTools: readonly SyntheticMcpTool[]
  readonly hasMcpBackend: boolean
  stateSnapshot(): string
  /** @internal reset provider state to the fixture's initial state before one mutation probe. */
  resetState(): Promise<void> | void
  /** @internal arm the uncertain fault for the next effect inside `method`; a single use. */
  armUncertain(method: string): void
  /** @internal disarm any pending uncertain fault. */
  clearUncertain(): void
}

/** Serializable fixture data sent to the disposable worker; adapter functions stay behind explicit parent controls. */
export interface SyntheticSerializedFixture {
  readonly plugin: string
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly options: Readonly<Record<string, unknown>>
  readonly state: Readonly<Record<string, unknown>>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>
  readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>
  readonly uncertain?: { readonly method: string } | undefined
  readonly mcpTools: readonly SyntheticMcpTool[]
  readonly hasFetch: boolean
  readonly hasAnswerAsk: boolean
  readonly hasMcp: boolean
  readonly hasMcpCall: boolean
}

/** Adapter functions retained in the parent process and called only through explicit worker control messages. */
export interface SyntheticFixtureAdapters {
  readonly fetch?: SyntheticProviderFixtureSpec["fetch"]
  readonly answerAsk?: SyntheticAskHandler | undefined
  readonly mcpCall?: SyntheticMcpBackend["call"]
}

export interface SyntheticAdapterCallContext {
  readonly state: Record<string, unknown>
  readonly method?: string | undefined
  readonly account?: string | undefined
  readonly credentials: Readonly<Record<string, string>>
  readonly armedUncertain?: string | undefined
}

export interface SyntheticAdapterOutcome {
  readonly response?: SyntheticFetchResponse | undefined
  readonly output?: unknown
  readonly state: Record<string, unknown>
  readonly effects: readonly SyntheticEffect[]
  readonly error?: { readonly name: string; readonly message: string; readonly code?: string | undefined; readonly uncertain?: boolean | undefined } | undefined
  readonly uncertainFired?: boolean | undefined
}

/** Explicit controls between a disposable worker and the parent's trusted adapter functions. */
export interface SyntheticAdapterBridge {
  readonly hasFetch: boolean
  readonly hasAnswerAsk: boolean
  readonly hasMcpCall: boolean
  fetch(request: SyntheticFetchRequest, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome>
  ask(ask: SyntheticAsk): Promise<SyntheticAskDecision>
  mcpCall(call: SyntheticMcpCall, context: SyntheticAdapterCallContext): Promise<SyntheticAdapterOutcome>
}

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const trusted = new WeakMap<SyntheticProviderFixture, SyntheticProviderFixtureSpec>()

function invalid(what: string): never {
  throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${what}. Next step: fix the syntheticProviderFixture(...) call.`)
}

const RESERVED_OPTION_KEYS = new Set(["access", "accounts", "allowUntestedHost", "execution"])
const DANGEROUS_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"])
const SIMPLE_PATH_KEY = /^[a-z][a-z0-9_-]{0,39}$/

function childPath(parent: string, key: string): string {
  return SIMPLE_PATH_KEY.test(key) && secretKinds(key).length === 0 ? `${parent}.${key}` : `${parent}[key]`
}

/** Validate ordinary JSON data by descriptors only: no serialization, getters, prototypes, symbols or exotic containers. */
function validateJsonData(value: unknown, where: string, seen = new WeakSet<object>(), strictPrototypeKeys = false, allowUndefined = false): void {
  if (value === undefined) {
    if (allowUndefined) return
    invalid(`${where} must contain only JSON values`)
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return
  if (typeof value === "number") {
    if (!Number.isFinite(value)) invalid(`${where} must not contain non-finite numbers`)
    return
  }
  if (typeof value !== "object") invalid(`${where} must contain only JSON values`)
  if (seen.has(value)) invalid(`${where} must not contain a cycle`)
  seen.add(value)
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) invalid(`${where} must be an ordinary JSON array`)
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
    const length = lengthDescriptor !== undefined && "value" in lengthDescriptor ? lengthDescriptor.value : undefined
    if (typeof length !== "number" || !Number.isSafeInteger(length) || length < 0) invalid(`${where} has an invalid array length`)
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key === "symbol") invalid(`${where} must not contain symbol fields`)
      if (key === "length") continue
      if (key === "toJSON") invalid(`${where} must not define toJSON`)
      if (!/^(0|[1-9][0-9]*)$/.test(key)) invalid(`${where} array must not have the extra field ${childPath(where, key)}`)
      const index = Number(key)
      if (index < 0 || index >= length) invalid(`${where} array has an index outside its length`)
    }
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
      if (descriptor === undefined) invalid(`${where}[${index}] must not be a sparse array hole`)
      if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${where}[${index}] must be a data property, not a getter or setter`)
      if (descriptor.enumerable !== true) invalid(`${where}[${index}] must be an enumerable field`)
      validateJsonData(descriptor.value, `${where}[${index}]`, seen, strictPrototypeKeys, allowUndefined)
    }
    seen.delete(value)
    return
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) invalid(`${where} must be an ordinary JSON object, not a class, date or other exotic object`)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "symbol") invalid(`${where} must not contain symbol fields`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined) continue
    if (key === "toJSON" && strictPrototypeKeys) invalid(`${where} must not define toJSON`)
    if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${childPath(where, key)} must be a data property, not a getter or setter`)
    if (descriptor.enumerable !== true) invalid(`${childPath(where, key)} must be an enumerable field`)
    if (key === "toJSON" && typeof descriptor.value === "function") invalid(`${where}.toJSON must be a JSON value, not a callable serializer`)
    if (strictPrototypeKeys && DANGEROUS_JSON_KEYS.has(key)) invalid(`${where} must not contain a prototype key`)
    if (descriptor.value === undefined && allowUndefined) continue
    validateJsonData(descriptor.value, childPath(where, key), seen, strictPrototypeKeys, allowUndefined)
  }
  seen.delete(value)
}

/** Clone validated ordinary JSON data from descriptors, never from getters or custom serializers. */
function cloneValidated<T>(value: unknown, allowUndefined = false): T {
  if (value === null || typeof value !== "object") return value as T
  if (Array.isArray(value)) {
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length")
    const length = lengthDescriptor !== undefined && "value" in lengthDescriptor ? (lengthDescriptor.value as number) : 0
    const array: unknown[] = new Array(length)
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
      const child = cloneValidated(descriptor?.value, allowUndefined)
      array[index] = child === undefined && allowUndefined ? null : child
    }
    return array as T
  }
  const record: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    const child = cloneValidated(descriptor?.value, allowUndefined)
    if (child === undefined && allowUndefined) continue
    Object.defineProperty(record, key, { value: child, enumerable: true, configurable: true, writable: true })
  }
  return record as T
}

/** Clone ordinary JSON data, refusing values the fixture cannot carry before any serialization or getter runs. */
function cloneJson<T>(value: T, what: string, strictPrototypeKeys = false, allowUndefined = false): T {
  validateJsonData(value, what, new WeakSet<object>(), strictPrototypeKeys, allowUndefined)
  const cloned = cloneValidated<T>(value, allowUndefined)
  validateJsonData(cloned, what, new WeakSet<object>(), strictPrototypeKeys, allowUndefined)
  return cloned
}

/** Descriptor-validate and clone ordinary JSON data crossing the parent/worker adapter bridge before IPC can serialize it. */
export function cloneSyntheticJson<T>(value: T, what: string): T {
  return cloneJson(value, what, false, true)
}

/** Read the fixture option once from an own data descriptor without invoking own or inherited accessors. */
export function readSyntheticFixtureOption(options: unknown): { readonly fixture: SyntheticProviderFixture | undefined; readonly problem?: string } {
  const objectLike = (typeof options === "object" && options !== null) || typeof options === "function"
  if (!objectLike) return { fixture: undefined }
  const target = options as object
  let descriptor: PropertyDescriptor | undefined
  try {
    descriptor = Object.getOwnPropertyDescriptor(target, "fixture")
  } catch {
    return { fixture: undefined, problem: "the fixture option must be an own data property and could not be read safely" }
  }
  if (descriptor === undefined) {
    let inherited = false
    try {
      inherited = "fixture" in target
    } catch {
      inherited = true
    }
    if (inherited) return { fixture: undefined, problem: "the fixture option must be an own data property, not an inherited property or accessor" }
    return { fixture: undefined }
  }
  if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) {
    return { fixture: undefined, problem: "the fixture option must be an own data property, not a getter or setter" }
  }
  const fixture = descriptor.value
  return fixture === undefined ? { fixture: undefined } : { fixture: fixture as SyntheticProviderFixture }
}

/** True only for uncustomized native promises from this realm; subclass and property-customized promises are rejected without invocation. */
export function isPlainNativePromise(value: unknown): value is Promise<unknown> {
  if (!isPromise(value)) return false
  try {
    if (Object.getPrototypeOf(value) !== Promise.prototype) return false
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key === "string") return false
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined || !Object.prototype.hasOwnProperty.call(descriptor, "value")) return false
    }
    return true
  } catch {
    return false
  }
}

/** Descriptor-validate and clone host plugin options input before any spread, IPC or schema validation can access nested getters. */
export function cloneSyntheticHostOptions(value: unknown, what = "host options"): Record<string, unknown> {
  if (!plain(value)) invalid(`${what} must be an object of plugin JSON options`)
  const cloned = cloneJson(value, what, false, true)
  if (!plain(cloned)) invalid(`${what} must be an object of plugin JSON options`)
  return cloned as Record<string, unknown>
}

/** Validate synthetic response headers without invoking accessors, returning their plain string map when present. */
export function validateSyntheticResponseHeaders(headers: unknown, where = "provider response.headers"): Record<string, string> | undefined {
  if (headers === undefined) return undefined
  if (!plain(headers) || Array.isArray(headers)) invalid(`${where} must be an object of HTTP header names to string values`)
  const prototype = Object.getPrototypeOf(headers)
  if (prototype !== Object.prototype && prototype !== null) invalid(`${where} must be an ordinary JSON object of HTTP headers`)
  const record: Record<string, string> = {}
  for (const key of Reflect.ownKeys(headers)) {
    if (typeof key !== "string") invalid(`${where} must not contain symbol fields`)
    const descriptor = Object.getOwnPropertyDescriptor(headers, key)
    if (descriptor === undefined) continue
    if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${childPath(where, key)} must be a data property, not a getter or setter`)
    if (descriptor.enumerable !== true) invalid(`${childPath(where, key)} must be an enumerable field`)
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(key)) invalid(`${where} contains an invalid HTTP header name`)
    if (typeof descriptor.value !== "string") invalid(`${childPath(where, key)} must be a string HTTP header value`)
    if (!/^[\t\x20-\x7e\x80-\xff]*$/.test(descriptor.value)) invalid(`${where} contains an invalid HTTP header value`)
    record[key] = descriptor.value
  }
  return record
}

function checkReservedOptionKeys(value: unknown, where: string): void {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) checkReservedOptionKeys(value[index], `${where}[${index}]`)
    return
  }
  if (!plain(value)) return
  for (const key of Object.keys(value)) {
    if (RESERVED_OPTION_KEYS.has(key)) invalid(`${where}.${key} is reserved and cannot be supplied by a synthetic fixture`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    checkReservedOptionKeys(descriptor?.value, childPath(where, key))
  }
}

function checkOptions(value: unknown): Record<string, unknown> {
  if (!plain(value)) invalid("options must be an object of plugin-specific JSON options")
  validateJsonData(value, "options", new WeakSet<object>(), true)
  checkReservedOptionKeys(value, "options")
  const options = cloneJson(value, "options", true)
  checkNoRealCredentials(options, "options")
  return deepFreeze(options)
}

function checkMcpStatus(value: unknown): Record<string, SyntheticMcpStatus> {
  if (!plain(value)) invalid("mcpStatus must be a map of server name to MCP status")
  validateJsonData(value, "mcpStatus", new WeakSet<object>(), true)
  const statuses: Record<string, SyntheticMcpStatus> = {}
  for (const [name, raw] of Object.entries(value)) {
    if (name === "" || name.trim() === "" || secretKinds(name).length > 0) invalid("mcpStatus must use clean non-empty server names without credentials")
    if (/[\x00-\x1f\x7f]/.test(name)) invalid("mcpStatus keys must be non-empty one-line server names")
    const where = childPath("mcpStatus", name)
    if (!plain(raw)) invalid(`${where} must be an object with status`)
    const keys = Object.keys(raw)
    const status = raw["status"]
    if (status === "connected" || status === "pending" || status === "disabled") {
      if (keys.length !== 1) invalid(`${where} with status ${status} must not carry other fields`)
      statuses[name] = { status }
      continue
    }
    if (status === "failed" || status === "needs_auth") {
      const error = raw["error"]
      if (keys.length !== 2 || !keys.includes("error")) invalid(`${where} with status ${status} must carry only status and error`)
      if (typeof error !== "string" || error.trim() === "" || error.length > 300 || /[\x00-\x1f\x7f]/.test(error)) {
        invalid(`${where}.error must be one non-empty line of at most 300 characters`)
      }
      statuses[name] = { status, error }
      continue
    }
    invalid(`${where}.status must be connected, pending, disabled, failed or needs_auth`)
  }
  checkNoRealCredentials(statuses, "mcpStatus")
  return deepFreeze(statuses)
}

function checkSyntheticCredential(value: unknown, where: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== "string" || !value.startsWith("synthetic-") || value.length <= "synthetic-".length) {
    invalid(`${where} must be a clearly synthetic credential starting with "synthetic-"`)
  }
  if (secretKinds(value).length > 0) invalid(`${where} looks like a real credential; use a synthetic-… value`)
  if (/\s/.test(value)) invalid(`${where} must not contain whitespace`)
  return value
}

/** Reject real-looking credentials in string leaves, array elements and keys, using clean paths that never echo them. */
function checkNoRealCredentials(value: unknown, where: string): void {
  if (typeof value === "string") {
    if (value !== "" && secretKinds(value).length > 0) invalid(`${where} must not contain a real credential; use non-secret data or a synthetic-… value`)
    return
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) checkNoRealCredentials(value[index], `${where}[${index}]`)
    return
  }
  if (!plain(value)) return
  for (const key of Object.keys(value)) {
    if (key !== "" && secretKinds(key).length > 0) invalid(`${where} must not contain a credential-like key; use a neutral key name`)
    const item = value[key]
    const path = childPath(where, key)
    if (key !== "" && secretKinds(key).length === 0 && /(?:token|secret|password|passwd|pwd|api[_-]?key|authorization|cookie|credential)$/i.test(key)) {
      if (typeof item === "string" && item !== "" && !item.startsWith("synthetic-")) {
        invalid(`${path} must be a synthetic-… value, never a real credential`)
      }
      if (Array.isArray(item)) {
        for (const [index, entry] of item.entries()) {
          if (typeof entry === "string" && entry !== "" && !entry.startsWith("synthetic-")) {
            invalid(`${path}[${index}] must be a synthetic-… value, never a real credential`)
          }
        }
      }
    }
    if (key === "credential" && plain(item)) {
      for (const field of ["value", "key", "access", "secret", "token"]) {
        const held = item[field]
        if (typeof held === "string" && held !== "" && !held.startsWith("synthetic-")) {
          invalid(`${childPath(path, field)} must be a synthetic-… value, never a real credential`)
        }
      }
    }
    checkNoRealCredentials(item, path)
  }
}

/** Reject real-looking credentials in provider state without echoing the unsafe leaves. */
export function checkSyntheticStateCredentials(value: unknown, what = "provider state"): void {
  checkNoRealCredentials(value, what)
}

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null) return value
  if (seen.has(value as object)) return value
  seen.add(value as object)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child, seen)
  return Object.freeze(value)
}

function valueNamesTarget(value: unknown, target: string): boolean {
  if (typeof value === "string") return value === target
  if (Array.isArray(value)) return value.some((item) => valueNamesTarget(item, target))
  if (plain(value)) return Object.entries(value).some(([key, item]) => key === target || valueNamesTarget(item, target))
  return false
}

function expectedTransitionOf(value: unknown, where: string, target: string): SyntheticStateTransition {
  if (!plain(value)) invalid(`${where}.state must be an object with path, optional identity, before and after`)
  const rawPath = ownField(value, "path", `${where}.state`)
  if (!Array.isArray(rawPath)) invalid(`${where}.state.path must be an array of state keys`)
  const path: string[] = []
  for (let index = 0; index < rawPath.length; index += 1) {
    const segment = ownArrayItem(rawPath, index, `${where}.state.path`)
    if (typeof segment !== "string" || segment.trim() === "") invalid(`${where}.state.path[${index}] must be a non-empty key`)
    path.push(segment)
  }
  let identity: Record<string, unknown> | undefined
  const rawIdentity = ownField(value, "identity", `${where}.state`)
  if (rawIdentity !== undefined) {
    if (!plain(rawIdentity) || Object.keys(rawIdentity).length === 0) {
      invalid(`${where}.state.identity must be a non-empty identity object`)
    }
    for (const [key, item] of ownRecordEntries(rawIdentity, `${where}.state.identity`)) {
      if (key.trim() === "" || item === undefined) invalid(`${where}.state.identity.${key || "(empty)"} must be a JSON identity field`)
    }
    identity = cloneJson(rawIdentity, `${where}.state.identity`) as Record<string, unknown>
    checkNoRealCredentials(identity, `${where}.state.identity`)
  }
  const beforeDescriptor = Object.getOwnPropertyDescriptor(value, "before")
  const afterDescriptor = Object.getOwnPropertyDescriptor(value, "after")
  if (beforeDescriptor !== undefined && !Object.prototype.hasOwnProperty.call(beforeDescriptor, "value")) {
    invalid(`${where}.state.before must be a data property, not a getter or setter`)
  }
  if (afterDescriptor !== undefined && !Object.prototype.hasOwnProperty.call(afterDescriptor, "value")) {
    invalid(`${where}.state.after must be a data property, not a getter or setter`)
  }
  const hasBefore = beforeDescriptor !== undefined
  const hasAfter = afterDescriptor !== undefined
  const beforeRaw = beforeDescriptor?.value
  const afterRaw = afterDescriptor?.value
  if (hasBefore && beforeRaw === undefined) invalid(`${where}.state.before must be a JSON value; omit it when the entity is absent`)
  if (hasAfter && afterRaw === undefined) invalid(`${where}.state.after must be a JSON value; omit it when the entity is absent`)
  if (!hasBefore && !hasAfter) invalid(`${where}.state must declare at least one of before or after`)
  const before = hasBefore ? cloneJson(beforeRaw, `${where}.state.before`) : undefined
  const after = hasAfter ? cloneJson(afterRaw, `${where}.state.after`) : undefined
  if (hasBefore) checkNoRealCredentials(before, `${where}.state.before`)
  if (hasAfter) checkNoRealCredentials(after, `${where}.state.after`)
  if (hasBefore && hasAfter && canonicalJson(before) === canonicalJson(after)) {
    invalid(`${where}.state before and after must describe a real transition, not the same value`)
  }
  const targetBearing =
    path.includes(target) ||
    (identity !== undefined && valueNamesTarget(identity, target)) ||
    (hasBefore && valueNamesTarget(before, target)) ||
    (hasAfter && valueNamesTarget(after, target))
  if (!targetBearing) invalid(`${where}.state must name the expected target ${JSON.stringify(target)} in its path, identity, before or after`)
  return {
    path,
    ...(identity === undefined ? {} : { identity }),
    ...(hasBefore ? { before } : {}),
    ...(hasAfter ? { after } : {}),
  }
}

function expectedEffectOf(value: unknown, where: string, accounts: readonly SyntheticAccountSpec[]): SyntheticExpectedEffect {
  if (!plain(value)) invalid(`${where} must be an object with operation, account, target and state`)
  const operation = ownField(value, "operation", where)
  const target = ownField(value, "target", where)
  const account = ownField(value, "account", where)
  if (typeof operation !== "string" || operation.trim() === "") invalid(`${where}.operation must be a non-empty operation`)
  if (typeof target !== "string" || target.trim() === "") invalid(`${where}.target must be a non-empty target`)
  if (typeof account !== "string" || account.trim() === "") invalid(`${where}.account must be a non-empty account alias`)
  if (!isAlias(account)) invalid(`${where}.account must be a valid lowercase alias`)
  if (accounts.length > 0 && !accounts.some((entry) => entry.alias === account)) {
    invalid(`${where}.account ${JSON.stringify(account)} is not one of the fixture accounts ${accounts.map((entry) => entry.alias).join(", ")}`)
  }
  if (secretKinds(operation).length > 0 || secretKinds(target).length > 0) invalid(`${where} looks like a real credential`)
  const stateValue = ownField(value, "state", where)
  if (stateValue === undefined) invalid(`${where}.state must declare the independent expected before/after state transition`)
  const state = expectedTransitionOf(stateValue, where, target)
  return { operation, account, target, state }
}

/** Read one own data property of the fixture spec without invoking inherited or accessor code. */
function ownSpecValue(spec: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(spec, key)
  if (descriptor === undefined) return undefined
  if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${key} must be a data property, not a getter or setter`)
  return descriptor.value
}

function ownField(value: Record<string, unknown>, key: string, where: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (descriptor === undefined) return undefined
  if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${where}.${key} must be a data property, not a getter or setter`)
  return descriptor.value
}

function ownArrayItem(value: readonly unknown[], index: number, where: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
  if (descriptor === undefined) return undefined
  if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${where}[${index}] must be a data property, not a getter or setter`)
  return descriptor.value
}

function ownRecordEntries(value: Record<string, unknown>, where: string): Array<readonly [string, unknown]> {
  const entries: Array<readonly [string, unknown]> = []
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined) continue
    if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) invalid(`${childPath(where, key)} must be a data property, not a getter or setter`)
    entries.push([key, descriptor.value])
  }
  return entries
}

/** Create a trusted, typed synthetic provider fixture. The only way to make one conformance accepts. */
export function syntheticProviderFixture(spec: SyntheticProviderFixtureSpec): SyntheticProviderFixture {
  if (!plain(spec)) invalid("the fixture spec must be an object")
  const specRecord = spec as unknown as Record<string, unknown>
  const pluginName = ownSpecValue(specRecord, "plugin")
  if (typeof pluginName !== "string" || pluginName.trim() === "") invalid("plugin must name the plugin's manifest name")
  const accountsRaw = ownSpecValue(specRecord, "accounts")
  const accountsInput = accountsRaw ?? []
  if (!Array.isArray(accountsInput)) invalid("accounts must be an array")
  const aliases = new Set<string>()
  const accounts: SyntheticAccountSpec[] = []
  for (let index = 0; index < accountsInput.length; index += 1) {
    const account = ownArrayItem(accountsInput, index, "accounts")
    const where = `accounts[${index}]`
    if (!plain(account)) invalid(`${where} must be an object`)
    const alias = ownField(account, "alias", where)
    if (typeof alias !== "string" || !isAlias(alias)) invalid(`${where}.alias must be a valid lowercase alias`)
    if (aliases.has(alias)) invalid(`accounts repeats alias ${alias}`)
    aliases.add(alias)
    const profileRaw = ownField(account, "profile", where)
    if (profileRaw !== undefined && !plain(profileRaw)) invalid(`${where}.profile must be an object`)
    const profile = profileRaw === undefined ? undefined : cloneJson(profileRaw, `${where}.profile`)
    if (profile !== undefined) checkNoRealCredentials(profile, `${where}.profile`)
    const credential = checkSyntheticCredential(ownField(account, "credential", where), `${where}.credential`)
    accounts.push({
      alias,
      ...(profile === undefined ? {} : { profile }),
      ...(credential === undefined ? {} : { credential }),
    })
  }
  const rawOptions = ownSpecValue(specRecord, "options")
  const rawMcpStatus = ownSpecValue(specRecord, "mcpStatus")
  const options = rawOptions === undefined ? deepFreeze({}) : checkOptions(rawOptions)
  const mcpStatus = rawMcpStatus === undefined ? deepFreeze({}) : checkMcpStatus(rawMcpStatus)
  const rawStateInput = ownSpecValue(specRecord, "state")
  const rawState = rawStateInput ?? {}
  if (!plain(rawState)) invalid("state must be an object")
  const state = cloneJson(rawState, "state")
  checkNoRealCredentials(state, "state")
  const rawInputsInput = ownSpecValue(specRecord, "inputs")
  const rawInputs = rawInputsInput ?? {}
  if (!plain(rawInputs)) invalid("inputs must be a map of method name to input object")
  const inputs: Record<string, Record<string, unknown>> = {}
  for (const [method, input] of ownRecordEntries(rawInputs, "inputs")) {
    if (!plain(input)) invalid(`inputs.${method} must be an object`)
    const cloned = cloneJson(input, `inputs.${method}`) as Record<string, unknown>
    checkNoRealCredentials(cloned, `inputs.${method}`)
    inputs[method] = cloned
  }
  let expectedEffects: Record<string, SyntheticExpectedEffect> = {}
  const rawExpectedInput = ownSpecValue(specRecord, "expectedEffects")
  if (rawExpectedInput !== undefined) {
    if (!plain(rawExpectedInput)) invalid("expectedEffects must be a map of method name to expected operation/account/target")
    for (const [method, expected] of ownRecordEntries(rawExpectedInput, "expectedEffects")) {
      if (method.trim() === "") invalid("expectedEffects keys must be method names")
      expectedEffects[method] = expectedEffectOf(expected, `expectedEffects.${method}`, accounts)
    }
  }
  expectedEffects = cloneJson(expectedEffects, "expectedEffects") as Record<string, SyntheticExpectedEffect>
  const fetchRaw = ownSpecValue(specRecord, "fetch")
  if (fetchRaw !== undefined && typeof fetchRaw !== "function") invalid("fetch must be a function")
  let mcp: SyntheticMcpBackend | undefined
  const rawMcp = ownSpecValue(specRecord, "mcp")
  if (rawMcp !== undefined) {
    if (!plain(rawMcp)) invalid("mcp must be an object")
    const rawTools = ownField(rawMcp, "tools", "mcp")
    if (!Array.isArray(rawTools)) invalid("mcp.tools must be an array")
    const names = new Set<string>()
    const tools: SyntheticMcpTool[] = []
    for (let index = 0; index < rawTools.length; index += 1) {
      const tool = ownArrayItem(rawTools, index, "mcp.tools")
      const where = `mcp.tools[${index}]`
      if (!plain(tool)) invalid(`${where} must be an object`)
      const toolName = ownField(tool, "name", where)
      if (typeof toolName !== "string" || toolName.trim() === "") invalid(`${where}.name must be a non-empty string`)
      if (secretKinds(toolName).length > 0) invalid("mcp.tools names must not contain a real credential; use a neutral tool name")
      if (names.has(toolName)) invalid(`mcp.tools repeats a tool name at index ${index}`)
      names.add(toolName)
      const mutating = ownField(tool, "mutating", where)
      if (mutating !== undefined && typeof mutating !== "boolean") invalid(`${where}.mutating must be a boolean`)
      const argumentsRaw = ownField(tool, "arguments", where)
      if (argumentsRaw !== undefined && !plain(argumentsRaw)) invalid(`${where}.arguments must be an object`)
      const args = argumentsRaw === undefined ? undefined : cloneJson(argumentsRaw, `${where}.arguments`)
      if (args !== undefined) checkNoRealCredentials(args, `${where}.arguments`)
      tools.push({
        name: toolName,
        ...(mutating === undefined ? {} : { mutating }),
        ...(args === undefined ? {} : { arguments: args }),
      })
    }
    const callRaw = ownField(rawMcp, "call", "mcp")
    if (callRaw !== undefined && typeof callRaw !== "function") invalid("mcp.call must be a function")
    const call = callRaw as SyntheticMcpBackend["call"]
    mcp = { tools, ...(call === undefined ? {} : { call }) }
  }
  const answerAskRaw = ownSpecValue(specRecord, "answerAsk")
  if (answerAskRaw !== undefined && typeof answerAskRaw !== "function") invalid("answerAsk must be a function")
  let uncertain: { readonly method: string } | undefined
  const rawUncertain = ownSpecValue(specRecord, "uncertain")
  if (rawUncertain !== undefined) {
    if (!plain(rawUncertain)) invalid("uncertain.method must name a mutation method")
    const method = ownField(rawUncertain, "method", "uncertain")
    if (typeof method !== "string" || method.trim() === "") {
      invalid("uncertain.method must name a mutation method")
    }
    uncertain = Object.freeze({ method })
  }
  const canonical: SyntheticProviderFixtureSpec = {
    plugin: pluginName,
    accounts,
    options,
    state,
    inputs,
    expectedEffects,
    mcpStatus,
    ...(fetchRaw === undefined ? {} : { fetch: fetchRaw as SyntheticProviderFixtureSpec["fetch"] }),
    ...(mcp === undefined ? {} : { mcp }),
    ...(answerAskRaw === undefined ? {} : { answerAsk: answerAskRaw as SyntheticProviderFixtureSpec["answerAsk"] }),
    ...(uncertain === undefined ? {} : { uncertain }),
  }
  const fixture: SyntheticProviderFixture = Object.freeze({
    kind: "synthetic-provider-fixture",
    plugin: pluginName,
    accounts: deepFreeze(accounts),
    options,
    state: deepFreeze(cloneJson(state, "state")),
    inputs: deepFreeze(cloneJson(inputs, "inputs")),
    expectedEffects: deepFreeze(cloneJson(expectedEffects, "expectedEffects")),
    mcpStatus,
    ...(uncertain === undefined ? {} : { uncertain }),
  })
  trusted.set(fixture, canonical)
  return fixture
}

/** True only for a fixture object created by {@link syntheticProviderFixture}; copies and plain objects are refused. */
export function isTrustedSyntheticFixture(value: unknown): value is SyntheticProviderFixture {
  return typeof value === "object" && value !== null && trusted.has(value as SyntheticProviderFixture)
}

/** The canonical spec behind a trusted fixture, or undefined for anything else. */
export function syntheticFixtureSpec(value: unknown): SyntheticProviderFixtureSpec | undefined {
  return isTrustedSyntheticFixture(value) ? trusted.get(value) : undefined
}

/** Split a trusted fixture into serializable worker data and parent-side adapter callbacks. */
export function serializeSyntheticFixture(fixture: SyntheticProviderFixture): { readonly serialized: SyntheticSerializedFixture; readonly adapters: SyntheticFixtureAdapters } {
  const spec = trusted.get(fixture)
  if (spec === undefined) throw new Error("SYNTHETIC_FIXTURE_UNTRUSTED: the synthetic provider fixture was not created by syntheticProviderFixture. Next step: use the factory export.")
  const serialized: SyntheticSerializedFixture = {
    plugin: spec.plugin,
    accounts: cloneJson(spec.accounts ?? [], "accounts"),
    options: cloneJson(spec.options ?? {}, "options"),
    state: cloneJson(spec.state ?? {}, "state"),
    inputs: cloneJson(spec.inputs ?? {}, "inputs"),
    expectedEffects: cloneJson(spec.expectedEffects ?? {}, "expectedEffects"),
    mcpStatus: cloneJson(spec.mcpStatus ?? {}, "mcpStatus"),
    ...(spec.uncertain === undefined ? {} : { uncertain: spec.uncertain }),
    mcpTools: cloneJson(spec.mcp?.tools ?? [], "mcp.tools"),
    hasFetch: spec.fetch !== undefined,
    hasAnswerAsk: spec.answerAsk !== undefined,
    hasMcp: spec.mcp !== undefined,
    hasMcpCall: spec.mcp?.call !== undefined,
  }
  const adapters: SyntheticFixtureAdapters = {
    ...(spec.fetch === undefined ? {} : { fetch: spec.fetch }),
    ...(spec.answerAsk === undefined ? {} : { answerAsk: spec.answerAsk }),
    ...(spec.mcp?.call === undefined ? {} : { mcpCall: spec.mcp.call }),
  }
  return { serialized, adapters }
}

/** Validate effective fixture options against the plugin manifest's closed options schema. */
export function fixtureOptionsProblems(manifest: Manifest, options: Readonly<Record<string, unknown>>): string[] {
  const result = validate(manifest.options as JsonSchema, options)
  return result.ok ? [] : [...result.problems]
}

/** An error representing a provider failure whose effect may already have happened. */
export class SyntheticUncertainError extends Error {
  constructor(message = "UNAVAILABLE: the synthetic provider connection failed after the effect was applied. Next step: check provider state before retrying; the kit does not retry.") {
    super(message)
    this.name = "SyntheticUncertainError"
  }
}

class SyntheticFetchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SyntheticFetchError"
  }
}

/** Validate and normalise one recorded effect against the fixture accounts and the active call context. */
export function normalizeSyntheticEffect(
  input: unknown,
  context: { readonly method?: string | undefined; readonly account?: string | undefined; readonly accounts: readonly SyntheticAccountSpec[]; readonly where?: string | undefined },
): SyntheticEffect {
  const where = context.where ?? "recordEffect"
  if (!plain(input)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where} needs { operation, target, account? }. Next step: call context.recordEffect with an exact operation, account and target.`)
  const read = (key: string): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(input, key)
    if (descriptor === undefined) return undefined
    if (!Object.prototype.hasOwnProperty.call(descriptor, "value")) {
      throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.${key} must be a data property, not a getter or setter`)
    }
    return descriptor.value
  }
  const operation = read("operation")
  const target = read("target")
  const rawAccount = read("account")
  const detail = read("detail")
  if (typeof operation !== "string" || operation.trim() === "") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.operation must be a non-empty string`)
  if (typeof target !== "string" || target.trim() === "") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.target must be a non-empty string`)
  if (detail !== undefined && !plain(detail)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.detail must be an object`)
  const aliases = context.accounts.map((account) => account.alias)
  let account: string | undefined
  if (rawAccount !== undefined && typeof rawAccount !== "string") throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account must be an account alias`)
  if (typeof rawAccount === "string" && rawAccount !== "") account = rawAccount
  if (account !== undefined && context.account !== undefined && account !== context.account) {
    throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account ${JSON.stringify(account)} does not match the active account ${JSON.stringify(context.account)}`)
  }
  if (account === undefined) account = context.account
  if (account === undefined) {
    if (aliases.length > 0) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account is required for a fixture with accounts (${aliases.join(", ")})`)
    account = "default"
  }
  if (aliases.length > 0 && !aliases.includes(account)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account ${JSON.stringify(account)} is not one of ${aliases.join(", ")}`)
  if (!isAlias(account)) throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${where}.account must be a valid lowercase alias`)
  const clonedDetail = detail === undefined ? {} : (cloneJson(detail, `${where}.detail`) as Record<string, unknown>)
  if (detail !== undefined) checkNoRealCredentials(clonedDetail, `${where}.detail`)
  return {
    operation,
    account,
    target,
    ...(context.method === undefined ? {} : { method: context.method }),
    detail: clonedDetail,
  }
}

export interface SyntheticRuntimeInit {
  readonly spec: SyntheticProviderFixtureSpec
  readonly pluginName: string
  readonly bridge: SyntheticAdapterBridge
}

/** The live synthetic provider state during one isolated host worker. */
export class SyntheticRuntime implements SyntheticRuntimeView {
  readonly plugin: string
  readonly accounts: readonly SyntheticAccountSpec[]
  readonly options: Readonly<Record<string, unknown>>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, SyntheticExpectedEffect>>
  readonly mcpStatus: Readonly<Record<string, SyntheticMcpStatus>>
  state: Record<string, unknown>
  readonly effects: SyntheticEffect[] = []
  readonly requests: SyntheticRequestRecord[] = []
  readonly prompts: SyntheticPromptRecord[] = []
  readonly mcpCalls: SyntheticMcpCallRecord[] = []
  readonly providerErrors: string[] = []
  readonly mcpServers = new Map<string, unknown>()
  private readonly spec: SyntheticProviderFixtureSpec
  private readonly pluginName: string
  private readonly bridge: SyntheticAdapterBridge
  private readonly credentials: Record<string, string>
  private readonly frames: { method?: string | undefined; account?: string | undefined }[] = []
  private uncertainArmed: string | undefined

  constructor(init: SyntheticRuntimeInit) {
    this.spec = init.spec
    this.plugin = init.spec.plugin
    this.pluginName = init.pluginName
    this.bridge = init.bridge
    this.accounts = init.spec.accounts ?? []
    this.options = deepFreeze(cloneJson(init.spec.options ?? {}, "options") as Record<string, unknown>)
    this.inputs = init.spec.inputs ?? {}
    this.expectedEffects = init.spec.expectedEffects ?? {}
    this.mcpStatus = deepFreeze(cloneJson(init.spec.mcpStatus ?? {}, "mcpStatus") as Record<string, SyntheticMcpStatus>)
    this.state = cloneJson(init.spec.state ?? {}, "state") as Record<string, unknown>
    this.credentials = Object.fromEntries(this.accounts.flatMap((account) => (account.credential === undefined ? [] : [[account.alias, account.credential]])))
  }

  /** @internal Set the current contract method/account for effect attribution and fault arming. */
  beginCall(method: string | undefined, account?: string): void {
    this.frames.push({ method, account })
  }

  /** @internal */
  endCall(): void {
    this.frames.pop()
  }

  private active(): { method?: string | undefined; account?: string | undefined } {
    return this.frames.at(-1) ?? {}
  }

  /** @internal Arm the uncertain fault for the next recorded effect inside `method`; a single use. */
  armUncertain(method: string): void {
    this.uncertainArmed = method
  }

  /** @internal Disarm any pending uncertain fault. */
  clearUncertain(): void {
    this.uncertainArmed = undefined
  }

  /** @internal Reset provider state to the fixture's initial state before one mutation probe. */
  resetState(): void {
    this.state = cloneJson(this.spec.state ?? {}, "state") as Record<string, unknown>
  }

  /** Snapshot the current in-memory provider state as canonical JSON text. */
  stateSnapshot(): string {
    return canonicalJson(this.state)
  }

  /** True when the adapter supplies a controlled mock MCP backend. */
  get hasMcpBackend(): boolean {
    return this.spec.mcp !== undefined
  }

  /** The mock tools the adapter declares. */
  get mcpTools(): readonly SyntheticMcpTool[] {
    return this.spec.mcp?.tools ?? []
  }

  private callContext(accountOverride?: string): SyntheticAdapterCallContext {
    const active = this.active()
    const account = accountOverride ?? active.account
    return {
      state: cloneJson(this.state, "state") as Record<string, unknown>,
      ...(active.method === undefined ? {} : { method: active.method }),
      ...(account === undefined ? {} : { account }),
      credentials: { ...this.credentials },
      ...(this.uncertainArmed === undefined ? {} : { armedUncertain: this.uncertainArmed }),
    }
  }

  private absorb(outcome: SyntheticAdapterOutcome): void {
    if (!plain(outcome)) {
      this.providerErrors.push("adapter outcome has no provider state")
      throw new Error("UNAVAILABLE: the synthetic provider adapter returned no state. Next step: return the mutated state with every adapter outcome.")
    }
    let state: Record<string, unknown> | undefined
    let stateError: unknown
    try {
      const stateDescriptor = Object.getOwnPropertyDescriptor(outcome, "state")
      if (stateDescriptor === undefined || !Object.prototype.hasOwnProperty.call(stateDescriptor, "value")) {
        throw new Error("UNAVAILABLE: the synthetic provider adapter returned no state. Next step: return the mutated state with every adapter outcome.")
      }
      const rawState = stateDescriptor.value
      if (!plain(rawState)) throw new Error("UNAVAILABLE: the synthetic provider adapter returned an invalid state object. Next step: return the mutated plain state object with every adapter outcome.")
      const candidate = cloneJson(rawState, "provider state") as Record<string, unknown>
      checkNoRealCredentials(candidate, "provider state")
      state = candidate
    } catch (error) {
      stateError = error
      this.providerErrors.push("adapter outcome has no usable provider state")
    }
    if (state !== undefined) this.state = state
    const active = this.active()
    const effectsDescriptor = Object.getOwnPropertyDescriptor(outcome, "effects")
    let effectItems: readonly unknown[] = []
    if (effectsDescriptor !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(effectsDescriptor, "value")) {
        if (stateError === undefined) stateError = new Error("SYNTHETIC_FIXTURE_INVALID: provider effects must be a data property, not a getter or setter")
      } else if (effectsDescriptor.value !== undefined) {
        if (!Array.isArray(effectsDescriptor.value)) {
          if (stateError === undefined) stateError = new Error("SYNTHETIC_FIXTURE_INVALID: provider effects must be an array")
        } else effectItems = effectsDescriptor.value
      }
    }
    for (const rawEffect of effectItems) {
      if (!plain(rawEffect)) continue
      const effect = rawEffect
      const operation = ownField(effect, "operation", "provider effect")
      const target = ownField(effect, "target", "provider effect")
      const account = ownField(effect, "account", "provider effect")
      const detail = ownField(effect, "detail", "provider effect")
      const method = ownField(effect, "method", "provider effect")
      const normalized = normalizeSyntheticEffect(
        { operation, target, ...(account === undefined ? {} : { account }), ...(detail === undefined ? {} : { detail }) },
        { method: active.method, account: active.account, accounts: this.accounts, where: "provider effect" },
      )
      this.effects.push({ ...normalized, ...(active.method === undefined && method === undefined ? {} : { method: active.method ?? (method as string | undefined) }) })
    }
    if (outcome.uncertainFired === true) this.uncertainArmed = undefined
    if (stateError !== undefined) throw stateError
    if (outcome.error !== undefined) {
      const error = new Error(outcome.error.message)
      error.name = outcome.error.name
      if (outcome.error.code !== undefined) (error as Error & { code?: string }).code = outcome.error.code
      if (outcome.error.uncertain === true) throw new SyntheticUncertainError(outcome.error.message)
      throw error
    }
  }

  /** The fake OpenCode integration connection for an alias, when the adapter supplied a synthetic credential. */
  integrationActive(integrationID: string): { readonly integrationID: string; readonly account: string } | undefined {
    for (const account of this.accounts) {
      let expected: string
      try {
        expected = accountName(this.pluginName, account.alias)
      } catch {
        continue
      }
      if ((integrationID === expected || integrationID === account.alias) && account.credential !== undefined) {
        return { integrationID, account: account.alias }
      }
    }
    return undefined
  }

  /** Resolve a fake connection to a synthetic OAuth credential for the credential store. */
  integrationResolve(connection: unknown): { readonly type: "oauth"; readonly access: string; readonly metadata: { readonly account: string } } | undefined {
    if (!plain(connection)) return undefined
    const alias = connection["account"]
    if (typeof alias !== "string") return undefined
    const account = this.accounts.find((entry) => entry.alias === alias)
    if (account?.credential === undefined) return undefined
    return { type: "oauth", access: account.credential, metadata: { account: alias } }
  }

  /** What the fake `ctx.mcp.list()` answers: the servers the plugin registered through `ctx.mcp.transform`, with controlled status. */
  mcpList(): { readonly data: readonly { readonly name: string; readonly status: SyntheticMcpStatus; readonly integrationID: string }[] } {
    return {
      data: [...this.mcpServers.keys()].map((name) => {
        const status = Object.hasOwn(this.mcpStatus, name) ? this.mcpStatus[name] : ({ status: "connected" } as const)
        return { name, status: cloneJson(status, "mcpStatus") as SyntheticMcpStatus, integrationID: name }
      }),
    }
  }

  /** @internal Record one `ctx.mcp.transform` server config. */
  registerMcpServer(name: string, config: unknown): void {
    this.mcpServers.set(name, config)
  }

  /** @internal */
  removeMcpServer(name: string): void {
    this.mcpServers.delete(name)
  }

  /** Execute one controlled mock MCP tool call after the host's permission check. */
  async invokeMcp(call: SyntheticMcpCall): Promise<unknown> {
    const backend = this.spec.mcp
    const tool = backend?.tools.find((entry) => entry.name === call.tool)
    if (backend === undefined || tool === undefined) {
      throw new Error(`UNAVAILABLE: the synthetic MCP backend has no tool ${call.tool}. Next step: declare it in syntheticProviderFixture({ mcp: { tools } }).`)
    }
    const record: SyntheticMcpCallRecord = {
      server: call.server,
      ...(call.account === undefined ? {} : { account: call.account }),
      tool: call.tool,
      arguments: cloneJson(call.arguments, "mcp arguments") as Record<string, unknown>,
      ok: false,
    }
    this.mcpCalls.push(record)
    if (!this.bridge.hasMcpCall) {
      // No default effect: a mutating tool without a real mock handler records nothing and cannot pass the effect proof.
      record.ok = true
      return { ok: true }
    }
    try {
      const returned = this.bridge.mcpCall({ ...call, arguments: cloneJson(call.arguments, "mcp arguments") as Record<string, unknown> }, this.callContext())
      let outcome: SyntheticAdapterOutcome
      if (isPlainNativePromise(returned)) outcome = (await returned) as SyntheticAdapterOutcome
      else if (isPromise(returned)) throw new Error("SYNTHETIC_FIXTURE_INVALID: adapter bridge returned a customized Promise; use a plain native Promise")
      else outcome = returned as SyntheticAdapterOutcome
      this.absorb(outcome)
      const output = outcome.output === undefined ? undefined : cloneJson(outcome.output, "provider output")
      record.ok = true
      return output === undefined ? { ok: true } : output
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      this.providerErrors.push(`mcp ${call.tool}: ${text.slice(0, 200)}`)
      throw error
    }
  }

  private accountOfRequest(headers: Readonly<Record<string, string>>, body: string): string | undefined {
    const haystack = `${Object.values(headers).join("\n")}\n${body}`
    let best: { readonly alias: string; readonly length: number } | undefined
    for (const [alias, credential] of Object.entries(this.credentials)) {
      if (haystack.includes(credential) && (best === undefined || credential.length > best.length)) best = { alias, length: credential.length }
    }
    return best?.alias
  }

  /** @internal Simulated `fetch` with no network fallback. */
  async handleFetch(input: unknown, init?: RequestInit): Promise<Response> {
    let url: string
    let method = init?.method ?? "GET"
    let headerBag: Headers
    let body = ""
    if (input instanceof Request) {
      url = input.url
      method = init?.method ?? input.method
      headerBag = new Headers(input.headers)
      if (init?.headers !== undefined) headerBag = new Headers(init.headers)
      if (init?.body !== undefined) {
        body = bodyText(init.body)
      } else if (method !== "GET" && method !== "HEAD") {
        try {
          body = await input.clone().text()
        } catch {
          body = ""
        }
      }
    } else {
      url = typeof input === "string" ? input : input instanceof URL ? input.href : String(input)
      headerBag = new Headers(init?.headers)
      body = bodyText(init?.body)
    }
    const headers = Object.fromEntries([...headerBag.entries()].map(([key, value]) => [key.toLowerCase(), value]))
    let json: unknown
    if (body.trim() !== "") {
      try {
        json = JSON.parse(body) as unknown
      } catch {
        json = undefined
      }
    }
    const account = this.accountOfRequest(headers, body)
    const request: SyntheticFetchRequest = {
      url,
      method: method.toUpperCase(),
      headers,
      body,
      json,
      ...(account === undefined ? {} : { account }),
    }
    const finish = (record: SyntheticRequestRecord): void => {
      this.requests.push(record)
    }
    const fail = (error: unknown): never => {
      const message = error instanceof Error ? error.message : String(error)
      finish({ url, method: request.method, ...(account === undefined ? {} : { account }), ok: false, error: message.slice(0, 300) })
      throw error
    }
    if (!this.bridge.hasFetch) {
      const missing = new SyntheticFetchError(
        `UNAVAILABLE: the synthetic provider fixture has no fetch handler for ${request.method} ${url}. Next step: supply fetch in syntheticProviderFixture, or remove the provider call.`,
      )
      this.providerErrors.push(`no synthetic fetch handler for ${request.method} ${url}`)
      return fail(missing)
    }
    let outcome: SyntheticAdapterOutcome
    try {
      const returned = this.bridge.fetch(request, this.callContext(account))
      if (isPlainNativePromise(returned)) outcome = (await returned) as SyntheticAdapterOutcome
      else if (isPromise(returned)) throw new Error("SYNTHETIC_FIXTURE_INVALID: adapter bridge returned a customized Promise; use a plain native Promise")
      else outcome = returned as SyntheticAdapterOutcome
    } catch (error) {
      return fail(error)
    }
    try {
      this.absorb(outcome)
    } catch (error) {
      return fail(error)
    }
    const raw = outcome.response
    if (!plain(raw)) {
      const invalidResponse = new SyntheticFetchError("UNAVAILABLE: the synthetic provider fetch handler returned no response object. Next step: return { status?, headers?, body? }.")
      this.providerErrors.push(`invalid synthetic fetch response for ${url}`)
      return fail(invalidResponse)
    }
    const statusDescriptor = Object.getOwnPropertyDescriptor(raw, "status")
    const statusAccessor = statusDescriptor !== undefined && !Object.prototype.hasOwnProperty.call(statusDescriptor, "value")
    const status = statusDescriptor === undefined ? 200 : statusAccessor ? undefined : statusDescriptor.value
    const statusExplicitUndefined = statusDescriptor !== undefined && !statusAccessor && statusDescriptor.value === undefined
    if (statusDescriptor !== undefined && (statusAccessor || statusExplicitUndefined || typeof status !== "number" || !Number.isInteger(status) || status < 200 || status > 599)) {
      const shown = statusAccessor
        ? "an accessor"
        : statusExplicitUndefined
          ? "undefined"
          : status === null
            ? "null"
            : Array.isArray(status)
              ? "an array"
              : typeof status === "string"
                ? "a string"
                : typeof status === "number"
                  ? "a number"
                  : typeof status
      const invalidStatus = new SyntheticFetchError(`UNAVAILABLE: the synthetic provider fetch handler answered invalid status metadata (${shown}) for ${url}. Next step: return an HTTP 200-599 status.`)
      this.providerErrors.push(`invalid synthetic fetch status metadata (${shown})`)
      return fail(invalidStatus)
    }
    const headersDescriptor = Object.getOwnPropertyDescriptor(raw, "headers")
    const headersAccessor = headersDescriptor !== undefined && !Object.prototype.hasOwnProperty.call(headersDescriptor, "value")
    if (headersAccessor) {
      const invalidHeaders = new SyntheticFetchError(`UNAVAILABLE: the synthetic provider fetch handler returned a headers accessor for ${url}. Next step: return a plain object of header names to string values.`)
      this.providerErrors.push(`invalid synthetic fetch headers for ${url}`)
      return fail(invalidHeaders)
    }
    let validatedHeaders: Record<string, string> | undefined
    try {
      validatedHeaders = validateSyntheticResponseHeaders(headersDescriptor?.value, "provider response.headers")
    } catch (error) {
      return fail(error)
    }
    const responseHeaders: Record<string, string> = {}
    if (validatedHeaders !== undefined) {
      for (const [key, value] of Object.entries(validatedHeaders)) {
        if (key.toLowerCase() === "content-length") continue
        responseHeaders[key] = value
      }
    }
    const bodyDescriptor = Object.getOwnPropertyDescriptor(raw, "body")
    const bodyAccessor = bodyDescriptor !== undefined && !Object.prototype.hasOwnProperty.call(bodyDescriptor, "value")
    if (bodyAccessor) {
      const invalidBody = new SyntheticFetchError(`UNAVAILABLE: the synthetic provider fetch handler returned a body accessor for ${url}. Next step: return a plain JSON body value or omit body.`)
      this.providerErrors.push(`invalid synthetic fetch body for ${url}`)
      return fail(invalidBody)
    }
    const bodyValue = bodyDescriptor !== undefined && !bodyAccessor ? bodyDescriptor.value : undefined
    if ((status === 204 || status === 205 || status === 304) && bodyValue !== undefined && bodyValue !== null) {
      const invalidBody = new SyntheticFetchError(`UNAVAILABLE: the synthetic provider fetch handler returned a body for status ${status} at ${url}. Next step: omit body for 204, 205 and 304 responses.`)
      this.providerErrors.push(`invalid synthetic fetch response body for ${url}`)
      return fail(invalidBody)
    }
    let responseBody: string | null = null
    if (bodyValue !== undefined && bodyValue !== null && status !== 204 && status !== 205 && status !== 304) {
      if (typeof bodyValue === "string") responseBody = bodyValue
      else {
        let body: unknown
        try {
          body = cloneJson(bodyValue, "provider response body")
        } catch (error) {
          return fail(error)
        }
        responseBody = JSON.stringify(body)
        if (!Object.keys(responseHeaders).some((key) => key.toLowerCase() === "content-type")) responseHeaders["content-type"] = "application/json"
      }
    }
    let response: Response
    try {
      response = new Response(responseBody, { status, headers: responseHeaders })
    } catch {
      const invalidResponse = new SyntheticFetchError(`UNAVAILABLE: the synthetic provider fetch handler returned an invalid response for ${url}. Next step: return a valid status, headers and body.`)
      this.providerErrors.push(`invalid synthetic fetch response for ${url}`)
      return fail(invalidResponse)
    }
    finish({ url, method: request.method, ...(account === undefined ? {} : { account }), status, ok: true })
    return response
  }

  /** The fake person's answer to one permission ask. */
  async decideAsk(ask: { readonly action: string; readonly resources: readonly string[] }, probe: SyntheticAskProbe = "normal"): Promise<SyntheticAskDecision> {
    let decision: SyntheticAskDecision
    if (!this.bridge.hasAnswerAsk) decision = probe === "refusal" ? "deny" : "approve"
    else {
      try {
        const returned = this.bridge.ask({ action: ask.action, resources: [...ask.resources], probe })
        if (isPromise(returned) && !isPlainNativePromise(returned)) {
          decision = "deny"
          this.providerErrors.push(`answerAsk returned a customized Promise for ${ask.action}; treated as deny`)
        } else {
          const raw = isPlainNativePromise(returned) ? await returned : returned
          decision = raw === "approve" || raw === "deny" ? raw : "deny"
          if (raw !== "approve" && raw !== "deny") this.providerErrors.push(`answerAsk returned an invalid decision for ${ask.action}; treated as deny`)
        }
      } catch {
        decision = "deny"
        this.providerErrors.push(`answerAsk threw for ${ask.action}; treated as deny`)
      }
    }
    this.prompts.push({ action: ask.action, resources: [...ask.resources], decision, probe })
    return decision
  }
}

function bodyText(body: unknown): string {
  if (body === undefined || body === null) return ""
  if (typeof body === "string") return body
  if (body instanceof URLSearchParams) return body.toString()
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf8")
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("utf8")
  try {
    return JSON.stringify(body) ?? String(body)
  } catch {
    return String(body)
  }
}
