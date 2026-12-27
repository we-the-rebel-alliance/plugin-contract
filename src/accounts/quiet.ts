/**
 * Quiet-until-connected helpers so plugins with no connected account register no skills or prompt lines, keeping cold
 * start, memory and per-question prompt overhead near zero when many plugins are installed.
 */
import type { AccountStatus } from "./status.ts"

/**
 * True when at least one account is in the `ready` state.
 *
 * Plugins should gate skill and prompt registrations on this check so disconnected plugins add no skills or prompt
 * lines.
 */
export function hasConnectedAccount(accounts: readonly Pick<AccountStatus, "state">[]): boolean {
  return accounts.some((account) => account.state === "ready")
}

export interface QuietSurfaceOptions {
  /** Initial connection state. When false, `register` is not called until `setConnected(true)`. */
  readonly connected: boolean
  /**
   * Register the plugin's skills or prompt contributions, returning an optional disposer invoked when the plugin
   * disconnects or the surface is disposed. Do not call `setConnected` or `dispose` re-entrantly from inside
   * `register` or its returned disposer.
   */
  readonly register: () => Promise<(() => Promise<void> | void) | void> | (() => Promise<void> | void) | void
}

export interface QuietSurface {
  /** True while the optional surface is currently registered. */
  readonly active: boolean
  /**
   * Transition the surface to match the current connection state. Serialised so concurrent calls never double-register
   * or leave a stale registration behind.
   */
  setConnected(connected: boolean): Promise<void>
  /** Dispose any active registration and prevent future activation. */
  dispose(): Promise<void>
}

async function safeDispose(stop: (() => Promise<void> | void) | undefined): Promise<void> {
  if (stop === undefined) return
  try {
    await stop()
  } catch {
    // Disposer failures must not crash disconnect or shutdown teardown.
  }
}

/**
 * Manage optional skills or prompt lines that stay unregistered until at least one account is connected.
 */
export async function createQuietSurface(options: QuietSurfaceOptions): Promise<QuietSurface> {
  if (typeof options.register !== "function") {
    throw new TypeError("createQuietSurface: register must be a function")
  }
  let active = false
  let disposed = false
  let teardown: (() => Promise<void> | void) | undefined
  let queue: Promise<void> = Promise.resolve()

  const apply = async (connected: boolean): Promise<void> => {
    if (disposed) return
    if (connected && !active) {
      const result = await options.register()
      if (disposed) {
        if (typeof result === "function") await safeDispose(result)
        return
      }
      teardown = typeof result === "function" ? result : undefined
      active = true
      return
    }
    if (!connected && active) {
      const stop = teardown
      teardown = undefined
      active = false
      await safeDispose(stop)
    }
  }

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  if (options.connected) {
    await enqueue(() => apply(true))
  }

  return {
    get active(): boolean {
      return active
    },
    setConnected(connected: boolean): Promise<void> {
      return enqueue(() => apply(Boolean(connected)))
    },
    dispose(): Promise<void> {
      return enqueue(async () => {
        if (disposed) return
        disposed = true
        const stop = teardown
        teardown = undefined
        active = false
        await safeDispose(stop)
      })
    },
  }
}
