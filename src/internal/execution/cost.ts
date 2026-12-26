/**
 * Exact USD micros for spending action bounds, host ceilings and measured usage (contract §8, C3).
 *
 * A cost amount is an object with exactly one of `usd_micros` (a non-negative safe integer) or `usd` (a finite
 * non-negative number that scales exactly to whole USD micros without rounding). `currency` is optional and must be
 * `USD`; `kind` is optional and must match the role: `bound` (or `estimate`/`estimated`) for a preview upper bound and
 * `measured` (or `actual`/`usage`) for measured usage. Quotas, credits and unit counts are never converted to USD.
 */
import type { FailureCode } from "../failure.ts"

/** Whole USD micros: one US dollar is 1_000_000 micros. Always a non-negative safe integer. */
export type UsdMicros = number

/** A cost refusal in the contract's code and wording, before a module wraps it in its own refusal shape. */
export interface CostRefusal {
  readonly ok: false
  readonly code: FailureCode
  readonly what: string
  readonly next: string
}

/** The parsed exact USD micros, or the refusal. */
export type CostOutcome = { readonly ok: true; readonly micros: UsdMicros } | CostRefusal

/**
 * An unknown-price spending bound in the vendor's own units. It states what is known and never invents a USD price:
 * `kind` is `unknown`, `unit` names the vendor unit (1 to 40 characters), and `limit`/`estimate`/`note` are optional.
 * A USD field is refused on an unknown price so a plugin cannot report 0 for a call that costs something.
 */
export interface UnknownCost {
  readonly kind: "unknown"
  readonly unit: string
  readonly limit?: number
  readonly estimate?: number
  readonly note?: string
}

/** The parsed unknown-price cost, or the refusal. */
export type UnknownCostOutcome = { readonly ok: true; readonly value: UnknownCost } | CostRefusal

/** A spend preview bound: exact USD micros, or an unknown price in vendor units when no host authority is present. */
export type SpendCostOutcome =
  | { readonly ok: true; readonly kind: "usd"; readonly micros: UsdMicros }
  | { readonly ok: true; readonly kind: "unknown"; readonly cost: UnknownCost }
  | CostRefusal

type CostRole = "bound" | "measured"

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function reject(code: FailureCode, what: string, next: string): CostRefusal {
  return { ok: false, code, what, next }
}

/** Exact non-negative USD number to whole micros, with no rounding, matching the shared cost conversion. */
function usdMicrosOf(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined
  if (value === 0) return 0
  const text = String(value)
  const match = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (match === null) return undefined
  const whole = match[1]!
  const fraction = match[2] ?? ""
  const exponent = match[3] === undefined ? 0 : Number(match[3])
  if (!Number.isSafeInteger(exponent)) return undefined
  const digits = BigInt(`${whole}${fraction}`)
  const scale = exponent - fraction.length + 6
  let micros: bigint
  if (scale >= 0) {
    if (scale > 400) return undefined
    micros = digits * 10n ** BigInt(scale)
  } else {
    if (-scale > 400) return undefined
    const divisor = 10n ** BigInt(-scale)
    if (digits % divisor !== 0n) return undefined
    micros = digits / divisor
  }
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) return undefined
  return Number(micros)
}

function parseAmount(value: unknown, role: CostRole): CostOutcome {
  if (!plain(value)) {
    return reject("SCHEMA_VIOLATION", "the cost must be an object with usd_micros or usd", "Pass a monetary USD amount as { usd_micros: <non-negative integer> }.")
  }
  for (const key of Object.keys(value)) {
    if (key !== "usd_micros" && key !== "usd" && key !== "currency" && key !== "kind") {
      return reject("SCHEMA_VIOLATION", "the cost carries an unknown field", "Pass only usd_micros or usd, optional currency and optional kind.")
    }
  }
  if (value["kind"] !== undefined) {
    if (typeof value["kind"] !== "string") return reject("SCHEMA_VIOLATION", "cost.kind must be a string", "Use a cost kind for the required bound or measured role.")
    const kind = value["kind"]
    const valid = role === "bound" ? kind === "bound" || kind === "estimate" || kind === "estimated" : kind === "measured" || kind === "actual" || kind === "usage"
    if (!valid) {
      return reject("SCHEMA_VIOLATION", "cost.kind does not match the required cost semantics", role === "bound" ? "Mark a preview cost as bound, estimate or estimated." : "Mark measured usage as measured, actual or usage.")
    }
  }
  if (value["currency"] !== undefined) {
    if (typeof value["currency"] !== "string") return reject("SCHEMA_VIOLATION", "cost.currency must be a string", "Use currency USD or omit it.")
    if (value["currency"] !== "USD") return reject("UNAVAILABLE", "the cost currency is not supported", "Use an explicit USD cost in whole USD micros.")
  }
  const hasMicros = Object.hasOwn(value, "usd_micros") && value["usd_micros"] !== undefined
  const hasUsd = Object.hasOwn(value, "usd") && value["usd"] !== undefined
  if (hasMicros && hasUsd) return reject("SCHEMA_VIOLATION", "the cost must not carry both usd_micros and usd", "State the amount once, in usd_micros or exact usd.")
  if (!hasMicros && !hasUsd) return reject("UNAVAILABLE", "the cost shape is unknown; refusing to continue", "Supply usd_micros or an exact usd amount.")
  if (hasMicros) {
    const micros = value["usd_micros"]
    if (typeof micros !== "number" || !Number.isSafeInteger(micros) || micros < 0) {
      return reject("SCHEMA_VIOLATION", "cost.usd_micros must be a non-negative whole number of USD micros", "Pass a non-negative safe integer in usd_micros.")
    }
    return { ok: true, micros }
  }
  const micros = usdMicrosOf(value["usd"])
  if (micros === undefined) {
    return reject("SCHEMA_VIOLATION", "cost.usd must convert to a whole number of USD micros without rounding", "Pass a finite non-negative USD amount whose decimal value is exact in USD micros.")
  }
  return { ok: true, micros }
}

const UNKNOWN_COST_KEYS = new Set(["kind", "unit", "limit", "estimate", "note"])
const UNKNOWN_COST_UNIT_MAX = 40
const UNKNOWN_COST_NOTE_MAX = 160

/** Parse an unknown-price cost in vendor units. Strict: no USD field, no unknown key, and bounded unit, limit, estimate and note. */
export function parseUnknownUnitCost(value: unknown): UnknownCostOutcome {
  if (!plain(value)) {
    return reject("SCHEMA_VIOLATION", "an unknown-price cost must be an object with kind unknown and unit", 'Pass { kind: "unknown", unit: "<unit>" } with optional limit, estimate and note.')
  }
  for (const key of Object.keys(value)) {
    if (key === "usd" || key === "usd_micros") {
      return reject("SCHEMA_VIOLATION", `an unknown-price cost must not carry ${key}`, "Use kind unknown with its unit; never state a USD amount for an unknown price.")
    }
    if (key === "currency") {
      return reject("SCHEMA_VIOLATION", "an unknown-price cost must not carry currency", "Use kind unknown with its unit and omit currency.")
    }
    if (!UNKNOWN_COST_KEYS.has(key)) {
      return reject("SCHEMA_VIOLATION", "the unknown-price cost carries an unknown field", "Pass only kind, unit, optional limit, optional estimate and optional note.")
    }
  }
  if (value["kind"] !== "unknown") {
    return reject("SCHEMA_VIOLATION", 'the unknown-price cost kind must be "unknown"', 'Set kind to "unknown" with a non-empty unit.')
  }
  const unit = value["unit"]
  if (typeof unit !== "string" || unit.length < 1 || unit.length > UNKNOWN_COST_UNIT_MAX || unit.trim() === "" || /[\u0000-\u001f\u007f]/.test(unit)) {
    return reject("SCHEMA_VIOLATION", `cost.unit must be a non-empty string of at most ${UNKNOWN_COST_UNIT_MAX} characters`, "Name the vendor unit such as credits, bytes or minutes.")
  }
  const checked: { kind: "unknown"; unit: string; limit?: number; estimate?: number; note?: string } = { kind: "unknown", unit }
  for (const field of ["limit", "estimate"] as const) {
    const held = value[field]
    if (held === undefined) continue
    if (typeof held !== "number" || !Number.isFinite(held) || held < 0) {
      return reject("SCHEMA_VIOLATION", `cost.${field} must be a finite non-negative number`, `Pass cost.${field} as a finite non-negative number in the vendor unit.`)
    }
    checked[field] = held
  }
  const note = value["note"]
  if (note !== undefined) {
    if (typeof note !== "string" || note.length > UNKNOWN_COST_NOTE_MAX) {
      return reject("SCHEMA_VIOLATION", `cost.note must be a string of at most ${UNKNOWN_COST_NOTE_MAX} characters`, "Keep the unknown-price note short.")
    }
    checked.note = note
  }
  return { ok: true, value: checked }
}

/** Parse a finite exact positive or zero monetary upper bound for a spend action preview. */
export function parseCostBoundMicros(value: unknown): CostOutcome {
  if (value === undefined || value === null) {
    return reject("UNAVAILABLE", "the cost bound is unknown; refusing to continue", "Supply an explicit USD micros upper bound before retrying.")
  }
  if (plain(value) && value["kind"] === "unknown") {
    const unknown = parseUnknownUnitCost(value)
    if (!unknown.ok) return unknown
    return reject("UNAVAILABLE", "an unknown-price cost is not an exact USD bound; refusing to continue", "Supply an explicit USD micros upper bound before retrying.")
  }
  return parseAmount(value, "bound")
}

/** Parse a spend preview bound, accepting an unknown price in vendor units only when explicitly allowed. */
export function parseSpendCostBound(value: unknown, options: { readonly allowUnknown?: boolean } = {}): SpendCostOutcome {
  if (value === undefined || value === null) {
    return reject("UNAVAILABLE", "the cost bound is unknown; refusing to continue", "Supply an explicit USD micros upper bound before retrying.")
  }
  if (plain(value) && value["kind"] === "unknown") {
    const unknown = parseUnknownUnitCost(value)
    if (!unknown.ok) return unknown
    if (options.allowUnknown !== true) {
      return reject("UNAVAILABLE", "an unknown-price cost is not accepted with a host execution authority", "Supply an explicit USD micros upper bound before retrying.")
    }
    return { ok: true, kind: "unknown", cost: unknown.value }
  }
  const exact = parseAmount(value, "bound")
  return exact.ok ? { ok: true, kind: "usd", micros: exact.micros } : exact
}

/** One concise question summary of a spend cost, naming price unknown, its unit and any limit or estimate. */
export function spendCostSummary(value: unknown): string | undefined {
  const unknown = parseUnknownUnitCost(value)
  if (unknown.ok) {
    const parts = [`unit ${unknown.value.unit}`]
    if (unknown.value.limit !== undefined) parts.push(`limit ${unknown.value.limit}`)
    if (unknown.value.estimate !== undefined) parts.push(`estimate ${unknown.value.estimate}`)
    return `price unknown: ${parts.join(", ")}`
  }
  const exact = parseCostBoundMicros(value)
  if (exact.ok) return `exact USD ${exact.micros} micros`
  return undefined
}

/** Parse one exact measured monetary amount in whole USD micros. Data only: a handler report is never cost authority. */
export function parseMeasuredAmountMicros(value: unknown): CostOutcome {
  return parseAmount(value, "measured")
}

/** Parse the exact host ceiling from authenticated execution context: a non-negative safe integer of USD micros. */
export function parseHostCostCeiling(value: unknown): CostOutcome {
  if (value === undefined || value === null) {
    return reject("UNAVAILABLE", "the host cost ceiling is unknown; refusing to dispatch", "Authenticate an exact USD micros cost ceiling before this spending action.")
  }
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isSafeInteger(value) || value < 0) {
    return reject("SCHEMA_VIOLATION", "the host cost ceiling must be a non-negative whole number of USD micros", "Authenticate maxCostUsdMicros as a non-negative safe integer.")
  }
  return { ok: true, micros: value }
}
