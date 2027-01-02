/**
 * One call through one handler, with the contract's checks around it (contract §6, §9 and §12).
 */
import { DEFAULT_ALIAS } from "../accounts/alias.ts"
import { redactReason, resolveAccount, type AccountProfile } from "../accounts.ts"
import { isMutatingMethod } from "../access.ts"
import { unguardedAgents, type AccessRegistration, type AgentLike } from "../access/agents.ts"
import { connectorToken, resolveCredential, resourceToken, type AccountCredentialValue, type HostPrincipal, type ResourceTokenIntegrationContext } from "../credentials.ts"
import type { Bus } from "../bus.ts"
import { manifestHash, canonicalJson, type Manifest } from "../manifest.ts"
import {
  digestValue,
  effectsForMethod,
  type ExecutionBinding,
  type ExecutionClaim,
  type ExecutionJournal,
  type ExecutionRefusal,
  type ExecutionReservation,
  type HostExecutionGrant,
  type HostExecutionProvider,
  type HostExecutionRequest,
} from "../execution.ts"
import { authorizeHostExecution, hostPrincipalBinding, immutableHostInput, type HostInvocationMetadata, type HostInvocationRequest } from "../internal/execution/host.ts"
import { parseHostCostCeiling, type UsdMicros } from "../internal/execution/cost.ts"
import { checkHostMeasurementAvailable, measureHostExecution } from "../internal/execution/measurement.ts"
import type { ErrorCode } from "../internal/events.ts"
import { RECONCILIATION_NEXT } from "../internal/failure.ts"
import { PRIOR_DIRECT_OPERATION_ID } from "../internal/execution/journal.ts"
import { bindingContextProblem } from "../internal/plain-json.ts"
import { operationIdFieldBounds } from "../internal/operation-id.ts"
import { privateEchoInOutput, writeOnlyInputValues } from "../internal/execution/write-only.ts"
import { shortfallOf } from "../internal/shortfall.ts"
import type { GrantClaims } from "../grant.ts"
import { attachInputProblem, DECLINED_NEXT_STEP, FRICTION_NUDGE_CODES, isNothingWritten, refusal, refusalOf, RegisterError, reasonOf, withFrictionNudge, type Refusal } from "./errors.ts"
import { methodEntries, type Door, type HandlerTable, type MethodCall, type MethodEntry } from "./handlers.ts"
import type { CallTrace, RegisterTelemetry } from "./telemetry.ts"
import { validate, validateCommitInput, validatePlanAnswer, validateWithDetails } from "./validate.ts"
import { runWithMethodAllowance } from "./method-allowance.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const validRetryAfterSec = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? (value === 0 ? 0 : value) : undefined

/**
 * Public action output never forwards an untrusted top-level handler `usage` field as if it were measured spend. Nested
 * `output.usage` remains provider payload. Own keys use defineProperty so `__proto__` cannot mutate the result prototype.
 */
function stripReportedUsage(value: unknown): unknown {
  if (!plain(value) || !Object.hasOwn(value, "usage")) return value
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) {
    if (key === "usage") continue
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true })
  }
  return copy
}

/** Persist a fenced execution failure without letting a journal error escape or vanish silently. */
function guardedExecutionFail(
  execution: ExecutionJournal,
  claim: ExecutionClaim,
  error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined },
  dispatched: boolean,
  nothingWritten = false,
): Refusal | undefined {
  try {
    const outcome = execution.fail(claim, error, nothingWritten ? { dispatched: false, nothingWritten: true } : { dispatched })
    if (outcome.ok || outcome.code === "PLAN_USED") return undefined
    return refusal("UNAVAILABLE", "the execution failure could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT)
  } catch {
    return refusal("UNAVAILABLE", "the execution outcome could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT)
  }
}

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
  /** Optional live account list reader so runtime-added or removed dynamic accounts apply without a restart. */
  readonly getAccounts?: (() => readonly AccountProfile[]) | undefined
  /** The durable execution journal: plans, single-use grant consumption and outcomes survive a restart. */
  readonly execution: ExecutionJournal
  /** The package name the execution binding records (the grant audience when wired). */
  readonly executionPackage: string
  /** The host-owned execution provider installed outside plugin user config. */
  readonly hostExecution?: HostExecutionProvider | undefined
  /** Host-controlled RPC invocation authenticator bound before setup; absent means RPC fails closed. */
  readonly authenticateInvocation?: ((request: HostInvocationRequest) => HostInvocationMetadata | undefined | Promise<HostInvocationMetadata | undefined>) | undefined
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
  /** Explicit local-machine opt-in from `manifest.plugin.localMachine` or register wiring. */
  readonly localMachine: boolean
  /** Setup-time OpenCode integration context for standalone `call.resourceToken` resolution. */
  readonly integration?: ResourceTokenIntegrationContext | undefined
  /** Host-asserted principal source from `RegisterContext`, never settable by a plugin. */
  readonly principal?: HostPrincipalSource | undefined
  /** Canonical JSON binding context for a direct write, folded into the durable record only as a digest. */
  readonly bindingContext?: DirectBindingContext | undefined
  /** Host tool list reader, when the host exposes one, for host-gated friction wording (#207). */
  readonly hostTools?: HostToolList | undefined
  /** Consecutive eligible refusal count per `(session, method)` for second-error friction nudges (decision 0060). */
  readonly consecutiveFrictionRefusals: Map<string, { readonly code: ErrorCode; readonly count: number }>
  /** Call ids whose RPC/tool gate requires a fresh one-call ask (effect: ask, metered/billed read, or a fresh RPC ask), shared with the permission evaluate hook. */
  readonly freshAsks: Set<string>
  /** Reference counts of session/action/resource scopes of fresh asks, so Code Mode's rewritten outer source id cannot skip one. */
  readonly freshAskScopes: Map<string, number>
  /** Call ids carrying a verified action grant, whose verified session ask becomes allow for OpenCode policies. */
  readonly grantedCalls: Set<string>
  /** One-time in-process plan secrets (never written to disk); keyed by planId. */
  readonly planSecrets: Map<string, { readonly value: unknown; readonly expiresAt: number; readonly timer?: ReturnType<typeof setTimeout> | undefined }>
}

const PLAN_SECRET_MAX = 1_000
const MIN_SECRET_SEARCH_LENGTH = 8

export function deletePlanSecret(environment: CallEnvironment, planId: string): void {
  const held = environment.planSecrets.get(planId)
  if (held?.timer !== undefined) clearTimeout(held.timer)
  environment.planSecrets.delete(planId)
}

export function clearPlanSecrets(planSecrets: Map<string, { readonly value: unknown; readonly expiresAt: number; readonly timer?: ReturnType<typeof setTimeout> | undefined }>): void {
  for (const held of planSecrets.values()) {
    if (held.timer !== undefined) clearTimeout(held.timer)
  }
  planSecrets.clear()
}

function sweepExpiredPlanSecrets(environment: CallEnvironment, at: number): void {
  for (const [key, held] of environment.planSecrets) {
    if (held.expiresAt <= at) deletePlanSecret(environment, key)
  }
}

function journalNow(execution: ExecutionJournal): number {
  return typeof execution.now === "function" ? execution.now() : Date.now()
}

function storePlanSecret(environment: CallEnvironment, planId: string, value: unknown, expiresAt: number): void {
  const nowMs = journalNow(environment.execution)
  sweepExpiredPlanSecrets(environment, nowMs)
  while (environment.planSecrets.size >= PLAN_SECRET_MAX) {
    const oldest = environment.planSecrets.keys().next().value
    if (oldest === undefined) break
    deletePlanSecret(environment, oldest)
  }
  const delayMs = Math.max(0, expiresAt - nowMs)
  const timer = setTimeout(() => {
    deletePlanSecret(environment, planId)
  }, delayMs)
  timer.unref?.()
  environment.planSecrets.set(planId, { value, expiresAt, timer })
}

function extractPlanSecret(answer: Record<string, unknown>): {
  readonly answer: Record<string, unknown>
  readonly hasSecret: boolean
  readonly secret: unknown
} {
  if (answer["secret"] === undefined || !Object.hasOwn(answer, "secret")) return { answer, hasSecret: false, secret: undefined }
  const secret = answer["secret"]
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(answer)) {
    if (key === "secret") continue
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true })
  }
  return { answer: copy, hasSecret: true, secret }
}

/** Every text to search for, longest first: the whole string, and each trimmed line of one with several lines. */
function collectSecretStrings(value: unknown, out: string[]): void {
  collectStrings(value, out)
  out.sort((left, right) => right.length - left.length)
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    for (const text of new Set([value, ...value.split(/[\r\n]+/).map((line) => line.trim())])) {
      if (text.length >= MIN_SECRET_SEARCH_LENGTH) out.push(text)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out)
    return
  }
  if (plain(value)) {
    for (const held of Object.values(value)) collectStrings(held, out)
  }
}

function longestFirst(secrets: readonly string[]): string[] {
  return [...secrets].sort((left, right) => right.length - left.length)
}

function secretsContainMatch(value: unknown, secrets: readonly string[]): boolean {
  if (secrets.length === 0 || value === null || value === undefined) return false
  if (Array.isArray(value)) return value.some((item) => secretsContainMatch(item, secrets))
  if (plain(value)) return Object.entries(value).some(([key, held]) => secretsContainMatch(key, secrets) || secretsContainMatch(held, secrets))
  const text = String(value)
  return secrets.some((secret) => secret !== "" && text.includes(secret))
}

function stringContainsPrivate(value: string, privateValues: readonly unknown[]): boolean {
  return privateValues.some((secret) => {
    if (typeof secret === "string") return secret !== "" && value.includes(secret)
    if (typeof secret === "number" || typeof secret === "boolean") return value.includes(String(secret))
    return false
  })
}

function containsWriteOnlyValue(value: unknown, privateValues: readonly unknown[]): boolean {
  if (privateValues.length === 0 || value === null || value === undefined) return false
  if (Array.isArray(value)) return value.some((item) => containsWriteOnlyValue(item, privateValues))
  if (plain(value)) {
    return Object.entries(value).some(([key, held]) => stringContainsPrivate(key, privateValues) || containsWriteOnlyValue(held, privateValues))
  }
  if (typeof value === "string") return stringContainsPrivate(value, privateValues)
  if (typeof value === "number" || typeof value === "boolean") {
    return privateValues.some((secret) => typeof secret === typeof value && Object.is(secret, value))
  }
  return false
}

function shortfallContainsPrivate(value: unknown, privateValues: readonly unknown[]): boolean {
  if (!plain(value)) return containsWriteOnlyValue(value, privateValues)
  if (typeof value["what"] === "string" && stringContainsPrivate(value["what"], privateValues)) return true
  const signIn = value["signIn"]
  return signIn !== undefined && containsWriteOnlyValue(signIn, privateValues)
}

const SAFE_LIBRARY_NEXT = new Set([DECLINED_NEXT_STEP, RECONCILIATION_NEXT])
const SAFE_PRIVATE_NEXT = "Use an authorised status lookup to confirm the outcome."

function sanitizePrivateHandlerError(error: unknown, privateValues: readonly unknown[], environment: CallEnvironment, entry: MethodEntry): unknown {
  if (privateValues.length === 0) return error
  const own = refusalOf(error)
  if (own !== undefined) {
    const unsafeWhat = containsWriteOnlyValue(own.what, privateValues)
    const unsafeNext = !SAFE_LIBRARY_NEXT.has(own.next) && containsWriteOnlyValue(own.next, privateValues)
    const unsafeAccount = own.account !== undefined && containsWriteOnlyValue(own.account, privateValues)
    const unsafeShortfall = own.shortfall !== undefined && shortfallContainsPrivate(own.shortfall, privateValues)
    if (!unsafeWhat && !unsafeNext && !unsafeAccount && !unsafeShortfall) return error
    return new RegisterError(
      refusal(
        own.code,
        unsafeWhat ? `${entry.name} failed with an error containing a private input value` : own.what,
        unsafeNext ? SAFE_PRIVATE_NEXT : own.next,
        {
          ...(unsafeAccount || own.account === undefined ? {} : { account: own.account }),
          ...(unsafeShortfall || own.shortfall === undefined ? {} : { shortfall: own.shortfall }),
          ...(own.retryAfterSec === undefined ? {} : { retryAfterSec: own.retryAfterSec }),
          ...(isNothingWritten(own) ? { nothingWritten: true } : {}),
        },
      ),
    )
  }
  if (typeof error === "string" && containsWriteOnlyValue(error, privateValues)) {
    return new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT))
  }
  if (error instanceof Error) {
    return containsWriteOnlyValue(error.message, privateValues)
      ? new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT))
      : error
  }
  if (typeof error === "object" && error !== null && containsWriteOnlyValue(error, privateValues)) {
    return new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} failed with an error containing a private input value`, RECONCILIATION_NEXT))
  }
  return error
}

function previewFieldsWithoutContractWords(value: unknown): unknown {
  if (!plain(value)) return value
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) {
    if (key === "method" || key === "trust") continue
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true })
  }
  return copy
}

function replaceSecretsInValue(value: unknown, secrets: readonly string[], mark = "[redacted]"): unknown {
  if (secrets.length === 0) return value
  if (typeof value === "string") {
    let out = value
    for (const secret of longestFirst(secrets)) {
      if (secret !== "" && out.includes(secret)) out = out.split(secret).join(mark)
    }
    return out
  }
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item) => {
      const cleaned = replaceSecretsInValue(item, secrets, mark)
      if (cleaned !== item) changed = true
      return cleaned
    })
    return changed ? next : value
  }
  if (!plain(value)) return value
  let changed = false
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) {
    const cleaned = replaceSecretsInValue(held, secrets, mark)
    const base = replaceSecretsInValue(key, secrets, mark) as string
    if (cleaned !== held || base !== key) changed = true
    let name = base
    for (let index = 2; name !== key && (Object.hasOwn(copy, name) || Object.hasOwn(value, name)); index += 1) name = `${base} ${index}`
    Object.defineProperty(copy, name, { value: cleaned, enumerable: true, configurable: true, writable: true })
  }
  return changed ? copy : value
}

export type BusReader = () => Bus

/** What a plugin's direct binding context reader sees for one call. */
export interface DirectBindingContextCall {
  readonly method: string
  readonly input: Readonly<Record<string, unknown>>
  readonly account: string
  readonly consumer: string
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly door: Door
}

/**
 * Canonical JSON binding context for a direct write, either declared once or read per call from the plugin's own
 * display/screen/control state. The contract folds only its digest into the journal and never stores the raw value.
 */
export type DirectBindingContext =
  | Readonly<Record<string, unknown>>
  | ((call: DirectBindingContextCall) => Readonly<Record<string, unknown>> | undefined | Promise<Readonly<Record<string, unknown>> | undefined>)

/** The handler table and account set, validated once at setup. */
export function prepare(
  manifest: Manifest,
  handlers: HandlerTable,
  accounts: readonly AccountProfile[],
  access: AccessRegistration,
  agents: () => Promise<readonly AgentLike[]>,
  telemetry: RegisterTelemetry,
  telemetryWiring: import("./telemetry.ts").TelemetryWiring | undefined,
  options: Readonly<Record<string, unknown>> | undefined,
  integration: ResourceTokenIntegrationContext | undefined,
  principal: HostPrincipalSource | undefined,
  hostTools: HostToolList | undefined,
  execution: ExecutionJournal,
  executionPackage: string,
  hostExecution?: HostExecutionProvider | undefined,
  authenticateInvocation?: CallEnvironment["authenticateInvocation"],
  localMachine = false,
  planSecrets: Map<string, { readonly value: unknown; readonly expiresAt: number; readonly timer?: ReturnType<typeof setTimeout> | undefined }> = new Map(),
  getAccounts?: CallEnvironment["getAccounts"],
  bindingContext?: CallEnvironment["bindingContext"],
): CallEnvironment {
  return {
    name: manifest.plugin.name,
    manifest,
    hash: manifestHash(manifest),
    entries: methodEntries(manifest, handlers),
    accounts,
    ...(getAccounts === undefined ? {} : { getAccounts }),
    execution,
    executionPackage,
    hostExecution,
    authenticateInvocation,
    access,
    agents,
    telemetry,
    telemetryWiring,
    options,
    localMachine,
    integration,
    principal,
    ...(bindingContext === undefined ? {} : { bindingContext }),
    hostTools,
    consecutiveFrictionRefusals: new Map(),
    freshAsks: new Set(),
    freshAskScopes: new Map(),
    grantedCalls: new Set(),
    planSecrets,
  }
}

/** The scope key a fresh ask shares with the permission evaluate hook, independent of Code Mode's rewritten source id. */
export function freshAskScopeKey(sessionID: string, action: string, resources: readonly string[]): string {
  return `${sessionID}\u0000${action}\u0000${[...resources].sort().join("\u0000")}`
}

/** Hold one fresh-ask scope; concurrent calls sharing the key keep it active until every holder releases it. */
export function holdFreshAskScope(environment: CallEnvironment, key: string): void {
  environment.freshAskScopes.set(key, (environment.freshAskScopes.get(key) ?? 0) + 1)
}

/** Release one fresh-ask scope, deleting it only when its last holder finishes. */
export function releaseFreshAskScope(environment: CallEnvironment, key: string): void {
  const count = environment.freshAskScopes.get(key)
  if (count === undefined) return
  if (count <= 1) environment.freshAskScopes.delete(key)
  else environment.freshAskScopes.set(key, count - 1)
}

const FRICTION_TRACK_LIMIT = 1000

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
 * Track consecutive `INPUT_INVALID`, `SCHEMA_VIOLATION` and `SOURCE_UNKNOWN` refusals per `(session, method)` and
 * append the concise friction nudge on the second consecutive refusal of the same code, naming `report_friction` only
 * when the host exposes that tool (decision 0060, #207). Never modifies `PERMISSION_DENIED` or any other code.
 */
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: undefined): Promise<undefined>
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: Refusal): Promise<Refusal>
export async function recordCallOutcome(environment: CallEnvironment, sessionID: string, method: string, failure: Refusal | undefined): Promise<Refusal | undefined> {
  if (sessionID === "" || sessionID === "unknown") return failure
  const key = `${sessionID}\0${method}`
  if (failure === undefined || !FRICTION_NUDGE_CODES.has(failure.code)) {
    environment.consecutiveFrictionRefusals.delete(key)
    return failure
  }
  const previous = environment.consecutiveFrictionRefusals.get(key)
  const next = previous !== undefined && previous.code === failure.code ? previous.count + 1 : 1
  if (!environment.consecutiveFrictionRefusals.has(key) && environment.consecutiveFrictionRefusals.size >= FRICTION_TRACK_LIMIT) {
    const oldest = environment.consecutiveFrictionRefusals.keys().next().value
    if (oldest !== undefined) environment.consecutiveFrictionRefusals.delete(oldest)
  }
  environment.consecutiveFrictionRefusals.set(key, { code: failure.code, count: next })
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
  /** Actual immutable caller input, including optional account and intent, for host authorisation and grant digests. */
  readonly executionInput?: Readonly<Record<string, unknown>> | undefined
  readonly account: string
  readonly intent?: string | undefined
  readonly reservation?: ExecutionReservation
  readonly plan?: unknown
  readonly planId?: string | undefined
  readonly replay?: boolean | undefined
  readonly executionBinding?: ExecutionBinding | undefined
}

/** The authenticated logical context carried beside one register call. */
export interface CallAuthorization {
  readonly consumer: string
  readonly principal?: HostPrincipal | undefined
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly door: "tool" | "codemode" | "rpc"
}

function refusedFromExecution(execution: ExecutionRefusal): Refusal {
  return refusal(execution.code, execution.what, execution.next, {
    ...(execution.account === undefined ? {} : { account: execution.account }),
    ...(execution.shortfall === undefined ? {} : { shortfall: execution.shortfall }),
  })
}

/** The canonical logical principal binding: identity and authority fields, never session or turn ids. */
export function principalBinding(principal: HostPrincipal | undefined): unknown {
  return hostPrincipalBinding(principal)
}

/** The action whose commit method is `method`, or whose preview and commit pair is this entry. */
export function actionForEntry(manifest: Manifest, entry: MethodEntry): Manifest["actions"][number] | undefined {
  if (entry.item.commits !== undefined) {
    const byCommit = manifest.actions.find((action) => action.commit === entry.name && action.preview === entry.item.commits)
    if (byCommit !== undefined) return byCommit
  }
  if (entry.item.plans === true && entry.commit !== undefined) {
    return manifest.actions.find((action) => action.preview === entry.name && action.commit === entry.commit)
  }
  return manifest.actions.find((action) => action.commit === entry.name)
}

/** The truthful authority marker for a stock-OpenCode call with no host execution provider. */
export interface PluginLocalExecutionGrant {
  readonly authoritySource: "plugin-local"
  readonly package: string
  readonly plugin: string
  readonly manifest: string
}

export type ResolvedExecutionAuthority = HostExecutionGrant | PluginLocalExecutionGrant

/** The logical authorisation binding for one method call under fresh host context or the plugin's own stock check. */
export function bindingFor(
  environment: CallEnvironment,
  entry: MethodEntry,
  account: string,
  authorization: CallAuthorization,
  authority: ResolvedExecutionAuthority,
): ExecutionBinding {
  const action = actionForEntry(environment.manifest, entry)
  const commitMethod = entry.item.plans === true ? (entry.commit ?? entry.name) : entry.name
  const previewMethod = entry.item.commits !== undefined ? entry.item.commits : entry.name
  const effects = action !== undefined ? [...action.effects] : [...effectsForMethod(environment.manifest, commitMethod)]
  if ("authoritySource" in authority && authority.authoritySource === "plugin-local") {
    return {
      authoritySource: "plugin-local",
      package: environment.executionPackage,
      plugin: environment.name,
      manifest: environment.hash,
      ...(action === undefined ? {} : { action: action.id }),
      capability: `${environment.name}.${commitMethod}`,
      previewMethod,
      commitMethod,
      consumer: authorization.consumer,
      account,
      // Without a host execution authority, the plugin names no verified principal or grant.
      principal: null,
      effects,
    }
  }
  const host = authority as HostExecutionGrant
  let maxCostUsdMicros: UsdMicros | undefined
  if (effects.includes("spend") || host.maxCostUsdMicros !== undefined) {
    const ceiling = parseHostCostCeiling(host.maxCostUsdMicros)
    if (!ceiling.ok) {
      throw new RegisterError(refusal(ceiling.code, `${environment.name}.${entry.name} cannot run because ${ceiling.what}`, ceiling.next))
    }
    maxCostUsdMicros = ceiling.micros
  }
  if (effects.includes("spend") && typeof environment.hostExecution?.measure !== "function") {
    throw new RegisterError(
      refusal(
        "UNAVAILABLE",
        `${environment.name}.${entry.name} has no trusted host measurement capability for this spending action`,
        "Install a host execution provider with independent trusted measurement before previewing or committing spending actions.",
      ),
    )
  }
  return {
    authoritySource: "host",
    operationId: host.operationId,
    package: host.package,
    plugin: environment.name,
    manifest: environment.hash,
    ...(action === undefined ? {} : { action: action.id }),
    capability: `${environment.name}.${commitMethod}`,
    previewMethod,
    commitMethod,
    consumer: authorization.consumer,
    account,
    principal: hostPrincipalBinding(host.principal),
    ...(host.tenant === undefined ? {} : { tenant: host.tenant }),
    credential: host.credential,
    policyVersion: host.policyVersion,
    authority: host.authority,
    targets: host.targets,
    effects,
    ...(maxCostUsdMicros === undefined ? {} : { maxCostUsdMicros }),
    ...(host.actorExpiresAt === undefined ? {} : { actorExpiresAt: host.actorExpiresAt }),
    ...(host.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: host.credentialExpiresAt }),
    authorityExpiresAt: host.authorityExpiresAt,
    ...(host.revoked === true ? { revoked: true } : {}),
  }
}

/**
 * Resolve one fresh host-owned execution grant for a method call. When the host installed no execution provider,
 * stock OpenCode runs through its own permission check and the plugin's durable plan store, marked `plugin-local`.
 * When a provider is installed, every existing authority check stays and mismatched proof fails closed.
 */
export async function resolveHostExecutionGrant(
  environment: CallEnvironment,
  entry: MethodEntry,
  account: string,
  authorization: CallAuthorization,
  execution: { readonly input: Readonly<Record<string, unknown>>; readonly planId?: string | undefined },
): Promise<ResolvedExecutionAuthority> {
  if (environment.hostExecution === undefined) {
    return { authoritySource: "plugin-local", package: environment.executionPackage, plugin: environment.name, manifest: environment.hash }
  }
  const action = actionForEntry(environment.manifest, entry)?.id
  const phase: HostExecutionRequest["phase"] = entry.item.plans === true ? "preview" : entry.item.commits !== undefined ? "commit" : "direct"
  const request: HostExecutionRequest = {
    phase,
    package: environment.executionPackage,
    plugin: environment.name,
    manifest: environment.hash,
    method: entry.name,
    ...(action === undefined ? {} : { action }),
    account,
    consumer: authorization.consumer,
    sessionID: authorization.sessionID,
    agent: authorization.agent,
    messageID: authorization.messageID,
    door: authorization.door,
    input: execution.input,
    ...(execution.planId === undefined ? {} : { planId: execution.planId }),
  }
  const checked = await authorizeHostExecution(environment.hostExecution, request)
  if (!checked.ok) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} has no usable host execution authority: ${checked.problem}`,
        "Authenticate a real principal, credential, policy, authority expiry and immutable targets through the host execution provider.",
      ),
    )
  }
  if (checked.value.revoked === true) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution authority has been revoked`,
        "Ask the host for fresh authority and ask the person to confirm a new plan or operation.",
      ),
    )
  }
  if (checked.value.package !== environment.executionPackage) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution authority names another package`,
        "Install the provider with this plugin's registered execution package.",
      ),
    )
  }
  if (checked.value.operationId === authorization.sessionID || checked.value.operationId === authorization.messageID) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} host execution operation id must be distinct from the session and message ids`,
        "Have the trusted host authenticate a stable operation id independent of the transport session.",
      ),
    )
  }
  if (authorization.principal !== undefined) {
    if (canonicalJson(hostPrincipalBinding(authorization.principal)) !== canonicalJson(hostPrincipalBinding(checked.value.principal))) {
      throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} host execution principal does not match the host-asserted principal`, "Use one authoritative host principal for the call and its execution grant."))
    }
  }
  return checked.value
}

function currentAccounts(environment: CallEnvironment): readonly AccountProfile[] {
  return environment.getAccounts === undefined ? environment.accounts : environment.getAccounts()
}

export async function prepareCall(environment: CallEnvironment, entry: MethodEntry, raw: unknown, authorization: CallAuthorization, forceExecutionBinding = false): Promise<PreparedCall> {
  let executionInput: Readonly<Record<string, unknown>>
  try {
    executionInput = immutableHostInput(raw)
  } catch {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name} takes a JSON object as its input`, "Pass the input its schema describes."))
  }
  const { input, account, intent } = checkedInput(entry, raw)
  const accounts = currentAccounts(environment)
  if (entry.item.commits !== undefined) {
    const planId = typeof input["planId"] === "string" ? input["planId"] : ""
    const storedAccount = environment.execution.accountOf(planId)
    if (storedAccount === undefined) {
      throw new RegisterError(refusal("PLAN_INVALID", `there is no plan '${planId}'; plan again and commit with the planId it answers`, "Plan again, then commit with the planId it answers."))
    }
    if (environment.execution.planOwner(planId) !== "door") {
      throw new RegisterError(refusal("PLAN_INVALID", `the plan '${planId}' is owned by another execution route`, "Preview through this registered plugin so its door owns the plan and commit."))
    }
    if (accounts.length === 0 && environment.getAccounts !== undefined && environment.manifest.accounts !== undefined) {
      throw new RegisterError(
        refusal(
          "ACCOUNT_UNKNOWN",
          `${environment.name} no longer has account "${storedAccount}"`,
          "Connect an account before retrying.",
        ),
      )
    }
    const resolved = accounts.length === 0 ? { ok: true as const, alias: storedAccount } : resolveAccount(accounts, { account: storedAccount })
    if (!resolved.ok) throw new RegisterError(refusal(resolved.code, resolved.what, resolved.next))
    const host = await resolveHostExecutionGrant(environment, entry, resolved.alias, authorization, { input: executionInput, planId })
    const binding = bindingFor(environment, entry, resolved.alias, authorization, host)
    const plan = environment.execution.reserve(planId, binding)
    if (!plan.ok) throw new RegisterError(refusedFromExecution(plan))
    const hasSecret = typeof environment.execution.planHasSecret === "function" && environment.execution.planHasSecret(planId)
    if (!plan.reservation.replay && hasSecret) {
      sweepExpiredPlanSecrets(environment, journalNow(environment.execution))
      if (!environment.planSecrets.has(planId)) {
        try {
          environment.execution.release(plan.reservation)
        } catch {
          // Keep the PLAN_INVALID refusal when releasing also fails.
        }
        throw new RegisterError(
          refusal("PLAN_INVALID", `the plan '${planId}' carries an in-process secret that is no longer available`, "Preview again."),
        )
      }
    }
    return {
      input,
      executionInput,
      account: resolved.alias,
      reservation: plan.reservation,
      plan: plan.reservation.plan,
      planId,
      executionBinding: binding,
      ...(plan.reservation.replay ? { replay: true } : {}),
    }
  }
  const resolved = entry.item.accounts === "optional" ? resolveAccount(accounts, { account }) : { ok: true as const, alias: DEFAULT_ALIAS }
  if (!resolved.ok) throw new RegisterError(refusal(resolved.code, resolved.what, resolved.next))
  let executionBinding: ExecutionBinding | undefined
  if (forceExecutionBinding || entry.item.plans === true || entry.item.class !== "read") {
    const host = await resolveHostExecutionGrant(environment, entry, resolved.alias, authorization, { input: executionInput })
    executionBinding = bindingFor(environment, entry, resolved.alias, authorization, host)
  }
  return { input, executionInput, account: resolved.alias, ...(intent === undefined ? {} : { intent }), ...(executionBinding === undefined ? {} : { executionBinding }) }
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
    throw schemaViolationRefusal(`${entry.name} answered a value JSON cannot carry`)
  }
}

const validationRefusals = new WeakSet<object>()

/** The error without the call's secrets, taken out of the whole text before anything cuts or reformats it. */
function withoutSecrets(error: unknown, secrets: readonly string[]): unknown {
  if (secrets.length === 0) return error
  const clean = <T>(value: T): T => replaceSecretsInValue(value, secrets, "redacted") as T
  if (error instanceof RegisterError) {
    const own = error.refusal
    const extraRetry = validRetryAfterSec((error as unknown as Record<string, unknown>)["retryAfterSec"])
    const ownRetryValid = validRetryAfterSec(own.retryAfterSec) ?? extraRetry
    const nothingWritten = isNothingWritten(own) || (error as unknown as Record<string, unknown>)["nothingWritten"] === true || (own as unknown as Record<string, unknown>)["nothingWritten"] === true
    const cleaned = clean({ what: own.what, next: own.next, account: own.account, shortfall: own.shortfall })
    if (!secretsContainMatch({ what: own.what, next: own.next, account: own.account, shortfall: own.shortfall }, secrets)) return error
    const copy = new RegisterError(
      refusal(
        own.code,
        cleaned.what,
        cleaned.next,
        cleaned.account === undefined && cleaned.shortfall === undefined && ownRetryValid === undefined && !nothingWritten
          ? undefined
          : {
              ...(cleaned.account === undefined ? {} : { account: cleaned.account }),
              ...(cleaned.shortfall === undefined ? {} : { shortfall: cleaned.shortfall }),
              ...(ownRetryValid === undefined ? {} : { retryAfterSec: ownRetryValid }),
              ...(nothingWritten ? { nothingWritten: true } : {}),
            },
      ),
    )
    if (validationRefusals.has(error)) validationRefusals.add(copy)
    return copy
  }
  if (typeof error === "string") return clean(error)
  if (typeof error !== "object" || error === null) return error
  try {
    const record = error as Record<string, unknown>
    // Only the fields a refusal is made from: whatever else a service's error carries may be large or circular.
    const fieldsOf = (held: Record<string, unknown>): Record<string, unknown> => {
      const kept: Record<string, unknown> = {}
      for (const key of ["code", "what", "next", "account"]) if (typeof held[key] === "string") kept[key] = clean(held[key])
      if (held["nothingWritten"] === true) kept["nothingWritten"] = true
      const retryAfterSec = held["retryAfterSec"]
      if (typeof retryAfterSec === "number" && Number.isFinite(retryAfterSec) && retryAfterSec >= 0) {
        kept["retryAfterSec"] = retryAfterSec === 0 ? 0 : retryAfterSec
      }
      const rawShortfall = held["shortfall"]
      if (plain(rawShortfall) && typeof rawShortfall["what"] === "string") {
        const shortfall = shortfallOf({ ...rawShortfall, what: clean(rawShortfall["what"]) })
        if (shortfall !== undefined) kept["shortfall"] = clean(shortfall)
      }
      return kept
    }
    const own = refusalOf(error)
    const message = typeof record["message"] === "string" ? record["message"] : String(error)
    const data = record["data"]
    const copied = Object.assign(new Error(clean(message)), fieldsOf(record), plain(data) ? { data: fieldsOf(data) } : {})
    if (own !== undefined && isNothingWritten(own)) (copied as unknown as Record<string, unknown>)["nothingWritten"] = true
    if (own !== undefined && own.retryAfterSec !== undefined && (copied as unknown as Record<string, unknown>)["retryAfterSec"] === undefined) {
      ;(copied as unknown as Record<string, unknown>)["retryAfterSec"] = own.retryAfterSec
    }
    return copied
  } catch {
    return new Error("the handler failed with an error that cannot be read")
  }
}

function schemaViolationRefusal(what: string): RegisterError {
  const error = new RegisterError(refusal("SCHEMA_VIOLATION", what, "Report it to the plugin's maintainers."))
  validationRefusals.add(error)
  return error
}

function checkedNormalizedOutput(entry: MethodEntry, normalized: unknown): unknown {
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
  if (!checked.ok) throw schemaViolationRefusal(`${entry.name} answered something its schema does not describe: ${checked.problems.join("; ")}`)
  return checked.value
}

export function checkedOutput(entry: MethodEntry, value: unknown): unknown {
  return checkedNormalizedOutput(entry, normalizeOutput(entry, value))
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
    if (secret !== undefined && secret !== "" && (own.message.includes(secret) || own.what.includes(secret) || own.next.includes(secret))) {
      const safeWhat = own.what.split(secret).join("redacted")
      const safeNext = own.next.split(secret).join("redacted")
      const retryAfterSec = validRetryAfterSec(own.retryAfterSec)
      const nothingWritten = isNothingWritten(own)
      return refusal(
        own.code,
        safeWhat,
        safeNext,
        own.account === undefined && own.shortfall === undefined && retryAfterSec === undefined && !nothingWritten
          ? undefined
          : {
              ...(own.account === undefined ? {} : { account: own.account }),
              ...(own.shortfall === undefined ? {} : { shortfall: own.shortfall }),
              ...(retryAfterSec === undefined ? {} : { retryAfterSec }),
              ...(nothingWritten ? { nothingWritten: true } : {}),
            },
      )
    }
    return own
  }
  let reason = reasonOf(error)
  if (secret !== undefined && secret !== "" && reason.includes(secret)) reason = reason.split(secret).join("redacted")
  return refusal("UNAVAILABLE", `${entry.name} failed: ${reason}`, "Try again; if it keeps failing, check the plugin's status.")
}

function boundedPostDispatchText(value: string, secret?: string | undefined): string {
  let what = value
  if (secret !== undefined && secret !== "") what = what.split(secret).join("redacted")
  return what.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 160)
}

const RETRY_WORDING = /\b(?:try|send|run|call|submit)\s+again\b|\bre-?(?:try|submit|attempt)\b|\brepeat\b/i

function isAlreadyDispatchedText(what: string, dispatched: string): boolean {
  if (what.startsWith(dispatched)) return true
  if (/\b(?:not|never)\s+dispatched\b/i.test(what)) return false
  return /\bwas dispatched\b/i.test(what)
}

function formatPostDispatchWhat(dispatched: string, what: string, fallback: string = dispatched): string {
  const safeDispatched = dispatched.slice(0, 160)
  const safeFallback = fallback.slice(0, 160)
  if (what === "" || RETRY_WORDING.test(what)) return safeFallback
  if (isAlreadyDispatchedText(what, dispatched)) return what.slice(0, 160)
  return safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}: ${what}`.slice(0, 160)
}

export function postDispatchFailure(
  entry: MethodEntry,
  error?: unknown,
  secret?: string | undefined,
  completed?: { readonly code: string; readonly what: string },
): Refusal {
  const dispatched = `${entry.name} was dispatched, but its outcome could not be confirmed`
  const safeDispatched = dispatched.slice(0, 160)

  if (completed !== undefined) {
    if (completed.code === "TOO_LARGE") {
      const what = boundedPostDispatchText(completed.what, secret)
      return refusal("TOO_LARGE", formatPostDispatchWhat(dispatched, what, `${dispatched} (result exceeded bound)`), RECONCILIATION_NEXT)
    }
    if (completed.code !== "UNAVAILABLE") {
      const what = boundedPostDispatchText(completed.what, secret)
      return refusal(completed.code as Refusal["code"], formatPostDispatchWhat(dispatched, what), RECONCILIATION_NEXT)
    }
  }
  if (completed === undefined && error instanceof RegisterError && validationRefusals.has(error)) {
    const what = boundedPostDispatchText(error.refusal.what, secret)
    return refusal(error.refusal.code, formatPostDispatchWhat(dispatched, what, `${dispatched} (invalid output)`), RECONCILIATION_NEXT)
  }
  if (completed === undefined && error !== undefined) {
    const own = refusalOf(error)
    if (own !== undefined && (own.code !== "UNAVAILABLE" || isNothingWritten(own))) {
      const scrubbedWhat = redactReason(secret !== undefined && secret !== "" ? own.what.split(secret).join("redacted") : own.what)
      const scrubbedNext = redactReason(secret !== undefined && secret !== "" ? own.next.split(secret).join("redacted") : own.next)
      const hasRetry = !isNothingWritten(own) && (RETRY_WORDING.test(scrubbedWhat) || RETRY_WORDING.test(scrubbedNext))
      const safeWhat = hasRetry ? formatPostDispatchWhat(dispatched, scrubbedWhat) : scrubbedWhat.slice(0, 160)
      const safeNext = hasRetry ? RECONCILIATION_NEXT : scrubbedNext
      return refusal(
        own.code,
        safeWhat,
        safeNext,
        own.account === undefined && own.shortfall === undefined ? undefined : { account: own.account, shortfall: own.shortfall },
      )
    }
    const rawReason = own !== undefined ? own.what : reasonOf(error)
    const scrubbed = secret !== undefined && secret !== "" ? rawReason.split(secret).join("redacted") : rawReason
    const safeReason = redactReason(scrubbed)
    const suffix = safeReason === "" || safeReason === "No reason was given." || RETRY_WORDING.test(safeReason) ? "" : `: ${safeReason}`
    return refusal("UNAVAILABLE", suffix === "" || safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}${suffix}`.slice(0, 160), RECONCILIATION_NEXT)
  }
  return refusal("UNAVAILABLE", safeDispatched, RECONCILIATION_NEXT)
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
  /** Durable execution status handle (the planId or deterministic direct key) when this call was recorded. */
  readonly statusHandle?: string | undefined
}

interface DirectOperationIdentity {
  readonly operationId: string
  /** Prior raw plugin-local key only for in-memory migration lookup; never persisted. */
  readonly priorOperationId?: string | undefined
}

/** Resolve a direct write's opt-in operation id from its declared input field, bound to trusted authority. */
function directOperationIdFor(environment: CallEnvironment, entry: MethodEntry, prepared: PreparedCall, binding: ExecutionBinding): DirectOperationIdentity | undefined {
  const field = entry.item.operationIdField
  if (field === undefined || !Object.hasOwn(prepared.input, field)) return undefined
  const value = prepared.input[field]
  if (typeof value !== "string" || value.trim() === "") {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name}'s ${field} must be a non-empty operation id`, `Pass a non-empty string in ${field}.`))
  }
  const bounds = operationIdFieldBounds(entry.handler.input, field)
  if (value.length < bounds.min || value.length > bounds.max) {
    throw new RegisterError(refusal("INPUT_INVALID", `${entry.name}'s ${field} must be from ${bounds.min} to ${bounds.max} characters`, `Pass an operation id within the declared length.`))
  }
  if (binding.authoritySource === "plugin-local") {
    return {
      operationId: `direct-op:local:${digestValue({ domain: "plugin-local", key: value })}`,
      priorOperationId: value,
    }
  }
  if (binding.operationId === undefined) {
    throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no authenticated stable operation id`, "Have the trusted host return an operation id distinct from the grant and session."))
  }
  return { operationId: `direct-op:${digestValue({ host: binding.operationId, key: value })}` }
}

/** Resolve the plugin's canonical JSON binding context for a direct write, if it declares one. */
async function directBindingContextFor(environment: CallEnvironment, entry: MethodEntry, prepared: PreparedCall, authorization: CallAuthorization): Promise<unknown> {
  const source = entry.handler.bindingContext ?? environment.bindingContext
  if (source === undefined) return undefined
  let value: unknown
  if (typeof source === "function") {
    try {
      value = await source({
        method: entry.name,
        input: prepared.input,
        account: prepared.account,
        consumer: authorization.consumer,
        sessionID: authorization.sessionID,
        agent: authorization.agent,
        messageID: authorization.messageID,
        door: authorization.door,
      })
    } catch {
      throw new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} could not read its direct binding context`, "Fix the plugin's binding context reader and retry."))
    }
  } else {
    value = source
  }
  if (typeof source === "function" && value === undefined) {
    throw new RegisterError(refusal("UNAVAILABLE", `${environment.name}.${entry.name} bindingContext reader returned no context`, "Return a plain JSON object from the binding context reader."))
  }
  if (value === undefined) return undefined
  const problem = bindingContextProblem(value)
  if (problem !== undefined) {
    throw new RegisterError(refusal("OPTIONS_INVALID", `${environment.name}.${entry.name} bindingContext ${problem}`, "Return a plain JSON object without cycles, undefined values or non-finite numbers."))
  }
  return value
}

/** Run a prepared call's handler, checking its answer and mapping its failure. */
export async function execute(
  environment: CallEnvironment,
  entry: MethodEntry,
  prepared: PreparedCall,
  call: Omit<MethodCall, "account" | "plan" | "bus" | "unguardedAgents" | "principal" | "credential" | "resourceToken" | "connectorToken">,
  bus: BusReader,
  hostPrincipal: HostPrincipal | undefined,
  authorization: CallAuthorization,
  grantClaims?: GrantClaims | undefined,
  options?: { readonly asked?: boolean | undefined; readonly fencedSourceOperations?: readonly string[] | undefined },
): Promise<ExecuteResult> {
  if (prepared.executionBinding !== undefined && prepared.executionBinding.authoritySource !== "plugin-local") {
    try {
      const freshHost = await resolveHostExecutionGrant(environment, entry, prepared.account, authorization, {
        input: prepared.executionInput ?? immutableHostInput(prepared.input),
        ...(prepared.planId === undefined ? {} : { planId: prepared.planId }),
      })
      const freshBinding = bindingFor(environment, entry, prepared.account, authorization, freshHost)
      if (canonicalJson(freshBinding) !== canonicalJson(prepared.executionBinding)) {
        throw new RegisterError(
          refusal(
            "PLAN_INVALID",
            `${environment.name}.${entry.name}'s host execution authority changed after approval; a new review is required`,
            "Preview the action again and ask the person to confirm the new authority.",
          ),
        )
      }
    } catch (error) {
      if (prepared.reservation !== undefined) {
        try {
          environment.execution.release(prepared.reservation)
        } catch {
          // Keep the original refusal when releasing the reservation also fails.
        }
      }
      throw error
    }
  }
  if (prepared.reservation === undefined && grantClaims !== undefined && prepared.executionBinding?.effects.includes("spend")) {
    throw new RegisterError(
      refusal(
        "PERMISSION_DENIED",
        `${environment.name}.${entry.name} is linked to a spending action and cannot be dispatched directly`,
        "Preview the action, show its bounded cost and commit the planId the preview answers.",
      ),
    )
  }
  let resolvedCredential: AccountCredentialValue | undefined
  const liveAccounts = currentAccounts(environment)
  const accountProfile = liveAccounts.find((profile) => profile.alias === prepared.account)
  const requiresLiveAccount =
    entry.item.accounts === "optional" ||
    (entry.item.commits !== undefined && environment.manifest.accounts !== undefined)
  if (accountProfile === undefined && environment.getAccounts !== undefined && requiresLiveAccount) {
    if (prepared.reservation !== undefined) {
      try {
        environment.execution.release(prepared.reservation)
      } catch {
        // Keep the ACCOUNT_UNKNOWN refusal when releasing the reservation also fails.
      }
    }
    throw new RegisterError(
      refusal(
        "ACCOUNT_UNKNOWN",
        `${environment.name} no longer has account "${prepared.account}"`,
        liveAccounts.length === 0 ? "Connect an account before retrying." : `Retry with one of: ${liveAccounts.map((profile) => profile.alias).join(", ")}.`,
      ),
    )
  }
  if (accountProfile !== undefined) {
    const cred = resolveCredential(accountProfile)
    if (!cred.ok) {
      throw new RegisterError(credentialRefusal(cred.problems[0] ?? `${prepared.account} credential is missing`))
    }
    resolvedCredential = cred.value
  }

  if (
    environment.manifest.accounts?.attribution?.kind === "on_behalf_of" &&
    isMutatingMethod(entry.item) &&
    !attributionSatisfied(hostPrincipal)
  ) {
    throw new RegisterError(
      refusal("NEEDS_SIGN_IN", `${environment.name}.${entry.name} requires a host-asserted on_behalf_of principal`, "Sign in through the host so the call carries an attributed principal."),
    )
  }

  const privateInputValues = entry.item.operationIdField === undefined ? [] : writeOnlyInputValues(prepared.executionInput ?? prepared.input, entry.input)
  if (entry.item.operationIdField !== undefined && prepared.executionBinding?.authoritySource === "plugin-local") {
    const localKey = prepared.input[entry.item.operationIdField]
    if (typeof localKey === "string" && localKey !== "" && !privateInputValues.includes(localKey)) privateInputValues.push(localKey)
  }
  const replayPrivateRefusal = (binding: ExecutionBinding | undefined, result: unknown): void => {
    if (entry.item.operationIdField === undefined || binding?.authoritySource !== "plugin-local" || privateInputValues.length === 0) return
    if (privateEchoInOutput(result, entry.output, privateInputValues)) {
      throw new RegisterError(
        refusal(
          "PLAN_USED",
          `the stored result for ${environment.name}.${entry.name} contains a private input value; nothing was replayed`,
          RECONCILIATION_NEXT,
        ),
      )
    }
  }
  let claim: ExecutionClaim | undefined
  let statusHandle: string | undefined = prepared.planId
  const publicResult = (candidate: unknown): unknown => (entry.item.plans === true ? candidate : stripReportedUsage(candidate))
  if (prepared.reservation !== undefined) {
    const taken = environment.execution.claim(prepared.reservation, grantClaims === undefined ? {} : { grant: grantClaims })
    if (!taken.ok) throw new RegisterError(refusedFromExecution(taken))
    if (taken.kind === "replayed") {
      return { value: publicResult(normalizeOutput(entry, structuredClone(taken.result))), replayed: true, statusHandle: taken.planId }
    }
    claim = taken.claim
  } else if (grantClaims !== undefined) {
    const binding = prepared.executionBinding
    if (binding === undefined) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no host execution binding`, "Install the host execution provider before running actions."))
    if (binding.operationId === undefined) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no authenticated stable operation id`, "Have the trusted host return an operation id distinct from the grant and session."))
    const bindingContext = await directBindingContextFor(environment, entry, prepared, authorization)
    const begun = environment.execution.beginDirect({
      ...binding,
      operationId: binding.operationId,
      input: prepared.executionInput ?? prepared.input,
      inputSchema: entry.input,
      ...(bindingContext === undefined ? {} : { bindingContext }),
      grant: grantClaims,
    })
    if (!begun.ok) throw new RegisterError(refusedFromExecution(begun))
    if (begun.kind === "replayed") {
      const replayed = publicResult(normalizeOutput(entry, structuredClone(begun.result)))
      replayPrivateRefusal(binding, replayed)
      return { value: replayed, replayed: true, statusHandle: begun.planId }
    }
    claim = begun.claim
    statusHandle = begun.claim.planId
  } else if (entry.item.commits === undefined && entry.item.plans !== true && entry.item.class !== "read") {
    const binding = prepared.executionBinding
    if (binding === undefined) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no execution binding`, "Run the call through the plugin's registered door."))
    const identity = directOperationIdFor(environment, entry, prepared, binding)
    const bindingContext = await directBindingContextFor(environment, entry, prepared, authorization)
    const directRecord = {
      ...binding,
      operationId: identity?.operationId,
      input: prepared.executionInput ?? prepared.input,
      inputSchema: entry.input,
      ...(bindingContext === undefined ? {} : { bindingContext }),
    }
    if (identity?.priorOperationId !== undefined) {
      Object.defineProperty(directRecord, PRIOR_DIRECT_OPERATION_ID, { value: identity.priorOperationId, enumerable: true, configurable: true })
    }
    const begun = environment.execution.beginDirect(directRecord)
    if (!begun.ok) throw new RegisterError(refusedFromExecution(begun))
    if (begun.kind === "replayed") {
      const replayed = publicResult(normalizeOutput(entry, structuredClone(begun.result)))
      replayPrivateRefusal(binding, replayed)
      return { value: replayed, replayed: true, statusHandle: begun.planId }
    }
    claim = begun.claim
    statusHandle = begun.claim.planId
  }
  let planSecretForCommit: { readonly value: unknown } | undefined
  const secretStrings: string[] = []
  const planSecretStrings: string[] = []
  if (resolvedCredential !== undefined && resolvedCredential.secret !== "") secretStrings.push(resolvedCredential.secret)
  if (entry.item.commits !== undefined && prepared.planId !== undefined && claim !== undefined && typeof environment.execution.planHasSecret === "function" && environment.execution.planHasSecret(prepared.planId)) {
    sweepExpiredPlanSecrets(environment, journalNow(environment.execution))
    const held = environment.planSecrets.get(prepared.planId)
    deletePlanSecret(environment, prepared.planId)
    if (held === undefined) {
      const failedClaim = claim
      claim = undefined
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: "PLAN_INVALID", what: "the plan's in-process secret is no longer available", next: "Preview again." }, false)
      throw new RegisterError(persistence ?? refusal("PLAN_INVALID", `the plan '${prepared.planId}' carries an in-process secret that is no longer available`, "Preview again."))
    }
    planSecretForCommit = { value: structuredClone(held.value) }
    collectSecretStrings(held.value, planSecretStrings)
    collectSecretStrings(held.value, secretStrings)
  }
  if (claim !== undefined) {
    let began: ReturnType<ExecutionJournal["beginDispatch"]>
    try {
      let measurementAvailable: boolean | undefined
      if (prepared.executionBinding?.effects.includes("spend") && prepared.executionBinding.authoritySource !== "plugin-local") {
        const request = environment.execution.measurementRequest(claim, "preflight")
        measurementAvailable = request.ok ? (await checkHostMeasurementAvailable(environment.hostExecution, request.request)).ok : false
      }
      began = environment.execution.beginDispatch(claim, measurementAvailable === undefined ? {} : { measurementAvailable })
    } catch {
      const failedClaim = claim
      claim = undefined
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: "UNAVAILABLE", what: "the action dispatch could not begin; nothing ran", next: "Preview again and ask the person to confirm the new plan." }, false)
      throw new RegisterError(persistence ?? refusal("UNAVAILABLE", "the action dispatch could not begin; nothing ran", "Preview again and ask the person to confirm the new plan."))
    }
    if (!began.ok) {
      const failedClaim = claim
      claim = undefined
      const persistence = guardedExecutionFail(environment.execution, failedClaim, { code: began.code, what: began.what, next: began.next }, false)
      throw new RegisterError(persistence ?? refusedFromExecution(began))
    }
  }

  const completeWithTrustedMeasurement = async (completedClaim: ExecutionClaim, value: unknown) => {
    if (!prepared.executionBinding?.effects.includes("spend") || prepared.executionBinding.authoritySource === "plugin-local") return environment.execution.complete(completedClaim, value)
    const request = environment.execution.measurementRequest(completedClaim, "result")
    let measurement: unknown
    if (request.ok) {
      const measured = await measureHostExecution(environment.hostExecution, request.request)
      if (measured.ok) measurement = measured.measurement
    }
    return environment.execution.complete(completedClaim, value, { measurement })
  }

  try {
    const handlerCall: MethodCall = {
      ...call,
        account: prepared.account,
        ...(prepared.plan === undefined ? {} : { plan: prepared.plan }),
        ...(planSecretForCommit === undefined ? {} : { secret: planSecretForCommit.value }),
        ...(hostPrincipal === undefined ? {} : { principal: hostPrincipal }),
        ...(resolvedCredential === undefined ? {} : { credential: resolvedCredential }),
        bus: bus(),
        unguardedAgents: async (): Promise<import("../access/agents.ts").UnguardedAgentsResult> => {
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
            ...(tokenOptions?.forceRefresh === undefined ? {} : { forceRefresh: tokenOptions.forceRefresh }),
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
    }
    // The handler's approved method scope covers the vendor calls it makes, so they run without a second question.
    let rawResult: unknown
    try {
      rawResult = await runWithMethodAllowance(
        {
          plugin: environment.name,
          method: entry.name,
          methodClass: entry.item.class,
          asked: options?.asked === true,
          ...(options?.fencedSourceOperations === undefined ? {} : { fencedSourceOperations: options.fencedSourceOperations }),
          hasAccounts: environment.manifest.accounts !== undefined,
          sessionID: call.sessionID,
          agent: call.agent,
          messageID: call.messageID,
          account: entry.item.accounts === "none" && entry.item.commits === undefined && environment.manifest.accounts !== undefined ? undefined : prepared.account,
          methodOperations: entry.item.operations,
        },
        () => entry.handler.run(prepared.input, handlerCall),
      )
    } catch (error) {
      throw entry.item.operationIdField === undefined ? error : sanitizePrivateHandlerError(error, privateInputValues, environment, entry)
    }
    // Take a planned answer's secret out before normalising or validation, so a non-enumerable secret or a custom
    // toJSON() cannot hide it from the commit or expose it publicly; copy it before recordPlan.
    let previewSecret: { readonly hasSecret: boolean; readonly value: unknown } = { hasSecret: false, value: undefined }
    let resultToValidate: unknown = rawResult
    if (entry.item.plans === true && plain(rawResult)) {
      const extracted = extractPlanSecret(rawResult)
      resultToValidate = extracted.answer
      if (extracted.hasSecret) {
        collectSecretStrings(extracted.secret, planSecretStrings)
        collectSecretStrings(extracted.secret, secretStrings)
        previewSecret = { hasSecret: true, value: structuredClone(normalizeOutput(entry, extracted.secret)) }
      }
    }
    // Materialise the full handler answer once for validation. Direct responses normalise the raw answer before the
    // privacy check so getters/toJSON run once and the privacy check and schema validation inspect the same value;
    // planned answers normalise the already secret-stripped answer.
    const normalizedResult = normalizeOutput(entry, entry.item.plans === true ? resultToValidate : rawResult)
    resultToValidate = normalizedResult
    if (entry.item.operationIdField !== undefined && privateEchoInOutput(resultToValidate, entry.output, privateInputValues)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing a private input value`)
    }
    const checkedValue = checkedNormalizedOutput(entry, resultToValidate)
    const rawPublic = publicResult(checkedValue)
    if (resolvedCredential !== undefined && secretsContainMatch(rawPublic, [resolvedCredential.secret])) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing an account credential`)
    }
    if (previewSecret.hasSecret && secretsContainMatch(entry.item.plans === true ? previewFieldsWithoutContractWords(rawPublic) : rawPublic, planSecretStrings)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} repeats its secret in another field of the preview`)
    }
    if (entry.item.operationIdField !== undefined && privateEchoInOutput(rawPublic, entry.output, privateInputValues)) {
      throw schemaViolationRefusal(`${environment.name}.${entry.name} returned an answer containing a private input value`)
    }
    const redacted = replaceSecretsInValue(rawPublic, planSecretStrings)
    // The commit method and the trust of a preview are the contract's own words, never a secret.
    const value =
      entry.item.plans === true && plain(rawPublic) && plain(redacted)
        ? { ...redacted, method: rawPublic["method"], ...(rawPublic["trust"] === undefined ? {} : { trust: rawPublic["trust"] }) }
        : redacted
    if (entry.item.plans === true) {
      const answer = value as Record<string, unknown>
      const binding = prepared.executionBinding
      if (binding === undefined) throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} has no host execution binding`, "Install the host execution provider before running previews."))
      if (previewSecret.hasSecret && typeof environment.execution.planHasSecret !== "function") {
        throw new RegisterError(
          refusal(
            "UNAVAILABLE",
            `${environment.name}.${entry.name} returned a preview secret, but the installed execution journal does not support in-memory preview secrets`,
            "Upgrade the host's plugin-contract to v0.8.3 or remove secret from the preview answer.",
          ),
        )
      }
      const recorded = environment.execution.recordPlan({
        ...binding,
        input: prepared.executionInput ?? prepared.input,
        inputSchema: entry.input,
        plan: answer,
        ...(previewSecret.hasSecret ? { hasSecret: true } : {}),
      })
      if (!recorded.ok) {
        throw new RegisterError(refusedFromExecution(recorded))
      }
      if (previewSecret.hasSecret) {
        storePlanSecret(environment, recorded.planId, previewSecret.value, recorded.expiresAt)
      }
      if (claim !== undefined) {
        const completedClaim = claim
        let completed: ReturnType<ExecutionJournal["complete"]>
        try {
          completed = await completeWithTrustedMeasurement(completedClaim, value)
        } catch {
          claim = undefined
          const uncertain = postDispatchFailure(entry)
          const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true)
          throw new RegisterError(persistence ?? uncertain)
        }
        claim = undefined
        if (!completed.ok) {
          const uncertain = postDispatchFailure(entry, undefined, resolvedCredential?.secret, completed)
          const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true)
          throw new RegisterError(persistence ?? uncertain)
        }
      }
      return { value: publicPlan(recorded.planId, answer), replayed: false, statusHandle: recorded.planId }
    }
    if (claim !== undefined) {
      const completedClaim = claim
      let completed: ReturnType<ExecutionJournal["complete"]>
      try {
        completed = await completeWithTrustedMeasurement(completedClaim, value)
      } catch {
        claim = undefined
        const uncertain = postDispatchFailure(entry)
        const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true)
        throw new RegisterError(persistence ?? uncertain)
      }
      claim = undefined
      if (!completed.ok) {
        const uncertain = postDispatchFailure(entry, undefined, resolvedCredential?.secret, completed)
        const persistence = guardedExecutionFail(environment.execution, completedClaim, { code: uncertain.code, what: uncertain.what, next: uncertain.next }, true)
        throw new RegisterError(persistence ?? uncertain)
      }
    }
    return { value, replayed: false, ...(statusHandle === undefined ? {} : { statusHandle }) }
  } catch (thrown) {
    const error = withoutSecrets(thrown, secretStrings)
    if (claim !== undefined) {
      const failedClaim = claim
      claim = undefined
      const marked = refusalOf(error)
      const nothingWritten = marked !== undefined && isNothingWritten(marked)
      const outcome = postDispatchFailure(entry, error, resolvedCredential?.secret)
      const persistence = guardedExecutionFail(
        environment.execution,
        failedClaim,
        { code: outcome.code, what: outcome.what, next: outcome.next },
        !nothingWritten,
        nothingWritten,
      )
      throw new RegisterError(persistence ?? outcome)
    }
    const safeFailure = failureOf(entry, error, resolvedCredential?.secret)
    if (error instanceof RegisterError && secretStrings.length === 0) throw error
    throw new RegisterError(safeFailure)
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
