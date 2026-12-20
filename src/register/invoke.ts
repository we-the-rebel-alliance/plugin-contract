/**
 * One call through one handler, with the contract's checks around it (contract §6, §9 and §12).
 */
import { DEFAULT_ALIAS } from "../accounts/alias.ts"
import { resolveAccount, type AccountProfile } from "../accounts.ts"
import { unguardedAgents, type AccessRegistration, type AgentLike } from "../access/agents.ts"
import { connectorToken, resolveCredential, resourceToken, type AccountCredentialValue, type HostPrincipal, type ResourceTokenIntegrationContext } from "../credentials.ts"
import type { Bus } from "../bus.ts"
import { manifestHash, type Manifest } from "../manifest.ts"
import { planStore, type PlanReservation, type PlanStore } from "./plans.ts"
import { attachInputProblem, refusal, refusalOf, RegisterError, reasonOf, withFrictionNudge, type Refusal } from "./errors.ts"
import { methodEntries, type Door, type HandlerTable, type MethodCall, type MethodEntry } from "./handlers.ts"
import type { CallTrace, RegisterTelemetry } from "./telemetry.ts"
import { validate, validateCommitInput, validatePlanAnswer, validateWithDetails } from "./validate.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Host-asserted principal or per-call resolver passed on `RegisterContext` by the host. */
export type HostPrincipalSource =
  | HostPrincipal
  | ((input: { readonly sessionID: string; readonly agent: string; readonly messageID: string }) => HostPrincipal | undefined | Promise<HostPrincipal | undefined>)

/** One tool the host lists, as much as the friction nudge gate reads (#207). */
export interface HostToolEntry {
  readonly id?: unknown
  readonly name?: unknown
}

/** Reads the host's currently registered tools, when the host exposes them. */
export type HostToolList = () => Promise<readonly HostToolEntry[]>

/** The environment one call runs in, resolved once by `register`. */
export interface CallEnvironment {
  readonly name: string
  readonly manifest: Manifest
  /** The manifest's hash, as a grant stores it. */
  readonly hash: string
  readonly entries: readonly MethodEntry[]
  readonly accounts: readonly AccountProfile[]
  /** The plans this plugin instance made: a commit runs as the account its plan recorded. */
  readonly plans: PlanStore
  /** The rules `register` generated into every agent, and what status reads them from. */
  readonly access: AccessRegistration
  /** The host's agents as they are when the call asks, so status reads no state kept at setup. */
  readonly agents: () => Promise<readonly AgentLike[]>
  /** The one recorder every door writes its call's events, cost lines and audit records through. */
  readonly telemetry: RegisterTelemetry
  /** Static telemetry wiring from setup. */
  readonly telemetryWiring?: import("./telemetry.ts").TelemetryWiring | undefined
  /** Setup-time plugin options, forwarded to `call.resourceToken`. */
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Setup-time OpenCode integration context for standalone `call.resourceToken` resolution. */
  readonly integration?: ResourceTokenIntegrationContext | undefined
  /** Host-asserted principal source from `RegisterContext`, never settable by a plugin. */
  readonly principal?: HostPrincipalSource | undefined
  /** Host tool list reader, when the host exposes one, for host-gated friction wording (#207). */
  readonly hostTools?: HostToolList | undefined
  /** Consecutive `INPUT_INVALID` count per `(session, method)` for second-error friction nudges. */
  readonly consecutiveInputInvalid: Map<string, number>
}

export type BusReader = () => Bus

/** The handler table and account set, validated once at setup. */
export function prepare(
  manifest: Manifest,
  handlers: HandlerTable,
  accounts: readonly AccountProfile[],
  access: AccessRegistration,
  agents: () => Promise<readonly AgentLike[]>,
  telemetry: RegisterTelemetry,
  telemetryWiring?: import("./telemetry.ts").TelemetryWiring | undefined,
  options?: Readonly<Record<string, unknown>> | undefined,
  integration?: ResourceTokenIntegrationContext | undefined,
  principal?: HostPrincipalSource | undefined,
  hostTools?: HostToolList | undefined,
): CallEnvironment {
  return {
    name: manifest.plugin.name,
    manifest,
    hash: manifestHash(manifest),
    entries: methodEntries(manifest, handlers),
    accounts,
    plans: planStore(),
    access,
    agents,
    telemetry,
    telemetryWiring,
    options,
    integration,
    principal,
    hostTools,
    consecutiveInputInvalid: new Map(),
  }
}

const INPUT_INVALID_TRACK_LIMIT = 1000

/** True when the host currently exposes a tool named `tool` (or a namespaced form ending in `_<tool>`). */
async function hostOffersTool(environment: CallEnvironment, tool: string): Promise<boolean> {
  if (environment.hostTools === undefined) return false
  try {
    const entries = await environment.hostTools()
    return entries.some((entry) => {
      const id = typeof entry.id === "string" ? entry.id : undefined
      const name = typeof entry.name === "string" ? entry.name : undefined
      return [id, name].some((value) => value === tool || value === `tools.${tool}` || (value !== undefined && value.endsWith(`_${tool}`)))
    })
  } catch {
    return false
  }
}

/**
 * Track consecutive `INPUT_INVALID` refusals per `(session, method)` and append the concise friction nudge on the
 * second consecutive `INPUT_INVALID`, naming `report_friction` only when the host exposes that tool (#207). Never
 * modifies `PERMISSION_DENIED`.
 */
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: undefined): Promise<undefined>
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: Refusal): Promise<Refusal>
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: Refusal | undefined): Promise<Refusal | undefined> {
  if (sessionID === "" || sessionID === "unknown") return failure
  const key = `${sessionID}\0${method}`
  if (failure === undefined || failure.code !== "INPUT_INVALID") {
    environment.consecutiveInputInvalid.delete(key)
    return failure
  }
  const next = (environment.consecutiveInputInvalid.get(key) ?? 0) + 1
  if (!environment.consecutiveInputInvalid.has(key) && environment.consecutiveInputInvalid.size >= INPUT_INVALID_TRACK_LIMIT) {
    const oldest = environment.consecutiveInputInvalid.keys().next().value
    if (oldest !== undefined) environment.consecutiveInputInvalid.delete(oldest)
  }
  environment.consecutiveInputInvalid.set(key, next)
  if (next < 2) return failure
  return withFrictionNudge(failure, { hostOffersReportFriction: await hostOffersTool(environment, "report_friction") })
}

/** Resolve the host-asserted principal for a call, strictly from the host context. */
export async function resolveHostPrincipal(
  environment: CallEnvironment,
  input: { readonly sessionID: string; readonly agent: string; readonly messageID: string },
): Promise<HostPrincipal | undefined> {
  if (environment.principal === undefined) return undefined
  return typeof environment.principal === "function" ? await environment.principal(input) : environment.principal
}

function checkedInput(entry: MethodEntry, raw: unknown): { readonly input: Record<string, unknown>; readonly account: unknown; readonly intent?: string | undefined } {
  if (!plain(raw)) {
    throw new RegisterError(
      attachInputProblem(refusal("INPUT_INVALID", `${entry.name} takes an object as its input`, "Pass the input its schema describes."), {
        code: "invalid_type",
        path: "/",
        count: 1,
      }),
    )
  }
  const input = { ...raw }
  const account = input["account"]
  if (entry.item.commits !== undefined) {
    if (Object.hasOwn(input, "account")) {
      throw new RegisterError(
        attachInputProblem(refusal("PLAN_INVALID", `${entry.name} commits a plan and takes only { planId }; the grant names the account`, "Remove account from the commit input."), {
          code: "unrecognized_keys",
          path: "/",
          count: 1,
          unknownKeyCount: 1,
        }),
      )
    }
    const checked = validateCommitInput(input)
    if (!checked.ok) {
      throw new RegisterError(
        attachInputProblem(
          refusal("PLAN_INVALID", `${entry.name} commits a plan and takes only { planId }: ${checked.problems.join("; ")}`, "Call the planning method, then pass the planId it answers."),
          checked.problem,
        ),
      )
    }
    return { input: checked.value, account: undefined }
  }
  if (Object.hasOwn(input, "account")) {
    if (entry.item.accounts !== "optional") {
      throw new RegisterError(
        attachInputProblem(
          refusal("INPUT_INVALID", `${entry.name} takes no account`, "Remove account from the input; only a method declared accounts: optional takes one."),
          { code: "unrecognized_keys", path: "/", count: 1, unknownKeyCount: 1 },
        ),
      )
    }
    delete input["account"]
  }
  const checked = validateWithDetails(entry.input, input)
  if (!checked.ok) {
    throw new RegisterError(
      attachInputProblem(
        refusal("INPUT_INVALID", `${entry.name}'s input breaks its schema: ${checked.problems.join("; ")}`, "Pass only the input the method's schema describes."),
        checked.problem,
      ),
    )
  }
  const parsed = { ...(checked.value as Record<string, unknown>) }
  let intent: string | undefined
  if (entry.item.intent === true && typeof parsed["intent"] === "string") {
    intent = parsed["intent"]
    delete parsed["intent"]
  }
  return { input: parsed, account, ...(intent === undefined ? {} : { intent }) }
}

/** A call's input and the account it resolves to, before any handler runs. */
export interface PreparedCall {
  readonly input: Record<string, unknown>
  readonly account: string
  readonly intent?: string | undefined
  readonly reservation?: PlanReservation
  readonly plan?: unknown
}

export function prepareCall(entry: MethodEntry, raw: unknown, accounts: readonly AccountProfile[], plans: PlanStore): PreparedCall {
  const { input, account, intent } = checkedInput(entry, raw)
  if (entry.item.commits !== undefined) {
    const planId = typeof input["planId"] === "string" ? input["planId"] : ""
    const plan = plans.reserve(planId, entry.name)
    if (!plan.ok) throw new RegisterError(refusal(plan.code, plan.problems.join("; "), "Plan again, then commit with the planId it answers."))
    try {
      const resolved = accounts.length === 0 ? { ok: true as const, alias: plan.reservation.account } : resolveAccount(accounts, { account: plan.reservation.account })
      if (!resolved.ok) throw new RegisterError(refusal("ACCOUNT_UNKNOWN", resolved.what, resolved.next))
      return { input, account: resolved.alias, reservation: plan.reservation, plan: plan.reservation.answer }
    } catch (error) {
      plans.release(plan.reservation)
      throw error
    }
  }
  const resolved = entry.item.accounts === "optional" ? resolveAccount(accounts, { account }) : { ok: true as const, alias: DEFAULT_ALIAS }
  if (!resolved.ok) throw new RegisterError(refusal(resolved.code, resolved.what, resolved.next))
  return { input, account: resolved.alias, ...(intent === undefined ? {} : { intent }) }
}

/**
 * Normalise a handler's answer to JSON semantics before validation, matching the RPC door's round-trip: undefined
 * object properties are omitted, undefined array entries become null, a top-level undefined becomes null, and a value
 * JSON cannot carry is refused with `SCHEMA_VIOLATION` rather than crashing the host.
 */
function normalizeOutput(entry: MethodEntry, value: unknown): unknown {
  if (value === undefined) return null
  try {
    const text = JSON.stringify(value)
    if (text === undefined) throw new Error("not JSON")
    return JSON.parse(text)
  } catch {
    throw new RegisterError(refusal("SCHEMA_VIOLATION", `${entry.name} answered a value JSON cannot carry`, "Report it to the plugin's maintainers."))
  }
}

export function checkedOutput(entry: MethodEntry, value: unknown): unknown {
  const normalized = normalizeOutput(entry, value)
  if (entry.item.plans === true) {
    const plan = validatePlanAnswer(normalized)
    if (!plan.ok) {
      throw new RegisterError(
        refusal("PLAN_INVALID", `${entry.name} must answer { method, output?, … } without a planId: ${plan.problems.join("; ")}`, "Answer the method that commits the plan and §8's preview fields; the register mints the planId."),
      )
    }
    const method = plan.value["method"] as string
    if (entry.commit !== undefined && method !== entry.commit) {
      throw new RegisterError(refusal("PLAN_INVALID", `${entry.name} answers ${method} as the method that commits it, but ${entry.commit} does`, `Answer method: "${entry.commit}".`))
    }
    return plan.value
  }
  const checked = validate(entry.output, normalized)
  if (!checked.ok) throw new RegisterError(refusal("SCHEMA_VIOLATION", `${entry.name} answered something its schema does not describe: ${checked.problems.join("; ")}`, "Report it to the plugin's maintainers."))
  return checked.value
}

const PLAN_FIELDS = ["output", "reaches", "changes", "cost", "trust"] as const

function publicPlan(planId: string, answer: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const value: Record<string, unknown> = { planId, method: answer["method"] }
  for (const field of PLAN_FIELDS) if (Object.hasOwn(answer, field)) value[field] = answer[field]
  return value
}

function failureOf(entry: MethodEntry, error: unknown, secret?: string | undefined): Refusal {
  const own = refusalOf(error)
  if (own !== undefined) {
    if (secret !== undefined && secret !== "" && own.message.includes(secret)) {
      const safeWhat = own.what.split(secret).join("redacted")
      return refusal(own.code, safeWhat, own.next, own.account === undefined && own.shortfall === undefined ? undefined : { account: own.account, shortfall: own.shortfall })
    }
    return own
  }
  let reason = reasonOf(error)
  if (secret !== undefined && secret !== "" && reason.includes(secret)) reason = reason.split(secret).join("redacted")
  return refusal("UNAVAILABLE", `${entry.name} failed: ${reason}`, "Try again; if it keeps failing, check the plugin's status.")
}

function containsSecretValue(value: unknown, secret: string): boolean {
  if (secret === "") return false
  try {
    return JSON.stringify(value)?.includes(secret) ?? false
  } catch {
    return false
  }
}

/**
 * `accounts.attribution.kind: "on_behalf_of"` is satisfied for person-initiated agent-for-person calls (asker
 * `onBehalfOf`) and direct person calls (`actor.kind === "person"`). Agent-initiated/unattended calls carry no asker
 * and fail closed (#215).
 */
function attributionSatisfied(principal: HostPrincipal | undefined): boolean {
  if (principal === undefined) return false
  if (principal.onBehalfOf !== undefined && principal.onBehalfOf !== null && principal.onBehalfOf.id.trim() !== "") return true
  return principal.actor?.kind === "person" && typeof principal.actor.id === "string" && principal.actor.id.trim() !== ""
}

function credentialRefusal(problem: string): Refusal {
  const stripped = problem.replace(/^NEEDS_SIGN_IN:\s*/, "")
  const nextMatch = /\.\s*Next step:\s*(.+)$/s.exec(stripped)
  const what = (nextMatch ? stripped.slice(0, nextMatch.index) : stripped).replace(/\.$/, "")
  const next = nextMatch?.[1] ?? "Supply the account credential and try again."
  return refusal("NEEDS_SIGN_IN", what, next)
}

export interface ExecuteResult {
  readonly value: unknown
  readonly replayed: boolean
}

/** Run a prepared call's handler, checking its answer and mapping its failure. */
export async function execute(
  environment: CallEnvironment,
  entry: MethodEntry,
  prepared: PreparedCall,
  call: Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">,
  bus: BusReader,
  hostPrincipal?: HostPrincipal | undefined,
): Promise<ExecuteResult> {
  let resolvedCredential: AccountCredentialValue | undefined
  const accountProfile = environment.accounts.find((profile) => profile.alias === prepared.account)
  if (accountProfile !== undefined) {
    const cred = resolveCredential(accountProfile)
    if (!cred.ok) {
      throw new RegisterError(credentialRefusal(cred.problems[0] ?? `${prepared.account} credential is missing`))
    }
    resolvedCredential = cred.value
  }

  if (
    environment.manifest.accounts?.attribution?.kind === "on_behalf_of" &&
    entry.item.class !== "read" &&
    !attributionSatisfied(hostPrincipal)
  ) {
    throw new RegisterError(
      refusal("NEEDS_SIGN_IN", `${environment.name}.${entry.name} requires a host-asserted on_behalf_of principal`, "Sign in through the host so the call carries an attributed principal."),
    )
  }

  let replayedResult: unknown = undefined
  if (prepared.reservation !== undefined) {
    const taken = environment.plans.consume(prepared.reservation)
    if (!taken.ok) throw new RegisterError(refusal(taken.code, taken.problems.join("; "), "Plan again, then commit with the new planId it answers."))
    replayedResult = taken.replayedResult
  }
  if (replayedResult !== undefined) {
    return { value: normalizeOutput(entry, structuredClone(replayedResult)), replayed: true }
  }

  try {
    const value = checkedOutput(
      entry,
      await entry.handler.run(prepared.input, {
        ...call,
        account: prepared.account,
        ...(prepared.plan === undefined ? {} : { plan: prepared.plan }),
        ...(hostPrincipal === undefined ? {} : { principal: hostPrincipal }),
        ...(resolvedCredential === undefined ? {} : { credential: resolvedCredential }),
        bus: bus(),
        unguardedAgents: async () => {
          try {
            return { ok: true, agents: unguardedAgents(await environment.agents(), environment.access.rules) }
          } catch (error) {
            return { ok: false, error: reasonOf(error) }
          }
        },
        resourceToken: (audience, tokenOptions) =>
          resourceToken(audience, {
            manifest: environment.manifest,
            options: environment.options,
            integration: environment.integration,
            sessionID: tokenOptions?.sessionID ?? call.sessionID,
            account: tokenOptions?.account ?? prepared.account,
            ...(tokenOptions?.project === undefined ? {} : { project: tokenOptions.project }),
            traceparent: tokenOptions?.traceparent ?? call.traceparent,
            ...(tokenOptions?.tracestate !== undefined ? { tracestate: tokenOptions.tracestate } : call.tracestate === undefined ? {} : { tracestate: call.tracestate }),
            ...(tokenOptions?.signal === undefined ? {} : { signal: tokenOptions.signal }),
          }),
        connectorToken: (kind, tokenOptions) =>
          connectorToken(kind, {
            manifest: environment.manifest,
            options: environment.options,
            integration: environment.integration,
            sessionID: tokenOptions?.sessionID ?? call.sessionID,
            account: tokenOptions?.account ?? prepared.account,
            ...(tokenOptions?.orgId === undefined ? {} : { orgId: tokenOptions.orgId }),
            ...(tokenOptions?.scope === undefined ? {} : { scope: tokenOptions.scope }),
            ...(tokenOptions?.scopes === undefined ? {} : { scopes: tokenOptions.scopes }),
            ...(tokenOptions?.forceRefresh === undefined ? {} : { forceRefresh: tokenOptions.forceRefresh }),
            traceparent: tokenOptions?.traceparent ?? call.traceparent,
            ...(tokenOptions?.tracestate !== undefined ? { tracestate: tokenOptions.tracestate } : call.tracestate === undefined ? {} : { tracestate: call.tracestate }),
            ...(tokenOptions?.signal === undefined ? {} : { signal: tokenOptions.signal }),
          }),
      }),
    )
    if (resolvedCredential !== undefined && containsSecretValue(value, resolvedCredential.secret)) {
      throw new RegisterError(refusal("SCHEMA_VIOLATION", `${environment.name}.${entry.name} returned an answer containing an account credential`, "Report it to the plugin's maintainers."))
    }
    if (entry.item.plans === true) {
      const answer = value as Record<string, unknown>
      const recorded = environment.plans.record(answer, prepared.account, entry.commit ?? entry.name)
      if (!recorded.ok) {
        throw new RegisterError(refusal(recorded.code, recorded.problems.join("; "), "Answer a plan a copy can carry, at most 64 KB of JSON; preview everything the commit writes."))
      }
      return { value: publicPlan(recorded.planId, answer), replayed: false }
    }
    if (prepared.reservation !== undefined) {
      environment.plans.complete(prepared.reservation, value)
    }
    return { value, replayed: false }
  } catch (error) {
    if (error instanceof RegisterError && resolvedCredential === undefined) throw error
    throw new RegisterError(failureOf(entry, error, resolvedCredential?.secret))
  }
}

/** The door's call context from an OpenCode tool context and resolved CallTrace. */
export function toolCall(
  context: {
    readonly sessionID: string
    readonly agent: string
    readonly messageID: string
    readonly id: string
    readonly signal: AbortSignal
    readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>
  },
  door: Exclude<Door, "rpc">,
  trace: CallTrace,
): Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken"> {
  return {
    sessionID: context.sessionID,
    agent: context.agent,
    messageID: context.messageID,
    id: context.id,
    signal: context.signal,
    progress: context.progress,
    door,
    traceparent: trace.traceparent,
    ...(trace.tracestate === undefined ? {} : { tracestate: trace.tracestate }),
  }
}
