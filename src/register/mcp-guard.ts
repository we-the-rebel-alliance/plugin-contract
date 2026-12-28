/**
 * The shared vendor MCP tool guard installed by `register` (Decision 0091 items 1 and 3).
 *
 * A pass-through `mcp:<tool>` or `mcp:*` row names a tool its vendor's own MCP server owns. The host runs that tool
 * through its own executor and its own `ctx.permission.assert`, so this guard uses the two extension points stock
 * OpenCode 2.6.7 offers:
 *
 * - one `permission.evaluate` hook enforces the plugin's access level and every declared row across every configured
 *   account alias: `read-only` refuses every mutating call, `ask-changes` forces a fresh question for every mutating
 *   call, a declared `effect: deny` refuses unconditionally, an action-backed raw MCP tool is refused unless its fresh
 *   inner `call_<uuid>` is registered with `createMcpActionAllowance`, and an ordinary approved method's own vendor
 *   calls run inside the method allowance scope without a second question;
 * - one `tool.transform` wraps the non-action tools that can need a forced question so a direct call and a call inside
 *   Code Mode ask once per call with `metadata: { required: true, input: <bounded redacted summary> }` and no saved
 *   answer. Every concurrent call asks its own question, and the original tool runs with a fresh approved call id so
 *   its own internal assertion resolves through `evaluate` without a second question.
 *
 * `send`, `share`, `delete`, `admin`, `export` and spending tools force a fresh question under `all`. An ordinary
 * `class: write` tool without a spending operation follows the person's OpenCode rules on static accounts; its
 * generated `effect: ask` rule keeps OpenCode's normal question with `always`, and a user `allow *` lets it run. On a
 * dynamically added account (not yet in `applyAccess`'s static rules), `effect: "ask"` on `class: "write"` asks
 * normally instead of running unasked under default allow rules. (OpenCode's `evaluate` hook does not distinguish an
 * explicit user `allow` from default `allow`, so dynamic accounts ask until restart.) A plugin explicitly marked
 * `plugin.localMachine: true` (or wired with `localMachine`) follows the person's rules for ordinary local work and
 * `export`, while `send`, `share`, `delete`, `admin` and spending tools force a fresh question. A per-call `classifyMcpCall` callback may classify a
 * tool call as `read`, another class, or explicitly forced or not forced.
 *
 * A tool on a plugin's own MCP server that no manifest `mcp:` row declares follows the default rule: `read-only`
 * refuses it, and `all` or `ask-changes` forces a fresh question for every call. A declared `mcp:<tool>` or `mcp:*`
 * row keeps its own class and effect, and a declared `mcp:*` row with `effect: "deny"` refuses every undeclared tool.
 */
import { AsyncLocalStorage } from "node:async_hooks"
import { randomUUID } from "node:crypto"
import type { AccountProfile } from "../accounts.ts"
import { normalizeToolName, serverOf, toolAction, type AccessLevel } from "../access.ts"
import { METHOD_CLASSES, type Manifest, type MethodClass, type MethodItem } from "../manifest.ts"
import { permissionInputSummary } from "./assertions.ts"
import { currentMethodAllowance, methodAllowanceCovers } from "./method-allowance.ts"

/** One mutable permission evaluation, matching `@opencode/plugin` 2.6.7 `PermissionEvaluation`. */
export interface McpPermissionEvaluation {
  readonly sessionID: string
  readonly agent?: string | undefined
  readonly action: string
  readonly resources: readonly string[]
  readonly metadata?: Record<string, unknown> | undefined
  readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined
  effect: "allow" | "deny" | "ask"
  message?: string | undefined
}

/** How one action-backed raw MCP tool names the matching preview and commit methods. */
export interface McpActionRoute {
  /** The preview method, for example `plan_issue_create`. */
  readonly plan?: string | undefined
  /** The commit method, for example `commit_issue_create`. */
  readonly commit?: string | undefined
  /** The exact next-step sentence, used instead of `plan` and `commit` when present. */
  readonly guidance?: string | undefined
  /** A complete refusal sentence, when the plugin needs its own wording. */
  readonly message?: string | undefined
}

/** A route value: a guidance sentence, an explicit route, or a manifest action id when `manifest` is supplied. */
export type McpActionRouteInput = string | McpActionRoute

/** What `createMcpActionAllowance` reads. */
export interface McpActionAllowanceOptions {
  /** The plugin's name, used to derive each alias's `<server>_<tool>` action. */
  readonly plugin: string
  /** The configured account aliases; `default` when absent. */
  readonly aliases?: readonly string[] | undefined
  /** Optional manifest actions, so a string route can name an action id and derive its preview and commit. */
  readonly manifest?: Pick<Manifest, "plugin" | "actions"> | undefined
  /** Per raw vendor tool name (or full action) route; a string names an action id when `manifest` is given, else guidance. */
  readonly routes: Readonly<Record<string, McpActionRouteInput>>
}

/** The shared allowance a plugin's commit uses to allow one fresh inner vendor `call_<uuid>`. */
export interface McpActionAllowance {
  /** Allow one raw vendor call for one in-flight commit call id; the returned function ends the allowance. */
  dispatch(callId: string, action: string): () => void
  /** True while `callId` may run `action`. */
  allows(callId: string, action: string): boolean
  /** The route for an action or raw tool name, when declared. */
  routeFor(actionOrTool: string): McpActionRoute | undefined
  /** Every full MCP tool action the allowance covers. */
  readonly actions: readonly string[]
}

/** A per-call classification: a class alone, or a class and explicit forced flag. */
export type McpCallClassification = MethodClass | { readonly class?: MethodClass | undefined; readonly forced?: boolean | undefined }

/** A plugin callback that classifies one vendor MCP call from its tool name and raw input. */
export type McpCallClassifier = (toolName: string, input: unknown) => McpCallClassification | undefined

/** Wiring accepted by `register` as `mcpGuard` or `mcpAllowance`. */
export interface McpGuardWiring {
  /** Routes for action-backed raw MCP tools: an allowance, or the options to create one. */
  readonly actions?: McpActionAllowance | McpActionAllowanceOptions | undefined
  /** Explicit local-machine opt-in override; defaults to whether `manifest.plugin.localMachine` is true. */
  readonly localMachine?: boolean | undefined
  /** Kept as an alias of `localMachine`. */
  readonly localMachineMcp?: boolean | undefined
  /** Per-call MCP classifier, also accepted directly on `register` wiring. */
  readonly classifyMcpCall?: McpCallClassifier | undefined
}

/** The register wiring fields the shared MCP guard reads. */
export interface McpGuardWiringSources {
  readonly localMachine?: boolean | undefined
  readonly classifyMcpCall?: McpCallClassifier | undefined
  readonly mcpGuard?: McpGuardWiring | McpActionAllowance | undefined
  readonly mcpAllowance?: McpGuardWiring | McpActionAllowance | undefined
}

/** Resolved options for one installed guard. */
export interface McpGuardOptions {
  readonly wiring?: McpGuardWiring | McpActionAllowance | undefined
  readonly accessLevel: AccessLevel
  readonly localMachine: boolean
  readonly classifyMcpCall?: McpCallClassifier | undefined
  /** Optional live account list reader so dynamically added MCP accounts are guarded without a plugin restart. */
  readonly getAccounts?: (() => readonly AccountProfile[]) | undefined
}

/** What one model row resolves to for an evaluated action. */
interface DeclaredRow {
  readonly method: string
  readonly tool: string
  readonly item: MethodItem
  readonly alias: string
  readonly server: string
}

/** One manifest action named in an action-backed refusal. */
interface ManifestActionPlan {
  readonly preview: string
  readonly commit: string
}

/** The matched declaration and its derived classification. */
interface MatchedRow {
  readonly row: DeclaredRow
  readonly toolName: string
  readonly undeclared: boolean
  readonly explicitRoute: McpActionRoute | undefined
  readonly actionBacked: boolean
  readonly plans: readonly ManifestActionPlan[]
  readonly spending: boolean
  readonly sourceSpending: boolean
  readonly actionSpending: boolean
}

interface CallDecision {
  readonly denied: boolean
  readonly forced: boolean
  readonly effectiveClass: MethodClass
  readonly explicitAskOnly?: boolean | undefined
  readonly classifierForced?: boolean | undefined
  readonly message?: string | undefined
}

interface GuardModel {
  readonly plugin: string
  match(action: string): MatchedRow | undefined
  decision(matched: MatchedRow, input: unknown): CallDecision
  canWrap(matched: MatchedRow): boolean
  readonly active: boolean
}

const STRICT_CLASSES = new Set<MethodClass>(["send", "share", "delete", "admin", "export"])
const RESOURCES = ["*"] as const
const UNDECLARED_ITEM: MethodItem = { class: "write", accounts: "none" }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const stripMcp = (operation: string): string => (operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation)

const cleanSentence = (value: string): string => value.trim().replace(/[.\s]+$/, "")

/** The scope key shared by the forced question map and the evaluate hook. */
export function forcedScopeOf(sessionID: string | undefined, action: string, resources: readonly string[] = RESOURCES): string {
  return `${sessionID ?? ""}\u0000${action}\u0000${[...resources].sort().join("\u0000")}`
}

/** Normalise a route value against an optional manifest's actions. */
function resolveRoute(value: McpActionRouteInput, manifest: Pick<Manifest, "actions"> | undefined): McpActionRoute {
  if (typeof value !== "string") return value
  if (manifest !== undefined) {
    const action = manifest.actions.find((candidate) => candidate.id === value)
    if (action !== undefined) return { plan: action.preview, commit: action.commit }
  }
  return { guidance: cleanSentence(value) }
}

/** The process-wide registry shared by every copy of this module and every allowance helper. */
const SHARED_ALLOWANCES = Symbol.for("opencode.plugin-contract.mcp-allowances")

interface SharedAllowanceRegistry {
  readonly calls: Map<string, Map<string, number>>
}

function sharedAllowanceRegistry(): SharedAllowanceRegistry {
  const host = globalThis as Record<PropertyKey, unknown>
  const existing = host[SHARED_ALLOWANCES] as SharedAllowanceRegistry | undefined
  if (existing !== undefined) return existing
  const created: SharedAllowanceRegistry = { calls: new Map() }
  try {
    Object.defineProperty(globalThis, SHARED_ALLOWANCES, { value: created, configurable: true })
  } catch {
    host[SHARED_ALLOWANCES] = created
  }
  return created
}

function sharedAllow(callId: string, action: string): () => void {
  const calls = sharedAllowanceRegistry().calls
  const held = calls.get(callId) ?? new Map<string, number>()
  held.set(action, (held.get(action) ?? 0) + 1)
  calls.set(callId, held)
  let released = false
  return () => {
    if (released) return
    released = true
    const current = calls.get(callId)
    const count = current?.get(action)
    if (current === undefined || count === undefined) return
    if (count > 1) {
      current.set(action, count - 1)
      return
    }
    current.delete(action)
    if (current.size === 0) calls.delete(callId)
  }
}

function sharedAllows(callId: string | undefined, action: string): boolean {
  if (callId === undefined || callId === "") return false
  return sharedAllowanceRegistry().calls.get(callId)?.has(action) === true
}

/** One shared allowance over configured account aliases and raw tool routes. */
export function createMcpActionAllowance(options: McpActionAllowanceOptions): McpActionAllowance {
  const aliases = options.aliases === undefined || options.aliases.length === 0 ? ["default"] : [...options.aliases]
  const routesByAction = new Map<string, McpActionRoute>()
  const routesByTool = new Map<string, McpActionRoute>()
  const servers = aliases.map((alias) => serverOf(options.plugin, alias, aliases)).filter((server): server is { readonly ok: true; readonly value: string } => server.ok)
  for (const [key, value] of Object.entries(options.routes)) {
    const route = resolveRoute(value, options.manifest)
    routesByTool.set(key, route)
    const isFullAction = servers.some((server) => key.startsWith(`${server.value.replaceAll(".", "_")}_`))
    if (isFullAction) {
      routesByAction.set(key, route)
      continue
    }
    for (const server of servers) routesByAction.set(toolAction(server.value, key), route)
  }
  return {
    dispatch(callId, action) {
      if (callId === "" || !routesByAction.has(action)) return () => undefined
      return sharedAllow(callId, action)
    },
    allows(callId, action) {
      return sharedAllows(callId, action)
    },
    routeFor(actionOrTool) {
      return routesByAction.get(actionOrTool) ?? routesByTool.get(actionOrTool)
    },
    actions: [...routesByAction.keys()],
  }
}

const isAllowance = (value: unknown): value is McpActionAllowance =>
  typeof value === "object" && value !== null && typeof (value as McpActionAllowance).allows === "function" && typeof (value as McpActionAllowance).dispatch === "function"

function normalizeWiring(wiring: McpGuardWiring | McpActionAllowance | undefined): { allowance?: McpActionAllowance | undefined; localMachine?: boolean | undefined; classifyMcpCall?: McpCallClassifier | undefined } {
  if (wiring === undefined) return {}
  if (isAllowance(wiring)) return { allowance: wiring }
  const held = wiring as McpGuardWiring
  const allowance = held.actions === undefined ? undefined : isAllowance(held.actions) ? held.actions : createMcpActionAllowance(held.actions)
  const localMachine = held.localMachine ?? held.localMachineMcp
  return {
    ...(allowance === undefined ? {} : { allowance }),
    ...(localMachine === undefined ? {} : { localMachine }),
    ...(held.classifyMcpCall === undefined ? {} : { classifyMcpCall: held.classifyMcpCall }),
  }
}

function guardInstanceWiring(wiring: McpGuardWiringSources | undefined): McpGuardWiring | McpActionAllowance | undefined {
  return wiring?.mcpGuard ?? wiring?.mcpAllowance
}

/** Whether the explicit local-machine opt-in applies. It is never inferred from a missing `accounts` block. */
export function localMachineOf(manifest: Pick<Manifest, "plugin">, wiring: McpGuardWiringSources | undefined): boolean {
  if (typeof wiring?.localMachine === "boolean") return wiring.localMachine
  const inner = normalizeWiring(guardInstanceWiring(wiring))
  if (typeof inner.localMachine === "boolean") return inner.localMachine
  return manifest.plugin.localMachine === true
}

/** The per-call MCP classifier from the top-level register wiring or inside `mcpGuard`. */
export function classifyMcpCallOf(wiring: McpGuardWiringSources | undefined): McpCallClassifier | undefined {
  if (wiring?.classifyMcpCall !== undefined) return wiring.classifyMcpCall
  return normalizeWiring(guardInstanceWiring(wiring)).classifyMcpCall
}

/** The refusal sentence naming the matching preview and commit methods. */
function actionBackedMessage(plugin: string, tool: string, route: McpActionRoute | undefined, plans: readonly ManifestActionPlan[]): string {
  if (route?.message !== undefined && route.message.trim() !== "") return route.message.trim()
  let guidance = ""
  if (route?.guidance !== undefined) guidance = cleanSentence(route.guidance)
  else if (route?.plan !== undefined || route?.commit !== undefined) {
    guidance = [route.plan, route.commit].filter((part): part is string => part !== undefined && part !== "").join(", then ")
  } else if (plans.length > 0) {
    guidance = plans.map((plan) => `run ${plan.preview}, then ${plan.commit}`).join(", or ")
  }
  if (guidance === "") return `${plugin}'s raw MCP tool ${tool} is refused because it bypasses the declared action plan. Next step: preview the matching action, then commit its planId.`
  const sentence = /^next step:/i.test(guidance) ? `${guidance.replace(/^next step:\s*/i, "").replace(/\.$/, "")}.` : `${guidance}.`
  return `${plugin}'s raw MCP tool ${tool} is refused because it bypasses the declared action plan. Next step: ${sentence}`
}

function buildModel(
  manifest: Manifest,
  accounts: readonly AccountProfile[],
  options: McpGuardOptions,
): GuardModel {
  const plugin = manifest.plugin.name
  const normalized = normalizeWiring(options.wiring)
  const allowance = normalized.allowance
  const localMachine = options.localMachine
  const accessLevel = options.accessLevel
  const classifyMcpCall = options.classifyMcpCall
  const aliases = manifest.accounts === undefined ? ["default"] : accounts.map((account) => account.alias)
  const declaredAliases = aliases.length === 0 ? ["default"] : aliases
  const serverPlaces: { readonly alias: string; readonly server: string; readonly prefix: string }[] = []
  for (const alias of declaredAliases) {
    const server = serverOf(plugin, alias, declaredAliases)
    if (server.ok) serverPlaces.push({ alias, server: server.value, prefix: `${server.value.replaceAll(".", "_")}_` })
  }
  serverPlaces.sort((left, right) => right.prefix.length - left.prefix.length)

  const specific = new Map<string, DeclaredRow>()
  const wildcards: { readonly prefix: string; readonly row: DeclaredRow }[] = []
  for (const [method, item] of Object.entries(manifest.methods)) {
    if (!method.startsWith("mcp:")) continue
    const tool = method.slice("mcp:".length)
    for (const alias of declaredAliases) {
      const server = serverOf(plugin, alias, declaredAliases)
      if (!server.ok) continue
      const action = toolAction(server.value, tool)
      const row: DeclaredRow = { method, tool, item, alias, server: server.value }
      if (tool === "*") wildcards.push({ prefix: `${server.value.replaceAll(".", "_")}_`, row })
      else specific.set(action, row)
    }
  }

  // Operations that a spending action's commit touches (`actionSpendOps`) vs. operations that a metered or billed
  // source touches (`sourceSpendOps`), by normalized tool name. Both force a fresh ask on direct calls; only
  // `sourceSpendOps` read tools may run inside an approved outer method ask or a fenced dailyLimit background read.
  const actionSpendOps = new Set<string>()
  for (const action of manifest.actions) {
    if (!action.effects.includes("spend")) continue
    const held = manifest.methods[action.commit]
    for (const operation of held?.operations ?? []) actionSpendOps.add(normalizeToolName(stripMcp(String(operation))))
  }
  const sourceSpendOps = new Set<string>()
  for (const source of manifest.sources) {
    if (source.cost.class !== "metered" && source.cost.class !== "billed") continue
    for (const operation of source.operations ?? []) sourceSpendOps.add(normalizeToolName(stripMcp(String(operation))))
  }

  // Operations of action previews and commits: the manifest-derived action-backed raw tools and the preview and commit
  // methods each refusal names. A non-read declaration whose normalized vendor tool name matches is action-backed.
  const actionPlans = new Map<string, ManifestActionPlan[]>()
  for (const action of manifest.actions) {
    const plan: ManifestActionPlan = { preview: action.preview, commit: action.commit }
    for (const methodName of [action.preview, action.commit]) {
      const held = manifest.methods[methodName]
      for (const operation of held?.operations ?? []) {
        const bare = normalizeToolName(stripMcp(String(operation)))
        const list = actionPlans.get(bare) ?? []
        if (!list.some((entry) => entry.preview === plan.preview && entry.commit === plan.commit)) list.push(plan)
        actionPlans.set(bare, list)
      }
    }
  }

  const matchesOps = (ops: ReadonlySet<string>, item: MethodItem, toolName: string): boolean => {
    const normalized = normalizeToolName(toolName)
    return ops.has(normalized) || (item.operations ?? []).some((operation) => ops.has(normalizeToolName(stripMcp(String(operation)))))
  }

  const classifyRow = (row: DeclaredRow, toolName: string, action: string): MatchedRow => {
    const normalized = normalizeToolName(toolName)
    const toolActionName = toolAction(row.server, row.tool === "*" ? toolName : row.tool)
    const routed = allowance?.routeFor(toolName) ?? allowance?.routeFor(normalized) ?? allowance?.routeFor(toolActionName) ?? allowance?.routeFor(row.tool) ?? allowance?.routeFor(row.method)
    const plans = actionPlans.get(normalized) ?? []
    const autoActionBacked = row.item.class !== "read" && plans.length > 0
    const actionBacked = routed !== undefined || autoActionBacked
    const actionSpending = matchesOps(actionSpendOps, row.item, toolName)
    const hasActionOnlySpendOp = (row.item.operations ?? []).some((operation) => {
      const op = normalizeToolName(stripMcp(String(operation)))
      return actionSpendOps.has(op) && !sourceSpendOps.has(op)
    })
    const directSourceSpending = sourceSpendOps.has(normalized) && !hasActionOnlySpendOp
    const anySourceSpending = matchesOps(sourceSpendOps, row.item, toolName)
    return {
      row,
      toolName,
      undeclared: false,
      explicitRoute: routed,
      actionBacked,
      plans,
      spending: actionSpending || anySourceSpending,
      sourceSpending: directSourceSpending,
      actionSpending,
    }
  }

  const cache = new Map<string, MatchedRow | null>()
  const match = (action: string): MatchedRow | undefined => {
    if (cache.has(action)) return cache.get(action) ?? undefined
    const exact = specific.get(action)
    let found: DeclaredRow | undefined = exact
    let toolName = exact?.tool ?? ""
    if (found === undefined) {
      for (const wildcard of wildcards) {
        if (action.startsWith(wildcard.prefix)) {
          found = wildcard.row
          toolName = action.slice(wildcard.prefix.length)
          break
        }
      }
    }
    if (found !== undefined) {
      const result = classifyRow(found, toolName, action)
      cache.set(action, result)
      return result
    }
    for (const place of serverPlaces) {
      if (!action.startsWith(place.prefix)) continue
      const name = action.slice(place.prefix.length)
      if (name === "") continue
      const result: MatchedRow = {
        row: { method: `mcp:${name}`, tool: name, item: UNDECLARED_ITEM, alias: place.alias, server: place.server },
        toolName: name,
        undeclared: true,
        explicitRoute: undefined,
        actionBacked: false,
        plans: [],
        spending: false,
        sourceSpending: false,
        actionSpending: false,
      }
      cache.set(action, result)
      return result
    }
    cache.set(action, null)
    return undefined
  }

  const decision = (matched: MatchedRow, input: unknown): CallDecision => {
    if (matched.undeclared) {
      if (accessLevel === "read-only") {
        return { denied: true, forced: false, effectiveClass: "admin", message: `${plugin} refuses ${matched.toolName} because the plugin's access is read-only.` }
      }
      return { denied: false, forced: true, effectiveClass: "admin" }
    }
    const item = matched.row.item
    if (item.effect === "deny") return { denied: true, forced: false, effectiveClass: item.class }
    let cls = item.class
    let forcedOverride: boolean | undefined
    let classOverridden = false
    if (classifyMcpCall !== undefined) {
      const classified = classifyMcpCall(matched.toolName, input)
      if (typeof classified === "string" && (METHOD_CLASSES as readonly string[]).includes(classified)) {
        cls = classified as MethodClass
        classOverridden = cls !== item.class
      } else if (isRecord(classified)) {
        if (typeof classified["class"] === "string" && (METHOD_CLASSES as readonly string[]).includes(classified["class"])) {
          cls = classified["class"] as MethodClass
          classOverridden = cls !== item.class
        }
        if (typeof classified["forced"] === "boolean") forcedOverride = classified["forced"]
      }
    }
    const mutating = cls !== "read"
    if (accessLevel === "read-only" && mutating) {
      return { denied: true, forced: false, effectiveClass: cls, message: `${plugin} refuses ${matched.toolName} because the plugin's access is read-only.` }
    }
    const spending = matched.spending
    const localForced = cls === "send" || cls === "share" || cls === "delete" || cls === "admin" || spending
    let forced = false
    let explicitAskOnly = false
    if (matched.actionBacked || (accessLevel === "ask-changes" && mutating)) {
      forced = true
    } else if (localMachine) {
      forced = localForced
    } else {
      const strict = STRICT_CLASSES.has(cls)
      const explicitAsk = item.effect === "ask" && !classOverridden && cls !== "write"
      const baseForced = strict || spending || explicitAsk
      forced = strict || spending || (forcedOverride !== undefined ? forcedOverride : baseForced)
      explicitAskOnly = forced && !strict && !spending && explicitAsk && forcedOverride !== true
    }
    const classifierForced = forcedOverride === true
    return {
      denied: false,
      forced,
      effectiveClass: cls,
      ...(explicitAskOnly ? { explicitAskOnly: true } : {}),
      ...(classifierForced ? { classifierForced: true } : {}),
    }
  }

  const canWrap = (matched: MatchedRow): boolean => {
    if (matched.undeclared) return true
    if (matched.row.item.effect === "deny") return false
    if (classifyMcpCall !== undefined) return true
    const decided = decision(matched, {})
    return decided.forced
  }

  return { plugin, match, decision, canWrap, active: true }
}

/** Apply the required metadata in place when the host's evaluate event carries the same metadata object as its input. */
function annotateForcedMetadata(event: McpPermissionEvaluation, spending: boolean): void {
  const metadata = event.metadata
  if (metadata === undefined || typeof metadata !== "object" || Array.isArray(metadata)) return
  if (metadata["required"] === true) {
    if (spending && metadata["cost"] === undefined) {
      try {
        metadata["cost"] = "price unknown"
      } catch {
        // ignore frozen metadata
      }
    }
    return
  }
  try {
    metadata["required"] = true
    if (spending) metadata["cost"] = "price unknown"
    if (metadata["input"] === undefined) metadata["input"] = {}
    else if (!isRecord(metadata["input"]) || Object.keys(metadata["input"]).length !== 0) {
      metadata["input"] = permissionInputSummary(isRecord(metadata["input"]) ? metadata["input"] : {})
    }
  } catch {
    // A frozen metadata object cannot be changed from the evaluate hook; the transform wrapper still passes required.
  }
}

export interface McpGuardContext {
  readonly permission: {
    assert(input: {
      readonly sessionID: string
      readonly agent?: string | undefined
      readonly action: string
      readonly resources: readonly string[]
      readonly save?: readonly string[] | undefined
      readonly metadata?: Readonly<Record<string, unknown>> | undefined
      readonly source?: { readonly type: "tool"; readonly messageID: string; readonly id: string } | undefined
    }): Promise<void>
    hook(
      name: "evaluate",
      callback: (event: McpPermissionEvaluation) => void | Promise<void>,
    ): Promise<{ dispose(): Promise<void> }>
  }
  readonly tool: {
    transform(callback: (editor: unknown) => void): Promise<{ dispose(): Promise<void> }>
  }
}

interface MutableToolEntry {
  readonly id: string
  readonly name?: string
  options?: { readonly permission?: string | undefined } | undefined
  execute: (input: unknown, call: { readonly sessionID: string; readonly agent?: string | undefined; readonly messageID?: string | undefined; readonly id?: string | undefined; readonly signal?: AbortSignal | undefined }) => Promise<unknown>
}

interface ToolEditorView {
  list(): readonly MutableToolEntry[]
  update(id: string, update: (tool: MutableToolEntry) => void): void
}

/**
 * Install the shared MCP guard for one registered plugin. Returns a no-op when no declared row needs enforcement.
 */
export async function installMcpGuard(
  context: McpGuardContext,
  manifest: Manifest,
  accounts: readonly AccountProfile[],
  options: McpGuardOptions,
): Promise<{ dispose(): Promise<void> }> {
  // Keep a monotonic union of seen aliases so a failing or racing removal never opens a fail-open guard window.
  // Also track aliases known to applyAccess at setup so dynamically added accounts still enforce effect: "ask" on
  // class: "write" rows even when applyAccess has not emitted agent permission rules for the new alias yet.
  const initialAliases = new Set(
    manifest.accounts === undefined || accounts.length === 0 ? ["default"] : accounts.map((account) => account.alias),
  )
  const knownAliases = new Map<string, AccountProfile>()
  for (const account of accounts) knownAliases.set(account.alias, account)
  if (options.getAccounts !== undefined) {
    for (const account of options.getAccounts()) {
      if (!knownAliases.has(account.alias)) knownAliases.set(account.alias, account)
    }
  }
  const snapshotKey = (): string => JSON.stringify([...knownAliases.keys()].sort())
  let cachedAliases = snapshotKey()
  let cachedModel = buildModel(manifest, [...knownAliases.values()], options)
  const currentModel = (): GuardModel => {
    if (options.getAccounts === undefined) return cachedModel
    for (const account of options.getAccounts()) {
      if (!knownAliases.has(account.alias)) knownAliases.set(account.alias, account)
    }
    const nextAliases = snapshotKey()
    if (nextAliases !== cachedAliases) {
      cachedAliases = nextAliases
      cachedModel = buildModel(manifest, [...knownAliases.values()], options)
    }
    return cachedModel
  }
  if (!cachedModel.active && options.getAccounts === undefined) {
    return { async dispose() {} }
  }
  const { allowance } = normalizeWiring(options.wiring)
  const approvedCalls = new Set<string>()
  const forcedScopes = new Map<string, number>()
  const wrapped = new AsyncLocalStorage<CallDecision>()
  const wrappedTools = new WeakSet<Function>()

  const holdForced = (scope: string): void => {
    forcedScopes.set(scope, (forcedScopes.get(scope) ?? 0) + 1)
  }
  const releaseForced = (scope: string): void => {
    const open = (forcedScopes.get(scope) ?? 1) - 1
    if (open <= 0) forcedScopes.delete(scope)
    else forcedScopes.set(scope, open)
  }

  const evaluate = (event: McpPermissionEvaluation): void => {
    if (typeof event.action !== "string") return
    const model = currentModel()
    if (!model.active) return
    const matched = model.match(event.action)
    if (matched === undefined) return
    const { row } = matched
    if (row.item.effect === "deny") {
      event.effect = "deny"
      event.message = `${model.plugin} declares the MCP tool ${row.tool} denied. No allow rule can run it.`
      return
    }
    const input = isRecord(event.metadata?.["input"]) ? event.metadata["input"] : {}
    const decision = wrapped.getStore() ?? model.decision(matched, input)
    if (decision.denied) {
      event.effect = "deny"
      event.message = decision.message ?? `${model.plugin} refuses ${matched.toolName}.`
      return
    }
    if (event.effect === "deny") return
    const sourceId = event.source?.id
    if (sourceId !== undefined && (approvedCalls.has(sourceId) || sharedAllows(sourceId, event.action) || allowance?.allows(sourceId, event.action) === true)) {
      event.effect = "allow"
      return
    }
    if (
      !matched.actionBacked &&
      !matched.undeclared &&
      methodAllowanceCovers(currentMethodAllowance(), {
        plugin: model.plugin,
        sessionID: event.sessionID,
        agent: event.agent,
        account: row.alias,
        vendorToolName: matched.toolName,
        vendorClass: decision.effectiveClass,
        vendorForced: decision.forced,
        vendorExplicitAskOnly: decision.explicitAskOnly,
        vendorSpending: matched.spending,
        vendorSourceSpending: matched.sourceSpending,
        vendorActionSpending: matched.actionSpending,
        vendorClassifierForced: decision.classifierForced,
      })
    ) {
      event.effect = "allow"
      return
    }
    const scope = forcedScopeOf(event.sessionID, event.action, event.resources ?? RESOURCES)
    if (decision.forced || forcedScopes.has(scope)) {
      event.effect = "ask"
      annotateForcedMetadata(event, matched.spending)
    } else if (
      !options.localMachine &&
      !matched.undeclared &&
      !initialAliases.has(row.alias) &&
      row.item.effect === "ask" &&
      decision.effectiveClass === "write" &&
      event.effect === "allow"
    ) {
      // Dynamic accounts added at runtime (or restored before register) have no applyAccess rule yet; ask normally
      // so class: "write", effect: "ask" never runs unasked under OpenCode's default allow rules.
      event.effect = "ask"
    }
  }

  const hook = await context.permission.hook("evaluate", (event) => evaluate(event))

  const wrap = async (
    call: { readonly sessionID: string; readonly agent?: string | undefined; readonly messageID?: string | undefined; readonly id?: string | undefined },
    action: string,
    input: unknown,
    spending: boolean,
  ): Promise<void> => {
    const scope = forcedScopeOf(call.sessionID, action, RESOURCES)
    holdForced(scope)
    try {
      await context.permission.assert({
        sessionID: call.sessionID,
        ...(call.agent === undefined ? {} : { agent: call.agent }),
        action,
        resources: [...RESOURCES],
        metadata: {
          required: true,
          ...(spending ? { cost: "price unknown" } : {}),
          input: permissionInputSummary(isRecord(input) ? input : {}),
        },
        ...(call.messageID === undefined || call.id === undefined ? {} : { source: { type: "tool" as const, messageID: call.messageID, id: call.id } }),
      })
    } finally {
      releaseForced(scope)
    }
  }

  let registration: { dispose(): Promise<void> }
  try {
    registration = await context.tool.transform((raw) => {
      const model = currentModel()
      if (!model.active) return
      const editor = raw as ToolEditorView
      for (const entry of editor.list()) {
        if (entry.options?.permission !== undefined) continue
        const action = entry.id
        const matched = model.match(action)
        if (matched === undefined || !model.canWrap(matched)) continue
        editor.update(entry.id, (tool) => {
          const original = tool.execute
          if (wrappedTools.has(original)) return
          const guarded: typeof tool.execute = async (input, call) => {
            const decision = model.decision(matched, input)
            if (decision.denied) {
              throw new Error(`Permission denied: ${decision.message ?? `${model.plugin} refuses ${matched.toolName}.`}`)
            }
            if (!decision.forced) return original(input, call)
            await wrapped.run(decision, () => wrap(call, action, input, matched.spending))
            const approvedCall = `call_${randomUUID()}`
            approvedCalls.add(approvedCall)
            try {
              return await original(input, { ...call, id: approvedCall })
            } finally {
              approvedCalls.delete(approvedCall)
            }
          }
          wrappedTools.add(guarded)
          tool.execute = guarded
        })
      }
    })
  } catch (error) {
    await hook.dispose().catch(() => undefined)
    throw error
  }
  return {
    async dispose() {
      await registration.dispose().catch(() => undefined)
      await hook.dispose().catch(() => undefined)
    },
  }
}
