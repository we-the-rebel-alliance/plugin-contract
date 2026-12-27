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
import type { MethodClass } from "../manifest.ts"

/** The running method whose handler may cover inner vendor calls. */
export interface MethodAllowanceScope {
  readonly plugin: string
  readonly method: string
  readonly methodClass: MethodClass
  /** True only when a forced question ran for this very call (never merely allowed by a rule or saved Always). */
  readonly asked: boolean
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
}

interface LiveMethodAllowanceScope extends MethodAllowanceScope {
  active: boolean
}

const scopeStorage = new AsyncLocalStorage<LiveMethodAllowanceScope>()

/** Run one method handler inside its allowance scope; the scope closes as soon as the handler settles. */
export async function runWithMethodAllowance<T>(scope: MethodAllowanceScope, run: () => Promise<T>): Promise<T> {
  const live: LiveMethodAllowanceScope = { ...scope, active: true }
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
 * - the vendor tool does not spend;
 * - if a forced question ran for this call of the method, the vendor call is `read` or the method's own class;
 * - otherwise, only vendor reads that the manifest does not force are covered.
 */
export function methodAllowanceCovers(
  scope: LiveMethodAllowanceScope | undefined,
  call: {
    readonly plugin: string
    readonly sessionID?: string | undefined
    readonly agent?: string | undefined
    readonly vendorClass: MethodClass
    readonly vendorForced: boolean
    readonly vendorSpending?: boolean | undefined
  },
): boolean {
  if (scope === undefined || !scope.active) return false
  if (call.plugin !== scope.plugin) return false
  if (call.vendorSpending === true) return false
  if (typeof call.sessionID === "string" && call.sessionID !== scope.sessionID) return false
  if (typeof call.agent === "string" && call.agent !== scope.agent) return false
  if (scope.asked) return call.vendorClass === "read" || call.vendorClass === scope.methodClass
  return call.vendorClass === "read" && !call.vendorForced
}
