/**
 * Door 1 and door 2: the agent tool and Code Mode, from the same handler table (contract §9; decision 0053 §16).
 */
import type { Plugin } from "@opencode/plugin"
import { callEffect, gate, permissionInputSummary, resourcesFor } from "./assertions.ts"
import { declined, inputProblemOf, isExplicitHumanDecline, permissionRefusal, RegisterError } from "./errors.ts"
import type { MethodEntry } from "./handlers.ts"
import { execute, freshAskScopeKey, holdFreshAskScope, prepareCall, recordCallOutcome, recordPlanDecline, releaseFreshAskScope, resolveHostPrincipal, toolCall, type BusReader, type CallEnvironment, type HostToolEntry } from "./invoke.ts"
import { rulesOf, type RpcContext } from "./rpc.ts"
import { isMutatingMethod, methodAction, methodRequiresAsk } from "../access.ts"
import { methodSpends } from "../access/rules.ts"
import { applyHostPrincipal, resolveCallTrace } from "./telemetry.ts"

/** The tool context an executor receives, as much of OpenCode's `ToolContext` as this module uses. */
export interface ToolCallContext {
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  readonly id: string
  readonly signal: AbortSignal
  readonly codemode?: boolean
  readonly progress: (update: Readonly<Record<string, unknown>>) => Promise<void>
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
  readonly _meta?: Readonly<Record<string, unknown>> | undefined
}

export interface ToolRegistration {
  readonly name: string
  readonly description: string
  readonly input: Readonly<Record<string, unknown>>
  readonly output: Readonly<Record<string, unknown>>
  readonly options: {
    readonly namespace: string
    readonly permission: string
    readonly codemode: boolean | { readonly pinned?: boolean; readonly description?: string; readonly input?: unknown; readonly output?: unknown }
  }
  execute(input: unknown, context: ToolCallContext): Promise<{ readonly output: unknown; readonly content: string; readonly metadata?: Readonly<Record<string, unknown>> }>
}

export interface ToolEditor {
  namespace(namespace: { readonly name: string; readonly description: string }): void
  add(tool: ToolRegistration): void
}

export interface ToolContext {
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
  }
  readonly session: RpcContext["session"]
  readonly agent: RpcContext["agent"]
  readonly tool: {
    readonly transform: (callback: (editor: unknown) => void) => Promise<{ dispose(): Promise<void> }>
    /** OpenCode 2.6.7 `ToolDomain.list`: currently registered tools, used to gate the friction nudge (#207). */
    readonly list?: () => Promise<readonly HostToolEntry[]>
  }
}

const hostContextIsToolContext = (context: Pick<Plugin.Context, "tool" | "permission" | "session" | "agent">): ToolContext => context
void hostContextIsToolContext

function textOf(value: unknown): string {
  if (typeof value === "string") return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

interface TextAnswer {
  readonly content: string
  readonly metadata?: Readonly<Record<string, unknown>>
}

function textAnswerOf(value: unknown): TextAnswer | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const answer = value as Record<string, unknown>
  const keys = Object.keys(answer)
  if (!keys.includes("content") || typeof answer["content"] !== "string") return undefined
  const content = answer["content"]
  if (keys.length === 1) return { content }
  if (keys.length !== 2 || !keys.includes("metadata")) return undefined
  const metadata = answer["metadata"]
  if (metadata === undefined) return { content }
  if (typeof metadata !== "object" || metadata === null || Array.isArray(metadata)) return undefined
  return { content, metadata: metadata as Readonly<Record<string, unknown>> }
}

function codemodeFor(entry: MethodEntry): ToolRegistration["options"]["codemode"] {
  return entry.item.pinned === true ? { pinned: true } : true
}

/** The tool registrations, built once, so a test can inspect them before OpenCode runs them. */
export function toolRegistrations(environment: CallEnvironment, context: ToolContext, bus: BusReader): readonly ToolRegistration[] {
  return environment.entries.map((entry) => ({
    name: entry.name,
    description: entry.handler.description,
    input: entry.input,
    output: entry.output,
    options: { namespace: environment.name, permission: `${environment.name}.${entry.name}`, codemode: codemodeFor(entry) },
    async execute(raw, callContext) {
      let prepared: Awaited<ReturnType<typeof prepareCall>> | undefined
      let declineRecorded = false
      const door: "tool" | "codemode" = callContext.codemode === true ? "codemode" : "tool"
      const trace = resolveCallTrace(
        {
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          consumer: callContext.agent.trim() === "" ? "unknown" : callContext.agent,
        },
        environment.telemetryWiring,
        [callContext],
        callContext.id,
      )
      const started = performance.now()
      let effect: "allow" | "deny" | "ask" = "allow"
      let recorded = false
      try {
        const hostPrincipal = await resolveHostPrincipal(environment, {
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          messageID: callContext.messageID,
        })
        applyHostPrincipal(trace, hostPrincipal)
        if (entry.item.effect === "deny") {
          throw new RegisterError(declined(`${environment.name}.${entry.name} is off under the plugin's access setting`))
        }
        const mutatingEntry = isMutatingMethod(entry.item)
        if (environment.access.level === "read-only" && mutatingEntry) {
          const kind = entry.item.commits !== undefined ? "a commit" : `a ${entry.item.class}`
          throw new RegisterError(declined(`${environment.name}.${entry.name} is ${kind} and the plugin's access is read-only`))
        }
        const authorization = {
          consumer: trace.consumer,
          ...(hostPrincipal === undefined ? {} : { principal: hostPrincipal }),
          sessionID: callContext.sessionID,
          agent: callContext.agent,
          messageID: callContext.messageID,
          door,
        }
        prepared = await prepareCall(environment, entry, raw, authorization)
        trace.account = prepared.account
        if (prepared.intent !== undefined) trace.intent = prepared.intent
        try {
          const resolved = await rulesOf(context, callContext.sessionID)
          effect = callEffect(environment.name, entry, prepared.account, resolved.rules)
        } catch {
          // The gate remains the authority; the event names the rule path only when it can be read.
        }
        const sourceIsMetered = environment.manifest.sources.some((source) => source.method === entry.name && (source.cost.class === "metered" || source.cost.class === "billed"))
        const spending = methodSpends(environment.manifest, entry.name, entry.item) || (entry.item.class === "read" && entry.item.commits === undefined && sourceIsMetered)
        const isMcp = entry.name.startsWith("mcp:")
        const strictForced = environment.localMachine
          ? entry.item.class === "send" || entry.item.class === "share" || entry.item.class === "delete" || entry.item.class === "admin"
          : entry.item.class === "send" || entry.item.class === "share" || entry.item.class === "delete" || entry.item.class === "admin" || entry.item.class === "export"
        const explicitAskForced = !environment.localMachine && entry.item.effect === "ask" && (entry.item.class !== "write" || !isMcp)
        const declaredAskForced = !environment.localMachine && !isMcp && methodRequiresAsk(environment.manifest, entry.name, entry.item)
        const accessForced = environment.access.level === "ask-changes" && mutatingEntry
        const forceFreshAsk = accessForced || strictForced || spending || explicitAskForced || declaredAskForced
        const freshKey = freshAskScopeKey(callContext.sessionID, methodAction(environment.name, entry.name), resourcesFor(entry, prepared.account))
        if (forceFreshAsk) {
          environment.freshAsks.add(callContext.id)
          holdFreshAskScope(environment, freshKey)
        }
        try {
          await gate(context, environment.name, entry, callContext, prepared.account, {
            save: !forceFreshAsk,
            forced: forceFreshAsk,
            input: permissionInputSummary(prepared.input, {
              ...(prepared.account === "" ? {} : { account: prepared.account }),
              ...(prepared.plan === undefined ? {} : { plan: prepared.plan }),
            }),
            source: { type: "tool", messageID: callContext.messageID, id: callContext.id },
          })
        } catch (error) {
          if (prepared.reservation !== undefined && isExplicitHumanDecline(error)) {
            const failure = permissionRefusal(error, `${environment.name}.${entry.name}`)
            const persistence = recordPlanDecline(environment, prepared.reservation, prepared.planId, failure)
            declineRecorded = true
            throw new RegisterError(persistence ?? failure)
          }
          throw error
        } finally {
          if (forceFreshAsk) {
            environment.freshAsks.delete(callContext.id)
            releaseFreshAskScope(environment, freshKey)
          }
        }
        trace.allowedBy = effect === "ask" || forceFreshAsk ? "ask" : "rule"
        // Check spool writability before executing a mutating act (or any call when failClosed === "all").
        environment.telemetry.requireWritable(entry)
        const { value, replayed } = await execute(environment, entry, prepared, toolCall(callContext, door, trace), bus, hostPrincipal, authorization, undefined, { asked: forceFreshAsk })
        recorded = true
        await recordCallOutcome(environment, callContext.sessionID, entry.name, undefined)
        environment.telemetry.record({ entry, door, trace, outcome: "ok", durationMs: performance.now() - started, value, replayed })
        const text = textAnswerOf(value)
        return text === undefined
          ? { output: value, content: textOf(value) }
          : { output: value, content: text.content, ...(text.metadata === undefined ? {} : { metadata: text.metadata }) }
      } catch (error) {
        if (!declineRecorded && prepared?.reservation !== undefined) {
          try {
            environment.execution.release(prepared.reservation)
          } catch {
            // A release failure must not hide the bounded refusal from the call.
          }
        }
        const rawFailure = error instanceof RegisterError ? error.refusal : permissionRefusal(error, `${environment.name}.${entry.name}`)
        const problem = inputProblemOf(rawFailure)
        const failure = await recordCallOutcome(environment, callContext.sessionID, entry.name, rawFailure)
        if (!recorded) {
          try {
            environment.telemetry.record({
              entry,
              door,
              trace,
              outcome: failure.code,
              durationMs: performance.now() - started,
              ...(problem === undefined ? {} : { problem }),
            })
          } catch {
            // Preserve the call refusal when recording a refusal event fails on an unwritable spool.
          }
        }
        throw new Error(failure.message)
      }
    },
  }))
}

/** Register every tool in the plugin's namespace, and return the registration to dispose. */
export async function installTools(context: ToolContext, environment: CallEnvironment, bus: BusReader): Promise<{ dispose(): Promise<void> }> {
  const tools = toolRegistrations(environment, context, bus)
  return (await context.tool.transform((raw) => {
    const editor = raw as ToolEditor
    editor.namespace({ name: environment.name, description: environment.manifest.plugin.summary })
    for (const tool of tools) editor.add(tool)
  })) as { dispose(): Promise<void> }
}
