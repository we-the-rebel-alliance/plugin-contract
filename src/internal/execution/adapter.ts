/**
 * The host-side action adapter (contract §8, C3): logical authorisation across distinct fenced preview and commit
 * sessions. Each session is opened and closed by `act`; this adapter authenticates the session's fresh host context
 * before the preview or commit call, binds the plan to that logical context and the preview digest, verifies the
 * grant, atomically claims single use and execution intent in the durable journal, and records the outcome.
 * `executionStatus` is the independent authorised lookup; it never runs a handler.
 */
import { redactReason } from "../../accounts.ts"
import { act, type ActAnswer, type ActHost, type ActOutcome, type ActPreview, type ActRequest } from "../../act.ts"
import { findAction, type InstalledManifest } from "../../manifest.ts"
import { verifyGrantProof, type GrantClaims, type GrantKeys } from "../../grant.ts"
import { isNothingWritten, refusalOf } from "../../register/errors.ts"
import { failure, RECONCILIATION_NEXT, type ReadFailure } from "../failure.ts"
import { hostPrincipalBinding, immutableHostInput, validateHostExecutionGrant, type HostExecutionGrant } from "./host.ts"
import { checkHostMeasurementAvailable, measureHostExecution, type HostMeasurementCapability } from "./measurement.ts"
import { canonicalJson } from "../../manifest/canonical.ts"
import {
  confirmationRule,
  isDeniedMethod,
  type ExecutionBinding,
  type ExecutionClaim,
  type ExecutionClaimContext,
  type ExecutionJournal,
  type ExecutionRefusal,
  type ExecutionReservation,
  type ExecutionStatusOutcome,
  type ExecutionOwner,
} from "./journal.ts"

/** Freshly authenticated host context for one preview, commit or status lookup. Never taken from caller JSON. */
export interface AuthenticatedExecution {
  readonly operationId: string
  readonly package: string
  readonly manifest: string
  readonly action: string
  readonly consumer: string
  readonly account: string
  readonly principal: unknown
  readonly plugin?: string | undefined
  readonly previewMethod?: string | undefined
  readonly commitMethod?: string | undefined
  readonly capability?: string | undefined
  readonly tenant?: string | undefined
  readonly credential?: string | undefined
  readonly policyVersion?: string | undefined
  readonly authority?: Readonly<Record<string, unknown>> | undefined
  readonly targets?: Readonly<Record<string, unknown>> | undefined
  readonly effects?: readonly string[] | undefined
  /** Exact host cost ceiling in whole USD micros from the authenticated execution context. */
  readonly maxCostUsdMicros?: number | undefined
  readonly actorExpiresAt?: number | undefined
  readonly credentialExpiresAt?: number | undefined
  readonly authorityExpiresAt?: number | undefined
  readonly revoked?: boolean | undefined
}

/** The request `authenticate` receives: the live fenced session and the method it is about to call. */
export interface AuthenticationRequest {
  readonly phase: "preview" | "commit" | "status"
  readonly package: string
  readonly action: string
  readonly method: string
  readonly sessionID?: string | undefined
  readonly consumer?: string | undefined
  readonly account?: string | undefined
  /** Actual immutable method input for this fenced session. */
  readonly input: Readonly<Record<string, unknown>>
  /** Durable plan id for a commit or status lookup. */
  readonly planId?: string | undefined
}

/** An `ActHost` whose server-side authority answers a fresh authenticated context for each fenced session. */
export interface AuthenticatedActHost extends ActHost, HostMeasurementCapability {
  authenticate(request: AuthenticationRequest): Promise<AuthenticatedExecution | undefined>
}

/** The host's trusted action-grant verification keys and clock. */
export interface ExecutionGrantWiring {
  readonly keys: GrantKeys
  readonly audience?: string | undefined
  /** Current time in whole or fractional seconds since the Unix epoch. Default `Date.now() / 1000`. */
  readonly now?: (() => number) | undefined
  readonly clockSkewSec?: number | undefined
  readonly maxLifetimeSec?: number | undefined
}

export interface ExecuteActRequest extends ActRequest {
  readonly journal: ExecutionJournal
  readonly grants: ExecutionGrantWiring
}

export interface ExecutionStatusRequest {
  readonly journal: ExecutionJournal
  readonly installed: InstalledManifest
  readonly action: string
  readonly planId: string
  readonly consumer?: string | undefined
}

function errorWith(failureValue: ReadFailure): Error {
  return Object.assign(new Error(failureValue.message), {
    code: failureValue.code,
    next: failureValue.next,
    ...(failureValue.account === undefined ? {} : { account: failureValue.account }),
    ...(failureValue.shortfall === undefined ? {} : { shortfall: failureValue.shortfall }),
  })
}

function refusalToFailure(refusal: ExecutionRefusal): ReadFailure {
  return { code: refusal.code, message: refusal.message, next: refusal.next, ...(refusal.retryAfterSec === undefined ? {} : { retryAfterSec: refusal.retryAfterSec }) }
}

/**
 * Persist a fenced failure without letting a journal error escape or disappear silently. A PLAN_USED no-op is expected
 * when completion already persisted uncertain; any other refusal or throw returns a deterministic reconciliation-only
 * failure to surface without exposing journal or provider detail.
 */
function guardedFail(
  journal: ExecutionJournal,
  claim: ExecutionClaim,
  error: { readonly code?: string | undefined; readonly what?: string | undefined; readonly next?: string | undefined },
  dispatched: boolean,
  nothingWritten = false,
): ReadFailure | undefined {
  try {
    const outcome = journal.fail(claim, error, nothingWritten ? { dispatched: false, nothingWritten: true } : { dispatched })
    if (outcome.ok || outcome.code === "PLAN_USED") return undefined
    return failure("UNAVAILABLE", "the execution failure could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT)
  } catch {
    return failure("UNAVAILABLE", "the execution outcome could not be persisted; reconcile the durable execution status before any new attempt", RECONCILIATION_NEXT)
  }
}

function stripStoredUsage(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value
  if (!Object.hasOwn(value, "usage")) return value
  const copy: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
    if (key === "usage") continue
    Object.defineProperty(copy, key, { value: held, enumerable: true, configurable: true, writable: true })
  }
  return copy
}

function failureWhat(failureValue: ReadFailure): string {
  return failureValue.message.replace(/^[A-Z_]+:\s*/, "").replace(/\.\s*Next step:[\s\S]*$/, "")
}

function boundedText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 160)
}

function safeRelease(journal: ExecutionJournal, reservation: ExecutionReservation): void {
  try {
    journal.release(reservation)
  } catch {
    // Keep the original refusal when releasing the reservation also fails.
  }
}

function safeMarkUncertain(journal: ExecutionJournal, claim: ExecutionClaim, failureValue: ReadFailure): ReadFailure | undefined {
  return guardedFail(journal, claim, { code: failureValue.code, what: failureWhat(failureValue), next: failureValue.next }, true)
}

function postDispatchFailure(declared: { readonly id: string }, error?: unknown): ReadFailure {
  if (error !== undefined) {
    const own = refusalOf(error)
    if (own !== undefined && isNothingWritten(own)) {
      const built = failure(own.code, redactReason(own.what), redactReason(own.next))
      return own.code === "SCOPE_MISSING" && (own.account !== undefined || own.shortfall !== undefined)
        ? {
            ...built,
            ...(own.account === undefined ? {} : { account: own.account }),
            ...(own.shortfall === undefined ? {} : { shortfall: own.shortfall }),
          }
        : built
    }
  }
  return failure("UNAVAILABLE", `${declared.id} was dispatched, but its outcome could not be confirmed`, RECONCILIATION_NEXT)
}

const POST_DISPATCH_RETRY_WORDING = /\b(?:try|send|run|call|submit)\s+again\b|\bre-?(?:try|submit|attempt)\b|\brepeat\b/i

function isAlreadyDispatchedText(what: string, dispatched: string): boolean {
  if (what.startsWith(dispatched)) return true
  if (/\b(?:not|never)\s+dispatched\b/i.test(what)) return false
  return /\bwas dispatched\b/i.test(what)
}

function formatPostDispatchWhat(dispatched: string, what: string, fallback: string = dispatched): string {
  const safeDispatched = dispatched.slice(0, 160)
  const safeFallback = fallback.slice(0, 160)
  if (what === "" || POST_DISPATCH_RETRY_WORDING.test(what)) return safeFallback
  if (isAlreadyDispatchedText(what, dispatched)) return what.slice(0, 160)
  return safeDispatched.length >= 160 ? safeDispatched : `${safeDispatched}: ${what}`.slice(0, 160)
}

function postDispatchCompletedFailure(
  declared: { readonly id: string },
  completed: { readonly code: string; readonly what?: string | undefined },
): ReadFailure {
  const dispatched = `${declared.id} was dispatched, but its outcome could not be confirmed`
  if (completed.code === "TOO_LARGE") {
    const what = boundedText(completed.what ?? "")
    return failure("TOO_LARGE", formatPostDispatchWhat(dispatched, what, `${dispatched} (result exceeded bound)`), RECONCILIATION_NEXT)
  }
  if (completed.code === "UNAVAILABLE") return postDispatchFailure(declared)
  const what = boundedText(completed.what ?? "")
  return failure(completed.code as ReadFailure["code"], formatPostDispatchWhat(dispatched, what), RECONCILIATION_NEXT)
}

function contextOf(binding: ExecutionBinding): ExecutionClaimContext {
  return {
    package: binding.package,
    ...(binding.plugin === undefined ? {} : { plugin: binding.plugin }),
    manifest: binding.manifest,
    ...(binding.action === undefined ? {} : { action: binding.action }),
    ...(binding.capability === undefined ? {} : { capability: binding.capability }),
    previewMethod: binding.previewMethod,
    commitMethod: binding.commitMethod,
    consumer: binding.consumer,
    account: binding.account,
    principal: binding.principal,
    ...(binding.tenant === undefined ? {} : { tenant: binding.tenant }),
    ...(binding.credential === undefined ? {} : { credential: binding.credential }),
    ...(binding.policyVersion === undefined ? {} : { policyVersion: binding.policyVersion }),
    authority: binding.authority ?? {},
    targets: binding.targets ?? {},
    effects: binding.effects,
    ...(binding.maxCostUsdMicros === undefined ? {} : { maxCostUsdMicros: binding.maxCostUsdMicros }),
    ...(binding.actorExpiresAt === undefined ? {} : { actorExpiresAt: binding.actorExpiresAt }),
    ...(binding.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: binding.credentialExpiresAt }),
    ...(binding.authorityExpiresAt === undefined ? {} : { authorityExpiresAt: binding.authorityExpiresAt }),
    ...(binding.revoked === undefined ? {} : { revoked: binding.revoked }),
  }
}

/** Validate the authenticated context against the installed manifest and the action being called. */
function bindingFromAuth(auth: AuthenticatedExecution, installed: InstalledManifest, actionId: string, phase: "preview" | "commit" | "status"): { ok: true; binding: ExecutionBinding } | { ok: false; failure: ReadFailure } {
  const declared = findAction(installed.manifest, actionId)
  if (declared === undefined) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} ${installed.version} declares no act ${actionId}`, "Check the act id against the installed plugin's manifest.") }
  }
  if (typeof auth.consumer !== "string" || auth.consumer === "" || typeof auth.account !== "string" || auth.account === "") {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context names no consumer or account", "Authenticate the consumer and account before this action.") }
  }
  const checkedGrant = validateHostExecutionGrant({
    operationId: auth.operationId,
    package: auth.package,
    principal: auth.principal,
    credential: auth.credential,
    policyVersion: auth.policyVersion,
    authority: auth.authority,
    authorityExpiresAt: auth.authorityExpiresAt,
    ...(auth.actorExpiresAt === undefined ? {} : { actorExpiresAt: auth.actorExpiresAt }),
    ...(auth.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: auth.credentialExpiresAt }),
    targets: auth.targets,
    ...(auth.tenant === undefined ? {} : { tenant: auth.tenant }),
    ...(auth.maxCostUsdMicros === undefined ? {} : { maxCostUsdMicros: auth.maxCostUsdMicros }),
    ...(auth.revoked === undefined ? {} : { revoked: auth.revoked }),
  })
  if (!checkedGrant.ok) {
    return { ok: false, failure: failure("PERMISSION_DENIED", `the authenticated context is incomplete: ${checkedGrant.problem}`, "Authenticate the principal, credential, policy, authority expiry and immutable targets before this action.") }
  }
  const grant = checkedGrant.value
  if (declared.effects.includes("spend") && auth.maxCostUsdMicros === undefined) {
    return { ok: false, failure: failure("UNAVAILABLE", "the host cost ceiling is unknown; refusing this spending action", "Authenticate an exact USD micros cost ceiling in the host execution context before previewing or committing a spending action.") }
  }
  if (auth.package !== installed.package) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated package does not match the installed package", "Authenticate the installed package's own host context.") }
  }
  if (auth.manifest !== installed.hash) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated manifest does not match the installed manifest", "Ask the person to review and consent to the installed manifest.") }
  }
  if (auth.action !== declared.id) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another action", "Authenticate the action being previewed or committed.") }
  }
  if (phase === "preview" && auth.previewMethod !== undefined && auth.previewMethod !== declared.preview) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another preview method", "Authenticate the action's preview method.") }
  }
  if ((phase === "commit" || phase === "status") && auth.commitMethod !== undefined && auth.commitMethod !== declared.commit) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated context is for another commit method", "Authenticate the action's commit method.") }
  }
  if (auth.revoked === true && phase !== "status") {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authority for this action has been revoked", "Ask the person to review and confirm the action again.") }
  }
  const effects = auth.effects ?? declared.effects
  if (!sameEffects(effects, declared.effects)) {
    return { ok: false, failure: failure("PERMISSION_DENIED", "the authenticated effects do not match the declared action", "Authenticate the action's declared effects.") }
  }
  const plugin = auth.plugin ?? installed.manifest.plugin.name
  const binding: ExecutionBinding = {
    operationId: grant.operationId,
    package: grant.package,
    plugin,
    manifest: auth.manifest,
    action: declared.id,
    capability: auth.capability ?? `${installed.manifest.plugin.name}.${declared.commit}`,
    previewMethod: auth.previewMethod ?? declared.preview,
    commitMethod: auth.commitMethod ?? declared.commit,
    consumer: auth.consumer,
    account: auth.account,
    principal: hostPrincipalBinding(grant.principal),
    ...(grant.tenant === undefined ? {} : { tenant: grant.tenant }),
    credential: grant.credential,
    policyVersion: grant.policyVersion,
    authority: grant.authority,
    targets: grant.targets,
    effects: [...effects],
    ...(grant.actorExpiresAt === undefined ? {} : { actorExpiresAt: grant.actorExpiresAt }),
    ...(grant.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: grant.credentialExpiresAt }),
    authorityExpiresAt: grant.authorityExpiresAt,
    ...(auth.revoked === undefined ? {} : { revoked: auth.revoked }),
  }
  return { ok: true, binding: { ...binding, ...(grant.maxCostUsdMicros === undefined ? {} : { maxCostUsdMicros: grant.maxCostUsdMicros }) } }
}

function sameEffects(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && [...left].sort().join("\u0000") === [...right].sort().join("\u0000")
}

/** Build the host adapter's authenticated context from the same host execution grant installed on plugins. */
export function authenticatedFromHostExecution(
  input: HostExecutionGrant,
  request: { readonly installed: InstalledManifest; readonly action: string; readonly consumer: string; readonly account: string },
): AuthenticatedExecution | undefined {
  const checked = validateHostExecutionGrant(input)
  if (!checked.ok) return undefined
  const grant = checked.value
  const declared = findAction(request.installed.manifest, request.action)
  if (declared === undefined) return undefined
  return {
    operationId: grant.operationId,
    package: grant.package,
    plugin: request.installed.manifest.plugin.name,
    manifest: request.installed.hash,
    action: declared.id,
    capability: `${request.installed.manifest.plugin.name}.${declared.commit}`,
    previewMethod: declared.preview,
    commitMethod: declared.commit,
    consumer: request.consumer,
    account: request.account,
    principal: hostPrincipalBinding(grant.principal),
    ...(grant.tenant === undefined ? {} : { tenant: grant.tenant }),
    credential: grant.credential,
    policyVersion: grant.policyVersion,
    authority: grant.authority,
    targets: grant.targets,
    effects: [...declared.effects],
    ...(grant.actorExpiresAt === undefined ? {} : { actorExpiresAt: grant.actorExpiresAt }),
    ...(grant.credentialExpiresAt === undefined ? {} : { credentialExpiresAt: grant.credentialExpiresAt }),
    authorityExpiresAt: grant.authorityExpiresAt,
    ...(grant.maxCostUsdMicros === undefined ? {} : { maxCostUsdMicros: grant.maxCostUsdMicros }),
    ...(grant.revoked === undefined ? {} : { revoked: grant.revoked }),
  }
}

function authMatchesRequest(auth: AuthenticatedExecution, request: { consumer?: string | undefined; account?: string | undefined; sessionID?: string | undefined }): ReadFailure | undefined {
  if (request.sessionID !== undefined && auth.operationId === request.sessionID) {
    return failure("PERMISSION_DENIED", "the authenticated operation id must be distinct from the session id", "Authenticate a stable operation id independent of the transport session.")
  }
  if (request.consumer !== undefined && auth.consumer !== request.consumer) {
    return failure("PERMISSION_DENIED", "the authenticated consumer does not match this call", "Use the consumer the host authenticated.")
  }
  if (request.account !== undefined && auth.account !== request.account) {
    return failure("ACCOUNT_MISMATCH", "the authenticated account does not match this call", "Use the account the host authenticated.")
  }
  return undefined
}

function publicPreviewOf(preview: ActPreview): Record<string, unknown> {
  return {
    method: preview.method,
    ...(preview.output === undefined ? {} : { output: preview.output }),
    ...(preview.reaches === undefined ? {} : { reaches: preview.reaches }),
    ...(preview.changes === undefined ? {} : { changes: preview.changes }),
    ...(preview.cost === undefined ? {} : { cost: preview.cost }),
    trust: preview.trust,
  }
}

function answerFromStored(result: unknown): Record<string, unknown> {
  if (result !== null && typeof result === "object" && !Array.isArray(result)) {
    const record = result as Record<string, unknown>
    if (record["trust"] === "untrusted" && Object.hasOwn(record, "output")) return stripStoredUsage(structuredClone(record)) as Record<string, unknown>
  }
  return { trust: "untrusted", output: result }
}

async function verifyToken(
  request: ExecuteActRequest,
  installed: InstalledManifest,
  auth: AuthenticatedExecution,
  planId: string,
): Promise<{ ok: true; claims: GrantClaims } | { ok: false; failure: ReadFailure }> {
  const declared = findAction(installed.manifest, request.action)
  if (declared === undefined) return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} declares no act ${request.action}`, "Check the act id against the installed manifest.") }
  const now = request.grants.now?.() ?? Date.now() / 1000
  const outcome = await verifyGrantProof({
    grant: request.grantToken ?? "",
    input: { planId },
    act: declared.id,
    actions: { [declared.id]: confirmationRule(installed.manifest, declared.commit) },
    keys: request.grants.keys,
    audience: request.grants.audience ?? auth.package,
    consumer: request.consumer,
    capability: `${installed.manifest.plugin.name}.${declared.commit}`,
    account: request.grant.account,
    manifest: installed.hash,
    now,
    ...(request.grants.clockSkewSec === undefined ? {} : { clockSkewSec: request.grants.clockSkewSec }),
    ...(request.grants.maxLifetimeSec === undefined ? {} : { maxLifetimeSec: request.grants.maxLifetimeSec }),
  })
  if (!outcome.ok) {
    return {
      ok: false,
      failure: failure("GRANT_INVALID", outcome.reason, "Ask the host to issue a fresh single-use action grant for this plan."),
    }
  }
  return { ok: true, claims: outcome.claims }
}

/**
 * Preview or commit an act with fresh per-session authentication, durable logical binding and verified grants.
 * A preview is effect-free. A commit authenticates first, verifies the grant, atomically consumes its single use and
 * records execution intent before dispatch, and records succeeded, failed or uncertain after the call.
 */
export async function executeAct(host: AuthenticatedActHost, request: ExecuteActRequest): Promise<ActOutcome> {
  if (typeof host.authenticate !== "function") {
    return {
      ok: false,
      failure: failure("PERMISSION_DENIED", "the host has no authenticated context source, so the action route is disabled", "Connect a verified server-side authority before running actions."),
    }
  }
  const { installed, action, grant, consumer, phase, journal } = request
  const declared = findAction(installed.manifest, action)
  if (declared === undefined) {
    return { ok: false, failure: failure("UNAVAILABLE", `${installed.package} ${installed.version} declares no act ${action}`, "Check the act id against the installed plugin's manifest.") }
  }
  if (isDeniedMethod(installed.manifest, declared.preview) || isDeniedMethod(installed.manifest, declared.commit)) {
    return {
      ok: false,
      failure: failure("PERMISSION_DENIED", `${declared.id} is off under the plugin's access setting`, "Enable the action's methods under the plugin's access setting before approving it."),
    }
  }
  if (declared.effects.includes("spend") && typeof host.measure !== "function") {
    return {
      ok: false,
      failure: failure("UNAVAILABLE", "the trusted host measurement capability is unavailable for this spending action", "Install an independent authenticated host measurement capability before previewing or committing spending actions."),
    }
  }
  if (phase === "preview") {
    let authenticated: AuthenticatedExecution | undefined
    let actualInput: Readonly<Record<string, unknown>> = immutableHostInput(request.input ?? {})
    const wrapped: ActHost = {
      openSession: host.openSession.bind(host),
      ...(host.status === undefined ? {} : { status: host.status.bind(host) }),
      async call(call) {
        const callInput = immutableHostInput(call.input)
        actualInput = callInput
        const authRequest = {
          phase: "preview" as const,
          package: call.package,
          action,
          method: call.method,
          sessionID: call.sessionID,
          consumer,
          account: grant.account,
          input: callInput,
        }
        const auth = await host.authenticate(authRequest)
        if (auth === undefined) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not authenticate this preview session", "Sign in with a verified principal before previewing."))
        }
        const mismatch = authMatchesRequest(auth, { consumer, account: grant.account, sessionID: call.sessionID })
        if (mismatch !== undefined) throw errorWith(mismatch)
        const checked = bindingFromAuth(auth, installed, action, "preview")
        if (!checked.ok) throw errorWith(checked.failure)
        const delivered = await host.call(call)
        const freshAuth = await host.authenticate(authRequest)
        if (freshAuth === undefined) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not reauthenticate this preview after approval", "Sign in with a verified principal before previewing."))
        }
        const freshMismatch = authMatchesRequest(freshAuth, { consumer, account: grant.account, sessionID: call.sessionID })
        if (freshMismatch !== undefined) throw errorWith(freshMismatch)
        const rechecked = bindingFromAuth(freshAuth, installed, action, "preview")
        if (!rechecked.ok) throw errorWith(rechecked.failure)
        if (canonicalJson(rechecked.binding) !== canonicalJson(checked.binding)) {
          throw errorWith(failure("PLAN_INVALID", "the host execution authority changed after preview approval; a new review is required", "Preview the action again and ask the person to confirm the new authority."))
        }
        authenticated = freshAuth
        return delivered
      },
    }
    const outcome = await act(wrapped, request)
    if (outcome.ok && outcome.phase === "preview") {
      if (authenticated === undefined) {
        return { ok: false, failure: failure("PERMISSION_DENIED", "the preview did not carry a fresh authenticated context", "Authenticate the preview session.") }
      }
      const checked = bindingFromAuth(authenticated, installed, action, "preview")
      if (!checked.ok) return { ok: false, failure: checked.failure }
      const plan = publicPreviewOf(outcome.preview)
      const actionInputSchema = installed.manifest.actions.find((entry) => entry.id === action)?.input
      const recorded = journal.joinPlan({
        ...checked.binding,
        planId: outcome.preview.planId,
        input: actualInput,
        ...(actionInputSchema === undefined ? {} : { inputSchema: actionInputSchema }),
        plan,
      }, { owner: "host" })
      if (!recorded.ok) return { ok: false, failure: refusalToFailure(recorded) }
      return outcome
    }
    return outcome
  }

  // Commit: the plugin door owns plan creation/claim when it created the plan; otherwise this host adapter is owner.
  const requestedPlanId = typeof request.planId === "string" && request.planId !== "" ? request.planId : undefined
  const planOwner: ExecutionOwner | undefined = requestedPlanId === undefined ? undefined : journal.planOwner(requestedPlanId)
  const delegated = planOwner === "door"
  let reservation: ExecutionReservation | undefined
  let claim: ExecutionClaim | undefined
  let replay = false
  let dispatched = false
  let storedReplay: unknown
  const wrapped: ActHost = {
    openSession: host.openSession.bind(host),
    ...(host.status === undefined ? {} : { status: host.status.bind(host) }),
    async call(call) {
      const callInput = immutableHostInput(call.input)
      const planId = typeof call.input["planId"] === "string" ? call.input["planId"] : ""
      const authRequest = {
        phase: "commit" as const,
        package: call.package,
        action,
        method: call.method,
        sessionID: call.sessionID,
        consumer: call.consumer,
        account: grant.account,
        input: callInput,
        ...(planId === "" ? {} : { planId }),
      }
      const auth = await host.authenticate(authRequest)
      if (auth === undefined) {
        const denied = failure("PERMISSION_DENIED", "the host could not authenticate this commit session", "Re-authenticate before committing; a preview session cannot authorise a commit.")
        throw errorWith(denied)
      }
      const mismatch = authMatchesRequest(auth, { consumer: call.consumer, account: grant.account, sessionID: call.sessionID })
      if (mismatch !== undefined) throw errorWith(mismatch)
      const checked = bindingFromAuth(auth, installed, action, "commit")
      if (!checked.ok) throw errorWith(checked.failure)
      if (planId === "") {
        const invalid = failure("PLAN_INVALID", "the commit carries no planId", "Pass the planId the preview answered.")
        throw errorWith(invalid)
      }
      const reauthenticate = async (): Promise<void> => {
        const freshAuth = await host.authenticate(authRequest)
        if (freshAuth === undefined) {
          throw errorWith(failure("PERMISSION_DENIED", "the host could not reauthenticate this commit after approval", "Re-authenticate before committing; a preview session cannot authorise a commit."))
        }
        const freshMismatch = authMatchesRequest(freshAuth, { consumer: call.consumer, account: grant.account, sessionID: call.sessionID })
        if (freshMismatch !== undefined) throw errorWith(freshMismatch)
        const rechecked = bindingFromAuth(freshAuth, installed, action, "commit")
        if (!rechecked.ok) throw errorWith(rechecked.failure)
        if (canonicalJson(rechecked.binding) !== canonicalJson(checked.binding)) {
          throw errorWith(failure("PLAN_INVALID", "the host execution authority changed after approval; a new review is required", "Preview the action again and ask the person to confirm the new authority."))
        }
      }
      const context = contextOf(checked.binding)
      if (delegated) {
        // The registered plugin door owns reserve/claim/beginDispatch/complete in this shared journal. The host adapter
        // only reauthenticates, verifies the binding and grant, and joins the dispatch without a second claim.
        const checkedPlan = journal.check(planId, context)
        if (!checkedPlan.ok) throw errorWith(refusalToFailure(checkedPlan))
        const verified = await verifyToken(request, installed, auth, planId)
        if (!verified.ok) throw errorWith(verified.failure)
        await reauthenticate()
        return host.call(call)
      }
      const reserved = journal.reserve(planId, context)
      if (!reserved.ok) {
        throw errorWith(refusalToFailure(reserved))
      }
      reservation = reserved.reservation
      const verified = await verifyToken(request, installed, auth, planId)
      if (!verified.ok) {
        safeRelease(journal, reservation)
        reservation = undefined
        throw errorWith(verified.failure)
      }
      try {
        await reauthenticate()
      } catch (error) {
        safeRelease(journal, reservation)
        reservation = undefined
        throw error
      }
      const claimed = journal.claim(reservation, { grant: verified.claims })
      if (!claimed.ok) {
        safeRelease(journal, reservation)
        reservation = undefined
        throw errorWith(refusalToFailure(claimed))
      }
      if (claimed.kind === "replayed") {
        replay = true
        storedReplay = claimed.result
        return answerFromStored(claimed.result)
      }
      claim = claimed.claim
      let began: ReturnType<typeof journal.beginDispatch>
      try {
        let measurementAvailable: boolean | undefined
        if (checked.binding.effects.includes("spend")) {
          const request = journal.measurementRequest(claim, "preflight")
          measurementAvailable = request.ok ? (await checkHostMeasurementAvailable(host, request.request)).ok : false
        }
        began = journal.beginDispatch(claim, measurementAvailable === undefined ? {} : { measurementAvailable })
      } catch {
        const failedClaim = claim
        claim = undefined
        const refused = guardedFail(journal, failedClaim, { code: "UNAVAILABLE", what: "the action dispatch could not begin; nothing ran", next: "Preview again and ask the person to confirm the new plan." }, false)
        throw errorWith(refused ?? failure("UNAVAILABLE", "the action dispatch could not begin; nothing ran", "Preview again and ask the person to confirm the new plan."))
      }
      if (!began.ok) {
        const failedClaim = claim
        claim = undefined
        const refused = guardedFail(journal, failedClaim, { code: began.code, what: began.what, next: began.next }, false)
        throw errorWith(refused ?? refusalToFailure(began))
      }
      dispatched = true
      try {
        return await host.call(call)
      } catch (error) {
        if (claim !== undefined) {
          const failedClaim = claim
          claim = undefined
          const own = refusalOf(error)
          const nothingWritten = own !== undefined && isNothingWritten(own)
          const outcome = postDispatchFailure(declared, error)
          const persisted = nothingWritten
            ? guardedFail(journal, failedClaim, { code: outcome.code, what: failureWhat(outcome), next: outcome.next }, false, true)
            : safeMarkUncertain(journal, failedClaim, outcome)
          throw errorWith(persisted ?? outcome)
        }
        throw error
      }
    },
  }
  const outcome = await act(wrapped, request)
  if (delegated) return outcome
  if (outcome.ok && outcome.phase === "commit") {
    if (replay) return { ok: true, phase: "commit", result: answerOfActAnswer(answerFromStored(storedReplay)) }
    if (claim !== undefined) {
      const completedClaim = claim
      let completed: ReturnType<typeof journal.complete>
      try {
        let measurement: unknown
        if (declared.effects.includes("spend")) {
          const request = journal.measurementRequest(completedClaim, "result")
          if (request.ok) {
            const measured = await measureHostExecution(host, request.request)
            if (measured.ok) measurement = measured.measurement
          }
        }
        completed = journal.complete(completedClaim, outcome.result, measurement === undefined ? {} : { measurement })
      } catch {
        claim = undefined
        const uncertain = postDispatchFailure(declared)
        const persisted = safeMarkUncertain(journal, completedClaim, uncertain)
        return { ok: false, failure: persisted ?? uncertain }
      }
      claim = undefined
      if (!completed.ok) {
        const uncertain = postDispatchCompletedFailure(declared, completed)
        const persisted = safeMarkUncertain(journal, completedClaim, uncertain)
        return { ok: false, failure: persisted ?? uncertain }
      }
    }
    return outcome
  }
  if (!outcome.ok) {
    if (claim !== undefined) {
      const failedClaim = claim
      claim = undefined
      if (dispatched) {
        const uncertain = postDispatchCompletedFailure(declared, outcome.failure)
        const persisted = safeMarkUncertain(journal, failedClaim, uncertain)
        return { ok: false, failure: persisted ?? uncertain }
      }
      const refused = guardedFail(journal, failedClaim, { code: outcome.failure.code, what: failureWhat(outcome.failure), next: outcome.failure.next }, false)
      if (refused !== undefined) return { ok: false, failure: refused }
      return outcome
    }
    if (reservation !== undefined && !replay) {
      safeRelease(journal, reservation)
    }
  }
  return outcome
}

function answerOfActAnswer(answer: Record<string, unknown>): ActAnswer {
  return {
    trust: "untrusted",
    output: answer["output"],
    ...(answer["reaches"] === undefined ? {} : { reaches: answer["reaches"] as NonNullable<ActAnswer["reaches"]> }),
    ...(answer["changes"] === undefined ? {} : { changes: answer["changes"] as NonNullable<ActAnswer["changes"]> }),
    ...(answer["cost"] === undefined ? {} : { cost: answer["cost"] }),
    ...(answer["account"] === undefined ? {} : { account: answer["account"] as string }),
  }
}

/** An independent, freshly authenticated status lookup. It never runs a handler. */
export async function executionStatus(host: AuthenticatedActHost, request: ExecutionStatusRequest): Promise<ExecutionStatusOutcome> {
  if (typeof host.authenticate !== "function") {
    return {
      ok: false,
      code: "PERMISSION_DENIED",
      what: "the host has no authenticated context source, so status lookup is disabled",
      next: "Connect a verified server-side authority before looking up an execution.",
      message: "PERMISSION_DENIED: the host has no authenticated context source, so status lookup is disabled. Next step: Connect a verified server-side authority before looking up an execution.",
    }
  }
  const declared = findAction(request.installed.manifest, request.action)
  if (declared === undefined) {
    return {
      ok: false,
      code: "UNAVAILABLE",
      what: `${request.installed.package} declares no act ${request.action}`,
      next: "Check the act id against the installed manifest.",
      message: `UNAVAILABLE: ${request.installed.package} declares no act ${request.action}. Next step: Check the act id against the installed manifest.`,
    }
  }
  const auth = await host.authenticate({
    phase: "status",
    package: request.installed.package,
    action: request.action,
    method: declared.commit,
    ...(request.consumer === undefined ? {} : { consumer: request.consumer }),
    input: immutableHostInput({ planId: request.planId }),
    planId: request.planId,
  })
  const refused = (code: "PERMISSION_DENIED" | "UNAVAILABLE" | "ACCOUNT_MISMATCH" | "PLAN_INVALID", what: string, next: string): ExecutionRefusal => {
    const built = failure(code, what, next)
    return { ok: false, code: built.code, what, next: built.next, message: built.message }
  }
  if (auth === undefined) return refused("PERMISSION_DENIED", "the host could not authenticate this status lookup", "Sign in with the principal that started the execution.")
  const mismatch = authMatchesRequest(auth, { consumer: request.consumer })
  if (mismatch !== undefined) return refused("PERMISSION_DENIED", mismatch.message, mismatch.next)
  const checked = bindingFromAuth(auth, request.installed, request.action, "status")
  if (!checked.ok) return refused(checked.failure.code === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : "UNAVAILABLE", checked.failure.message, checked.failure.next)
  return request.journal.status(request.planId, contextOf(checked.binding))
}
