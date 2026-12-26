/**
 * Telemetry, chained audit records, and cost lines every `register` call writes (decision 0053 §§9, 10, 16).
 *
 * - `CallTrace` carries W3C `traceparent` and `tracestate` (continued from host or started per call) plus plain
 *   subject ids (`agent`, `session`, and optional host-supplied `payer`, `org`, `plan`, `app`, `host`).
 * - Reads and plans emit `plugin.read@1` and `plugin.plan@1`.
 * - Acts emit `plugin.commit@1` AND a chained `audit.record@1`; refusals emit `plugin.refused@1` AND `audit.record@1`.
 * - Acts fail closed before running and after running if the spool cannot be written (`UNAVAILABLE`). Reads succeed
 *   on an unwritable spool unless `failClosed: "all"` is configured.
 * - Provider-reported monetary charges emit 18-field `cost.line@2` records in the same spool.
 */
import { randomUUID } from "node:crypto"
import { isMutatingMethod } from "../access.ts"
import { PROJECT_ROLES, type HostPrincipal, type PrincipalGrant, type PrincipalOwner, type ProjectRole } from "../credentials.ts"
import { defaultEventLogPath } from "../internal/data-path.ts"
import { secretKinds } from "../internal/secrets.ts"
import type { Manifest } from "../manifest.ts"
import {
  continueTraceparent,
  createEvent,
  createEventLog,
  isTraceparent,
  isTracestate,
  startTraceparent,
  type AuditPrincipal,
  type CostLine,
  type EventLog,
  type TelemetrySource,
  type TelemetrySubject,
} from "../telemetry.ts"
import { refusal, RegisterError, type InputProblem } from "./errors.ts"
import type { Door, MethodEntry } from "./handlers.ts"

export { defaultEventLogPath }

/** How a call was allowed. */
export type AllowedBy = "grant" | "ask" | "rule" | "none"

/** Fail-closed mode for spool writes: `"acts"` (default) refuses acts only; `"all"` refuses reads and plans too. */
export type TelemetryFailClosed = "acts" | "all"

/** The telemetry spool wiring a plugin passes: spool path, component version, optional deployment and fail-closed mode. */
export interface TelemetryWiring {
  /** The JSON Lines spool. Default: `$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl`. */
  readonly path?: string | undefined
  /** The component version in the event's source. Default: `unknown`. */
  readonly version?: string | undefined
  /** Optional deployment label in the event's source. Omitted unless provided. */
  readonly deployment?: string | undefined
  /** Whether reads fail when the spool is unwritable (`"acts"` by default). */
  readonly failClosed?: TelemetryFailClosed | undefined
}

/** What one call knows while it runs; trace, account, confirmation and host-asserted principal attributes. */
export interface CallTrace {
  sessionID: string
  agent: string
  account: string
  consumer: string
  allowedBy: AllowedBy
  traceparent: string
  tracestate?: string | undefined
  actor?: AuditPrincipal | undefined
  onBehalfOf?: { readonly kind: "person"; readonly id: string } | null | undefined
  /** Host-asserted agent principal (`agt_…`), when the call is agent-scoped. */
  agentPrincipal?: string | undefined
  /** Host-asserted owner account/org context, distinct from the asker `onBehalfOf`. */
  owner?: PrincipalOwner | undefined
  project?: string | undefined
  projectRole?: ProjectRole | undefined
  grants?: readonly PrincipalGrant[] | undefined
  claimsVersion?: number | undefined
  payer?: string | undefined
  org?: string | undefined
  plan?: string | undefined
  app?: string | undefined
  host?: string | undefined
  turn?: string | undefined
  ask?: string | undefined
  requestId?: string | undefined
  intent?: string | undefined
}

/** One finished call, as the recorder takes it. */
export interface CallEvent {
  readonly entry: MethodEntry
  readonly door: Door
  readonly trace: CallTrace
  /** `ok`, or the contract error code that refused the call. */
  readonly outcome: string
  readonly durationMs: number
  /** The call's answer, read for read count and provider-reported monetary cost. */
  readonly value?: unknown
  /** True when returning a cached idempotent replay of an already-completed commit. */
  readonly replayed?: boolean | undefined
  /** Sanitized Zod/contract input validation details when `outcome` is an input refusal. */
  readonly problem?: InputProblem | undefined
}

/** The recorder one registration holds. */
export interface RegisterTelemetry {
  /** Ensure the spool can be written before executing a mutating act (or any call when `failClosed === "all"`). */
  requireWritable(entry: MethodEntry): void
  /** Record call telemetry, provider `cost.line@2` charges, and chained `audit.record@1` entries. */
  record(event: CallEvent): void
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const SAFE_TEXT_MAX = 128
const INTENT_MAX = 200
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/
const CURRENCY_RE = /^[a-z]{3}$/

function safeText(value: string, fallback: string): string {
  const text = value.trim() === "" ? fallback : value
  if (secretKinds(text).length > 0) return "redacted"
  const plainText = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (plainText === "") return fallback
  return plainText.length > SAFE_TEXT_MAX ? plainText.slice(0, SAFE_TEXT_MAX) : plainText
}

function safeIntent(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (secretKinds(value).length > 0) return "redacted"
  const plainText = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (plainText === "") return undefined
  return plainText.length > INTENT_MAX ? plainText.slice(0, INTENT_MAX) : plainText
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed === "" ? undefined : trimmed
}

function nonUnknown(value: unknown): string | undefined {
  const text = nonEmpty(value)
  return text === undefined || text === "unknown" ? undefined : text
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function nonNegFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

function readHeader(container: unknown, name: string): string | undefined {
  if (container === undefined || container === null) return undefined
  if (typeof (container as { get?: unknown }).get === "function") {
    const val = (container as { get(key: string): unknown }).get(name)
    return nonEmpty(val)
  }
  if (plain(container)) {
    for (const [key, val] of Object.entries(container)) {
      if (key.toLowerCase() === name.toLowerCase()) return nonEmpty(val)
    }
  }
  return undefined
}

function extractTraceFields(carriers: readonly unknown[]): { traceparent?: string | undefined; tracestate?: string | undefined } {
  for (const carrier of carriers) {
    if (!plain(carrier)) continue
    const pairs: [unknown, unknown][] = [
      [carrier["traceparent"], carrier["tracestate"]],
      [readHeader(carrier["headers"], "traceparent"), readHeader(carrier["headers"], "tracestate")],
    ]
    if (plain(carrier["_meta"])) pairs.push([carrier["_meta"]["traceparent"], carrier["_meta"]["tracestate"]])
    if (plain(carrier["metadata"])) pairs.push([carrier["metadata"]["traceparent"], carrier["metadata"]["tracestate"]])
    for (const [tpRaw, tsRaw] of pairs) {
      const rawTraceparent = nonEmpty(tpRaw)
      if (rawTraceparent === undefined || !isTraceparent(rawTraceparent)) continue
      const rawTracestate = nonEmpty(tsRaw)
      return {
        traceparent: continueTraceparent(rawTraceparent),
        ...(rawTracestate !== undefined && isTracestate(rawTracestate) ? { tracestate: rawTracestate } : {}),
      }
    }
  }
  return { traceparent: startTraceparent() }
}

function requestIdFrom(carriers: readonly unknown[], fallbackId?: string): string {
  for (const carrier of carriers) {
    if (!plain(carrier)) continue
    const candidate = nonEmpty(carrier["requestId"]) ?? nonEmpty(carrier["request_id"]) ?? readHeader(carrier["headers"], "x-request-id")
    if (candidate !== undefined && REQUEST_ID_RE.test(candidate) && secretKinds(candidate).length === 0) return candidate
  }
  if (fallbackId !== undefined) {
    const normalized = fallbackId.replace(/[^A-Za-z0-9_-]/g, "_")
    if (REQUEST_ID_RE.test(normalized) && secretKinds(normalized).length === 0) return normalized
  }
  return `req_${randomUUID().replaceAll("-", "")}`
}

/** Resolve initial `CallTrace` for one incoming tool, Code Mode or RPC call. */
export function resolveCallTrace(
  defaults: { readonly sessionID: string; readonly agent: string; readonly consumer: string },
  _wiring: TelemetryWiring | undefined,
  carriers: readonly unknown[],
  fallbackCallId?: string,
): CallTrace {
  const { traceparent, tracestate } = extractTraceFields(carriers)
  const requestId = requestIdFrom(carriers, fallbackCallId)
  return {
    sessionID: defaults.sessionID,
    agent: defaults.agent,
    account: "unknown",
    consumer: defaults.consumer,
    allowedBy: "none",
    traceparent: traceparent ?? startTraceparent(),
    ...(tracestate === undefined ? {} : { tracestate }),
    requestId,
  }
}

const ACTOR_KINDS = new Set(["person", "agent", "service", "operator"])

function malformedPrincipal(problem: string): never {
  throw new RegisterError(
    refusal("OPTIONS_INVALID", `the host-asserted principal is malformed: ${problem}`, "Fix the host principal assertion; a plugin cannot set or widen it."),
  )
}

function hostGrantBindings(principal: HostPrincipal): readonly PrincipalGrant[] | undefined {
  const hasGrants = principal.grants !== undefined && principal.grants !== null
  const hasSingular = (principal.grantId !== undefined && principal.grantId !== null) || (principal.grantRev !== undefined && principal.grantRev !== null)
  if (hasGrants && hasSingular) malformedPrincipal("grants and grantId/grantRev are mutually exclusive")
  if (hasGrants) {
    if (!Array.isArray(principal.grants) || principal.grants.length === 0) malformedPrincipal("grants must be a non-empty list of { grantId, grantRev }")
    return principal.grants.map((grant, index) => {
      const raw = grant as unknown
      if (!plain(raw) || typeof raw["grantId"] !== "string" || raw["grantId"].trim() === "" || typeof raw["grantRev"] !== "number" || !Number.isInteger(raw["grantRev"]) || raw["grantRev"] < 0) {
        malformedPrincipal(`grants[${index}] must be { grantId, grantRev } with a non-negative integer revision`)
      }
      return { grantId: raw["grantId"].trim(), grantRev: raw["grantRev"] }
    })
  }
  if (hasSingular) {
    const id = nonEmpty(principal.grantId)
    const rev = principal.grantRev
    if (id === undefined || typeof rev !== "number" || !Number.isInteger(rev) || rev < 0) {
      malformedPrincipal("grantId and grantRev must be supplied together, with a non-negative integer revision")
    }
    return [{ grantId: id, grantRev: rev }]
  }
  return undefined
}

/** Check the host principal's fields for structural mismatches that would widen or contradict attribution (#215). */
function validateHostPrincipal(principal: HostPrincipal): void {
  if (!plain(principal.actor) || typeof principal.actor.kind !== "string" || !ACTOR_KINDS.has(principal.actor.kind)) {
    malformedPrincipal("actor must have kind person, agent, service or operator")
  }
  if (principal.agent !== undefined && principal.agent !== null) {
    if (!plain(principal.agent) || principal.agent.kind !== "agent" || nonEmpty(principal.agent.id) === undefined) {
      malformedPrincipal('agent must be { kind: "agent", id }')
    }
    if (principal.actor.kind === "agent" && nonEmpty(principal.actor.id) !== principal.agent.id.trim()) {
      malformedPrincipal("agent.id does not match the acting agent actor")
    }
  }
  if (principal.onBehalfOf !== undefined && principal.onBehalfOf !== null) {
    if (!plain(principal.onBehalfOf) || principal.onBehalfOf.kind !== "person") {
      malformedPrincipal('onBehalfOf must be { kind: "person", id } or null')
    }
    if (principal.actor.kind === "person" && nonEmpty(principal.onBehalfOf.id) !== undefined) {
      malformedPrincipal("a person principal cannot carry onBehalfOf")
    }
  }
  if (principal.owner !== undefined && principal.owner !== null) {
    if (!plain(principal.owner) || (principal.owner.kind !== "account" && principal.owner.kind !== "org") || nonEmpty(principal.owner.id) === undefined) {
      malformedPrincipal('owner must be { kind: "account" | "org", id }')
    }
  }
  const hasProject = principal.project !== undefined && principal.project !== null
  const hasProjectRole = principal.projectRole !== undefined && principal.projectRole !== null
  if (hasProject !== hasProjectRole) malformedPrincipal("project and projectRole must be supplied together")
  if (hasProject) {
    if (nonEmpty(principal.project) === undefined) malformedPrincipal("project must be a non-empty project id")
    if (!(PROJECT_ROLES as readonly unknown[]).includes(principal.projectRole)) malformedPrincipal(`projectRole must be one of ${PROJECT_ROLES.join(", ")}`)
  }
  if (principal.claimsVersion !== undefined && principal.claimsVersion !== null) {
    if (!Number.isInteger(principal.claimsVersion) || principal.claimsVersion < 1) malformedPrincipal("claimsVersion must be a positive integer")
  }
  hostGrantBindings(principal)
}

/** Apply a host-asserted principal strictly from the host context onto `CallTrace`. */
export function applyHostPrincipal(trace: CallTrace, principal: HostPrincipal | undefined): void {
  if (principal === undefined) return
  validateHostPrincipal(principal)
  if (nonEmpty(principal.actor?.id) !== undefined) {
    trace.actor = { kind: principal.actor.kind, id: safeText(principal.actor.id, "unknown") }
  }
  const agentId = nonEmpty(principal.agent?.id) ?? (principal.actor.kind === "agent" ? nonEmpty(principal.actor.id) : undefined)
  if (agentId !== undefined) trace.agentPrincipal = safeText(agentId, "unknown")
  if (principal.onBehalfOf !== undefined) {
    trace.onBehalfOf =
      principal.onBehalfOf !== null && nonEmpty(principal.onBehalfOf.id) !== undefined
        ? { kind: "person", id: principal.onBehalfOf.id.trim() }
        : null
  }
  const owner =
    principal.owner !== undefined && principal.owner !== null && nonEmpty(principal.owner.id) !== undefined
      ? { kind: principal.owner.kind, id: principal.owner.id.trim() }
      : undefined
  if (owner !== undefined) trace.owner = owner
  const payer =
    trace.onBehalfOf !== null && trace.onBehalfOf !== undefined && nonEmpty(trace.onBehalfOf.id) !== undefined
      ? trace.onBehalfOf.id.trim()
      : principal.actor?.kind === "person" && nonEmpty(principal.actor.id) !== undefined
        ? principal.actor.id.trim()
        : owner?.id
  if (payer !== undefined) trace.payer = payer
  if (principal.project !== undefined && principal.project !== null) {
    trace.project = principal.project.trim()
    trace.projectRole = principal.projectRole as ProjectRole
  }
  const grants = hostGrantBindings(principal)
  if (grants !== undefined) trace.grants = grants
  if (principal.claimsVersion !== undefined && principal.claimsVersion !== null) trace.claimsVersion = principal.claimsVersion
  if (principal.session !== undefined && principal.session !== null && nonEmpty(principal.session) !== undefined) {
    trace.sessionID = safeText(principal.session, trace.sessionID)
  }
  if (principal.turn !== undefined && principal.turn !== null && nonEmpty(principal.turn) !== undefined) trace.turn = safeText(principal.turn, "unknown")
  if (principal.ask !== undefined && principal.ask !== null && nonEmpty(principal.ask) !== undefined) trace.ask = safeText(principal.ask, "unknown")
  const org = nonEmpty(principal.org) ?? (owner?.kind === "org" ? owner.id : undefined)
  if (org !== undefined) trace.org = org
  const plan = nonEmpty(principal.plan)
  if (plan !== undefined) trace.plan = plan
  const app = nonEmpty(principal.app)
  if (app !== undefined) trace.app = app
  const host = nonEmpty(principal.host)
  if (host !== undefined) trace.host = host
}

function countOf(value: unknown): number {
  return plain(value) && Array.isArray(value["events"]) ? value["events"].length : 0
}

function successType(entry: MethodEntry): "plugin.read" | "plugin.plan" | "plugin.commit" {
  if (entry.item.plans === true) return "plugin.plan"
  return isMutatingMethod(entry.item) ? "plugin.commit" : "plugin.read"
}

function extractCostLines(
  value: unknown,
  pluginName: string,
  vendorId: string,
  defaultPriceVersion: string,
  trace: CallTrace,
): CostLine[] {
  if (!plain(value) || !plain(value["cost"])) return []
  const rawCost = value["cost"]
  const baseContext = {
    payer: nonEmpty(trace.payer) ?? null,
    org: nonEmpty(trace.org) ?? null,
    plan: nonEmpty(trace.plan) ?? null,
    app: nonEmpty(trace.app) ?? null,
    host: nonEmpty(trace.host) ?? null,
    agent: nonUnknown(trace.agentPrincipal) ?? nonUnknown(trace.agent) ?? null,
    session: nonUnknown(trace.sessionID) ?? null,
    request_id: nonEmpty(rawCost["request_id"]) ?? nonEmpty(trace.requestId) ?? null,
  }
  const defaultProvider = nonEmpty(rawCost["provider"]) ?? (nonEmpty(vendorId) ?? null)
  const defaultCurrency = typeof rawCost["currency"] === "string" && CURRENCY_RE.test(rawCost["currency"]) ? rawCost["currency"] : "usd"
  const defaultVersion = nonEmpty(rawCost["price_version"]) ?? defaultPriceVersion

  if (Array.isArray(rawCost["lines"]) && rawCost["lines"].length > 0) {
    const out: CostLine[] = []
    for (const item of rawCost["lines"]) {
      if (!plain(item)) continue
      const amount = nonNegFinite(item["cost"]) ?? nonNegFinite(item["usd"])
      const quantity = finiteNumber(item["quantity"])
      const meter = nonEmpty(item["meter"])
      if (amount === undefined || quantity === undefined || meter === undefined) continue
      const unitPrice = item["unit_price"] === null ? null : finiteNumber(item["unit_price"]) ?? (quantity > 0 ? amount / quantity : null)
      out.push({
        payer: baseContext.payer,
        org: baseContext.org,
        plan: baseContext.plan,
        app: baseContext.app,
        service: nonEmpty(item["service"]) ?? pluginName,
        meter,
        quantity,
        unit_price: unitPrice,
        cost: amount,
        currency: typeof item["currency"] === "string" && CURRENCY_RE.test(item["currency"]) ? item["currency"] : defaultCurrency,
        provider: nonEmpty(item["provider"]) ?? defaultProvider,
        sub_provider: nonEmpty(item["sub_provider"]) ?? nonEmpty(rawCost["sub_provider"]) ?? null,
        model: nonEmpty(item["model"]) ?? nonEmpty(rawCost["model"]) ?? null,
        price_version: nonEmpty(item["price_version"]) ?? defaultVersion,
        request_id: nonEmpty(item["request_id"]) ?? baseContext.request_id,
        host: baseContext.host,
        agent: baseContext.agent,
        session: baseContext.session,
      })
    }
    return out
  }

  const units = Array.isArray(rawCost["units"]) ? rawCost["units"].filter(plain) : []
  if (units.length > 0 && units.every((unit) => nonNegFinite(unit["usd"]) !== undefined || nonNegFinite(unit["cost"]) !== undefined)) {
    return units.map((unit) => {
      const amount = (nonNegFinite(unit["cost"]) ?? nonNegFinite(unit["usd"]))!
      const quantity = finiteNumber(unit["quantity"]) ?? finiteNumber(unit["count"]) ?? 1
      const per = nonEmpty(unit["meter"]) ?? nonEmpty(unit["per"]) ?? "provider.charge"
      const unitPrice = unit["unit_price"] === null ? null : finiteNumber(unit["unit_price"]) ?? (quantity > 0 ? amount / quantity : null)
      return {
        ...baseContext,
        service: nonEmpty(rawCost["service"]) ?? pluginName,
        meter: per.includes(".") ? per : `api.${per}`,
        quantity,
        unit_price: unitPrice,
        cost: amount,
        currency: defaultCurrency,
        provider: defaultProvider,
        sub_provider: nonEmpty(rawCost["sub_provider"]) ?? null,
        model: nonEmpty(rawCost["model"]) ?? null,
        price_version: defaultVersion,
      }
    })
  }

  const usd = nonNegFinite(rawCost["usd"]) ?? nonNegFinite(rawCost["cost"])
  if (usd === undefined) return []
  const quantity =
    finiteNumber(rawCost["quantity"]) ??
    (units.length > 0
      ? units.reduce((sum, unit) => sum + (finiteNumber(unit["count"]) ?? finiteNumber(unit["quantity"]) ?? 0), 0)
      : 1)
  const firstPer = units.length === 1 ? nonEmpty(units[0]!["per"]) : undefined
  const meter = nonEmpty(rawCost["meter"]) ?? (firstPer !== undefined ? `api.${firstPer}` : "provider.charge")
  const unitPrice = rawCost["unit_price"] === null ? null : finiteNumber(rawCost["unit_price"]) ?? (quantity > 0 ? usd / quantity : null)
  return [
    {
      ...baseContext,
      service: nonEmpty(rawCost["service"]) ?? pluginName,
      meter,
      quantity,
      unit_price: unitPrice,
      cost: usd,
      currency: defaultCurrency,
      provider: defaultProvider,
      sub_provider: nonEmpty(rawCost["sub_provider"]) ?? null,
      model: nonEmpty(rawCost["model"]) ?? null,
      price_version: defaultVersion,
    },
  ]
}

function subjectsOf(trace: CallTrace): TelemetrySubject | undefined {
  const out: Record<string, string> = {}
  if (nonUnknown(trace.agent) !== undefined) out["agent"] = safeText(trace.agent, "agent")
  if (nonUnknown(trace.sessionID) !== undefined) out["session"] = safeText(trace.sessionID, "session")
  if (nonEmpty(trace.payer) !== undefined) out["acct"] = trace.payer!.trim()
  if (nonEmpty(trace.org) !== undefined) out["org"] = trace.org!.trim()
  if (nonEmpty(trace.host) !== undefined) out["host"] = trace.host!.trim()
  if (nonUnknown(trace.turn) !== undefined) out["turn"] = safeText(trace.turn!, "turn")
  return Object.keys(out).length === 0 ? undefined : (out as TelemetrySubject)
}

/**
 * Build the recorder for one registration.
 *
 * Acts and refusals write chained `audit.record@1` entries in the same spool; acts fail closed when the spool cannot
 * be written (`UNAVAILABLE`), while reads succeed unless `failClosed: "all"` is configured.
 */
export function createRegisterTelemetry(manifest: Manifest, wiring: TelemetryWiring | undefined): RegisterTelemetry {
  const name = manifest.plugin.name
  const version = safeText(wiring?.version ?? "", "unknown")
  const deployment = wiring?.deployment !== undefined && wiring.deployment.trim() !== "" ? safeText(wiring.deployment, "") : undefined
  const failClosed: TelemetryFailClosed = wiring?.failClosed === "all" ? "all" : "acts"
  const source: TelemetrySource = {
    component: name,
    version,
    ...(deployment === undefined || deployment === "" ? {} : { deployment }),
  }
  const defaultPriceVersion = version !== "unknown" ? version : "provider-reported"
  let log: EventLog | undefined
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(name) })
  } catch {
    log = undefined
  }

  return {
    requireWritable(entry) {
      const mustWrite = isMutatingMethod(entry.item) || failClosed === "all"
      if (!mustWrite) return
      if (log === undefined || !log.checkWritable()) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `${name}.${entry.name} cannot run because the telemetry spool cannot be written`, "Make the plugin's telemetry spool writable, then try again."),
        )
      }
    },
    record(call) {
      const isAct = isMutatingMethod(call.entry.item)
      const isRefusal = call.outcome !== "ok"
      const mustPersist = (isAct && !isRefusal) || failClosed === "all"

      if (log === undefined) {
        if (mustPersist) {
          throw new RegisterError(
            refusal("UNAVAILABLE", `${name}.${call.entry.name} could not write its audit record`, "Make the plugin's telemetry spool writable, then try again."),
          )
        }
        return
      }

      const now = new Date().toISOString()
      const subjects = subjectsOf(call.trace)
      const traceparent = isTraceparent(call.trace.traceparent) ? call.trace.traceparent : startTraceparent()
      const tracestate = call.trace.tracestate !== undefined && isTracestate(call.trace.tracestate) ? call.trace.tracestate : undefined

      let eventWriteOk = true
      try {
        const type = isRefusal ? "plugin.refused" : successType(call.entry)
        const fields: Record<string, unknown> = {
          method: call.entry.name,
          method_class: call.entry.item.class,
          effect: call.entry.item.effect ?? "none",
          account: safeText(call.trace.account, "default"),
          consumer: safeText(call.trace.consumer, "unknown"),
          allowed_by: call.trace.allowedBy,
          outcome: call.outcome,
          duration_ms: Math.max(0, Math.round(call.durationMs)),
        }
        const intent = safeIntent(call.trace.intent)
        if (intent !== undefined) fields["intent"] = intent
        if (nonUnknown(call.trace.agentPrincipal) !== undefined) fields["agent_id"] = safeText(call.trace.agentPrincipal!, "unknown")
        if (nonEmpty(call.trace.project) !== undefined) fields["project_id"] = safeText(call.trace.project!, "project")
        if (call.trace.projectRole !== undefined) fields["project_role"] = call.trace.projectRole
        if (type === "plugin.read") fields["count"] = countOf(call.value)
        if (isRefusal && call.problem !== undefined) {
          fields["problem_code"] = call.problem.code
          fields["problem_path"] = call.problem.path
          fields["problem_count"] = call.problem.count
          if (call.problem.unknownKeyCount !== undefined && call.problem.unknownKeyCount > 0) {
            fields["unknown_key_count"] = call.problem.unknownKeyCount
          }
        }

        const event = createEvent({
          type,
          version: 1,
          source,
          ...(subjects === undefined ? {} : { subjects }),
          traceparent,
          ...(tracestate === undefined ? {} : { tracestate }),
          time: now,
          fields,
        })
        eventWriteOk = log.append(event).ok
      } catch {
        eventWriteOk = false
      }

      if (!isRefusal && call.replayed !== true && call.entry.item.plans !== true) {
        for (const line of extractCostLines(call.value, name, manifest.plugin.vendor.id, defaultPriceVersion, call.trace)) {
          try {
            const costEvent = createEvent({
              type: "cost.line@2",
              source,
              ...(subjects === undefined ? {} : { subjects }),
              traceparent,
              ...(tracestate === undefined ? {} : { tracestate }),
              time: now,
              fields: line as unknown as Readonly<Record<string, unknown>>,
            })
            const res = log.append(costEvent)
            if (!res.ok) eventWriteOk = false
          } catch {
            eventWriteOk = false
          }
        }
      }

      let auditWriteOk = true
      if (isAct || isRefusal) {
        const auditOutcome =
          call.outcome === "ok"
            ? "allowed"
            : call.outcome === "PERMISSION_DENIED" || call.outcome === "GRANT_INVALID"
              ? "denied"
              : "failed"
        const auditRes = log.appendAudit({
          source,
          ...(subjects === undefined ? {} : { subjects }),
          traceparent,
          ...(tracestate === undefined ? {} : { tracestate }),
          record: {
            chain: `plugin:${name}`,
            at: now,
            actor: call.trace.actor ?? { kind: "agent", id: safeText(call.trace.agent, "unknown") },
            on_behalf_of: call.trace.onBehalfOf ?? null,
            agent_id: nonUnknown(call.trace.agentPrincipal) ?? null,
            project_id: nonEmpty(call.trace.project) ?? null,
            project_role: call.trace.projectRole ?? null,
            session_id: nonUnknown(call.trace.sessionID) ?? null,
            turn_id: nonUnknown(call.trace.turn) ?? null,
            ask_id: nonEmpty(call.trace.ask) ?? null,
            grants:
              call.trace.grants === undefined || call.trace.grants.length === 0
                ? null
                : call.trace.grants.map((grant) => ({ grant_id: grant.grantId, grant_rev: grant.grantRev })),
            claims_version: call.trace.claimsVersion ?? null,
            action: `plugin.${name}.${call.entry.name}`,
            resource: { type: "plugin_method", id: `${name}.${call.entry.name}:${safeText(call.trace.account, "default")}` },
            outcome: auditOutcome,
            reason: call.outcome === "ok" ? null : call.outcome,
            request_id: call.trace.requestId ?? null,
          },
        })
        auditWriteOk = auditRes.ok
      }

      if (mustPersist && (!eventWriteOk || !auditWriteOk)) {
        throw new RegisterError(
          refusal("UNAVAILABLE", `${name}.${call.entry.name} could not write its audit record`, "Make the plugin's telemetry spool writable, then try again."),
        )
      }
    },
  }
}
