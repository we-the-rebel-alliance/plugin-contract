/**
 * Door 3: the typed RPC, one registration per plugin (contract §9; decision 0053 §16).
 */
import { randomUUID } from "node:crypto"
import type { Plugin } from "@opencode/plugin"
import { methodAction, type AccessLevel } from "../access.ts"
import { SHORTFALL_FIXES } from "../accounts.ts"
import { busEvents } from "../bus.ts"
import { verifyGrant, type GrantKeys, type GrantScope, type GrantStore } from "../grant.ts"
import type { JsonSchema } from "../manifest.ts"
import { callEffect, gate } from "./assertions.ts"
import { attachInputProblem, declined, inputProblemOf, permissionRefusal, refusal, refusalOf, RegisterError, type Refusal } from "./errors.ts"
import type { MethodEntry } from "./handlers.ts"
import { execute, prepareCall, recordCallOutcome, resolveHostPrincipal, type BusReader, type CallEnvironment } from "./invoke.ts"
import { applyHostPrincipal, resolveCallTrace } from "./telemetry.ts"
import { validate } from "./validate.ts"

const FAILED = {
  type: "object",
  properties: {
    code: { type: "string" },
    next: { type: "string" },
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
  readonly store: GrantStore
  readonly scope?: GrantScope
  readonly now?: () => number
}

export interface RpcCallContext {
  readonly signal: AbortSignal
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly _meta?: Readonly<Record<string, unknown>> | undefined
  readonly headers?: Readonly<Record<string, string | undefined>> | Headers | undefined
  error(type: "failed", message: string, data: { readonly code: string; readonly next: string }): unknown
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
      readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    }): Promise<void>
    hook(
      name: "evaluate",
      callback: (event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>,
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

function grantActions(environment: CallEnvironment): Readonly<Record<string, "required">> {
  const actions: Record<string, "required"> = {}
  for (const entry of environment.entries) if (entry.item.class !== "read") actions[grantAct(environment, entry)] = "required"
  return actions
}

export interface RulesContext {
  readonly session: RpcContext["session"]
  readonly agent: RpcContext["agent"]
}

export async function rulesOf(context: RulesContext, sessionID: string): Promise<{ readonly agent: string; readonly rules: readonly { readonly action: string; readonly resource: string; readonly effect: "allow" | "deny" | "ask" }[] }> {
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
  return { agent: info.agent, rules: [...agent.data.permissions, ...(info.permissions ?? [])] }
}

interface Verified {
  readonly ok: true
  readonly account: string
}
interface Unverified {
  readonly ok: false
  readonly refusal: Refusal
  readonly code: string
}
type Verdict = Verified | Unverified

async function verify(environment: CallEnvironment, wiring: GrantWiring, request: Record<string, unknown>, entry: MethodEntry, account: string): Promise<Verdict> {
  const token = request["grant"]
  if (typeof token !== "string" || token === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant is not a token", "Pass the grant the host signed, or use a permission ask."), code: "GRANT_MALFORMED" }
  const consumer = request["consumer"]
  if (typeof consumer !== "string" || consumer === "") return { ok: false, refusal: refusal("GRANT_INVALID", "the grant names no consumer", "Pass the consumer the grant was issued to."), code: "GRANT_CLAIMS_INVALID" }
  const checked = await verifyGrant({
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
    store: wiring.store,
  })
  return checked.ok
    ? { ok: true, account: checked.claims.account }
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
    const sessionID = raw["sessionID"]
    if (typeof sessionID !== "string" || sessionID === "") {
      throw new RegisterError(
        attachInputProblem(refusal("INPUT_INVALID", "the RPC envelope needs a sessionID", "Pass the session the call runs as."), {
          code: typeof sessionID !== "string" ? "invalid_type" : "too_small",
          path: "/sessionID",
          count: 1,
        }),
      )
    }
    trace.sessionID = sessionID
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
    const resolved = await rulesOf(context, sessionID)
    trace.agent = resolved.agent
    trace.consumer = typeof raw["consumer"] === "string" && raw["consumer"] !== "" ? raw["consumer"] : resolved.agent
    const messageID = "msg_rpc"
    const hostPrincipal = await resolveHostPrincipal(environment, { sessionID, agent: resolved.agent, messageID })
    applyHostPrincipal(trace, hostPrincipal)
    const nonRead = entry.item.class !== "read"
    if (entry.item.effect === "deny") {
      throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`))
    }
    let gated = false
    let fresh = false
    let granted = false
    let readAllowedBy: "ask" | "rule" = "rule"
    if (nonRead) {
      if (level === "read-only") {
        throw new RegisterError(declined(`${environment.name}.${entry.name} is a ${entry.item.class} and the plugin's access is read-only`))
      }
      if (raw["grant"] !== undefined) {
        if (wiring === undefined) throw new RegisterError(refusal("GRANT_INVALID", "this plugin has no grant verifier, so it cannot accept a grant", "Use a permission ask in a session, or configure the plugin's grant verifier."))
        prepared = prepareCall(entry, input, environment.accounts, environment.plans)
        trace.account = prepared.account
        if (prepared.intent !== undefined) trace.intent = prepared.intent
        const checked = await verify(environment, wiring, raw, entry, prepared.account)
        if (!checked.ok) {
          const failure =
            entry.item.commits !== undefined && checked.code === "GRANT_ACCOUNT_MISMATCH"
              ? refusal("ACCOUNT_MISMATCH", "the grant names another account than the plan", "Issue the grant for the account the plan was made for.")
              : checked.refusal
          throw new RegisterError(failure)
        }
        if (callEffect(environment.name, entry, prepared.account, resolved.rules) === "deny") {
          throw new RegisterError(declined(`${environment.name}.${entry.name} is denied for this session's agent`))
        }
        trace.allowedBy = "grant"
        // Still run ctx.permission.assert so operator OpenCode policies deny/ask apply; the evaluate hook turns
        // non-denied session asks into allow for this verified grant callID.
        granted = true
      } else {
        prepared = prepareCall(entry, input, environment.accounts, environment.plans)
        trace.account = prepared.account
        if (prepared.intent !== undefined) trace.intent = prepared.intent
        const effect = callEffect(environment.name, entry, prepared.account, resolved.rules)
        if (effect === "allow") {
          await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID: "msg_rpc", id: callID, signal: rpc.signal }, prepared.account, { save: false })
          gated = true
          throw new RegisterError(declined(`${environment.name}.${entry.name} is a ${entry.item.class} and an allow rule is not a confirmation for RPC`))
        }
        fresh = effect === "ask"
      }
    } else {
      prepared = prepareCall(entry, input, environment.accounts, environment.plans)
      trace.account = prepared.account
      if (prepared.intent !== undefined) trace.intent = prepared.intent
      readAllowedBy = callEffect(environment.name, entry, prepared.account, resolved.rules) === "ask" ? "ask" : "rule"
    }
    if (prepared === undefined) throw new RegisterError(refusal("UNAVAILABLE", "the RPC call prepared no input", "Try again; if it keeps failing, check the plugin's status."))
    if (!gated) {
      const source = { type: "tool" as const, messageID: "msg_rpc", id: callID }
      if (fresh) freshAsks.add(callID)
      if (granted) grantedCalls.add(callID)
      try {
        await gate(context, environment.name, entry, { sessionID, agent: resolved.agent, messageID: "msg_rpc", id: callID, signal: rpc.signal }, prepared.account, { save: false, source })
        if (!granted) trace.allowedBy = nonRead ? "ask" : readAllowedBy
      } catch (error) {
        throw new RegisterError(permissionRefusal(error, `${environment.name}.${entry.name}`))
      } finally {
        if (fresh) freshAsks.delete(callID)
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
    )
    const answer = value === undefined ? null : JSON.parse(JSON.stringify(value))
    recorded = true
    await recordCallOutcome(environment, trace.sessionID, entry.name, undefined)
    environment.telemetry.record({ entry, door: "rpc", trace, outcome: "ok", durationMs: performance.now() - started, value: answer, replayed })
    return answer
  } catch (error) {
    if (prepared?.reservation !== undefined) environment.plans.release(prepared.reservation)
    const own = refusalOf(error)
    const rawFailure = own ?? refusal("UNAVAILABLE", "the RPC call failed", "Try again; if it keeps failing, check the plugin's status.")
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
      ...(failure.account === undefined ? {} : { account: failure.account }),
      ...(failure.shortfall === undefined ? {} : { shortfall: failure.shortfall }),
    })
  }
}

export async function installRpc(context: RpcContext, environment: CallEnvironment, level: AccessLevel, wiring: GrantWiring | undefined, bus: BusReader): Promise<RpcRegistration> {
  const methods: Record<string, unknown> = {}
  const handlers: Record<string, (input: unknown, call: RpcCallContext) => Promise<unknown>> = {}
  const freshAsks = new Set<string>()
  const grantedCalls = new Set<string>()
  for (const entry of environment.entries) {
    methods[entry.name] = { input: strictEnvelope(entry.input), output: trustedSchema(entry.output), errors: { failed: FAILED } }
    handlers[entry.name] = (raw: unknown, call: RpcCallContext) => invoke(context, environment, level, entry, wiring, raw, call, freshAsks, grantedCalls, bus)
  }
  const events = Object.fromEntries(Object.entries(busEvents(environment.name)).filter(([event]) => Object.hasOwn(environment.manifest.events, event)))
  const definition = { id: environment.name, methods, events }
  const hook = await context.permission.hook("evaluate", (event) => {
    if (event.source === undefined) return
    if (freshAsks.has(event.source.id) && event.effect !== "deny") event.effect = "ask"
    else if (grantedCalls.has(event.source.id) && event.effect !== "deny") event.effect = "allow"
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
