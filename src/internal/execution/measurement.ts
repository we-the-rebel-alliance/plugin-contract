/**
 * Trusted host measurement for spending executions (contract §8, C3).
 *
 * A handler's output is untrusted and never cost authority. The host capability independently measures every provider
 * call for one exact authenticated execution, binds the measurement to the execution's plan, binding, approved bound
 * and ceiling, and returns complete exactly summed call amounts in whole USD micros. Missing, incomplete, ambiguous,
 * stale or mismatched measurements never mark an execution succeeded.
 */
import { parseMeasuredAmountMicros, type CostRefusal, type UsdMicros } from "./cost.ts"

/** Request for the host's independent measurement of one exact spending execution. */
export interface HostMeasurementRequest {
  readonly phase: "preflight" | "result"
  readonly executionId: string
  readonly planId: string
  readonly bindingDigest: string
  readonly planDigest: string
  readonly previewDigest: string
  readonly approvedCostMicros: UsdMicros
  readonly maxCostUsdMicros: UsdMicros
  readonly attempt: string
  readonly epoch: number
  readonly package: string
  readonly manifest: string
  readonly action?: string | undefined
  readonly capability: string
  readonly consumer: string
  readonly account: string
}

/** One complete provider call measurement supplied by the trusted host. */
export interface HostMeasurementCall {
  readonly id: string
  readonly complete: true
  readonly usage: unknown
}

/** The host's complete, exactly summed measurement for one exact execution. */
export interface HostExecutionMeasurement {
  readonly executionId: string
  readonly planId: string
  readonly bindingDigest: string
  readonly planDigest: string
  readonly previewDigest: string
  readonly approvedCostMicros: UsdMicros
  readonly maxCostUsdMicros: UsdMicros
  readonly attempt: string
  readonly epoch: number
  readonly package: string
  readonly manifest: string
  readonly action?: string | undefined
  readonly capability: string
  readonly consumer: string
  readonly account: string
  readonly complete: true
  readonly calls: readonly HostMeasurementCall[]
  readonly usage: unknown
}

/** The trusted host's measurement capability, installed beside the execution provider and adapter host. */
export interface HostMeasurementCapability {
  /** Independent authenticated measurement for the exact execution. Required for spending actions. */
  measure?(request: HostMeasurementRequest): HostExecutionMeasurement | undefined | Promise<HostExecutionMeasurement | undefined>
  /** Optional preflight availability for the exact execution. Only true allows dispatch. */
  measurementAvailable?(request: HostMeasurementRequest): boolean | undefined | Promise<boolean | undefined>
}

export interface ValidatedHostMeasurement {
  readonly micros: UsdMicros
  readonly calls: number
}

export interface MeasurementCheck {
  readonly ok: boolean
  readonly what?: string
  readonly next?: string
}

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const MAX_MEASUREMENT_CALLS = 4096
const MAX_CALL_ID = 256
const MEASUREMENT_KEYS = new Set([
  "phase",
  "executionId",
  "planId",
  "bindingDigest",
  "planDigest",
  "previewDigest",
  "approvedCostMicros",
  "maxCostUsdMicros",
  "attempt",
  "epoch",
  "package",
  "manifest",
  "action",
  "capability",
  "consumer",
  "account",
  "complete",
  "calls",
  "usage",
])

function reject(code: CostRefusal["code"], what: string, next: string): CostRefusal {
  return { ok: false, code, what, next }
}

function executionFieldMismatch(actual: Record<string, unknown>, expected: HostMeasurementRequest): string | undefined {
  const fields = [
    "executionId",
    "planId",
    "bindingDigest",
    "planDigest",
    "previewDigest",
    "approvedCostMicros",
    "maxCostUsdMicros",
    "attempt",
    "epoch",
    "package",
    "manifest",
    "capability",
    "consumer",
    "account",
  ] as const
  for (const field of fields) {
    if (actual[field] !== expected[field]) return field
  }
  if ((actual["action"] ?? undefined) !== (expected.action ?? undefined)) return "action"
  return undefined
}

/**
 * Validate one host measurement against the exact expected execution request and aggregate every call exactly.
 * The total must equal the exact sum of complete unique call measurements; no partial, duplicate or stale data passes.
 */
export function validateHostMeasurement(value: unknown, expected: HostMeasurementRequest): { readonly ok: true; readonly micros: UsdMicros; readonly calls: number } | CostRefusal {
  if (!plain(value)) {
    return reject("UNAVAILABLE", "authoritative host measurement is unavailable", "Have the trusted host measure every provider call for this exact execution.")
  }
  for (const key of Object.keys(value)) {
    if (!MEASUREMENT_KEYS.has(key)) {
      return reject("SCHEMA_VIOLATION", `the host measurement carries an ambiguous field ${JSON.stringify(key)}`, "Supply only the exact execution binding fields, complete calls and one exact usage total.")
    }
  }
  if (value["phase"] !== undefined && value["phase"] !== "result") {
    return reject("SCHEMA_VIOLATION", "the host measurement phase is not a result measurement", "Respond to a preflight request only with availability; return a result measurement for the final request.")
  }
  const mismatch = executionFieldMismatch(value, expected)
  if (mismatch !== undefined) {
    return reject("UNAVAILABLE", `the host measurement does not match this exact execution (${mismatch})`, "Measure only this exact authenticated execution, plan, binding and approved bound; discard stale or mismatched measurements.")
  }
  if (value["complete"] !== true) {
    return reject("UNAVAILABLE", "the host measurement is incomplete or ambiguous", "Supply one complete measurement for every provider call before marking the execution successful.")
  }
  const rawCalls = value["calls"]
  if (!Array.isArray(rawCalls) || rawCalls.length === 0 || rawCalls.length > MAX_MEASUREMENT_CALLS) {
    return reject("UNAVAILABLE", "the host measurement has no complete call list", "Supply the complete list of provider call measurements, including every call in a batch.")
  }
  const ids = new Set<string>()
  let total = 0
  for (const [index, raw] of rawCalls.entries()) {
    if (!plain(raw)) return reject("SCHEMA_VIOLATION", `the host measurement call ${index} is not an object`, "Supply each call as { id, complete: true, usage }.")
    for (const key of Object.keys(raw)) {
      if (key !== "id" && key !== "complete" && key !== "usage") {
        return reject("SCHEMA_VIOLATION", `the host measurement call ${index} carries an ambiguous field`, "Supply only id, complete and usage for each call.")
      }
    }
    if (raw["complete"] !== true) {
      return reject("UNAVAILABLE", `the host measurement call ${index} is incomplete`, "Supply a complete measurement for every provider call, or record the outcome uncertain.")
    }
    const id = raw["id"]
    if (typeof id !== "string" || id.length === 0 || id.length > MAX_CALL_ID || /[\u0000-\u001f\u007f]/.test(id)) {
      return reject("SCHEMA_VIOLATION", `the host measurement call ${index} has an invalid id`, "Give every measured provider call a unique non-empty id.")
    }
    if (ids.has(id)) {
      return reject("SCHEMA_VIOLATION", `the host measurement repeats call id ${JSON.stringify(id)}`, "Supply each provider call measurement once; do not aggregate ambiguous duplicates.")
    }
    ids.add(id)
    const parsed = parseMeasuredAmountMicros(raw["usage"])
    if (!parsed.ok) {
      return reject(parsed.code, `host measurement call ${index}: ${parsed.what}`, parsed.next)
    }
    if (!Number.isSafeInteger(total + parsed.micros)) {
      return reject("SCHEMA_VIOLATION", "the host measurement call amounts overflow whole USD micros", "Report complete exact call amounts within the safe integer range.")
    }
    total += parsed.micros
  }
  const parsedTotal = parseMeasuredAmountMicros(value["usage"])
  if (!parsedTotal.ok) {
    return reject(parsedTotal.code, `host measurement total: ${parsedTotal.what}`, parsedTotal.next)
  }
  if (parsedTotal.micros !== total) {
    return reject("SCHEMA_VIOLATION", "the host measurement total does not equal the exact sum of its calls", "Supply complete call amounts whose USD micros sum exactly to the total.")
  }
  return { ok: true, micros: total, calls: rawCalls.length }
}

/** Validate that the trusted host measurement capability is available before dispatch for one exact execution. */
export async function checkHostMeasurementAvailable(capability: HostMeasurementCapability | undefined, request: HostMeasurementRequest): Promise<MeasurementCheck> {
  if (capability === undefined || typeof capability.measure !== "function") {
    return { ok: false, what: "the trusted host measurement capability is unavailable for this spending action", next: "Install a host measurement capability that independently measures every provider call for the exact execution before dispatching spending actions." }
  }
  if (typeof capability.measurementAvailable === "function") {
    try {
      const available = await capability.measurementAvailable({ ...request, phase: "preflight" })
      if (available !== true) {
        return { ok: false, what: "the trusted host measurement is unavailable before dispatch", next: "Configure the host measurement capability for this exact execution, then preview again." }
      }
    } catch {
      return { ok: false, what: "the trusted host measurement availability check failed before dispatch", next: "Fix or configure the host measurement capability, then preview again." }
    }
  }
  return { ok: true }
}

/** Ask the trusted host for the final measurement after dispatch; any failure yields no measurement, never a report. */
export async function measureHostExecution(capability: HostMeasurementCapability | undefined, request: HostMeasurementRequest): Promise<{ readonly ok: true; readonly measurement: unknown } | { readonly ok: false }> {
  if (capability === undefined || typeof capability.measure !== "function") return { ok: false }
  try {
    const measurement = await capability.measure({ ...request, phase: "result" })
    if (measurement === undefined || measurement === null) return { ok: false }
    return { ok: true, measurement }
  } catch {
    return { ok: false }
  }
}
