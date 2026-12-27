/**
 * The one permission gate every door runs (contract §6 and §13; OpenCode 2.5.1 `ctx.permission.assert`).
 *
 * OpenCode 2.5.1's gate is `ctx.permission.assert` (`@opencode/plugin/dist/promise/permission.d.ts`; its input is
 * `AssertInput.Encoded` in `dist/permission.d.ts`). A tool's `permission` option only hides a fully denied tool, and
 * `tool.add` adds no ask (`core/src/tool.ts:327,500`; `core/src/tool/AGENTS.md:53-55`;
 * `plugin/src/promise/adapter.ts:574`). So every handler invocation calls `ctx.permission.assert` once, with the
 * method's action `<name>.<method>` and the resources its declared operations name (`<alias>:<operation>`, or
 * `<alias>:*` when it declares none). The host evaluates the session's rules and asks when the last matching rule says `ask`; a
 * deny or a rejection rejects. A tool or Code Mode call may save a pattern scoped to this method's action and account
 * (`<account>:*`) so "Always allow" cannot become a project-wide `*`; an RPC call never saves, because its answer
 * applies to that one call only.
 *
 * `callEffect` is the read-only evaluation the RPC cap needs before the gate: it says whether the session's rules will
 * ask, allow or deny the method, without prompting.
 */
import { evaluate, methodAction, type PermissionRule } from "../access.ts"
import type { MethodEntry } from "./handlers.ts"
import { refusal, RegisterError } from "./errors.ts"
import { boundedSecretKinds, SECRET_SCAN_LIMIT } from "../internal/secrets.ts"
import { spendCostSummary } from "../internal/execution/cost.ts"

/** The part of the plugin context the gate asserts through, and the pending asks it can reject on cancellation. */
export interface GateContext {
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
    /** The pending asks of a session; OpenCode 2.5.1's `PermissionDomain.list`. */
    list?(input: { readonly sessionID: string }): Promise<readonly { readonly id: string; readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined }[]>
    /** Answer a pending ask; a cancellation answers `reject`. OpenCode 2.5.1's `PermissionDomain.reply`. */
    reply?(input: { readonly sessionID: string; readonly requestID: string; readonly decision: "reject"; readonly message?: string | undefined }): Promise<void>
  }
}

/**
 * Reject the ask this call left pending, found by its source id, so a cancelled call leaves nothing on the person's
 * screen. A host without `list` and `reply`, or a transport failure, changes nothing: the cancellation refusal below is
 * still the answer.
 */
async function rejectPendingAsk(context: GateContext, call: { readonly sessionID: string; readonly id: string }): Promise<void> {
  const list = context.permission.list
  const reply = context.permission.reply
  if (list === undefined || reply === undefined) return
  try {
    const pending = await list({ sessionID: call.sessionID })
    const ask = pending.find((request) => request.source?.id === call.id)
    if (ask !== undefined) await reply({ sessionID: call.sessionID, requestID: ask.id, decision: "reject", message: "The call was cancelled." })
  } catch {
    // The host may have removed the ask already, or may not offer the domain. The call's refusal is unchanged.
  }
}

/** The resources a method's gate names: its operations on the account, or `*` when it declares none. */
export function resourcesFor(entry: MethodEntry, account: string): readonly string[] {
  const operations = entry.item.operations ?? []
  // A method with no operations asks for the account's own wildcard, the same pattern a tool-door "Always" saves.
  return operations.length === 0 ? [`${account}:*`] : operations.map((operation) => `${account}:${operation}`)
}

/**
 * The effect the session's rules give a call: the method's action on `*`, narrowed by each declared operation's
 * resource. A deny anywhere wins; otherwise an ask anywhere asks.
 */
export function callEffect(name: string, entry: MethodEntry, account: string, rules: readonly PermissionRule[]): PermissionRule["effect"] {
  const action = methodAction(name, entry.name)
  let effect = evaluate(rules, action, "*")
  for (const resource of resourcesFor(entry, account)) {
    const found = evaluate(rules, action, resource)
    if (found === "deny") return "deny"
    if (found === "ask") effect = "ask"
  }
  return effect
}

const SUMMARY_KEYS = 8
const SUMMARY_TEXT = 600
const CHANGES_ITEMS_MAX = 10
const CHANGES_TOTAL_MAX = 2_400
const REACHES_ITEMS_MAX = 20
const QUESTION_SCAN_BUDGET = 16_384

interface ScanBudget {
  remaining: number
}

function summaryText(value: string, budget: ScanBudget): string {
  if (budget.remaining <= 0) return "[not shown]"
  const all = value.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim()
  const take = SECRET_SCAN_LIMIT
  if (budget.remaining < Math.min(all.length, take)) return "[not shown]"
  const clean = all.slice(0, take)
  budget.remaining = Math.max(0, budget.remaining - clean.length)
  if (boundedSecretKinds(clean, take).length > 0) return "[redacted]"
  return clean.length <= SUMMARY_TEXT ? clean : `${clean.slice(0, SUMMARY_TEXT - 1)}…`
}

const SENSITIVE_KEY = /secret|token|password|credential/i

function safeKey(key: string): string {
  return key.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 64)
}

function sanitizeNested(value: unknown, depth: number, budget: ScanBudget): unknown {
  if (typeof value === "string") return summaryText(value, budget)
  if (typeof value === "number") return Number.isFinite(value) ? value : "[redacted]"
  if (typeof value === "boolean" || value === null) return value
  if (depth >= 3) return "[bounded]"
  if (Array.isArray(value)) {
    const kept = value.slice(0, 4).map((item) => sanitizeNested(item, depth + 1, budget))
    if (value.length > 4) kept.push(`… and ${value.length - 4} more`)
    return kept
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {}
    let count = 0
    let omitted = 0
    for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype" || held === undefined) continue
      const clean = safeKey(key)
      if (clean === "") continue
      if (count >= 6) {
        omitted += 1
        continue
      }
      out[clean] = SENSITIVE_KEY.test(key) ? "[redacted]" : sanitizeNested(held, depth + 1, budget)
      count += 1
    }
    if (omitted > 0) out["more"] = `and ${omitted} more`
    return out
  }
  return "[unbounded]"
}

function summaryValue(value: unknown, budget: ScanBudget, maxText = SUMMARY_TEXT): unknown {
  const safe = sanitizeNested(value, 0, budget)
  if (typeof safe === "string" || typeof safe === "number" || typeof safe === "boolean" || safe === null) return safe
  try {
    const text = JSON.stringify(safe)
    if (text === undefined) return "[unbounded]"
    if (budget.remaining <= 0) return "[not shown]"
    const take = SECRET_SCAN_LIMIT
    if (budget.remaining < Math.min(text.length, take)) return "[not shown]"
    const slice = text.length <= take ? text : text.slice(0, take)
    budget.remaining = Math.max(0, budget.remaining - slice.length)
    if (boundedSecretKinds(slice, take).length > 0) return "[redacted]"
    return text.length <= maxText ? text : `${text.slice(0, maxText - 1)}…`
  } catch {
    return "[unbounded]"
  }
}

function finalizeArraySummary(kept: readonly string[], budget: ScanBudget, maxText: number): unknown {
  try {
    const text = JSON.stringify(kept)
    if (text === undefined) return "[unbounded]"
    if (budget.remaining <= 0) return "[not shown]"
    const take = SECRET_SCAN_LIMIT
    if (budget.remaining < Math.min(text.length, take)) return "[not shown]"
    const slice = text.length <= take ? text : text.slice(0, take)
    budget.remaining = Math.max(0, budget.remaining - slice.length)
    if (boundedSecretKinds(slice, take).length > 0) return "[redacted]"
    return text.length <= maxText ? text : `${text.slice(0, maxText - 1)}…`
  } catch {
    return "[unbounded]"
  }
}

function summarizeChanges(changes: readonly unknown[], budget: ScanBudget): unknown {
  const kept: string[] = []
  let total = 0
  for (let index = 0; index < changes.length; index += 1) {
    if (kept.length >= CHANGES_ITEMS_MAX) break
    const raw = typeof changes[index] === "string" ? (changes[index] as string) : JSON.stringify(changes[index]) ?? String(changes[index])
    const line = summaryText(raw, budget)
    if (kept.length > 0 && total + line.length > CHANGES_TOTAL_MAX) break
    kept.push(line)
    total += line.length
  }
  const omitted = changes.length - kept.length
  if (omitted > 0) kept.push(`… and ${omitted} more`)
  return finalizeArraySummary(kept, budget, CHANGES_TOTAL_MAX)
}

function summarizeReaches(reaches: unknown, budget: ScanBudget): unknown {
  if (!Array.isArray(reaches)) return summaryValue(reaches, budget, CHANGES_TOTAL_MAX)
  const kept = reaches.slice(0, REACHES_ITEMS_MAX).map((item) => {
    if (typeof item === "string") return summaryText(item, budget)
    const safe = sanitizeNested(item, 1, budget)
    return typeof safe === "string" ? safe : JSON.stringify(safe)
  })
  const omitted = reaches.length - kept.length
  if (omitted > 0) kept.push(`… and ${omitted} more`)
  return finalizeArraySummary(kept, budget, CHANGES_TOTAL_MAX)
}

/** A concise, redacted and bounded summary of the fields that say what will change in a forced question. */
export function permissionInputSummary(
  input: Readonly<Record<string, unknown>>,
  options: { readonly account?: string | undefined; readonly plan?: unknown } = {},
): Readonly<Record<string, unknown>> {
  const summary: Record<string, unknown> = {}
  const budget: ScanBudget = { remaining: QUESTION_SCAN_BUDGET }
  let omitted = 0
  const add = (key: string, value: unknown) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return
    const cleanKey = safeKey(key)
    if (Object.keys(summary).length >= SUMMARY_KEYS) {
      omitted += 1
      return
    }
    if (cleanKey === "" || SENSITIVE_KEY.test(cleanKey)) {
      summary[cleanKey === "" ? "field" : cleanKey] = "[redacted]"
      return
    }
    summary[cleanKey] = summaryValue(value, budget)
  }
  const addReserved = (key: string, value: unknown) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return
    const cleanKey = safeKey(key)
    summary[cleanKey === "" ? "field" : cleanKey] = SENSITIVE_KEY.test(cleanKey) ? "[redacted]" : summaryValue(value, budget)
  }
  if (options.account !== undefined) add("account", options.account)
  for (const [key, value] of Object.entries(input)) {
    if ((key === "account" && options.account !== undefined) || value === undefined) continue
    add(key, value)
  }
  if (options.plan !== undefined && typeof options.plan === "object" && options.plan !== null && !Array.isArray(options.plan)) {
    const plan = options.plan as Record<string, unknown>
    const cost = plan["cost"]
    if (cost !== undefined) addReserved("cost", spendCostSummary(cost) ?? cost)
    const reaches = plan["reaches"]
    if (reaches !== undefined) summary["reaches"] = summarizeReaches(reaches, budget)
    const changes = plan["changes"]
    if (Array.isArray(changes) && changes.length > 0) summary["changes"] = summarizeChanges(changes, budget)
  }
  if (omitted > 0) summary["more"] = `and ${omitted} more`
  return summary
}

function safeMetadata(metadata: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> {
  if (metadata === undefined) return {}
  const copy: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata)) {
    if (value === undefined || key === "required" || key === "input" || key === "__proto__" || key === "constructor" || key === "prototype") continue
    copy[key] = value
  }
  return copy
}

/**
 * The one gate. It never reimplements the rules: it asks OpenCode's permission API, which evaluates the agent's and the
 * session's rules with last-match-wins, prompts when the answer is `ask`, and rejects on a deny or a rejection.
 */
export async function gate(
  context: GateContext,
  name: string,
  entry: MethodEntry,
  call: { readonly sessionID: string; readonly agent?: string; readonly messageID: string; readonly id: string; readonly signal?: AbortSignal },
  account: string,
  options: {
    readonly save: boolean
    readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string }
    readonly forced?: boolean | undefined
    readonly metadata?: Readonly<Record<string, unknown>>
    readonly input?: Readonly<Record<string, unknown>> | undefined
  },
): Promise<void> {
  const cancelled = () => new RegisterError(refusal("UNAVAILABLE", "the call was cancelled while its permission ask was pending", "Retry the call."))
  const signal = call.signal
  if (signal?.aborted) throw cancelled()
  const forced = options.forced === true
  const metadata = forced
    ? { ...safeMetadata(options.metadata), required: true, input: options.input ?? {} }
    : options.metadata === undefined
      ? undefined
      : safeMetadata(options.metadata)
  const pending = context.permission.assert({
    sessionID: call.sessionID,
    ...(call.agent === undefined ? {} : { agent: call.agent }),
    action: methodAction(name, entry.name),
    resources: resourcesFor(entry, account),
    // A forced question never offers a saved answer; a normal tool-door ask saves only this method's account pattern.
    ...(options.save && !forced ? { save: [`${account}:*`] } : {}),
    ...(metadata === undefined ? {} : { metadata }),
    ...(options.source === undefined ? {} : { source: options.source }),
  })
  // A late rejection after an abort is not the caller's answer: the abandoned call already lost its race.
  pending.catch(() => undefined)
  if (signal === undefined) {
    await pending
    return
  }
  let onAbort: (() => void) | undefined
  try {
    await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        onAbort = () => reject(cancelled())
        signal.addEventListener("abort", onAbort, { once: true })
      }),
    ])
  } catch (error) {
    // The person's screen still shows the ask: reject it before the abandoned call reports its cancellation.
    if (signal.aborted) await rejectPendingAsk(context, call)
    throw error
  } finally {
    if (onAbort !== undefined) signal.removeEventListener("abort", onAbort)
  }
}
