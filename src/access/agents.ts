/**
 * Generating access into every agent's rules, and detecting an agent that lacks them (contract §6 and §11).
 *
 *   const access = await applyAccess(ctx, { manifest, options })
 *   status.unguardedAgents = unguardedAgents((await ctx.agent.list()).data, access.rules)
 *
 * OpenCode appends agent rules after the base policy and the last matching rule wins. The generated rules are inserted
 * after each agent's base allow (the first `*` on `*` with effect `allow`), so a later rule the person or an app adds
 * still decides one method, and the base allow does not override a generated `ask` or `deny`.
 *
 * `applyAccess` patches the agents that exist when the plugin loads. An agent registered later does not receive the
 * rules, because OpenCode gives a transform no event for a later agent; `unguardedAgents` names it for status when its
 * own rules are wider than the generated ones, and the plugin never patches it behind the person's back. Agent rules
 * are appended after global rules (`core/src/config/plugin/agent.ts:63-72`), so a later config `"*": "allow"` is
 * exactly the widening `unguardedAgents` reports.
 */
import type { Plugin } from "@opencode/plugin"
import { accountsOf } from "../accounts.ts"
import type { Checked } from "../internal/checked.ts"
import type { Manifest } from "../manifest.ts"
import { evaluate, matches, type PermissionRule } from "./fences.ts"
import { accessLevel, aliasesFrom, rulesFor, type AccessLevel } from "./rules.ts"

/** An agent as the transforms and status see it: its id and its ordered rules. */
export interface AgentLike {
  readonly id: string
  readonly permissions: readonly PermissionRule[]
}

/** The editor inside `ctx.agent.transform`, as this module uses it. The host's editor is wider. */
export interface AgentEditor {
  list(): readonly AgentLike[]
  update(id: string, update: (agent: { permissions: PermissionRule[] }) => void): void
}

/** The part of the plugin context access uses: the agent transform. */
export interface AccessContext {
  readonly agent: { readonly transform: (callback: (editor: AgentEditor) => void) => Promise<unknown> }
}

/**
 * The host's context is assignable to this module's: checked at compile time, so a plugin passes `ctx` as it is. The
 * `@opencode/plugin` types stay out of the published declarations (`npm run check:dist`).
 */
const hostContextIsAccessContext = (context: Pick<Plugin.Context, "agent">): AccessContext => context
void hostContextIsAccessContext

/** What access generates for one plugin. */
export interface AccessRegistration {
  /** The level the `access` option names, or `all`. */
  readonly level: AccessLevel
  /** The declared aliases the MCP rules cover, in the options' order. */
  readonly aliases: readonly string[]
  /** The generated rules, one per method (and one per alias for pass-through MCP tools). */
  readonly rules: readonly PermissionRule[]
  /** Why the rules could not be generated, one sentence each. Empty when they were. */
  readonly problems: readonly string[]
  /** Gives the transform back to OpenCode. */
  dispose(): Promise<void>
}

/** What `applyAccess` reads: the manifest and the plugin's options (which carry `access` and `accounts`). */
export interface AccessRequest {
  readonly manifest: Manifest
  readonly options?: Readonly<Record<string, unknown>> | undefined
  /** Local-machine MCP opt-out override; defaults to whether the manifest declares accounts. */
  readonly localMachineMcp?: boolean | undefined
}

function sameRule(held: PermissionRule, rule: PermissionRule): boolean {
  return held.action === rule.action && held.resource === rule.resource && held.effect === rule.effect
}

/**
 * Actions that OpenCode 2.6.7 (`permission/policy.ts`) only grants when an explicit `allow` rule names them, never
 * through `"*": "allow"`. An `allow` rule that matches any of these actions is never elided.
 */
const EXPLICIT_ACTIONS: readonly string[] = ["artifact_publish"]

function hasWildcard(pattern: string): boolean {
  return pattern.includes("*") || pattern.includes("?")
}

/**
 * Case-insensitive, dotAll, Unicode-folded OpenCode glob match (`*` and `?`), collapsing consecutive `*` to prevent
 * exponential backtracking, matching `win32`'s `i` flag (`src/manifest/schema.ts`) and OpenCode's optional trailing
 * `" *"` wildcard (`git status *` matching `git status`) so `withRules` never drops an `allow` rule that any platform
 * keeps.
 */
function wildcardIgnoreCase(pattern: string, value: string): boolean {
  const collapsed = pattern.replace(/\*+/g, "*")
  const body = collapsed.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")
  return new RegExp(`^${body}$`, "isu").test(value)
}

function matchesAnyPlatform(pattern: string, value: string): boolean {
  if (wildcardIgnoreCase(pattern, value)) return true
  if (pattern.endsWith(" *") && wildcardIgnoreCase(pattern.slice(0, -2), value)) return true
  return false
}

/**
 * True when two OpenCode glob patterns (`*` and `?`) could both match at least one common string on any platform.
 * Case-insensitive (for Windows' `i` flag), handles optional trailing `" *"`, and conservative when both contain
 * wildcards (returns true), so an `allow` rule is never dropped when an earlier rule might override it.
 */
function patternsOverlap(left: string, right: string): boolean {
  if (left === "*" || right === "*") return true
  const lw = hasWildcard(left)
  const rw = hasWildcard(right)
  if (!lw && !rw) return left.toLowerCase() === right.toLowerCase() || wildcardIgnoreCase(left, right)
  if (lw && !rw) return matchesAnyPlatform(left, right)
  if (!lw && rw) return matchesAnyPlatform(right, left)
  return true
}

function isExplicitAction(action: string): boolean {
  return EXPLICIT_ACTIONS.some((name) => action.toLowerCase() === name || matchesAnyPlatform(action, name))
}

/**
 * True when `rule` is a redundant `allow` already guaranteed by `prior`: it matches no OpenCode explicit action,
 * evaluates to `allow` under `prior`, and no non-`allow` rule in `prior` can overlap both its action and resource.
 * Preserves exact outcomes for specific resources (e.g. `work:conversations.history`, `person:*`) and never emits a
 * wildcard rule.
 */
function isRedundantAllow(prior: readonly PermissionRule[], rule: PermissionRule): boolean {
  if (rule.effect !== "allow") return false
  if (isExplicitAction(rule.action)) return false
  if (evaluate(prior, rule.action, rule.resource) !== "allow") return false
  for (const earlier of prior) {
    if (earlier.effect === "allow") continue
    if (patternsOverlap(earlier.action, rule.action) && patternsOverlap(earlier.resource, rule.resource)) {
      return false
    }
  }
  return true
}

/**
 * The rules with `additions` inserted after the base allow and before the agent's own rules. An addition the agent
 * already holds for the same action, resource and effect is not added twice. When a base `*` allow is present, a
 * mathematically redundant `allow` rule (never an explicit OpenCode action and never overlapping an earlier `ask` or
 * `deny` rule) is omitted so zero wildcards are added and runtime rule matching stays minimal.
 */
export function withRules(permissions: readonly PermissionRule[], additions: readonly PermissionRule[]): PermissionRule[] {
  const missing = additions.filter((addition) => !permissions.some((held) => sameRule(held, addition)))
  if (missing.length === 0) return [...permissions]
  const base = permissions.findIndex((rule) => rule.action === "*" && rule.resource === "*" && rule.effect === "allow")
  if (base === -1) return [...missing, ...permissions]
  const at = base + 1
  const prefix = permissions.slice(0, at)
  const suffix = permissions.slice(at)
  const kept: PermissionRule[] = []
  const keptSoFar: PermissionRule[] = [...prefix]
  for (const rule of missing) {
    if (isRedundantAllow(keptSoFar, rule)) continue
    kept.push(rule)
    keptSoFar.push(rule)
  }
  return [...prefix, ...kept, ...suffix]
}

const rank = (effect: PermissionRule["effect"]): number => (effect === "allow" ? 2 : effect === "ask" ? 1 : 0)

/** A concrete action a wildcard rule speaks about, for the last-match check: `demo-work_*` becomes `demo-work_x`. */
const concrete = (action: string): string => action.replaceAll("*", "x").replaceAll("?", "x")

/**
 * True when the agent's rules give `rule` a wider effect than it generated. OpenCode's last matching rule wins, so a
 * later `{ action: "*", resource: "*", effect: "allow" }` appended by configuration widens a generated `ask` or `deny`,
 * and a narrower rule is the person's choice and does not unguard the agent.
 *
 * An agent that holds no generated rule is judged the same way: its own rules decide from the start. An agent that
 * denies everything is narrower than the generated effect and is not named; one that allows everything is wider and is.
 */
function overridden(agent: AgentLike, rule: PermissionRule): boolean {
  const index = agent.permissions.findIndex((held) => sameRule(held, rule))
  const action = concrete(rule.action)
  if (rank(evaluate(agent.permissions, action, rule.resource)) > rank(rule.effect)) return true
  // A later rule on a specific resource can widen the generated rule for that resource even though `*` still reads the
  // generated effect. Name the agent too; a narrower later rule is the person's choice. With no generated rule, every
  // rule the agent holds is its own, so the whole list is scanned.
  const own = index === -1 ? agent.permissions : agent.permissions.slice(index + 1)
  for (const later of own) {
    if (rank(later.effect) <= rank(rule.effect)) continue
    if (later.resource === "*") continue
    if (matches(later.action, action) || matches(rule.action, concrete(later.action))) return true
  }
  return false
}

/**
 * The agent ids whose rules give a generated rule a wider effect than it asked for. An agent whose later rule widens a
 * generated `ask` or `deny` is named here, and so is an agent registered after the plugin loaded whose own rules are
 * wider; one that denies everything is not. Status reports the ids and the plugin never patches the agent.
 */
export function unguardedAgents(agents: readonly AgentLike[], rules: readonly PermissionRule[]): readonly string[] {
  return agents
    .filter((agent) => rules.some((rule) => overridden(agent, rule)))
    .map((agent) => agent.id)
    .sort()
}

/**
 * What `call.unguardedAgents()` answers: the agent ids the rules miss. A host whose agent list cannot be read is
 * unknown, never zero, so the call answers the failure as one redacted line instead of throwing.
 */
export type UnguardedAgentsResult = { readonly ok: true; readonly agents: readonly string[] } | { readonly ok: false; readonly error: string }

/** The accounts the plugin declares, in the options' order; refused when the options are not a valid accounts map. */
function aliasesOf(manifest: Manifest, options: Readonly<Record<string, unknown>>): Checked<readonly string[]> {
  if (manifest.accounts === undefined) return { ok: true, value: ["default"] }
  const plan = accountsOf(manifest, options)
  if (!plan.ok) return plan
  const aliases = plan.value.accounts.map((account) => account.alias)
  return { ok: true, value: aliases.length === 0 ? aliasesFrom(options) : aliases }
}

/**
 * Generates the rules from `access` and `methods`, then inserts them into every agent the host has. Never throws for a
 * bad option or a failing transform: the problems are returned for status, and `register` refuses to start when they
 * are not empty.
 */
export async function applyAccess(context: AccessContext, request: AccessRequest): Promise<AccessRegistration> {
  const options = request.options ?? {}
  const level = accessLevel(options)
  const aliases = aliasesOf(request.manifest, options)
  const problems: string[] = []
  if (!level.ok) problems.push(...level.problems.map((problem) => `OPTIONS_INVALID: ${problem}. Next step: set access to all, ask-changes or read-only.`))
  if (!aliases.ok) problems.push(...aliases.problems.map((problem) => `OPTIONS_INVALID: ${problem}. Next step: fix the accounts option.`))
  if (!level.ok || !aliases.ok) {
    return { level: "all", aliases: ["default"], rules: [], problems, dispose: async () => {} }
  }
  const rules = rulesFor(request.manifest, level.value, aliases.value, request.localMachineMcp)
  let registration: { dispose(): Promise<void> } | undefined
  try {
    registration = (await context.agent.transform((editor) => {
      for (const agent of editor.list()) {
        const updated = withRules(agent.permissions, rules)
        if (updated.length !== agent.permissions.length) editor.update(agent.id, (target) => void (target.permissions = updated))
      }
    })) as { dispose(): Promise<void> }
  } catch (error) {
    problems.push(`UNAVAILABLE: the access rules could not be added to the agents: ${error instanceof Error ? error.message : String(error)}. Next step: check the agent configuration and reload the plugin.`)
  }
  return {
    level: level.value,
    aliases: aliases.value,
    rules,
    problems,
    async dispose() {
      await registration?.dispose().catch(() => undefined)
    },
  }
}
