/**
 * Door 3: the typed RPC, one registration per plugin (contract §9; decision 0053 §16).
 */
import { randomUUID } from "node:crypto"
import type { Plugin } from "@opencode/plugin"
import { accountProblem, isMutatingMethod, methodAction, operationRule, type AccessLevel, type PermissionRule } from "../access.ts"
import { DEFAULT_ALIAS, SHORTFALL_FIXES } from "../accounts.ts"
import { busEvents } from "../bus.ts"
import { verifyGrantProof, type GrantClaims, type GrantKeys, type GrantScope } from "../grant.ts"
import { confirmationRule } from "../execution.ts"
import { canonicalJson, type JsonSchema, type Manifest, type SourceDailyLimit, type SourceItem } from "../manifest.ts"
import { callEffect, gate, permissionInputSummary, resourcesFor } from "./assertions.ts"
import { attachInputProblem, declined, humanDecline, inputProblemOf, permissionRefusal, refusal, refusalOf, RegisterError, type Refusal } from "./errors.ts"
import { RECONCILIATION_NEXT } from "../internal/failure.ts"
import type { MethodEntry } from "./handlers.ts"
import { execute, freshAskScopeKey, holdFreshAskScope, prepareCall, recordCallOutcome, recordPlanDecline, releaseFreshAskScope, resolveHostPrincipal, type BusReader, type CallEnvironment } from "./invoke.ts"
import { applyHostPrincipal, resolveCallTrace } from "./telemetry.ts"
import { validate } from "./validate.ts"
import type { HostInvocationMetadata } from "../internal/execution/host.ts"
import type { McpPermissionEvaluation } from "./mcp-guard.ts"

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
        fix: { type: "string", enum: [...SHORTFALL_FIXES] },
        signIn: { type: "object", additionalProperties: true },
      },
      required: ["what", "fix"],
      additionalProperties: false,
    },
  },
  required: ["code", "next"],
  additionalProperties: false,
} as const

export interface GrantWiring {
  readonly keys: GrantKeys
  readonly audience: string
  /** Unused when the execution journal records single use atomically; kept only for callers that still pass it. */
  readonly store?: import("../grant.ts").GrantStore | undefined
  readonly scope?: GrantScope
  readonly now?: () => number
}

export interface RpcCallContext {
  readonly signal: AbortSignal
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly _meta?: Readonly<Record<string, unknown>> | undefined
  readonly headers?: Readonly<Record<string, string | undefined>> | Headers | undefined
  error(
    type: "failed",
    message: string,
    data: {
      readonly code: string
      readonly next: string
      readonly account?: string | undefined
      readonly shortfall?: unknown
      readonly retryAfterSec?: number | undefined
    },
  ): unknown
}

export interface RpcContext {
  readonly session: {
    get(input: { readonly sessionID: string }): Promise<{ readonly agent?: string; readonly permissions?: readonly { readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }[] }>
  }
  readonly agent: {
    get(input: { readonly agentID: string }): Promise<{ readonly data: { readonly permissions: readonly { readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }[] } }>
  }
  readonly permission: {
    assert(input: {
      readonly sessionID: string
      readonly agent?: string
      readonly action: string
      readonly resources: readonly string[]
      readonly save?: readonly string[]
      readonly metadata?: Readonly<Record<string, unknown>>
      readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    }): Promise<void>
    hook(
      name: "evaluate",
      callback: (event: McpPermissionEvaluation) => void | Promise<void>,
    ): Promise<{ dispose(): Promise<void> }>
    list?(input: { readonly sessionID: string }): Promise<readonly { readonly id: string; readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined }[]>
    reply?(input: { readonly sessionID: string; readonly requestID: string; readonly decision: "reject"; readonly message?: string | undefined }): Promise<void>
  }
  readonly rpc: {
    register(definition: unknown, handlers: Readonly<Record<string, (input: unknown, context: RpcCallContext) => Promise<unknown>>>): Promise<RpcRegistration>
  }
}

export interface RpcRegistration {
  readonly events: { emit(name: string, data: unknown): Promise<void> }
  dispose(): Promise<void>
}

const hostContextIsRpcContext = (context: Pick<Plugin.Context, "rpc" | "session" | "agent" | "permission">): RpcContext => context
void hostContextIsRpcContext

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function trustedSchema(source: JsonSchema): JsonSchema {
  const schema: JsonSchema = { ...source }
  Object.defineProperty(schema, "~standard", {
    enumerable: false,
    value: {
      version: 1,
      vendor: "plugin-contract",
      validate(value: unknown) {
        const checked = validate(source, value)
        return checked.ok ? { value: checked.value } : { issues: checked.problems.map((message) => ({ message })) }
      },
    },
  })
  return schema
}

function strictEnvelope(input: JsonSchema): JsonSchema {
  return trustedSchema({
    type: "object",
    properties: {
      sessionID: { type: "string", minLength: 1 },
      input,
      grant: { type: "string", minLength: 1 },
      consumer: { type: "string", minLength: 1 },
      traceparent: { type: "string", minLength: 1 },
      tracestate: { type: "string", minLength: 1 },
    },
    required: ["sessionID", "input"],
    additionalProperties: false,
  })
}

function grantAct(environment: CallEnvironment, entry: MethodEntry): string {
  const owners = environment.manifest.actions.filter((action) => action.commit === entry.name)
  if (owners.length > 1) {
    throw new RegisterError(
      refusal("OPTIONS_INVALID", `${environment.name} declares more than one action for the commit ${entry.name}`, "Give each action one unambiguous commit method."),
    )
  }
  return owners[0]?.id ?? methodAction(environment.name, entry.name)
}

function requiresExplicitConfirmation(environment: CallEnvironment, entry: MethodEntry): boolean {
  if (entry.item.effect === "ask" || entry.item.effect === "deny") return true
  return environment.manifest.sources.some(
    (candidate) => candidate.method === entry.name && (candidate.cost.class === "metered" || candidate.cost.class === "billed"),
  )
}

function grantActions(environment: CallEnvironment): Readonly<Record<string, "required" | "optional">> {
  const actions: Record<string, "required" | "optional"> = {}
  for (const entry of environment.entries) {
    // Every declared method, including optional-confirmation reads and action commits, is named here so a supplied
    // grant always enters the verifier under its own rule; it is never silently ignored on the read path.
    const rule = requiresExplicitConfirmation(environment, entry) ? "required" : confirmationRule(environment.manifest, entry.name)
    actions[grantAct(environment, entry)] = rule
  }
  return actions
}

export interface RulesContext {
  readonly session: RpcContext["session"]
  readonly agent: RpcContext["agent"]
}

export interface ResolvedRules {
  readonly agent: string
  readonly rules: readonly PermissionRule[]
  /** The session's own rules (without agent rules), used to verify a fenced background source session. */
  readonly sessionRules: readonly PermissionRule[]
}

export async function rulesOf(context: RulesContext, sessionID: string): Promise<ResolvedRules> {
  let info: Awaited<ReturnType<RpcContext["session"]["get"]>>
  try {
    info = await context.session.get({ sessionID })
  } catch {
    throw new RegisterError(refusal("UNAVAILABLE", `there is no session '${sessionID}' in this location`, "Pass a session that exists, or create one first."))
  }
  if (info.agent === undefined || info.agent === "") {
    throw new RegisterError(refusal("PERMISSION_DENIED", `session '${sessionID}' names no agent`, "Use a session with an agent, so its rules can decide the call."))
  }
  let agent: Awaited<ReturnType<RpcContext["agent"]["get"]>>
  try {
    agent = await context.agent.get({ agentID: info.agent })
  } catch {
    throw new RegisterError(refusal("PERMISSION_DENIED", `session '${sessionID}' names the agent '${info.agent}', which does not exist in this location`, "Use a session whose agent exists."))
  }
  const sessionRules = [...(info.permissions ?? [])]
  return { agent: info.agent, rules: [...agent.data.permissions, ...sessionRules], sessionRules }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

const RULE_WILDCARD = /[*?]/
const NUMERIC_STRING = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const SPECIAL_NUMERIC_STRING = /^(?:[+-]?(?:infinity|nan)|[+-]?0[xbo][0-9a-f]+)$/i

function matchSourceForCall(manifest: Manifest, methodName: string, input: Readonly<Record<string, unknown>>): SourceItem | undefined {
  const candidates = manifest.sources.filter((candidate) => candidate.method === methodName && (candidate.kind === "events" || candidate.kind === "snapshot"))
  const matched = candidates.filter((candidate) => {
    if (candidate.input === undefined) return true
    for (const [key, expected] of Object.entries(candidate.input)) {
      if (expected === undefined) return false
      if (!Object.hasOwn(input, key) || input[key] === undefined) return false
      try {
        if (canonicalJson(input[key]) !== canonicalJson(expected)) return false
      } catch {
        return false
      }
    }
    return true
  })
  if (matched.length <= 1) return matched[0]
  const keySetOf = (source: SourceItem): readonly string[] => (source.input === undefined ? [] : Object.keys(source.input))
  const isStrictSuperset = (more: SourceItem, less: SourceItem): boolean => {
    const moreKeys = new Set(keySetOf(more))
    const lessKeys = keySetOf(less)
    if (moreKeys.size <= lessKeys.length) return false
    return lessKeys.every((key) => moreKeys.has(key))
  }
  const winners = matched.filter((candidate) => matched.every((other) => other === candidate || isStrictSuperset(candidate, other)))
  return winners.length === 1 ? winners[0] : undefined
}

function isFencedSourceSession(
  environment: CallEnvironment,
  source: SourceItem,
  account: string,
  sessionRules: readonly PermissionRule[],
): boolean {
  if (sessionRules.length < 2) return false
  if (accountProblem(account) !== undefined) return false
  const first = sessionRules[0]!
  if (first.action !== "*" || first.resource !== "*" || first.effect !== "deny") return false
  const liveAccounts = environment.getAccounts?.() ?? environment.accounts
  const aliasSet = new Set<string>(liveAccounts.map((profile) => profile.alias))
  if (environment.manifest.accounts === undefined && aliasSet.size === 0) aliasSet.add(DEFAULT_ALIAS)
  if (!aliasSet.has(account)) return false
  const aliases = [...aliasSet]
  const expectedAction = methodAction(environment.name, source.method)
  const allowedOpKeys = new Set<string>()
  for (const operation of source.operations ?? []) {
    const rule = operationRule(source, operation, account, aliases)
    if (!rule.ok) return false
    allowedOpKeys.add(`${rule.value.action}\u0000${rule.value.resource}`)
  }
  let sawMethodWildcard = false
  let sawMethodAccount = false
  let sawOpBound = false
  for (const rule of sessionRules.slice(1)) {
    if (rule.effect !== "allow") return false
    if (RULE_WILDCARD.test(rule.action)) return false
    if (rule.action === expectedAction) {
      if (rule.resource === "*") {
        sawMethodWildcard = true
        continue
      }
      if (rule.resource === `${account}:*` || rule.resource === account) {
        sawMethodAccount = true
        continue
      }
      return false
    }
    if (rule.resource !== "*" && RULE_WILDCARD.test(rule.resource)) return false
    if (allowedOpKeys.has(`${rule.action}\u0000${rule.resource}`)) {
      sawOpBound = true
      continue
    }
    return false
  }
  if (sawMethodWildcard && sawMethodAccount) return false
  return (sawMethodWildcard && sawOpBound) || sawMethodAccount
}

function isConfiguredLimitValue(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value) && value > 0
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.length === 0) return false
    if (SPECIAL_NUMERIC_STRING.test(trimmed)) return false
    if (NUMERIC_STRING.test(trimmed)) {
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) && parsed > 0
    }
    return true
  }
  return false
}

function missingUserDailyLimitFields(
  options: Readonly<Record<string, unknown>> | undefined,
  account: string,
  limit: Extract<SourceDailyLimit, { readonly required: true }>,
): readonly string[] {
  const fields = limit.fields
  if (fields === undefined || fields.length === 0) return []
  const accountsOpt = isPlainObject(options?.["accounts"]) ? options!["accounts"] : undefined
  const acctOpt = accountsOpt !== undefined && Object.hasOwn(accountsOpt, account) && isPlainObject(accountsOpt[account])
    ? (accountsOpt[account] as Record<string, unknown>)
    : undefined
  const missing: string[] = []
  for (const field of fields) {
    if (acctOpt !== undefined && Object.hasOwn(acctOpt, field)) {
      if (!isConfiguredLimitValue(acctOpt[field])) missing.push(field)
      continue
    }
    const hasTop = options !== undefined && Object.hasOwn(options, field) && isConfiguredLimitValue(options[field])
    if (!hasTop) missing.push(field)
  }
  return missing
}

interface Verified {
  readonly ok: true
  readonly account: string
  readonly claims: GrantClaims
}
interface Unverified {
  readonly ok: false
  readonly refusal: Refusal
  readonly code: string
}
type Verdict = Verified | Unverified

async function verify(environment: CallEnvironment, wiring: GrantWiring, request: Record<string, unknown>, entry: MethodEntry, account: string, consumer: string): Promise<Verdict> {
  const token = request["grant"]
  if (typeof token !== "string" || token === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant is not a token", "Pass the grant the host signed, or use a permission ask."), code: "GRANT_MALFORMED" }
  if (consumer.trim() === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant names no consumer", "Pass the consumer the grant was issued to."), code: "GRANT_CLAIMS_INVALID" }
  const checked = await verifyGrantProof({
    grant: token,
    input: request["input"],
    act: grantAct(environment, entry),
    actions: grantActions(environment),
    keys: wiring.keys,
    audience: wiring.audience,
    consumer,
    capability: methodAction(environment.name, entry.name),
    account,
    ...(wiring.scope === undefined ? {} : { scope: wiring.scope }),
    manifest: environment.hash,
    now: wiring.now?.() ?? Math.floor(Date.now() / 1000),
  })
  return checked.ok
    ? { ok: true, account: checked.claims.account, claims: checked.claims }
    : { ok: false, refusal: refusal("GRANT_INVALID", checked.reason, "Ask the host to issue a fresh grant for this action and input."), code: checked.code }
}

async function invoke(
  context: RpcContext,
  environment: CallEnvironment,
  level: AccessLevel,
  entry: MethodEntry,
  wiring: GrantWiring | undefined,
  raw: unknown,
  rpc: RpcCallContext,
  freshAsks: Set<string>,
  grantedCalls: Set<string>,
  bus: BusReader,
): Promise<unknown> {
  let prepared: Awaited<ReturnType<typeof prepareCall>> | undefined
  let declineRecorded = false
  const callUUID = randomUUID()
  const callID = `rpc:${callUUID}`
  const trace = resolveCallTrace(
    { sessionID: "unknown", agent: "unknown", consumer: "unknown" },
    environment.telemetryWiring,
    [
      rpc,
      plain(raw) ? { traceparent: raw["traceparent"], tracestate: raw["tracestate"] } : undefined,
    ],
    `rpc_${callUUID}`,
  )
  const started = performance.now()
  let recorded = false
  try {
    if (!plain(raw)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope must be an object", 'Pass {"sessionID":"<session>","input":<the method\'s input>}.'), {
          code: "invalid_type",
          path: "/",
          count: 1,
        }),
      )
    }
    const claimedSessionID = raw["sessionID"]
    if (typeof claimedSessionID !== "string" || claimedSessionID === "") {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs a sessionID", "Pass the session the call runs as."), {
          code: typeof claimedSessionID !== "string" ? "invalid_type" : "too_small",
          path: "/sessionID",
          count: 1,
        }),
      )
    }
    const input = raw["input"]
    if (!plain(input)) {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs an input object", "Pass the method's input as the envelope's input."), {
          code: "invalid_type",
          path: "/input",
          count: 1,
        }),
      )
    }
    const authenticateInvocation = environment.authenticateInvocation
    const claimedConsumer = typeof raw["consumer"] === "string" && raw["consumer"] !== "" ? raw["consumer"] : undefined
    let sessionID: string
    let resolved: Awaited<ReturnType<typeof rulesOf>>
    let consumer: string
    let messageID: string
    if (authenticateInvocation !== undefined) {
      let authenticated: HostInvocationMetadata | undefined
      try {
        authenticated = await authenticateInvocation({
          package: environment.executionPackage,
          plugin: environment.name,
          manifest: environment.hash,
          method: entry.name,
          door: "rpc",
          claimedSessionID,
          ...(claimedConsumer === undefined ? {} : { claimedConsumer }),
        })
      } catch {
        authenticated = undefined
      }
      if (
        authenticated === undefined ||
        typeof authenticated !== "object" ||
        authenticated === null ||
        typeof authenticated.sessionID !== "string" ||
        authenticated.sessionID.trim() === "" ||
        typeof authenticated.agent !== "string" ||
        authenticated.agent.trim() === "" ||
        typeof authenticated.consumer !== "string" ||
        authenticated.consumer.trim() === ""
      ) {
        throw new RegisterError(
          refusal(
            "PERMISSION_DENIED",
            `${environment.name}.${entry.name} has no authenticated RPC invocation`,
            "Authenticate the session, agent and consumer in the trusted host loader before the call.",
          ),
        )
      }
      if (claimedConsumer !== undefined && claimedConsumer !== authenticated.consumer) {
        throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} RPC consumer does not match the authenticated invocation`, "Use the consumer the host authenticated."))
      }
      sessionID = authenticated.sessionID
      resolved = await rulesOf(context, sessionID)
      if (resolved.agent !== authenticated.agent) {
        throw new RegisterError(refusal("PERMISSION_DENIED", `${environment.name}.${entry.name} authenticated agent does not match the session agent`, "Authenticate the session and agent together in the host loader."))
      }
      consumer = authenticated.consumer
      messageID = typeof authenticated.messageID === "string" && authenticated.messageID.trim() !== "" ? authenticated.messageID : "msg_rpc"
    } else {
      // Stock OpenCode: the call names its session directly, and a fresh permission ask in that session is the confirmation.
      sessionID = claimedSessionID
      resolved = await rulesOf(context, sessionID)
      consumer = claimedConsumer ?? resolved.agent
      messageID = "msg_rpc"
    }
    trace.sessionID = sessionID
    trace.agent = resolved.agent
    trace.consumer = consumer
    const hostPrincipal = await resolveHostPrincipal(environment, { sessionID, agent: resolved.agent, messageID })
    applyHostPrincipal(trace, hostPrincipal)
    if (entry.item.effect === "deny") {
      throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`))
    }
    const authorization = {
      consumer,
      ...(hostPrincipal === undefined ? {} : { principal: hostPrincipal }),
      sessionID,
      agent: resolved.agent,
      messageID,
      door: "rpc" as const,
    }
    // Confirmation follows what a call can change, independent of its class label: any non-read class, a `commits`
    // method (even a read-class commit), and a method whose policy effect is `ask` must not slip through on class
    // checks alone.
    const mutating = isMutatingMethod(entry.item)
    const effectAsk = entry.item.effect === "ask"
    const kind = entry.item.commits !== undefined ? "a commit" : `a ${entry.item.class}`
    const actionCommit = environment.manifest.actions.some((action) => action.commit === entry.name)
    const rule = confirmationRule(environment.manifest, entry.name)
    const sensitiveRead = !mutating && (actionCommit || rule === "required" || requiresExplicitConfirmation(environment, entry))
    const needsConfirmation = mutating || sensitiveRead || raw["grant"] !== undefined || actionCommit
    let gated = false
    let fresh = false
    let granted = false
    let grantClaims: GrantClaims | undefined
    let readAllowedBy: "ask" | "rule" = "rule"
    let policyEffect: "allow" | "ask" | "deny" | undefined
    if (needsConfirmation) {
      if (mutating && level === "read-only") {
        throw new RegisterError(declined(`${environment.name}.${entry.name} is ${kind} and the plugin's access is read-only`))
      }
      if (raw["grant"] !== undefined) {
        if (wiring === undefined) throw new RegisterError(refusal("GRANT_INVALID", "this plugin has no grant verifier, so it cannot accept a grant", "Use a permission ask in a session, or configure the plugin's grant verifier."))
        prepared = await prepareCall(environment, entry, input, authorization, true)
        trace.account = prepared.account
        if (prepared.intent !== undefined) trace.intent = prepared.intent
        const checked = await verify(environment, wiring, raw, entry, prepared.account, authorization.consumer)
        if (!checked.ok) {
          const failure =
            entry.item.commits !== undefined && checked.code === "GRANT_ACCOUNT_MISMATCH"
              ? refusal("ACCOUNT_MISMATCH", "the grant names another account than the plan", "Issue the grant for the account the plan was made for.")
              : checked.refusal
          throw new RegisterError(failure)
        }
        grantClaims = checked.claims
        if (callEffect(environment.name, entry, prepared.account, resolved.rules) === "deny") {
          throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`))
        }
        trace.allowedBy = "grant"
        // Still run ctx.permission.assert so operator OpenCode policies deny/ask apply; the evaluate hook turns
        // non-denied session asks into allow for this verified grant callID.
        granted = true
      } else {
        prepared = await prepareCall(environment, entry, input, authorization)
        trace.account = prepared.account
        if (prepared.intent !== undefined) trace.intent = prepared.intent
        const effect = callEffect(environment.name, entry, prepared.account, resolved.rules)
        policyEffect = effect
        if (effect === "deny") throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`))
        // Every change over RPC asks afresh in the session named by the call; an allow rule never confirms it.
        fresh = mutating || sensitiveRead || effect === "ask" || effectAsk
      }
    } else {
      prepared = await prepareCall(environment, entry, input, authorization)
      trace.account = prepared.account
      if (prepared.intent !== undefined) trace.intent = prepared.intent
      const effect = callEffect(environment.name, entry, prepared.account, resolved.rules)
      policyEffect = effect
      readAllowedBy = effect === "ask" || effectAsk ? "ask" : "rule"
      // An effect: ask read asks even when the session's last matching rule says allow: a fresh one-call ask is forced
      // through the evaluate hook instead of letting class alone decide.
      fresh = effectAsk
    }
    if (prepared === undefined) throw new RegisterError(refusal("UNAVAILABLE", "the RPC call prepared no input", "Try again; if it keeps failing, check the plugin's status."))
    // Fenced background source reads (RPC session whose own rules deny `*` and allow only this method for this account):
    // free sources run without a fresh question; metered/billed sources run only when `dailyLimit` is declared (and any
    // required user fields are configured), and otherwise fail immediately instead of opening an unanswered 12h ask.
    let fencedSourceOperations: readonly string[] | undefined
    if (!mutating && !actionCommit && entry.item.commits === undefined && entry.item.plans !== true && raw["grant"] === undefined) {
      const matchedSource = matchSourceForCall(environment.manifest, entry.name, prepared.input)
      if (matchedSource !== undefined && isFencedSourceSession(environment, matchedSource, prepared.account, resolved.sessionRules)) {
        if (matchedSource.cost.class === "free") {
          fresh = false
          readAllowedBy = policyEffect === "ask" ? "ask" : "rule"
        } else if (matchedSource.dailyLimit === undefined) {
          throw new RegisterError(
            refusal(
              "PERMISSION_DENIED",
              `Background read refused because ${matchedSource.id} costs money and declares no daily limit.`,
              "Declare a dailyLimit beside cost on this source before enabling background reads.",
            ),
          )
        } else if ("required" in matchedSource.dailyLimit && matchedSource.dailyLimit.required === true) {
          if (matchedSource.dailyLimit.fields === undefined || matchedSource.dailyLimit.fields.length === 0) {
            throw new RegisterError(
              refusal(
                "PERMISSION_DENIED",
                `Background read refused because ${matchedSource.id} requires a user-configured daily limit before background reads run.`,
                "Declare dailyLimit.fields and have the person configure those settings before enabling background reads.",
              ),
            )
          }
          const missing = missingUserDailyLimitFields(environment.options, prepared.account, matchedSource.dailyLimit)
          if (missing.length > 0) {
            throw new RegisterError(
              refusal(
                "PERMISSION_DENIED",
                `Background read refused because ${matchedSource.id} requires ${missing.join(", ")} to be set by the person first.`,
                `Set ${missing.join(", ")} in plugin settings for this account before enabling background reads.`,
              ),
            )
          }
          fresh = false
          fencedSourceOperations = (matchedSource.operations ?? []).map(String)
          readAllowedBy = policyEffect === "ask" ? "ask" : "rule"
        } else {
          fresh = false
          fencedSourceOperations = (matchedSource.operations ?? []).map(String)
          readAllowedBy = policyEffect === "ask" ? "ask" : "rule"
        }
      }
    }
    if (!gated) {
      const source = { type: "tool" as const, messageID, id: callID }
      const freshKey = freshAskScopeKey(sessionID, methodAction(environment.name, entry.name), resourcesFor(entry, prepared.account))
      if (fresh) {
        freshAsks.add(callID)
        holdFreshAskScope(environment, freshKey)
      }
      if (granted) grantedCalls.add(callID)
      try {
        await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID, id: callID, signal: rpc.signal }, prepared.account, {
          save: false,
          forced: fresh,
          input: permissionInputSummary(prepared.input, {
            ...(prepared.account === "" ? {} : { account: prepared.account }),
            ...(prepared.plan === undefined ? {} : { plan: prepared.plan }),
          }),
          source,
        })
        if (!granted) trace.allowedBy = needsConfirmation || effectAsk ? (fresh ? "ask" : readAllowedBy) : readAllowedBy
      } catch (error) {
        const method = `${environment.name}.${entry.name}`
        const failure = humanDecline(error, method)
        if (failure && prepared.reservation !== undefined) {
          const persistence = recordPlanDecline(environment, prepared.reservation, prepared.planId, failure)
          declineRecorded = true
          throw new RegisterError(persistence ?? failure)
        }
        throw new RegisterError(failure ?? permissionRefusal(error, method))
      } finally {
        if (fresh) {
          freshAsks.delete(callID)
          releaseFreshAskScope(environment, freshKey)
        }
        if (granted) grantedCalls.delete(callID)
      }
    }
    environment.telemetry.requireWritable(entry)
    const id = `rpc:${randomUUID()}`
    const { value, replayed } = await execute(
      environment,
      entry,
      prepared,
      {
        sessionID,
        agent: resolved.agent,
        messageID,
        id,
        signal: rpc.signal,
        progress: async () => {},
        door: "rpc",
        traceparent: trace.traceparent,
        ...(trace.tracestate === undefined ? {} : { tracestate: trace.tracestate }),
      },
      bus,
      hostPrincipal,
      authorization,
      grantClaims,
      { asked: fresh, ...(fencedSourceOperations === undefined ? {} : { fencedSourceOperations }) },
    )
    const answer = value === undefined ? null : JSON.parse(JSON.stringify(value))
    recorded = true
    await recordCallOutcome(environment, trace.sessionID, entry.name, undefined)
    environment.telemetry.record({ entry, door: "rpc", trace, outcome: "ok", durationMs: performance.now() - started, value: answer, replayed })
    return answer
  } catch (error) {
    if (!declineRecorded && prepared?.reservation !== undefined) {
      try {
        environment.execution.release(prepared.reservation)
      } catch {
        // A release failure must not hide the bounded refusal from the call.
      }
    }
    const own = refusalOf(error)
    const rawFailure = own ?? refusal("UNAVAILABLE", "the RPC call failed", RECONCILIATION_NEXT)
    const problem = inputProblemOf(rawFailure)
    const failure = await recordCallOutcome(environment, trace.sessionID, entry.name, rawFailure)
    if (!recorded) {
      try {
        environment.telemetry.record({
          entry,
          door: "rpc",
          trace,
          outcome: failure.code,
          durationMs: performance.now() - started,
          ...(problem === undefined ? {} : { problem }),
        })
      } catch {
        // Preserve the original contract refusal if recording a refusal event fails on an unwritable spool.
      }
    }
    return rpc.error("failed", failure.message, {
      code: failure.code,
      next: failure.next,
      ...(failure.retryAfterSec === undefined ? {} : { retryAfterSec: failure.retryAfterSec }),
      ...(failure.account === undefined ? {} : { account: failure.account }),
      ...(failure.shortfall === undefined ? {} : { shortfall: failure.shortfall }),
    })
  }
}

export async function installRpc(context: RpcContext, environment: CallEnvironment, level: AccessLevel, wiring: GrantWiring | undefined, bus: BusReader): Promise<RpcRegistration> {
  const methods: Record<string, unknown> = {}
  const handlers: Record<string, (input: unknown, call: RpcCallContext) => Promise<unknown>> = {}
  const freshAsks = environment.freshAsks
  const freshAskScopes = environment.freshAskScopes
  const grantedCalls = environment.grantedCalls
  for (const entry of environment.entries) {
    methods[entry.name] = { input: strictEnvelope(entry.input), output: trustedSchema(entry.output), errors: { failed: FAILED } }
    handlers[entry.name] = (raw: unknown, call: RpcCallContext) => invoke(context, environment, level, entry, wiring, raw, call, freshAsks, grantedCalls, bus)
  }
  const events = Object.fromEntries(Object.entries(busEvents(environment.name)).filter(([event]) => Object.hasOwn(environment.manifest.events, event)))
  const definition = { id: environment.name, methods, events }
  const hook = await context.permission.hook("evaluate", (event) => {
    if (event.effect === "deny") return
    const scopeKey =
      typeof event.sessionID === "string" && typeof event.action === "string" && event.resources !== undefined
        ? freshAskScopeKey(event.sessionID, event.action, event.resources)
        : undefined
    const fresh =
      (event.source !== undefined && freshAsks.has(event.source.id)) ||
      (scopeKey !== undefined ? freshAskScopes.has(scopeKey) : freshAskScopes.size > 0)
    if (fresh) {
      event.effect = "ask"
    } else if (event.source !== undefined && grantedCalls.has(event.source.id)) {
      event.effect = "allow"
    }
  })
  let registration: RpcRegistration
  try {
    registration = await context.rpc.register(definition, handlers)
  } catch (error) {
    await hook.dispose().catch(() => undefined)
    throw error
  }
  return {
    events: registration.events,
    async dispose() {
      await hook.dispose().catch(() => undefined)
      await registration.dispose()
    },
  }
}
