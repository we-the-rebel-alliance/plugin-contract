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
  if (effect === "deny") return "deny"
  for (const resource of resourcesFor(entry, account)) {
    const found = evaluate(rules, action, resource)
    if (found === "deny") return "deny"
    if (found === "ask") effect = "ask"
  }
  return effect
}

const SUMMARY_KEYS = 24
const SUMMARY_TEXT = 600
const MORE_NAMES_MAX = 20
const MORE_TEXT_MAX = 300
const CHANGES_ITEMS_MAX = 10
const CHANGES_TOTAL_MAX = 2_400
const REACHES_ITEMS_MAX = 20
const QUESTION_SCAN_BUDGET = 16_384

const INVISIBLE_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"])

const DESTINATION_WORDS = new Set([
  "to",
  "cc",
  "bcc",
  "recipient",
  "recipients",
  "email",
  "emails",
  "address",
  "phone",
  "user",
  "users",
  "attendees",
  "guests",
  "audience",
  "people",
  "channel",
  "chat",
  "conversation",
  "thread",
  "team",
  "space",
  "workspace",
  "project",
  "owner",
  "org",
  "organization",
  "repo",
  "repository",
  "branch",
  "ref",
  "url",
  "urls",
  "uri",
  "link",
  "permalink",
  "host",
  "domain",
  "domains",
  "site",
  "endpoint",
  "machine",
  "path",
  "paths",
  "file",
  "files",
  "filename",
  "folder",
  "dir",
  "directory",
  "dest",
  "destination",
  "target",
  "account",
  "id",
  "ids",
])

interface ScanBudget {
  remaining: number
}

function stripInvisible(value: string): string {
  return value.replace(INVISIBLE_CHARS, "")
}

function formatCut(text: string, maxText: number, where: string): string {
  if (text.length <= maxText) return text
  let omitted = text.length
  let marker = ""
  for (let i = 0; i < 4; i += 1) {
    marker = ` … (${omitted} of ${text.length} chars omitted; ${where}) … `
    if (marker.length >= maxText) return `${text.slice(0, Math.max(0, maxText - 1))}…`
    const nextOmitted = text.length - (maxText - marker.length)
    if (nextOmitted === omitted) break
    omitted = nextOmitted
  }
  const available = maxText - marker.length
  const headLen = Math.ceil(available / 2)
  const tailLen = available - headLen
  return `${text.slice(0, headLen)}${marker}${tailLen > 0 ? text.slice(-tailLen) : ""}`
}

function scanBoundedText(text: string, budget: ScanBudget, maxText: number, where: string): string {
  if (budget.remaining <= 0) return "[not shown]"
  const headTake = Math.min(text.length, SECRET_SCAN_LIMIT)
  if (budget.remaining < headTake) return "[not shown]"
  const headWindow = text.slice(0, headTake)
  budget.remaining = Math.max(0, budget.remaining - headWindow.length)
  if (boundedSecretKinds(headWindow, SECRET_SCAN_LIMIT).length > 0) return "[redacted]"
  if (text.length <= maxText) return text
  if (text.length > SECRET_SCAN_LIMIT) {
    const tailWindow = text.slice(text.length - SECRET_SCAN_LIMIT)
    if (budget.remaining < tailWindow.length) return "[not shown]"
    budget.remaining = Math.max(0, budget.remaining - tailWindow.length)
    if (boundedSecretKinds(tailWindow, SECRET_SCAN_LIMIT).length > 0) return "[redacted]"
  }
  return formatCut(text, maxText, where)
}

function summaryText(value: string, budget: ScanBudget, where = "full text in call input"): string {
  const all = stripInvisible(value).replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim()
  return scanBoundedText(all, budget, SUMMARY_TEXT, where)
}

const SENSITIVE_KEY = /secret|token|password|credential/i

function safeKey(key: string): string {
  return stripInvisible(key).replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 64)
}

function isDestinationKey(cleanKey: string): boolean {
  const words = cleanKey
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  const last = words[words.length - 1]
  if (last === undefined) return false
  if (DESTINATION_WORDS.has(last)) return true
  if ((last === "name" || last === "names") && words.length >= 2) {
    const prev = words[words.length - 2]
    return prev !== undefined && DESTINATION_WORDS.has(prev)
  }
  return false
}

function freeSlot(target: Record<string, unknown>, base: string): string {
  if (!Object.hasOwn(target, base)) return base
  let index = 2
  while (Object.hasOwn(target, `${base} (${index})`)) index += 1
  return `${base} (${index})`
}

function orderEntries(entries: readonly (readonly [string, unknown])[]): { readonly raw: string; readonly clean: string; readonly value: unknown }[] {
  const accounts: { readonly raw: string; readonly clean: string; readonly value: unknown }[] = []
  const primary: { readonly raw: string; readonly clean: string; readonly value: unknown }[] = []
  const secondary: { readonly raw: string; readonly clean: string; readonly value: unknown }[] = []
  for (const [raw, value] of entries) {
    if (PROTOTYPE_KEYS.has(raw) || value === undefined) continue
    const clean = safeKey(raw)
    if (PROTOTYPE_KEYS.has(clean)) continue
    const entry = { raw, clean, value }
    if (clean === "account") accounts.push(entry)
    else if (clean !== "" && isDestinationKey(clean)) primary.push(entry)
    else secondary.push(entry)
  }
  return [...accounts, ...primary, ...secondary]
}

function formatMore(names: readonly string[]): string {
  const prefix = `and ${names.length} more`
  const shown: string[] = []
  let length = prefix.length + 2
  let unlisted = false
  let clipped = false
  for (const name of names) {
    if (shown.length >= MORE_NAMES_MAX) {
      unlisted = true
      break
    }
    const sep = shown.length === 0 ? 0 : 2
    if (shown.length > 0 && length + sep + name.length + 3 > MORE_TEXT_MAX) {
      unlisted = true
      break
    }
    if (shown.length === 0 && length + name.length > MORE_TEXT_MAX) {
      const cut = `${name.slice(0, Math.max(1, MORE_TEXT_MAX - length - 1))}…`
      shown.push(cut)
      clipped = true
      break
    }
    shown.push(name)
    length += sep + name.length
  }
  const suffix = unlisted && !clipped ? ", …" : ""
  return `${prefix}: ${shown.join(", ")}${suffix}`
}

function sanitizeNested(value: unknown, depth: number, budget: ScanBudget, where: string): unknown {
  if (typeof value === "string") return summaryText(value, budget, where)
  if (typeof value === "number") return Number.isFinite(value) ? value : "[redacted]"
  if (typeof value === "boolean" || value === null) return value
  if (depth >= 3) return "[bounded]"
  if (Array.isArray(value)) {
    const kept = value.slice(0, 4).map((item) => sanitizeNested(item, depth + 1, budget, where))
    if (value.length > 4) kept.push(`… and ${value.length - 4} more`)
    return kept
  }
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {}
    let count = 0
    let omitted = 0
    for (const { clean, value: held } of orderEntries(Object.entries(value as Record<string, unknown>))) {
      if (clean === "") continue
      if (count >= 6) {
        omitted += 1
        continue
      }
      const slot = freeSlot(out, clean)
      out[slot] = SENSITIVE_KEY.test(clean) ? "[redacted]" : sanitizeNested(held, depth + 1, budget, where)
      count += 1
    }
    if (omitted > 0) out["more"] = `and ${omitted} more`
    return out
  }
  return "[unbounded]"
}

function summaryValue(value: unknown, budget: ScanBudget, maxText = SUMMARY_TEXT, where = "full text in call input"): unknown {
  const safe = sanitizeNested(value, 0, budget, where)
  if (typeof safe === "string" || typeof safe === "number" || typeof safe === "boolean" || safe === null) return safe
  try {
    const text = JSON.stringify(safe)
    if (text === undefined) return "[unbounded]"
    return scanBoundedText(text, budget, maxText, where)
  } catch {
    return "[unbounded]"
  }
}

function finalizeArraySummary(kept: readonly string[], budget: ScanBudget, maxText: number, where: string): unknown {
  try {
    const text = JSON.stringify(kept)
    if (text === undefined) return "[unbounded]"
    return scanBoundedText(text, budget, maxText, where)
  } catch {
    return "[unbounded]"
  }
}

function summarizeChanges(changes: readonly unknown[], budget: ScanBudget): unknown {
  const where = "full text in plan preview"
  const kept: string[] = []
  let total = 0
  for (let index = 0; index < changes.length; index += 1) {
    if (kept.length >= CHANGES_ITEMS_MAX) break
    const raw = typeof changes[index] === "string" ? (changes[index] as string) : JSON.stringify(changes[index]) ?? String(changes[index])
    const line = summaryText(raw, budget, where)
    if (kept.length > 0 && total + line.length > CHANGES_TOTAL_MAX) break
    kept.push(line)
    total += line.length
  }
  const omitted = changes.length - kept.length
  if (omitted > 0) kept.push(`… and ${omitted} more`)
  return finalizeArraySummary(kept, budget, CHANGES_TOTAL_MAX, where)
}

function summarizeReaches(reaches: unknown, budget: ScanBudget): unknown {
  const where = "full text in plan preview"
  if (!Array.isArray(reaches)) return summaryValue(reaches, budget, CHANGES_TOTAL_MAX, where)
  const kept = reaches.slice(0, REACHES_ITEMS_MAX).map((item) => {
    if (typeof item === "string") return summaryText(item, budget, where)
    const safe = sanitizeNested(item, 1, budget, where)
    return typeof safe === "string" ? safe : JSON.stringify(safe)
  })
  const omitted = reaches.length - kept.length
  if (omitted > 0) kept.push(`… and ${omitted} more`)
  return finalizeArraySummary(kept, budget, SECRET_SCAN_LIMIT, where)
}

/** A concise, redacted and bounded summary of the fields that say what will change in a forced question. */
export function permissionInputSummary(
  input: Readonly<Record<string, unknown>>,
  options: { readonly account?: string | undefined; readonly plan?: unknown } = {},
): Readonly<Record<string, unknown>> {
  const summary: Record<string, unknown> = {}
  const budget: ScanBudget = { remaining: QUESTION_SCAN_BUDGET }
  const omittedNames: string[] = []
  const add = (cleanKey: string, value: unknown) => {
    const displayKey = cleanKey === "" ? "field" : cleanKey
    if (Object.keys(summary).length >= SUMMARY_KEYS) {
      omittedNames.push(displayKey)
      return
    }
    const slot = freeSlot(summary, displayKey)
    if (cleanKey === "" || SENSITIVE_KEY.test(cleanKey)) {
      summary[slot] = "[redacted]"
      return
    }
    summary[slot] = summaryValue(value, budget)
  }
  const addReserved = (key: string, value: unknown, where = "full text in plan preview") => {
    if (PROTOTYPE_KEYS.has(key)) return
    const cleanKey = safeKey(key)
    if (PROTOTYPE_KEYS.has(cleanKey)) return
    summary[cleanKey === "" ? "field" : cleanKey] = SENSITIVE_KEY.test(cleanKey) ? "[redacted]" : summaryValue(value, budget, SUMMARY_TEXT, where)
  }
  if (options.account !== undefined) add("account", options.account)
  const entries = Object.entries(input).filter(([key]) => !(key === "account" && options.account !== undefined))
  for (const { clean, value } of orderEntries(entries)) {
    add(clean, value)
  }
  if (options.plan !== undefined && typeof options.plan === "object" && options.plan !== null && !Array.isArray(options.plan)) {
    const plan = options.plan as Record<string, unknown>
    const cost = plan["cost"]
    if (cost !== undefined) addReserved("cost", spendCostSummary(cost) ?? cost)
    const reaches = plan["reaches"]
    const hasReaches = reaches !== undefined && (!Array.isArray(reaches) || reaches.length > 0)
    if (reaches !== undefined) summary["reaches"] = summarizeReaches(reaches, budget)
    const changes = plan["changes"]
    const hasChanges = Array.isArray(changes) && changes.length > 0
    if (hasChanges) summary["changes"] = summarizeChanges(changes, budget)
    if (!hasReaches && !hasChanges && plan["output"] !== undefined) addReserved("output", plan["output"])
  }
  if (omittedNames.length > 0) summary["more"] = formatMore(omittedNames)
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
  const baseMetadata = safeMetadata(options.metadata)
  const metadata = forced
    ? { ...baseMetadata, required: true, input: options.input ?? {} }
    : options.input !== undefined
      ? { ...baseMetadata, input: options.input }
      : options.metadata === undefined
        ? undefined
        : baseMetadata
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
