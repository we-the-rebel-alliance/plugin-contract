/**
 * The account events `accounts` captures (principles rule 1.4, decision 0005; contract §19).
 *
 * A plugin gives the recorder each status list it reads, and the recorder appends one event for every account whose
 * state changed since the last list:
 *
 * - `account.signed_in` when an account becomes `ready`;
 * - `account.signed_out` when an account that was `ready` reports `needs_sign_in`;
 * - `account.needs_sign_in` when an account that was not `ready` reports `needs_sign_in`.
 *
 * An `error` state has no event in the catalogue; it is the call's own `plugin.refused` event or the status answer. A
 * state that repeats writes nothing, so reading status often adds no noise.
 *
 * The alias, the new state and the redacted reason are `metadata`. The owner id becomes a pseudonymous
 * `subject.person`; the owner label, the profile and every token stay out of the event. The log is the same local
 * JSON Lines log `register` writes, under the plugin's data directory unless the host gives a path. A log that cannot
 * be written never throws into the caller.
 */
import { defaultEventLogPath } from "../internal/data-path.ts"
import { pseudonym } from "../internal/pseudonym.ts"
import { secretKinds } from "../internal/secrets.ts"
import type { Manifest } from "../manifest.ts"
import { createEvent, createEventLog, type EventLog, type TelemetryEvent, type TelemetrySource } from "../telemetry.ts"
import { isAlias } from "./alias.ts"
import { redactReason, type AccountState, type AccountStatus } from "./status.ts"

/** The three account events the contract's catalogue declares. */
export type AccountEventType = "account.signed_in" | "account.signed_out" | "account.needs_sign_in"

/** The log path, and the source's version and deployment, as `register`'s telemetry wiring names them. */
export interface AccountTelemetryWiring {
  /** The JSON Lines log. Default: the plugin's data directory under the host's data root. */
  readonly path?: string | undefined
  /** The component version in the event's source. Default: `unknown`. */
  readonly version?: string | undefined
  /** The deployment in the event's source. Default: `local`. */
  readonly deployment?: string | undefined
}

/** The recorder one plugin holds: give it every status list, and it writes the changes. */
export interface AccountTelemetry {
  record(statuses: readonly AccountStatus[]): void
}

/** The most characters a caller-supplied source part may take in an event. */
const SAFE_TEXT_MAX = 128

/** A bounded, plain source part that carries no secret; a flagged value is replaced, so the event is still written. */
function safeText(value: string, fallback: string): string {
  const text = value.trim() === "" ? fallback : value
  if (secretKinds(text).length > 0) return "redacted"
  const plain = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (plain === "") return fallback
  return plain.length > SAFE_TEXT_MAX ? plain.slice(0, SAFE_TEXT_MAX) : plain
}

/** The redacted one-line reason a status carries, or undefined when it carries none or the state is ready. */
function reasonOf(status: AccountStatus): string | undefined {
  if (status.state === "ready") return undefined
  const reason = redactReason(status.reason)
  if (reason === "No reason was given.") return undefined
  return secretKinds(reason).length > 0 ? "redacted" : reason
}

/** The event a transition writes, or undefined when the state has no account event (an error) or repeats. */
function eventType(previous: AccountState | undefined, state: AccountState): AccountEventType | undefined {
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
  const source: TelemetrySource = {
    component: manifest.plugin.name,
    version: safeText(wiring?.version ?? "", "unknown"),
    deployment: safeText(wiring?.deployment ?? "", "local"),
  }
  let log: EventLog | undefined
  try {
    log = createEventLog({ path: wiring?.path ?? defaultEventLogPath(manifest.plugin.name) })
  } catch {
    log = undefined
  }
  const seen = new Map<string, AccountState>()

  return {
    record(statuses) {
      if (log === undefined) return
      for (const status of statuses) {
        if (!isAlias(status.alias)) continue
        const previous = seen.get(status.alias)
        if (previous === status.state) continue
        seen.set(status.alias, status.state)
        const type = eventType(previous, status.state)
        if (type === undefined) continue
        try {
          const reason = reasonOf(status)
          const owner = status.owner?.id
          const event: TelemetryEvent = createEvent({
            type,
            source,
            ...(typeof owner === "string" && owner.trim() !== "" ? { subject: { person: pseudonym("person", owner) } } : {}),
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
