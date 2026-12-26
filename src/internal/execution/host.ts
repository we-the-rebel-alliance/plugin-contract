/**
 * The host-owned execution capability (contract §8, C3): one capability shared by the trusted loader's registrar
 * closure and the host-side action adapter. The registrar closure captures the capability privately and controls the
 * actual registration callback; public `register` never acquires capability from context, options, wiring or symbols.
 */
import type { HostPrincipal } from "../../credentials.ts"
import { canonicalJson } from "../../manifest/canonical.ts"
import type { ExecutionJournal } from "./journal.ts"
import type { HostMeasurementCapability } from "./measurement.ts"

/** The host-owned authority binding for one registered execution. */
export interface HostExecutionGrant {
  /** Host-authenticated stable operation id across renewals, distinct from grant jti and session id. */
  readonly operationId: string
  /** The installed plugin package name as the host uses it. */
  readonly package: string
  /** The authenticated principal and asker. Never null or a caller-supplied identity. */
  readonly principal: HostPrincipal
  /** The account/credential binding the host verified for this call. */
  readonly credential: string
  /** The host policy revision that produced this authority. Not the plugin's access setting. */
  readonly policyVersion: string
  /** The host authority context and grant revisions. Never an access-only object. */
  readonly authority: Readonly<Record<string, unknown>>
  /** Absolute authority expiry in epoch milliseconds. */
  readonly authorityExpiresAt: number
  /** Optional actor expiry in epoch milliseconds. */
  readonly actorExpiresAt?: number | undefined
  /** Optional credential expiry in epoch milliseconds. */
  readonly credentialExpiresAt?: number | undefined
  /** Immutable resolved targets/content versions for this execution. Never empty. */
  readonly targets: Readonly<Record<string, unknown>>
  /** Optional tenant binding. */
  readonly tenant?: string | undefined
  /** Exact host cost ceiling in whole USD micros. Required for a spending action; never taken from caller input. */
  readonly maxCostUsdMicros?: number | undefined
  /** True when the host has explicitly revoked this authority; every non-status operation refuses. */
  readonly revoked?: boolean | undefined
}

/** What the host authorizes for one call, built from authoritative host state, never caller JSON. */
export interface HostExecutionRequest {
  readonly phase: "preview" | "commit" | "direct" | "status"
  readonly package: string
  readonly plugin: string
  readonly manifest: string
  readonly method: string
  readonly action?: string | undefined
  readonly account: string
  readonly consumer: string
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly door: "tool" | "codemode" | "rpc"
  /** The actual immutable input for this execution, including optional selectors and intent fields. */
  readonly input: Readonly<Record<string, unknown>>
  /** The durable plan id for a commit or status lookup, when the phase names one. */
  readonly planId?: string | undefined
}

/**
 * The host's single execution provider: one durable journal, one fresh authority resolver and the trusted independent
 * host measurement capability for spending actions.
 */
export interface HostExecutionProvider extends HostMeasurementCapability {
  readonly journal: ExecutionJournal
  authorize(request: HostExecutionRequest): HostExecutionGrant | undefined | Promise<HostExecutionGrant | undefined>
}

/** A provider object created by the host; it holds no installation authority by itself. */
export interface HostExecution extends HostExecutionProvider {}

/** What the trusted host loader authenticates for one incoming RPC invocation before the handler runs. */
export interface HostInvocationRequest {
  readonly package: string
  readonly plugin: string
  readonly manifest: string
  readonly method: string
  readonly door: "rpc"
  readonly claimedSessionID: string
  readonly claimedConsumer?: string | undefined
}

/** The host-authenticated invocation identity; caller JSON session/consumer values are never used as authority. */
export interface HostInvocationMetadata {
  readonly sessionID: string
  readonly agent: string
  readonly consumer: string
  readonly messageID?: string | undefined
}

/**
 * The host-controlled capability passed to the private registrar factory. A trusted loader supplies the execution
 * provider and the invocation authenticator; plugin options, context and wiring never carry this capability.
 */
export interface HostCapability {
  readonly execution?: HostExecutionProvider | undefined
  authenticateInvocation?(request: HostInvocationRequest): HostInvocationMetadata | undefined | Promise<HostInvocationMetadata | undefined>
}

const ACTOR_KINDS = new Set(["person", "agent", "service", "operator"])
const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function nonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= 320 && ![...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)
}

/** The canonical logical principal binding shared by the plugin door and the host adapter. */
export function hostPrincipalBinding(principal: HostPrincipal | null | undefined): unknown {
  if (principal === null || principal === undefined) return null
  const keep = ["actor", "agent", "onBehalfOf", "owner", "project", "projectRole", "grantId", "grantRev", "grants", "claimsVersion", "org", "plan", "app", "host"] as const
  const copy: Record<string, unknown> = {}
  for (const key of keep) {
    const value = principal[key]
    if (value === undefined) continue
    copy[key] = Array.isArray(value)
      ? [...value].map((entry) => ({ ...(entry as Record<string, unknown>) })).sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b)))
      : value
  }
  return copy
}

/** Deep immutable JSON clone for authority/targets/principal metadata. */
function immutableJson(value: unknown, what: string): { ok: true; value: unknown } | { ok: false; problem: string } {
  try {
    const text = canonicalJson(value)
    const parsed = JSON.parse(text) as unknown
    const freeze = (item: unknown): unknown => {
      if (Array.isArray(item)) return Object.freeze(item.map(freeze))
      if (item !== null && typeof item === "object") {
        for (const [key, held] of Object.entries(item as Record<string, unknown>)) (item as Record<string, unknown>)[key] = freeze(held)
        return Object.freeze(item)
      }
      return item
    }
    return { ok: true, value: freeze(parsed) }
  } catch {
    return { ok: false, problem: `${what} is not JSON` }
  }
}

function boundedExpiry(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
}

/** Validate and normalise one host execution grant. Missing or weak bindings fail closed. */
export function validateHostExecutionGrant(input: unknown): { readonly ok: true; readonly value: HostExecutionGrant } | { readonly ok: false; readonly problem: string } {
  if (!plain(input)) return { ok: false, problem: "the host execution grant is not an object" }
  if (!nonEmptyText(input["operationId"])) return { ok: false, problem: "the host execution grant has no authenticated stable operation id" }
  if (!nonEmptyText(input["package"])) return { ok: false, problem: "the host execution grant names no package" }
  const principal = input["principal"]
  if (!plain(principal)) return { ok: false, problem: "the host execution grant has no authenticated principal" }
  const actor = principal["actor"]
  if (!plain(actor) || !nonEmptyText(actor["id"]) || typeof actor["kind"] !== "string" || !ACTOR_KINDS.has(actor["kind"])) {
    return { ok: false, problem: "the host execution principal has no real actor id and kind" }
  }
  if (!nonEmptyText(input["credential"])) return { ok: false, problem: "the host execution grant has no credential binding" }
  const policyVersion = input["policyVersion"]
  if (!nonEmptyText(policyVersion)) return { ok: false, problem: "the host execution grant has no policy revision" }
  if (policyVersion === "access" || policyVersion.startsWith("access:")) {
    return { ok: false, problem: "the host execution policy cannot be the plugin's access level" }
  }
  const authority = input["authority"]
  if (!plain(authority)) return { ok: false, problem: "the host execution grant has no authority binding" }
  const authorityKeys = Object.keys(authority)
  if (authorityKeys.length === 0 || (authorityKeys.length === 1 && authorityKeys[0] === "access")) {
    return { ok: false, problem: "the host execution authority cannot be empty or access-only" }
  }
  if (!boundedExpiry(input["authorityExpiresAt"])) return { ok: false, problem: "the host execution grant has no authority expiry" }
  if (input["actorExpiresAt"] !== undefined && !boundedExpiry(input["actorExpiresAt"])) return { ok: false, problem: "the host execution actor expiry is not a time in milliseconds" }
  if (input["credentialExpiresAt"] !== undefined && !boundedExpiry(input["credentialExpiresAt"])) return { ok: false, problem: "the host execution credential expiry is not a time in milliseconds" }
  const targets = input["targets"]
  if (!plain(targets) || Object.keys(targets).length === 0) return { ok: false, problem: "the host execution grant has no immutable targets" }
  if (input["tenant"] !== undefined && !nonEmptyText(input["tenant"])) return { ok: false, problem: "the host execution tenant is not a non-empty binding" }
  const ceiling = input["maxCostUsdMicros"]
  if (ceiling !== undefined && !(typeof ceiling === "number" && Number.isFinite(ceiling) && Number.isSafeInteger(ceiling) && ceiling >= 0)) {
    return { ok: false, problem: "the host execution cost ceiling must be a non-negative whole number of USD micros" }
  }
  if (input["revoked"] !== undefined && typeof input["revoked"] !== "boolean") return { ok: false, problem: "the host execution revocation flag is not a boolean" }

  const normalPrincipal = immutableJson(hostPrincipalBinding(principal as unknown as HostPrincipal), "the host execution principal")
  if (!normalPrincipal.ok) return { ok: false, problem: normalPrincipal.problem }
  const normalAuthority = immutableJson(authority, "the host execution authority")
  if (!normalAuthority.ok) return { ok: false, problem: normalAuthority.problem }
  const normalTargets = immutableJson(targets, "the host execution targets")
  if (!normalTargets.ok) return { ok: false, problem: normalTargets.problem }
  const value: HostExecutionGrant = {
    operationId: input["operationId"],
    package: input["package"],
    principal: normalPrincipal.value as HostPrincipal,
    credential: input["credential"],
    policyVersion,
    authority: normalAuthority.value as Readonly<Record<string, unknown>>,
    authorityExpiresAt: input["authorityExpiresAt"],
    ...(input["actorExpiresAt"] === undefined ? {} : { actorExpiresAt: input["actorExpiresAt"] }),
    ...(input["credentialExpiresAt"] === undefined ? {} : { credentialExpiresAt: input["credentialExpiresAt"] }),
    targets: normalTargets.value as Readonly<Record<string, unknown>>,
    ...(input["tenant"] === undefined ? {} : { tenant: input["tenant"] }),
    ...(ceiling === undefined ? {} : { maxCostUsdMicros: ceiling }),
    ...(input["revoked"] === undefined ? {} : { revoked: input["revoked"] }),
  }
  return { ok: true, value: Object.freeze(value) }
}

/**
 * Create the host's execution provider object (journal plus fresh authority resolver). A trusted loader passes it into
 * the private registrar closure from `createHostRegistration({ execution, authenticateInvocation })` in `register`.
 */
export function createHostExecution(provider: HostExecutionProvider): HostExecution {
  if (!plain(provider) || typeof provider.authorize !== "function" || provider.journal === undefined) {
    throw new Error("OPTIONS_INVALID: a host execution provider needs a durable journal and an authorize function. Next step: create it with openExecutionJournal and the host authority resolver.")
  }
  if (provider.measure !== undefined && typeof provider.measure !== "function") {
    throw new Error("OPTIONS_INVALID: the host measurement capability measure must be a function. Next step: supply trusted independent measurement for spending actions.")
  }
  if (provider.measurementAvailable !== undefined && typeof provider.measurementAvailable !== "function") {
    throw new Error("OPTIONS_INVALID: the host measurement capability measurementAvailable must be a function. Next step: supply a boolean preflight availability check for spending actions.")
  }
  const journal = provider.journal
  const authorize = provider.authorize.bind(provider)
  const measure = provider.measure?.bind(provider)
  const measurementAvailable = provider.measurementAvailable?.bind(provider)
  return Object.freeze({
    journal,
    authorize,
    ...(measure === undefined ? {} : { measure }),
    ...(measurementAvailable === undefined ? {} : { measurementAvailable }),
  })
}

/** Deep-freeze a JSON input object so host authorizers see the actual immutable input and planId. */
export function immutableHostInput(value: unknown): Readonly<Record<string, unknown>> {
  if (!plain(value)) return Object.freeze({})
  const parsed = JSON.parse(canonicalJson(value)) as Record<string, unknown>
  const freeze = (item: unknown): unknown => {
    if (Array.isArray(item)) return Object.freeze(item.map(freeze))
    if (item !== null && typeof item === "object") {
      for (const [key, held] of Object.entries(item as Record<string, unknown>)) (item as Record<string, unknown>)[key] = freeze(held)
      return Object.freeze(item)
    }
    return item
  }
  return freeze(parsed) as Readonly<Record<string, unknown>>
}

/** Resolve one fresh grant from the provider, failing closed on refusal, throw, or malformed authority. */
export async function authorizeHostExecution(provider: HostExecutionProvider, request: HostExecutionRequest): Promise<{ readonly ok: true; readonly value: HostExecutionGrant } | { readonly ok: false; readonly problem: string }> {
  let grant: HostExecutionGrant | undefined
  try {
    grant = await provider.authorize(request)
  } catch {
    return { ok: false, problem: "the host execution authority failed to answer" }
  }
  if (grant === undefined) return { ok: false, problem: "the host execution authority refused this call" }
  return validateHostExecutionGrant(grant)
}
