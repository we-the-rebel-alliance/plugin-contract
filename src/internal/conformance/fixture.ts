/**
 * `fixtures/conformance.json`: what a plugin's own tests recorded, and the kit replays.
 *
 * The file is the plugin's evidence. It is read from the installed package beside `package.json`, never from RPC, and
 * every section is optional so a plugin can adopt the checks it can prove first:
 *
 *   plugin     the package name the fixture was recorded for
 *   accounts   the aliases, ACCOUNT_REQUIRED, ACCOUNT_UNKNOWN and a cursor another account may not use
 *   sources    per source id: events cases, probe, details, suggest, snapshot and the reasons a page check does not apply
 *   events     the bus events a recorded test emitted, and the status answer
 *   refusals   the refusals a recorded test saw, each SCOPE_MISSING with its account and shortfall
 *   grants     a host public key and the recorded grant cases (#40)
 *   rpc        the inputs T1 replays, the identifiers among them, and the calls whose non-read call was refused
 *              without an ask (LD-5)
 *   pinned     the session evidence for a pinned method (standard §0.2)
 *
 * A section a fixture omits is not silently passed: the check that needs it says so, or `record: true` turns it into a
 * warning while the fixture is being written.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { HostPrincipal } from "../../credentials.ts"
import type { RecordedAccounts } from "./accounts.ts"
import type { RecordedSource } from "../events-conformance.ts"
import type { RecordedEvents } from "./status.ts"
import type { RecordedRefusal } from "./shortfalls.ts"
import type { RecordedGrants, RecordedRpc } from "./grants.ts"

/** One recorded host-principal scenario (#218). */
export interface RecordedPrincipalCase {
  readonly label?: string | undefined
  readonly principal: HostPrincipal
}

/** One recorded project-scoped resource-token broker case (#218). */
export interface RecordedResourceTokenCase {
  readonly label?: string | undefined
  readonly request: {
    readonly audience: string
    readonly project?: string | undefined
    readonly account?: string | undefined
    readonly sessionID?: string | undefined
  }
  readonly broker: {
    readonly ok?: boolean | undefined
    readonly code?: string | undefined
    readonly status?: number | undefined
    readonly project?: string | null | undefined
    readonly projectRole?: string | undefined
    readonly expiresAt?: number | undefined
  }
  readonly expect: {
    readonly ok: boolean
    readonly code?: string | undefined
    readonly project?: string | undefined
    readonly projectRole?: string | undefined
  }
}

/** Recorded project-request cases and claim-contract expectations (#218). */
export interface RecordedResourceTokens {
  readonly claims?: {
    readonly version?: unknown
    readonly typ?: unknown
    readonly fields?: readonly unknown[] | undefined
    readonly denyUnknownFields?: unknown
  } | undefined
  readonly cases?: readonly RecordedResourceTokenCase[] | undefined
}

/** One recorded service-embedding ticket case (#218). */
export interface RecordedServiceCase {
  readonly label?: string | undefined
  readonly request: {
    readonly service: string
    /** Stable address name for the agent on the service (mapped to `ServiceTicketRequest.name`). */
    readonly agentName: string
    readonly agent: string
    readonly project?: string | undefined
    readonly scope?: string | undefined
  }
  readonly host?: {
    readonly protocol?: number | undefined
    readonly capabilities?: readonly string[] | undefined
  } | undefined
  readonly broker: {
    readonly ok?: boolean | undefined
    readonly code?: string | undefined
    readonly status?: number | undefined
    readonly service?: string | undefined
    readonly agentName?: string | undefined
    readonly agent?: string | undefined
    readonly project?: string | null | undefined
    readonly expiresAt?: number | undefined
  }
  readonly renew?: boolean | undefined
  readonly expect: {
    readonly ok: boolean
    readonly code?: string | undefined
    readonly project?: string | undefined
    readonly expiresAt?: number | undefined
  }
}

/** Recorded service declaration and ticket lifecycle cases (#218). */
export interface RecordedServiceDeclarations {
  readonly cases?: readonly RecordedServiceCase[] | undefined
}

/**
 * What proves a reversible action was undone: the exact declared undo action, an independent read method used to
 * observe the state, and non-empty before, after and restored observations. The action changed the observed state
 * (`after` differs from `before`), and the declared inverse restored it (`restored` equals `before`). A host records
 * these values from its own reads; a declaration alone proves nothing.
 */
export interface RecordedUndoProof {
  /** The exact declared `undo` action id from the reversible action. */
  readonly action: string
  /** An independent declared read method, not the action's or its undo action's preview or commit. */
  readonly observer: string
  /** Optional input passed to the observer read. */
  readonly input?: Readonly<Record<string, unknown>> | undefined
  /** The observed state before the action committed. */
  readonly before: unknown
  /** The observed state after the action committed and before its undo action. */
  readonly after: unknown
  /** The observed state after the declared undo action committed. */
  readonly restored: unknown
}

/** One recorded action: the preview it answered, the commit it ran and, when reversible, its undo proof. */
export interface RecordedAction {
  readonly id: string
  readonly preview?: { readonly answer?: unknown } | undefined
  readonly commit?: { readonly answer?: unknown } | undefined
  readonly undo?: RecordedUndoProof | undefined
}

/** The whole fixture. */
export interface Fixture {
  readonly plugin?: string | undefined
  /** The namespace text a real T1 run recorded, so static T0 can measure it without a host. */
  readonly namespace?: string | undefined
  readonly accounts?: RecordedAccounts | undefined
  readonly sources?: Readonly<Record<string, RecordedSource>> | undefined
  readonly events?: RecordedEvents | undefined
  readonly refusals?: readonly RecordedRefusal[] | undefined
  readonly actions?: readonly RecordedAction[] | undefined
  readonly grants?: RecordedGrants | undefined
  readonly rpc?: RecordedRpc | undefined
  readonly pinned?: Readonly<Record<string, unknown>> | undefined
  readonly principals?: readonly RecordedPrincipalCase[] | undefined
  readonly resourceToken?: RecordedResourceTokens | undefined
  readonly service?: RecordedServiceDeclarations | undefined
}

/** The fixture, or why it cannot be read. `absent` is not an error: a check says what it needs. */
export function readFixture(directory: string): { readonly fixture?: Fixture; readonly problem?: string } {
  let text: string
  try {
    text = readFileSync(join(directory, "fixtures", "conformance.json"), "utf8")
  } catch {
    return {}
  }
  try {
    const value = JSON.parse(text) as unknown
    if (value === null || typeof value !== "object" || Array.isArray(value)) return { problem: "fixtures/conformance.json is not an object" }
    return { fixture: value as Fixture }
  } catch (cause) {
    return { problem: `fixtures/conformance.json is not JSON: ${cause instanceof Error ? cause.message : String(cause)}` }
  }
}
