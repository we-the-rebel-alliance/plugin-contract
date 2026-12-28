/**
 * Ambient allowance for the vendor calls a plugin's own approved method makes.
 *
 * `register` runs a handler after its one method gate (and after the person answered, or the person's rules allowed it)
 * inside this scope. A vendor MCP tool the handler calls through its executor carries the same session inside the
 * scope, so the shared MCP guard lets that inner call run without a second or third question. An action-backed raw write
 * still needs the commit's explicit `createMcpActionAllowance().dispatch(innerId, action)` token; this scope covers
 * ordinary vendor reads and other non-action calls the method makes.
 */
import { AsyncLocalStorage } from "node:async_hooks"
import { normalizeToolName } from "../access.ts"
import type { MethodClass } from "../manifest.ts"

const stripMcp = (operation: string): string => (operation.startsWith("mcp:") ? operation.slice("mcp:".length) : operation)

/** The running method whose handler may cover inner vendor calls. */
export interface MethodAllowanceScope {
  readonly plugin: string
  readonly method: string
  readonly methodClass: MethodClass
  /** True only when a forced question ran for this very call (never merely allowed by a rule or saved Always). */
  readonly asked: boolean
  /** True only when RPC allowed a fenced background read of a metered/billed source with a valid dailyLimit. */
  readonly fencedDailyLimitAllowed?: boolean | undefined
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
  /** Resolved account alias for the running method, when account-scoped. */
  readonly account?: string | undefined
  /** Vendor operations explicitly declared in manifest.methods[method].operations. */
  readonly methodOperations?: readonly string[] | undefined
}

interface LiveMethodAllowanceScope extends MethodAllowanceScope {
  active: boolean
  readonly declaredOperations: ReadonlySet<string>
}

const scopeStorage = new AsyncLocalStorage<LiveMethodAllowanceScope>()

/** Run one method handler inside its allowance scope; the scope closes as soon as the handler settles. */
export async function runWithMethodAllowance<T>(scope: MethodAllowanceScope, run: () => Promise<T>): Promise<T> {
  const declaredOperations = new Set<string>()
  for (const operation of scope.methodOperations ?? []) {
    declaredOperations.add(normalizeToolName(stripMcp(operation)))
  }
  const live: LiveMethodAllowanceScope = { ...scope, active: true, declaredOperations }
  try {
    return await scopeStorage.run(live, run)
  } finally {
    live.active = false
  }
}

/** The currently running method scope, when called synchronously or awaited inside its handler. */
export function currentMethodAllowance(): LiveMethodAllowanceScope | undefined {
  return scopeStorage.getStore()
}

/**
 * True only when a vendor call is covered by the currently running method scope:
 * - the handler is still running and belongs to the same plugin, session and agent;
 * - the vendor tool does not belong to a spending action's commit (`vendorActionSpending`);
 * - for a metered/billed source read tool (`vendorSpending` without `vendorActionSpending`), only when `vendorClass`
 *   is `read` AND either a forced question ran for this outer method (matching account when account-scoped) OR a
 *   fenced `dailyLimit`-covered RPC background read authorized this method (matching account and declared in its
 *   `operations`);
 * - if a forced question ran for this call of the method, the vendor call is `read` or the method's own class;
 * - otherwise, vendor reads that the manifest does not force are covered, and vendor reads forced solely by a
 *   static `effect: "ask"` are covered only when declared in this method's own `operations` on the same account.
 */
export function methodAllowanceCovers(
  scope: LiveMethodAllowanceScope | undefined,
  call: {
    readonly plugin: string
    readonly sessionID?: string | undefined
    readonly agent?: string | undefined
    readonly account?: string | undefined
    readonly vendorToolName?: string | undefined
    readonly vendorClass: MethodClass
    readonly vendorForced: boolean
    readonly vendorExplicitAskOnly?: boolean | undefined
    readonly vendorSpending?: boolean | undefined
    readonly vendorActionSpending?: boolean | undefined
  },
): boolean {
  if (scope === undefined || !scope.active) return false
  if (call.plugin !== scope.plugin) return false
  if (call.vendorActionSpending === true) return false
  if (typeof call.sessionID !== "string" || call.sessionID !== scope.sessionID) return false
  if (typeof call.agent !== "string" || call.agent !== scope.agent) return false
  if (call.vendorSpending === true) {
    if (call.vendorClass !== "read") return false
    if (scope.asked) {
      if (scope.account !== undefined && call.account !== scope.account) return false
      return true
    }
    if (scope.fencedDailyLimitAllowed !== true) return false
    if (scope.account === undefined || call.account !== scope.account) return false
    if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0) return false
    return scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)))
  }
  if (scope.asked) return call.vendorClass === "read" || call.vendorClass === scope.methodClass
  if (call.vendorClass !== "read") return false
  if (!call.vendorForced) return true
  if (call.vendorExplicitAskOnly !== true) return false
  if (scope.account === undefined || call.account !== scope.account) return false
  if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0) return false
  return scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)))
}
