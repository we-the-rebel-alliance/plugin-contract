/**
 * Recorded actions (contract §8, §16): a preview answers a preview and writes nothing; the commit is a different
 * method. The declaration checks prove the second from the manifest; this module checks what the plugin recorded.
 *
 * A preview's answer is `{ output, reaches?, changes?, cost?, trust }`; `trust` is always `"untrusted"`, and the answer
 * carries nothing a commit's answer would. A recorded commit is the plugin's own receipt; the kit asks that both were
 * recorded for every non-local action. Every reversible action, including a `local` one, also needs an undo proof:
 * the exact declared inverse action, an independent read that observed the state, and non-empty before, after and
 * restored observations where the action changed the state and its inverse restored it.
 */
import { canonicalJson } from "../../manifest/canonical.ts"
import type { Manifest } from "../../manifest.ts"
import type { RecordedAction, RecordedUndoProof } from "./fixture.ts"
import { error, warning, type Finding } from "./report.ts"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const PREVIEW_KEYS = ["output", "reaches", "changes", "cost", "trust"]
const UNDO_KEYS = ["action", "observer", "input", "before", "after", "restored"]

/** Canonical non-empty JSON evidence, or undefined when the value cannot be meaningful evidence. */
function evidence(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === "string") {
    if (value.trim().length === 0) return undefined
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) return undefined
  } else if (typeof value === "boolean") {
    // A boolean is meaningful evidence for a flag.
  } else if (Array.isArray(value)) {
    if (value.length === 0) return undefined
  } else if (plain(value)) {
    if (Object.keys(value).length === 0) return undefined
  } else return undefined
  try {
    return canonicalJson(value)
  } catch {
    return undefined
  }
}

/** Why one recorded undo proof does not prove restoration, or none when it does. */
function undoProofFindings(manifest: Manifest, action: Manifest["actions"][number], proof: RecordedUndoProof | Record<string, unknown>): Finding[] {
  const findings: Finding[] = []
  const path = "fixtures/conformance.json"
  const fail = (message: string, fix?: string): void => {
    findings.push(error("actions.undo", message, { path, ...(fix === undefined ? {} : { fix }) }))
  }
  if (!plain(proof)) {
    fail(`${action.id}'s undo proof is not an object`, `Record { "action", "observer", "before", "after", "restored" } for ${action.id}.`)
    return findings
  }
  const record = proof as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (!UNDO_KEYS.includes(key)) fail(`${action.id}'s undo proof carries ${key}, which is not one of ${UNDO_KEYS.join(", ")}`)
  }
  const declaredUndo = action.undo
  if (typeof declaredUndo !== "string" || !manifest.actions.some((other) => other.id === declaredUndo)) {
    fail(`${action.id} declares no declared undo action to bind its proof to`, `Declare undo as another action id on ${action.id}.`)
  } else if (record["action"] !== declaredUndo) {
    fail(
      `${action.id}'s undo proof names ${typeof record["action"] === "string" ? `"${record["action"]}"` : "no action"}, and its declared undo action is "${declaredUndo}"`,
      `Record the proof against ${declaredUndo}, the action's declared undo action.`,
    )
  } else if (declaredUndo === action.id) {
    fail(`${action.id}'s undo proof names itself, not another action`, `Declare a separate undo action for ${action.id}.`)
  }
  const observer = record["observer"]
  if (typeof observer !== "string" || observer.length === 0) {
    fail(`${action.id}'s undo proof names no observer read method`, "Name a declared read method that observed the state independently.")
  } else {
    const undoAction = typeof declaredUndo === "string" ? manifest.actions.find((other) => other.id === declaredUndo) : undefined
    const excluded = new Set(
      [action.preview, action.commit, undoAction?.preview, undoAction?.commit].filter((name): name is string => typeof name === "string"),
    )
    const method = Object.hasOwn(manifest.methods, observer) ? manifest.methods[observer] : undefined
    if (observer.startsWith("mcp:") || method === undefined) {
      fail(`${action.id}'s undo proof observer "${observer}" is not a declared callable read method`, "Name an own declared method that observes the restored state through a read.")
    } else if (method.class !== "read" || method.plans === true || method.commits !== undefined) {
      fail(`${action.id}'s undo proof observer "${observer}" is not a plain read method`, "Use a read method with no plan and no commit for the independent observation.")
    } else if (excluded.has(observer)) {
      fail(`${action.id}'s undo proof observer "${observer}" is one of the action's own methods, not an independent observation`, "Observe the state through a separate declared read method.")
    }
  }
  if (record["input"] !== undefined && !plain(record["input"])) {
    fail(`${action.id}'s undo proof input must be an object when present`, "Pass the observer's input as an object, or omit it.")
  }
  const observations = new Map<string, string>()
  for (const field of ["before", "after", "restored"] as const) {
    if (!Object.hasOwn(record, field)) {
      fail(`${action.id}'s undo proof has no ${field} observation`, "Record non-empty JSON evidence observed before the action, after the action and after its declared undo action.")
      continue
    }
    const text = evidence(record[field])
    if (text === undefined) fail(`${action.id}'s undo proof ${field} observation is not non-empty JSON evidence`, "Record the state the observer actually answered; empty or absent values prove nothing.")
    else observations.set(field, text)
  }
  if (observations.size === 3) {
    const before = observations.get("before")!
    const after = observations.get("after")!
    const restored = observations.get("restored")!
    if (after === before) fail(`${action.id}'s undo proof observed no change after the action commit: after equals before`, "Observe the committed change before testing the undo action.")
    if (restored !== before) fail(`${action.id}'s undo proof observations after the undo action do not equal the state before the action`, "Run the exact declared undo action and observe the restored state independently.")
  }
  return findings
}

/** Every recorded action finding. */
export function actionFindings(manifest: Manifest, recorded: readonly RecordedAction[] | undefined, options: { readonly record?: boolean | undefined } = {}): Finding[] {
  const findings: Finding[] = []
  const byId = new Map((recorded ?? []).map((entry) => [entry.id, entry]))
  for (const entry of recorded ?? []) {
    if (manifest.actions.some((action) => action.id === entry.id)) continue
    findings.push(error("actions.declared", `the fixture records the action ${entry.id}, which capabilities.actions does not declare`, { path: "fixtures/conformance.json" }))
  }
  for (const action of manifest.actions) {
    const recording = byId.get(action.id)
    if (action.reversible) {
      if (recording?.undo === undefined) {
        findings.push(
          options.record === true
            ? warning("actions.recorded", `${action.id} records no undo proof yet`, { path: "fixtures/conformance.json" })
            : error("actions.undo", `${action.id} is reversible and records no undo proof of its declared undo action ${action.undo ?? "(none)"}`, {
                path: "fixtures/conformance.json",
                fix: "Record the action and its declared undo action with an independent before, after and restored observation.",
              }),
        )
      } else {
        findings.push(...undoProofFindings(manifest, action, recording.undo))
      }
    } else if (recording?.undo !== undefined) {
      findings.push(error("actions.undo", `${action.id} records an undo proof and is not reversible`, { path: "fixtures/conformance.json" }))
    }
    if (action.effects.includes("local")) continue
    if (recording?.preview?.answer === undefined) {
      findings.push(
        options.record === true
          ? warning("actions.recorded", `${action.id} records no preview yet`, { path: "fixtures/conformance.json" })
          : error("actions.recorded", `${action.id} records no preview, so nothing shows what its preview answers`, {
              path: "fixtures/conformance.json",
              fix: "Record the preview and the commit with plugin-kit record.",
            }),
      )
      continue
    }
    const answer = recording.preview.answer
    if (!plain(answer)) {
      findings.push(error("actions.preview", `${action.id}'s preview answer is not an object`, { path: "fixtures/conformance.json" }))
      continue
    }
    for (const key of Object.keys(answer)) if (!PREVIEW_KEYS.includes(key)) findings.push(error("actions.preview", `${action.id}'s preview carries ${key}, which §8 does not define`, { path: "fixtures/conformance.json" }))
    if (!Object.hasOwn(answer, "output")) findings.push(error("actions.preview", `${action.id}'s preview carries no output`, { path: "fixtures/conformance.json" }))
    if (answer["trust"] !== "untrusted") findings.push(error("actions.preview", `${action.id}'s preview trust must be "untrusted"`, { path: "fixtures/conformance.json" }))
    if (recording.commit?.answer === undefined) {
      findings.push(
        options.record === true
          ? warning("actions.recorded", `${action.id} records no commit yet`, { path: "fixtures/conformance.json" })
          : error("actions.recorded", `${action.id} records no commit, so the confirm-then-commit flow is not proven`, { path: "fixtures/conformance.json" }),
      )
    }
  }
  return findings
}
