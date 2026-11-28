/**
 * T1.telemetry, the catalogue test of decision 0005 (contract §16 and §19).
 *
 * The check reads what the plugin appended to its local event log while T1 ran it, and refuses:
 *
 * - an event that does not validate against the contract's catalogue, including an unknown type, a field with no class,
 *   a malformed trace and any value the secret screen flags;
 * - a method the run called that left no event of its call type (`plugin.read`, `plugin.plan`, `plugin.commit` or
 *   `plugin.refused`);
 * - an account the live status answer says is ready without an `account.signed_in` event, or that needs sign-in without
 *   its sign-out or needs-sign-in event;
 * - a line that is not JSON.
 *
 * The log is the default `register` and `accounts` path for the plugin: `$XDG_DATA_HOME/opencode/plugin-data/<name>/events.jsonl`,
 * or `~/.local/share/...` when `XDG_DATA_HOME` is unset. The bytes a previous run wrote are the start, so a run is
 * judged by its own events. A plugin that hard-codes another path cannot be checked and fails every call it makes.
 */
import { readFileSync } from "node:fs"
import { isAlias } from "../../accounts/alias.ts"
import type { Manifest } from "../../manifest.ts"
import { validateEvent, type TelemetryEvent } from "../../telemetry.ts"
import { defaultEventLogPath } from "../data-path.ts"
import type { HostRun } from "../host/index.ts"
import { error, type Finding } from "./report.ts"

/** Where the run's log starts: its path, and the bytes of complete lines already written. */
export interface TelemetryStart {
  readonly path: string
  readonly from: number
}

/** The length of the complete lines in a log, so a torn tail is not read twice. */
function completeBytes(text: string): number {
  const last = text.lastIndexOf("\n")
  return last + 1
}

/** The default log's position before the run. A log that does not exist starts at zero. */
export function telemetryStart(manifest: Manifest): TelemetryStart {
  const path = defaultEventLogPath(manifest.plugin.name)
  try {
    return { path, from: completeBytes(readFileSync(path, "utf8")) }
  } catch {
    return { path, from: 0 }
  }
}

/** The lines appended since `from`; a file that is shorter is read from its start. */
function appended(path: string, from: number): readonly string[] {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return []
  }
  return text
    .slice(from <= text.length ? from : 0)
    .split("\n")
    .filter((line) => line.trim() !== "")
}

/** The event type a call must leave: its outcome, or its success kind. */
function expectedType(manifest: Manifest, method: string, ok: boolean): string | undefined {
  const item = manifest.methods[method]
  if (item === undefined) return undefined
  if (!ok) return "plugin.refused"
  if (item.plans === true) return "plugin.plan"
  return item.class === "read" ? "plugin.read" : "plugin.commit"
}

/** The method one catalogue event names, when it names one. */
function methodOf(event: TelemetryEvent): string | undefined {
  const method = event.data["method"]?.value
  return typeof method === "string" ? method : undefined
}

/** The account one catalogue event names, when it names one. */
function accountOf(event: TelemetryEvent): string | undefined {
  const account = event.data["account"]?.value
  return typeof account === "string" ? account : undefined
}

/** The live status answer's aliases and states, when it is the status shape; an error state has no account event. */
function statusAccounts(answer: unknown): readonly { readonly alias: string; readonly state: "ready" | "needs_sign_in" }[] {
  if (typeof answer !== "object" || answer === null) return []
  const accounts = (answer as { readonly accounts?: unknown }).accounts
  if (!Array.isArray(accounts)) return []
  return accounts.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return []
    const alias = (entry as { readonly alias?: unknown }).alias
    const state = (entry as { readonly state?: unknown }).state
    if (typeof alias !== "string" || !isAlias(alias)) return []
    return state === "ready" || state === "needs_sign_in" ? [{ alias, state }] : []
  })
}

/** One finding per method and call type, even when the run called the method more than once. */
function coverageFindings(manifest: Manifest, run: HostRun, events: readonly TelemetryEvent[]): Finding[] {
  const found = new Set<string>()
  for (const event of events) {
    const method = methodOf(event)
    if (method !== undefined) found.add(`${method}:${event.type}`)
  }
  const findings: Finding[] = []
  const judged = new Set<string>()
  for (const call of run.calls) {
    const type = expectedType(manifest, call.method, call.ok)
    if (type === undefined) continue
    const key = `${call.method}:${type}`
    if (judged.has(key)) continue
    judged.add(key)
    if (found.has(`${call.method}:${type}.v1`)) continue
    const outcome = call.ok ? "returned" : `was refused (${call.code ?? "unknown"})`
    findings.push(
      error("T1.telemetry", `the run called ${call.method}, which ${outcome}, and the log holds no ${type}.v1 event for it`, {
        path: `capabilities.methods.${call.method}`,
        fix: "Let register write every call's event, and give the plugin a writable event log.",
      }),
    )
  }
  return findings
}

/** A ready account left its sign-in event, and an account that needs sign-in left its own. */
function accountFindings(manifest: Manifest, status: unknown, events: readonly TelemetryEvent[]): Finding[] {
  if (manifest.accounts === undefined) return []
  const findings: Finding[] = []
  for (const account of statusAccounts(status)) {
    const types = new Set(events.filter((event) => accountOf(event) === account.alias).map((event) => event.type))
    if (account.state === "ready" && !types.has("account.signed_in.v1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} is ready, and the run wrote no account.signed_in event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so an account that becomes ready writes its sign-in event.",
        }),
      )
    }
    if (account.state === "needs_sign_in" && !types.has("account.signed_out.v1") && !types.has("account.needs_sign_in.v1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} needs sign-in, and the run wrote no account.signed_out or account.needs_sign_in event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so a changed account writes its event.",
        }),
      )
    }
  }
  return findings
}

/**
 * Read the status answer, then judge every event and every call of the run.
 *
 * The status read is part of the check: it is the live account state, and it is itself a read whose event the run must
 * write. A plugin with no status method is already refused by the manifest's own schema.
 */
export async function telemetryFindings(manifest: Manifest, run: HostRun, start: TelemetryStart): Promise<Finding[]> {
  const status = await run.call("status", {})
  const findings: Finding[] = []
  const events: TelemetryEvent[] = []

  for (const line of appended(start.path, start.from)) {
    let value: unknown
    try {
      value = JSON.parse(line)
    } catch {
      findings.push(
        error("T1.telemetry", "the event log holds a line written during the run that is not JSON", {
          path: start.path,
          fix: "Write events through createEventLog, which validates and screens each event before it appends.",
        }),
      )
      continue
    }
    const checked = validateEvent(value)
    if (!checked.ok) {
      findings.push(
        error("T1.telemetry", `the log holds an event written during the run that does not validate: ${checked.problems.join("; ")}`, {
          path: start.path,
          fix: "Emit every event through createEvent, which takes its fields and classes from the contract's catalogue, and write it through createEventLog.",
        }),
      )
      continue
    }
    events.push(checked.value)
  }

  findings.push(...coverageFindings(manifest, run, events))
  findings.push(...accountFindings(manifest, status.ok ? status.output : undefined, events))
  return findings
}
