/**
 * T1.telemetry, the catalogue, audit-chain, and trace conformance check (decision 0053 §§3, 5, 10, 16).
 *
 * Reads every event written to the plugin's spool during T1 (`events.jsonl`) and verifies:
 * - contract catalogues (`plugin.*`, `account.*`, `core.*`) and any plugin-owned catalogue (`capabilities.telemetry`) validate;
 * - every spool line is valid JSON matching the CloudEvents 1.0 `<name>@<version>` envelope and catalogue (no secrets, plain subjects);
 * - every call event carries a W3C `traceparent`;
 * - every called method left its `plugin.read@1`, `plugin.plan@1`, `plugin.commit@1` or `plugin.refused@1` event;
 * - every act (`plugin.commit@1`) and refusal (`plugin.refused@1`) left a matching `audit.record@1` with a valid hash chain;
 * - every ready or `needs_sign_in` account left its `account.signed_in@1` / `account.signed_out@1` / `account.needs_sign_in@1` event.
 */
import { readFileSync } from "node:fs"
import { isAlias } from "../../accounts/alias.ts"
import type { Manifest } from "../../manifest.ts"
import {
  CONTRACT_CATALOGUES,
  isTraceparent,
  validateEvent,
  verifyAuditChain,
  type AuditRecord,
  type BrickCatalogue,
  type TelemetryEvent,
} from "../../telemetry.ts"
import { defaultEventLogPath } from "../data-path.ts"
import type { HostRun } from "../host/index.ts"
import { error, type Finding } from "./report.ts"
import { loadPluginTelemetryCatalogue } from "./static.ts"

export interface TelemetryStart {
  readonly path: string
  readonly from: number
}

function completeBytes(text: string): number {
  const last = text.lastIndexOf("\n")
  return last + 1
}

export function telemetryStart(manifest: Manifest): TelemetryStart {
  const path = defaultEventLogPath(manifest.plugin.name)
  try {
    return { path, from: completeBytes(readFileSync(path, "utf8")) }
  } catch {
    return { path, from: 0 }
  }
}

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

function expectedType(manifest: Manifest, method: string, ok: boolean): string | undefined {
  const item = manifest.methods[method]
  if (item === undefined) return undefined
  if (!ok) return "plugin.refused@1"
  if (item.plans === true) return "plugin.plan@1"
  return item.class === "read" ? "plugin.read@1" : "plugin.commit@1"
}

function methodOf(event: TelemetryEvent): string | undefined {
  const method = event.data["method"]
  return typeof method === "string" ? method : undefined
}

function accountOf(event: TelemetryEvent): string | undefined {
  const account = event.data["account"]
  return typeof account === "string" ? account : undefined
}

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
    if (found.has(key)) continue
    const outcome = call.ok ? "returned" : "was refused"
    findings.push(
      error("T1.telemetry", `the run called ${call.method}, which ${outcome}, and the log holds no ${type} event for it`, {
        path: `capabilities.methods.${call.method}`,
        fix: "Let register write every call's event, and give the plugin a writable event spool.",
      }),
    )
  }
  return findings
}

function auditCoverageFindings(manifest: Manifest, events: readonly TelemetryEvent[], principal: HostRun["principal"]): Finding[] {
  const findings: Finding[] = []
  const audits: AuditRecord[] = []
  const chains = new Map<string, AuditRecord[]>()

  for (const event of events) {
    if (event.type !== "audit.record@1") continue
    const row = event.data as unknown as AuditRecord
    audits.push(row)
    const list = chains.get(row.chain) ?? []
    list.push(row)
    chains.set(row.chain, list)
    if (principal !== undefined) {
      if (row.actor.kind !== principal.actor.kind || row.actor.id !== principal.actor.id) {
        findings.push(
          error("T1.telemetry", `audit.record@1 actor (${row.actor.kind}:${row.actor.id}) does not match the host-asserted principal (${principal.actor.kind}:${principal.actor.id})`, {
            path: "telemetry",
            fix: "Derive audit.record@1 actor strictly from the host-asserted principal on register; never let a plugin set its own actor.",
          }),
        )
      }
      const expectedKind = principal.onBehalfOf?.kind ?? null
      const expectedId = principal.onBehalfOf?.id ?? null
      const actualKind = row.on_behalf_of?.kind ?? null
      const actualId = row.on_behalf_of?.id ?? null
      if (actualKind !== expectedKind || actualId !== expectedId) {
        findings.push(
          error("T1.telemetry", `audit.record@1 on_behalf_of does not match the host-asserted principal`, {
            path: "telemetry",
            fix: "Derive audit.record@1 on_behalf_of strictly from the host-asserted principal; never set payer or on_behalf_of from plugin wiring.",
          }),
        )
      }
    }
  }

  for (const [chain, rows] of chains) {
    const verified = verifyAuditChain(rows)
    if (!verified.ok) {
      findings.push(
        error("T1.telemetry", `audit chain "${chain}" failed verification at ${verified.field}: ${verified.message}`, {
          path: "telemetry",
          fix: "Write audit.record@1 entries through register / EventLog.appendAudit so prev_hash and seq stay chained.",
        }),
      )
    }
  }

  const auditedActions = new Set(audits.map((row) => `${row.action}:${row.outcome}`))
  for (const event of events) {
    if (event.type !== "plugin.commit@1" && event.type !== "plugin.refused@1") continue
    const method = methodOf(event)
    if (method === undefined) continue
    const action = `plugin.${manifest.plugin.name}.${method}`
    if (event.type === "plugin.commit@1") {
      if (!auditedActions.has(`${action}:allowed`)) {
        findings.push(
          error("T1.telemetry", `the run committed ${method} (${event.type}) without a chained audit.record@1`, {
            path: `capabilities.methods.${method}`,
            fix: "Let register write a chained audit.record@1 for every act.",
          }),
        )
      }
    } else if (!auditedActions.has(`${action}:denied`) && !auditedActions.has(`${action}:failed`)) {
      findings.push(
        error("T1.telemetry", `the run refused ${method} (${event.type}) without a chained audit.record@1`, {
          path: `capabilities.methods.${method}`,
          fix: "Let register write a chained audit.record@1 for every refusal.",
        }),
      )
    }
  }

  return findings
}

function accountFindings(manifest: Manifest, status: unknown, events: readonly TelemetryEvent[]): Finding[] {
  if (manifest.accounts === undefined) return []
  const findings: Finding[] = []
  for (const account of statusAccounts(status)) {
    const types = new Set(events.filter((event) => accountOf(event) === account.alias).map((event) => event.type))
    if (account.state === "ready" && !types.has("account.signed_in@1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} is ready, and the run wrote no account.signed_in@1 event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so an account that becomes ready writes its sign-in event.",
        }),
      )
    }
    if (account.state === "needs_sign_in" && !types.has("account.signed_out@1") && !types.has("account.needs_sign_in@1")) {
      findings.push(
        error("T1.telemetry", `the status says ${account.alias} needs sign-in, and the run wrote no account.signed_out@1 or account.needs_sign_in@1 event for it`, {
          path: "capabilities.accounts",
          fix: "Give the status list to createAccountTelemetry(...).record, so a changed account writes its event.",
        }),
      )
    }
  }
  return findings
}

/**
 * Read the status answer, then judge every event, trace, audit record, and call of the run.
 */
export async function telemetryFindings(manifest: Manifest, run: HostRun, start: TelemetryStart, directory?: string): Promise<Finding[]> {
  const status = await run.call("status", {})
  const findings: Finding[] = []
  const catalogues: BrickCatalogue[] = [...CONTRACT_CATALOGUES]

  if (directory !== undefined) {
    const pluginCat = loadPluginTelemetryCatalogue(directory, manifest)
    findings.push(...pluginCat.findings)
    if (pluginCat.catalogue !== undefined) catalogues.push(pluginCat.catalogue)
  }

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
    const checked = validateEvent(value, catalogues)
    if (!checked.ok) {
      findings.push(
        error("T1.telemetry", `the log holds an event written during the run that does not validate: ${checked.problems.join("; ")}`, {
          path: start.path,
          fix: "Emit every event through createEvent, which takes its fields from the catalogue, and write it through createEventLog.",
        }),
      )
      continue
    }
    if (!isTraceparent(checked.value.traceparent)) {
      findings.push(
        error("T1.telemetry", `${checked.value.type} is missing a valid W3C traceparent`, {
          path: start.path,
          fix: "Include a valid W3C traceparent on every spooled CloudEvents record.",
        }),
      )
    }
    events.push(checked.value)
  }

  findings.push(...coverageFindings(manifest, run, events))
  findings.push(...auditCoverageFindings(manifest, events, run.principal))
  findings.push(...accountFindings(manifest, status.ok ? status.output : undefined, events))
  return findings
}
