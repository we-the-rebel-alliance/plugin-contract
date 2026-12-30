/**
 * The default access rules a plugin's `access` option generates (contract §6).
 *
 * Every method is one rule: action `<name>.<method>` on `*`, with the effect the person's level and the method's class
 * and `effect` decide. A pass-through MCP method (`mcp:<tool>` or `mcp:*`) is one rule per account, on the MCP tool's
 * own action `<server>_<tool>`, because that is what OpenCode checks when the server's tool runs (§3, §5).
 *
 *   level       read     any other class
 *   all         allow    allow
 *   ask-changes allow    ask
 *   read-only   allow    deny
 *
 * Permissions are allowed by default (`access: "all"`), and the person adds OpenCode permission rules (or sets
 * `options.access` to `"ask-changes"` or `"read-only"`) only when they want prompts or denials. A manifest `effect` of
 * `"deny"` turns a method off at every level. The rules are inserted after each agent's base allow, in an order
 * OpenCode's last-match wins can read: a wildcard rule (`mcp:*`) comes before a specific one (`mcp:send_message`), so
 * the specific method always decides.
 */
import { DEFAULT_ALIAS, isAlias } from "../accounts/alias.ts"
import type { Checked } from "../internal/checked.ts"
import type { Manifest, MethodItem } from "../manifest.ts"
import type { PermissionRule } from "./fences.ts"

/** The three levels of the `access` option (contract §6), in the order the table lists them. */
export const ACCESS_LEVELS = ["all", "ask-changes", "read-only"] as const
export type AccessLevel = (typeof ACCESS_LEVELS)[number]

/** The level when the option is absent. */
export const DEFAULT_ACCESS: AccessLevel = "all"

/** The `access` option, or `all` when it is absent; refused when it is not one of the three levels. */
export function accessLevel(options: Readonly<Record<string, unknown>> = {}): Checked<AccessLevel> {
  const value = options["access"]
  if (value === undefined) return { ok: true, value: DEFAULT_ACCESS }
  if (typeof value === "string" && (ACCESS_LEVELS as readonly string[]).includes(value)) return { ok: true, value: value as AccessLevel }
  return { ok: false, problems: [`options.access: must be one of ${ACCESS_LEVELS.join(", ")}`] }
}

/** True for a manifest method that classifies a pass-through MCP tool (`mcp:<tool>` or `mcp:*`). */
export function isMcpMethod(method: string): boolean {
  return method.startsWith("mcp:")
}

/** The permission action of a plugin's own method (contract §3): `<name>.<method>`. */
export function methodAction(name: string, method: string): string {
  return `${name}.${method}`
}

/**
 * OpenCode 2.5.1's tool-name normalisation: every character outside letters, digits, `_` and `-` becomes `_`
 * (`core/src/tool/runtime.ts:300`; the installed core's `chunks/model-resolver-6zneq7kt.js:220-221`).
 */
export function normalizeToolName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_")
}

/**
 * The permission action of an MCP tool on `server`, exactly as OpenCode builds its effective tool name: the server is
 * the namespace with dots replaced by underscores, then `_` and the normalised tool name
 * (`core/src/tool/runtime.ts:300`). `mcp:*` keeps its wildcard: server `demo-work` yields `demo-work_*`.
 */
export function toolAction(server: string, tool: string): string {
  const namespace = server.replaceAll(".", "_")
  return tool === "*" ? `${namespace}_*` : `${namespace}_${normalizeToolName(tool)}`
}

/**
 * True for a callable that can change something: any non-`read` class, and a `commits` method even when its class is
 * `read`. Access narrowing, read-only refusal and action telemetry key off this, never class alone.
 */
export function isMutatingMethod(method: Pick<MethodItem, "class" | "commits">): boolean {
  return method.class !== "read" || method.commits !== undefined
}

/**
 * The effect a method's class, `commits` and `effect` give under `level`: `all` allows every non-denied method by
 * default, `ask-changes` asks for mutating methods, and `read-only` denies mutating methods. `effect: deny` turns the
 * method off at every level.
 */
export function effectFor(method: Pick<MethodItem, "class" | "effect" | "commits">, level: AccessLevel): PermissionRule["effect"] {
  if (method.effect === "deny") return "deny"
  return isMutatingMethod(method) ? (level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny") : "allow"
}

/** The operations of spending action commits and metered or billed sources, by bare tool name. */
function spendingOperations(manifest: Manifest): ReadonlySet<string> {
  const operations = new Set<string>()
  const add = (operation: string) => operations.add(operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation)
  for (const action of manifest.actions) {
    if (!action.effects.includes("spend")) continue
    for (const operation of manifest.methods[action.commit]?.operations ?? []) add(operation)
  }
  for (const source of manifest.sources) {
    if (source.cost.class !== "metered" && source.cost.class !== "billed") continue
    for (const operation of source.operations ?? []) add(String(operation))
  }
  return operations
}

/** True when a pass-through MCP row names a spending tool: its own name or one of its operations spends money. */
export function isMcpSpending(manifest: Manifest, method: string, item: MethodItem, operations: ReadonlySet<string> = spendingOperations(manifest)): boolean {
  if (!isMcpMethod(method)) return false
  const tool = method.slice("mcp:".length)
  if (tool !== "*" && operations.has(tool)) return true
  return (item.operations ?? []).some((operation) => operations.has(operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation))
}

/** True when a method spends money through a spending commit or a metered or billed source; a preview is free. */
export function methodSpends(manifest: Manifest, method: string, item: MethodItem, operations: ReadonlySet<string> = spendingOperations(manifest)): boolean {
  if (manifest.actions.some((action) => action.commit === method && action.effects.includes("spend"))) return true
  if (manifest.sources.some((source) => source.method === method && (source.cost.class === "metered" || source.cost.class === "billed"))) return true
  return isMcpMethod(method) && isMcpSpending(manifest, method, item, operations)
}

/** The effect one declared method gives under `level`. */
export function effectForMethod(manifest: Manifest, method: string, level: AccessLevel, _localMachineMcp: boolean = manifest.plugin.localMachine === true): PermissionRule["effect"] {
  const item = manifest.methods[method]
  if (item === undefined) return "deny"
  return effectFor(item, level)
}

/**
 * The integration or MCP server name of `alias` (§3, §5): `<name>` for `default`, `<name>-<alias>` otherwise. Refused
 * when `alias` is not one of the plugin's declared aliases, so a rule can never be derived for an account that does not
 * exist. This is the one per-alias derivation: `operationRule`, the access rules and the conformance kit all use it.
 */
export function serverOf(name: string, alias: string, aliases: readonly string[]): Checked<string> {
  if (!isAlias(alias)) return { ok: false, problems: [`"${alias}" is not an account alias: lowercase letters and digits, starting with a letter`] }
  if (!aliases.includes(alias)) return { ok: false, problems: [`the account alias "${alias}" is not one this plugin declares`] }
  return { ok: true, value: alias === DEFAULT_ALIAS ? name : `${name}-${alias}` }
}

/** The declared aliases from the plugin's options, or `default` when the plugin has no accounts option. */
export function aliasesFrom(options: Readonly<Record<string, unknown>> = {}): readonly string[] {
  const raw = options["accounts"]
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [DEFAULT_ALIAS]
  const aliases = Object.keys(raw).filter(isAlias)
  return aliases.length === 0 ? [DEFAULT_ALIAS] : aliases
}

/**
 * The rules `level` generates for `manifest`, one per method and, for pass-through MCP tools, one per alias: every
 * alias gets its own `<server>_<tool>` rule, so a rule for `work` can never reach another alias's tools.
 *
 * Wildcard rules come first and specific ones after, because OpenCode's last matching rule wins: a later `mcp:*` must
 * never override a `mcp:send_message`. Two declarations of the same action and resource keep the last manifest entry,
 * as the manifest's own order says.
 */
export function rulesFor(manifest: Manifest, level: AccessLevel, aliases: readonly string[] = [DEFAULT_ALIAS], localMachineMcp: boolean = manifest.plugin.localMachine === true): readonly PermissionRule[] {
  const name = manifest.plugin.name
  const declared = aliases.length === 0 ? [DEFAULT_ALIAS] : aliases
  const methods = Object.entries(manifest.methods)
  // `mcp:*` is a wildcard action; it goes before every specific MCP tool and every normal method.
  const ordered = [...methods].sort(([left], [right]) => Number(!left.endsWith(":*")) - Number(!right.endsWith(":*")))
  const rules: PermissionRule[] = []
  const push = (rule: PermissionRule) => {
    const existing = rules.findIndex((held) => held.action === rule.action && held.resource === rule.resource)
    if (existing !== -1) rules.splice(existing, 1)
    rules.push(rule)
  }
  for (const [method] of ordered) {
    const effect = effectForMethod(manifest, method, level, localMachineMcp)
    if (isMcpMethod(method)) {
      const tool = method.slice("mcp:".length)
      for (const alias of declared) {
        const server = serverOf(name, alias, declared)
        if (!server.ok) throw new Error(`access: ${server.problems.join("; ")}`)
        push({ action: toolAction(server.value, tool), resource: "*", effect })
      }
      continue
    }
    push({ action: methodAction(name, method), resource: "*", effect })
  }
  return rules
}
