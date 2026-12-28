/**
 * `access`: the default rules a plugin's `access` option generates, and the fenced session rules a grant compiles to
 * (contract §6 and §13).
 *
 *   const access = await applyAccess(ctx, { manifest, options: ctx.options })
 *   status.unguardedAgents = unguardedAgents((await ctx.agent.list()).data, access.rules)
 *
 * `rulesFor` derives one rule per method from the level and each method's `class` and `effect`: `<name>.<method>` on
 * `*`, and `<server>_<tool>` for a pass-through MCP method. `applyAccess` inserts them into every agent after its base
 * allow. An agent that appears later lacks them; `unguardedAgents` names it for status when its own rules are wider,
 * and nothing patches it.
 *
 * The grant side (`sessionRules`, `actSessionRules`, `detailRules`, `probeRules`, `statusRules`) is here because it is the same rules
 * language: a fenced session denies everything, then allows exactly one grant. `docs/reference/access.md` is the guide.
 */
export {
  ACCESS_LEVELS,
  DEFAULT_ACCESS,
  accessLevel,
  aliasesFrom,
  effectFor,
  effectForMethod,
  isMcpMethod,
  isMutatingMethod,
  methodAction,
  methodRequiresAsk,
  rulesFor,
  serverOf,
  toolAction,
  normalizeToolName,
} from "./access/rules.ts"
export type { AccessLevel } from "./access/rules.ts"
export { applyAccess, unguardedAgents, withRules } from "./access/agents.ts"
export type { AccessContext, AccessRegistration, AccessRequest, AgentEditor, AgentLike, UnguardedAgentsResult } from "./access/agents.ts"
export {
  ACCOUNT_PATTERN,
  accountProblem,
  actSessionRules,
  DENY_ALL,
  detailRules,
  evaluate,
  grantCovers,
  namespaceOf,
  operationRule,
  probeRules,
  sessionRules,
  statusRules,
} from "./access/fences.ts"
export type { ActGrant, ActPhase, Grant, PermissionRule } from "./access/fences.ts"
