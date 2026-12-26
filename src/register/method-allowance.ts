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

/** The approved method whose handler is currently running. */
export interface MethodAllowanceScope {
  readonly plugin: string
  readonly method: string
  readonly sessionID: string
  readonly agent: string
  readonly messageID: string
}

const scopeStorage = new AsyncLocalStorage<MethodAllowanceScope>()

/** Run one approved handler inside its method allowance scope. */
export function runWithMethodAllowance<T>(scope: MethodAllowanceScope, run: () => Promise<T>): Promise<T> {
  return scopeStorage.run(scope, run)
}

/** The currently running approved method scope, when called from inside a handler. */
export function currentMethodAllowance(): MethodAllowanceScope | undefined {
  return scopeStorage.getStore()
}

/** True when a vendor call belongs to the currently running approved method. */
export function methodAllowanceCovers(scope: MethodAllowanceScope | undefined, call: { readonly sessionID?: string | undefined; readonly agent?: string | undefined }): boolean {
  if (scope === undefined) return false
  if (typeof call.sessionID === "string" && call.sessionID !== scope.sessionID) return false
  if (typeof call.agent === "string" && call.agent !== scope.agent) return false
  return true
}
