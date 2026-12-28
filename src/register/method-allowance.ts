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
  /**
   * Normalized or raw operations declared on the fenced dailyLimit-covered source whose background RPC read authorized
   * this call. Present (possibly empty) only when RPC authorized a metered/billed source with a valid dailyLimit.
   */
  readonly fencedSourceOperations?: readonly string[] | undefined
  /** True when the plugin declares `manifest.accounts`. */
  readonly hasAccounts?: boolean | undefined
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
  readonly fencedOperations?: ReadonlySet<string> | undefined
}

const scopeStorage = new AsyncLocalStorage<LiveMethodAllowanceScope>()

/** Run one method handler inside its allowance scope; the scope closes as soon as the handler settles. */
export async function runWithMethodAllowance<T>(scope: MethodAllowanceScope, run: () => Promise<T>): Promise<T> {
  const declaredOperations = new Set<string>()
  for (const operation of scope.methodOperations ?? []) {
    declaredOperations.add(normalizeToolName(stripMcp(operation)))
  }
  let fencedOperations: Set<string> | undefined
  if (scope.fencedSourceOperations !== undefined) {
    fencedOperations = new Set<string>()
    for (const operation of scope.fencedSourceOperations) {
      fencedOperations.add(normalizeToolName(stripMcp(operation)))
    }
  }
  const live: LiveMethodAllowanceScope = {
    ...scope,
    active: true,
    declaredOperations,
    ...(fencedOperations === undefined ? {} : { fencedOperations }),
  }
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
 * - the vendor tool does not belong to a spending action's commit (`vendorActionSpending`), except when it is ALSO
 *   declared directly on a metered/billed source (`vendorSourceSpending === true`), is `read`-class and not explicitly
 *   forced by `classifyMcpCall`, runs inside either an outer `read` method (`scope.methodClass === "read"`) or a
 *   freshly asked call (`scope.asked === true`), and is explicitly declared in `scope.declaredOperations`;
 * - for a metered/billed source read tool (`vendorSpending`), only when `vendorClass` is `read`, `classifyMcpCall`
 *   did not explicitly force it (`vendorClassifierForced !== true`), AND either:
 *   - a forced question ran for this outer method (matching account; on account-scoped plugins an `accounts: "none"`
 *     method with `account: undefined` is refused), OR
 *   - a fenced `dailyLimit`-covered RPC background read authorized this method (matching account and declared in BOTH
 *     the method's `operations` AND the matched source's `operations`);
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
    readonly vendorSourceSpending?: boolean | undefined
    readonly vendorActionSpending?: boolean | undefined
    readonly vendorClassifierForced?: boolean | undefined
  },
): boolean {
  if (scope === undefined || !scope.active) return false
  if (call.plugin !== scope.plugin) return false
  if (typeof call.sessionID !== "string" || call.sessionID !== scope.sessionID) return false
  if (typeof call.agent !== "string" || call.agent !== scope.agent) return false
  if (call.vendorActionSpending === true) {
    if (
      call.vendorSourceSpending !== true ||
      (scope.methodClass !== "read" && !scope.asked) ||
      call.vendorClass !== "read" ||
      call.vendorClassifierForced === true ||
      typeof call.vendorToolName !== "string" ||
      scope.declaredOperations.size === 0 ||
      !scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)))
    ) {
      return false
    }
  }
  if (call.vendorSpending === true || call.vendorActionSpending === true) {
    if (call.vendorClass !== "read" || call.vendorClassifierForced === true) return false
    if (scope.asked) {
      if (scope.hasAccounts !== false) {
        if (scope.account === undefined || call.account !== scope.account) return false
      } else if (scope.account !== undefined && call.account !== scope.account) {
        return false
      }
      return true
    }
    if (scope.fencedOperations === undefined) return false
    if (scope.account === undefined || call.account !== scope.account) return false
    if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0 || scope.fencedOperations.size === 0) return false
    const normalizedVendor = normalizeToolName(stripMcp(call.vendorToolName))
    return scope.declaredOperations.has(normalizedVendor) && scope.fencedOperations.has(normalizedVendor)
  }
  if (scope.asked) return call.vendorClass === "read" || call.vendorClass === scope.methodClass
  if (call.vendorClass !== "read") return false
  if (!call.vendorForced) return true
  if (call.vendorExplicitAskOnly !== true) return false
  if (scope.account === undefined || call.account !== scope.account) return false
  if (typeof call.vendorToolName !== "string" || scope.declaredOperations.size === 0) return false
  return scope.declaredOperations.has(normalizeToolName(stripMcp(call.vendorToolName)))
}
