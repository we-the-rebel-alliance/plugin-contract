/**
 * The account events `accounts` captures (decision 0053 §§3, 16).
 *
 * A plugin gives the recorder each status list it reads, and the recorder appends one CloudEvent (`account.*@1`) for
 * every account whose state changed since the last list:
 *
 * - `account.signed_in@1` when an account becomes `ready`;
 * - `account.signed_out@1` when an account that was `ready` reports `needs_sign_in`;
 * - `account.needs_sign_in@1` when an account that was not `ready` reports `needs_sign_in`.
 *
 * The alias (`account`), the new `state` and the redacted `reason` are in `data`. When `status.owner?.id` is present,
 * it is sent as plain `subjects.acct` so the collector keys it like every other sender; the plugin never hashes ids.
 */
import { defaultEventLogPath } from "../internal/data-path.ts"
import { secretKinds } from "../internal/secrets.ts"
import type { Manifest } from "../manifest.ts"
import {
  createEvent,
  createEventLog,
  isTraceparent,
  isTracestate,
  startTraceparent,
  type EventLog,
  type TelemetryEvent,
  type TelemetrySource,
} from "../telemetry.ts"
import { isAlias } from "./alias.ts"
import { redactReason, type AccountState, type AccountStatus } from "./status.ts"

/** The three account events the contract's catalogue declares. */
export type AccountEventType = "account.signed_in" | "account.signed_out" | "account.needs_sign_in"

/** Optional trace context carried by an account status transition call. */
export interface AccountTelemetryTrace {
  readonly traceparent?: string | undefined
  readonly tracestate?: string | undefined
}

/** The log path, and the source's version and deployment, as `register`'s telemetry wiring names them. */
export interface AccountTelemetryWiring {
  /** The JSON Lines log. Default: the plugin's data directory under the host's data root. */
  readonly path?: string | undefined
  /** The component version in the event's source. Default: `unknown`. */
  readonly version?: string | undefined
  /** The deployment in the event's source, when explicitly configured. */
  readonly deployment?: string | undefined
}

/** The recorder one plugin holds: give it every status list, and it writes the changes. */
export interface AccountTelemetry {
  record(statuses: readonly AccountStatus[], trace?: AccountTelemetryTrace): void
}

const SAFE_TEXT_MAX = 128

function safeText(value: string, fallback: string): string {
  const text = value.trim() === "" ? fallback : value
  if (secretKinds(text).length > 0) return "redacted"
  const plain = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (plain === "") return fallback
  return plain.length > SAFE_TEXT_MAX ? plain.slice(0, SAFE_TEXT_MAX) : plain
}

function reasonOf(status: AccountStatus): string | undefined {
  if (status.state === "ready") return undefined
  const reason = redactReason(status.reason)
  if (reason === "No reason was given.") return undefined
  return secretKinds(reason).length > 0 ? "redacted" : reason
}

function eventNameOf(previous: AccountState | undefined, state: AccountState): AccountEventType | undefined {
  if (state === "ready") return previous === "ready" ? undefined : "account.signed_in"
  if (state === "needs_sign_in") {
    if (previous === "needs_sign_in") return undefined
    return previous === "ready" ? "account.signed_out" : "account.needs_sign_in"
  }
  return undefined
}

/**
 * Build the account recorder for one plugin. The log is created once; a path it cannot use leaves account telemetry
 * off, and no status answer fails because of it.
 */
export function createAccountTelemetry(manifest: Manifest, wiring?: AccountTelemetryWiring): AccountTelemetry {
  const deployment = wiring?.deployment !== undefined && wiring.deployment.trim() !== "" ? safeText(wiring.deployment, "") : undefined
  const source: TelemetrySource = {
    component: manifest.plugin.name,
    version: safeText(wiring?.version ?? "", "unknown"),
    ...(deployment === undefined || deployment === "" ? {} : { deployment }),
  }
  let log: EventLog | undefined
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(manifest.plugin.name) })
  } catch {
    log = undefined
  }
  const seen = new Map<string, AccountState>()

  return {
    record(statuses, trace) {
      if (log === undefined) return
      const traceparent = trace?.traceparent !== undefined && isTraceparent(trace.traceparent) ? trace.traceparent : startTraceparent()
      const tracestate = trace?.traceparent !== undefined && isTraceparent(trace.traceparent) && trace?.tracestate !== undefined && isTracestate(trace.tracestate) ? trace.tracestate : undefined
      for (const status of statuses) {
        if (!isAlias(status.alias)) continue
        if (status.state === "error") continue
        const previous = seen.get(status.alias)
        if (previous === status.state) continue
        seen.set(status.alias, status.state)
        const type = eventNameOf(previous, status.state)
        if (type === undefined) continue
        try {
          const reason = reasonOf(status)
          const owner = status.owner?.id
          const event: TelemetryEvent = createEvent({
            type,
            version: 1,
            source,
            ...(typeof owner === "string" && owner.trim() !== "" ? { subjects: { acct: owner.trim() } } : {}),
            ...(traceparent === undefined ? {} : { traceparent }),
            ...(tracestate === undefined ? {} : { tracestate }),
            fields: {
              account: status.alias,
              state: status.state,
              ...(reason === undefined ? {} : { reason }),
            },
          })
          log.append(event)
        } catch {
          // A malformed or secret-bearing event is not captured, and the status answer is unchanged.
        }
      }
    },
  }
}
