/**
 * Source cost declaration, exact USD micro conversion and measured usage conversion.
 *
 * This module is the single source of truth for the manifest and audit cost shapes and for the read policy's cost
 * obligations. A manifest price unit is a positive finite USD price per named unit. `free` forbids units; `billed`
 * requires nonempty priced units; `metered` accepts priced units or omits them, which means the unit price is unknown
 * and never free or zero.
 */
import * as z from "zod"
import { COST_CLASSES, type CostClass } from "../manifest/types.ts"

/** The shape of a price unit's `per` name, shared by the manifest, audit and read policy. */
export const PRICE_PER = /^[a-z][a-z0-9-]{0,31}$/

/** Exact USD micros per US dollar. */
export const USD_MICROS = 1_000_000

/**
 * One USD micro in dollars: the exact step of a USD amount convertible to whole micros. In JSON Schema this is
 * `multipleOf: 0.000001`; the contract evaluates it on the canonical IEEE-754 binary64 shortest roundtrip decimal
 * (`String(value)`), not a tolerant remainder or the raw JSON token. At 2^33 the binary64 ULP exceeds 1e-6, so
 * standard JSON Schema validators, exact-binary arithmetic and exact-decimal token parsing disagree above that range;
 * `usd_micros` is the exact integer alternative for unambiguous values.
 */
export const USD_MICRO_USD = 0.000001

/** The largest safe integer count of USD micros. */
export const MAX_USD_MICROS = Number.MAX_SAFE_INTEGER

/**
 * The largest USD number that still converts exactly to safe whole micros under the canonical IEEE-754 binary64
 * roundtrip rule. The next representable JavaScript number is 9007199254.740992, which is over the safe integer range
 * and is refused.
 */
export const MAX_USD = 9007199254.74099

/** The canonical IEEE-754 binary64 decimal contract shared by price and measured-usage schema descriptions. */
export const USD_NUMBER_CONTRACT =
  "JSON numbers are IEEE-754 binary64 values checked through their canonical shortest roundtrip decimal string (String(value)), then exact decimal divisibility to a whole safe USD micro amount. At and above 2^33 binary64 ULP exceeds 1e-6, so multipleOf: 0.000001 is not portable across JSON Schema validators (standard Python jsonschema, zod floatSafeRemainder, exact-binary and exact-decimal token parsers disagree); usd_micros is the exact integer alternative for unambiguous values."

const plainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const positiveExactMicros = (value: number): boolean => {
  const micros = usdMicrosOf(value)
  return micros !== undefined && micros > 0
}

const priceSchema = z
  .strictObject({
    per: z.string().regex(PRICE_PER, { error: "must be a lowercase word such as post or call" }),
    usd: z
      .number()
      .finite()
      .positive()
      .max(MAX_USD, { error: `must be at most ${MAX_USD} USD, the largest exact safe USD micro price` })
      .refine(positiveExactMicros, { error: "must convert exactly to a whole positive USD micro amount" })
      .meta({ multipleOf: USD_MICRO_USD })
      .describe(`Positive USD price per unit. ${USD_NUMBER_CONTRACT}`),
  })
  .describe("One price unit: its name and exact positive USD price convertible to whole safe USD micros under the canonical IEEE-754 binary64 roundtrip decimal rule.")

const UNSAFE_FIELD_NAMES = new Set(["__proto__", "constructor", "prototype"])

const dailyLimitFieldName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^(?!(?:constructor|prototype)$)[A-Za-z][A-Za-z0-9_.-]{0,63}$/, { error: "must be a safe plugin setting field name" })
  .refine((name) => !UNSAFE_FIELD_NAMES.has(name), { error: "must not be an unsafe object key" })

/**
 * Per-account, per-UTC-day limit beside `cost`.
 * Two forms: a configurable default (`{ limit, unit }`) or required user configuration
 * (`{ required: true, unit, fields? }`).
 */
export const dailyLimitSchema = z
  .union([
    z
      .strictObject({
        limit: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
        unit: z.string().regex(PRICE_PER, { error: "must be a lowercase word such as post, call, credit, or gib" }),
      })
      .describe("A configurable default daily limit per account and UTC day."),
    z
      .strictObject({
        required: z.literal(true),
        unit: z.string().regex(PRICE_PER, { error: "must be a lowercase word such as read, call, or gib" }),
        fields: z
          .array(dailyLimitFieldName)
          .min(1)
          .refine((fields) => new Set(fields).size === fields.length, "must not repeat a field name")
          .meta({ uniqueItems: true })
          .optional()
          .describe("Plugin option field names the person must set before background reads run."),
      })
      .describe("No safe default: the person must configure the daily limit before background reads run."),
  ])
  .describe("Daily limit per account and UTC day beside cost: either a configurable default or required user configuration.")

/** The published cost schema: the same conditional for the manifest and the audit report. */
export const costSchema = z
  .discriminatedUnion("class", [
    z.strictObject({ class: z.literal("free") }).describe("A source with no provider charge. It states no price units."),
    z
      .strictObject({ class: z.literal("billed"), units: z.array(priceSchema).min(1) })
      .describe("A source with a known provider charge. It states exact nonempty price units."),
    z
      .strictObject({ class: z.literal("metered"), units: z.array(priceSchema).min(1).optional() })
      .describe("A metered source. Priced units are authoritative when present; omitted units mean the unit price is unknown, never free or zero."),
  ])
  .describe("What one read costs. free states no units; billed states exact nonempty price units; metered without units means the unit price is unknown, never free.")

function priceProblems(value: unknown, where: string): string[] {
  if (!plainObject(value)) return [`${where} must be an object with per and usd`]
  const problems: string[] = []
  for (const key of Object.keys(value)) {
    if (key !== "per" && key !== "usd") problems.push(`${where}.${key} is not a price unit field`)
  }
  const per = value["per"]
  if (typeof per !== "string" || !PRICE_PER.test(per)) problems.push(`${where}.per must be a lowercase word such as post or call`)
  const usd = value["usd"]
  if (!(typeof usd === "number" && Number.isFinite(usd) && positiveExactMicros(usd))) {
    problems.push(`${where}.usd must be a positive finite USD price convertible exactly to whole safe USD micros`)
  }
  return problems
}

/** Every reason a source cost declaration is invalid; empty when it keeps the class and units rules. */
export function costProblems(value: unknown, where = "cost"): string[] {
  if (!plainObject(value)) return [`${where} must be an object`]
  const problems: string[] = []
  for (const key of Object.keys(value)) {
    if (key !== "class" && key !== "units") problems.push(`${where}.${key} is not a cost field`)
  }
  const cls = value["class"]
  const known = typeof cls === "string" && (COST_CLASSES as readonly string[]).includes(cls)
  if (!known) problems.push(`${where}.class must be free, metered or billed`)
  const units = value["units"]
  if (cls === "free" && units !== undefined) problems.push(`${where}.units must be absent for a free source`)
  if (cls === "billed" && units === undefined) problems.push(`${where}.units must be a non-empty list for a billed source`)
  if (units !== undefined) {
    if (!Array.isArray(units) || units.length === 0) problems.push(`${where}.units must be a non-empty list of price units`)
    else {
      for (const [index, unit] of units.entries()) problems.push(...priceProblems(unit, `${where}.units[${index}]`))
    }
  }
  return problems
}

/** The cost class of a declaration, or undefined when it is not one of the three classes. */
export function costClassOf(cost: unknown): CostClass | undefined {
  if (!plainObject(cost)) return undefined
  const cls = cost["class"]
  return typeof cls === "string" && (COST_CLASSES as readonly string[]).includes(cls) ? (cls as CostClass) : undefined
}

/**
 * Convert a finite non-negative USD number to exact integer micros. The canonical IEEE-754 binary64 shortest roundtrip
 * decimal (`String(value)`) must scale exactly to a whole number of micros and stay within the safe integer range; no
 * rounding or guessing is done. JSON tokens are parsed to binary64 before this check, so above 2^33 consumers must
 * use this same canonical double roundtrip rule (or `usd_micros`) for parity with other hosts such as Metal.
 */
export function usdMicrosOf(value: unknown): number | undefined {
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

/**
 * The declared unit prices of a valid source in exact micros. A metered source without units has an empty table. An
 * ambiguous repeated unit or a price that cannot convert exactly makes the table undefined, never a guessed price.
 */
export function priceTableOf(cost: unknown): ReadonlyMap<string, number> | undefined {
  if (!plainObject(cost)) return undefined
  const units = cost["units"]
  if (units === undefined) return new Map()
  if (!Array.isArray(units)) return undefined
  const table = new Map<string, number>()
  for (const unit of units) {
    if (!plainObject(unit) || typeof unit["per"] !== "string" || typeof unit["usd"] !== "number") return undefined
    const micros = usdMicrosOf(unit["usd"])
    if (micros === undefined || micros <= 0) return undefined
    if (table.has(unit["per"])) return undefined
    table.set(unit["per"], micros)
  }
  return table
}

/** The checked exact USD micros of a cost amount, or the reason it cannot be enforced. */
export type AmountResult = { readonly ok: true; readonly micros: number } | { readonly ok: false; readonly problem: string }

function strictUnitCount(value: unknown, where: string): { readonly ok: true; readonly per: string; readonly count: number } | { readonly ok: false; readonly problem: string } {
  if (!plainObject(value)) return { ok: false, problem: `${where} must be an object with per and count` }
  const keys = Object.keys(value)
  if (keys.some((key) => key !== "per" && key !== "count")) {
    return { ok: false, problem: `${where} has a field the contract does not define` }
  }
  const per = value["per"]
  const count = value["count"]
  if (typeof per !== "string" || !PRICE_PER.test(per)) return { ok: false, problem: `${where}.per must be a lowercase price unit name` }
  if (!(typeof count === "number" && Number.isSafeInteger(count) && count >= 0)) {
    return { ok: false, problem: `${where}.count must be a non-negative integer` }
  }
  return { ok: true, per, count }
}

/** Convert a bound or ceiling amount: one of usd_micros, usd or declared unit counts. */
export function amountMicros(value: unknown, sourceCost: unknown, where: string): AmountResult {
  if (!plainObject(value)) return { ok: false, problem: `${where} must be a cost amount object` }
  const keys = Object.keys(value)
  if (keys.length !== 1) return { ok: false, problem: `${where} must state exactly one of usd_micros, usd or units` }
  const key = keys[0]
  if (key === "usd_micros") {
    const micros = value["usd_micros"]
    if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
      return { ok: false, problem: `${where}.usd_micros must be a non-negative safe integer` }
    }
    return { ok: true, micros }
  }
  if (key === "usd") {
    const micros = usdMicrosOf(value["usd"])
    if (micros === undefined) return { ok: false, problem: `${where}.usd must convert exactly to whole USD micros` }
    return { ok: true, micros }
  }
  if (key === "units") {
    const units = value["units"]
    if (!Array.isArray(units) || units.length === 0) return { ok: false, problem: `${where}.units must be a non-empty list of unit counts` }
    const table = priceTableOf(sourceCost)
    if (table === undefined) return { ok: false, problem: `${where}.units cannot be converted through the source price declaration` }
    let total = 0
    for (const [index, unit] of units.entries()) {
      const checked = strictUnitCount(unit, `${where}.units[${index}]`)
      if (!checked.ok) return checked
      const price = table.get(checked.per)
      if (price === undefined) {
        return { ok: false, problem: `${where}.units[${index}].per is not a declared price unit, so the amount is unconvertible` }
      }
      const product = checked.count * price
      if (!Number.isSafeInteger(product) || !Number.isSafeInteger(total + product)) {
        return { ok: false, problem: `${where}.units is too large to convert to exact USD micros` }
      }
      total += product
    }
    return { ok: true, micros: total }
  }
  return { ok: false, problem: `${where}.${key} is not a cost amount field` }
}

/**
 * Convert measured usage reported by a completed read to exact USD micros. A monetary value (`usd_micros` or `usd`)
 * is authoritative; unit counts either map through the source's declared price units or, without a monetary value,
 * refuse. When both are stated and the units are map-able they must agree exactly. Nothing is guessed.
 */
export function usageMicros(value: unknown, sourceCost: unknown, where = "usage"): AmountResult {
  if (!plainObject(value)) return { ok: false, problem: `${where} must be a measured usage object` }
  const keys = Object.keys(value)
  if (keys.length === 0) return { ok: false, problem: `${where} reports no measured usage` }
  for (const key of keys) {
    if (key !== "usd_micros" && key !== "usd" && key !== "units") return { ok: false, problem: `${where}.${key} is not a measured usage field` }
  }
  const hasMicros = Object.hasOwn(value, "usd_micros")
  const hasUsd = Object.hasOwn(value, "usd")
  const hasUnits = Object.hasOwn(value, "units")
  if (hasMicros && hasUsd) return { ok: false, problem: `${where} must not state both usd_micros and usd` }
  let reported: number | undefined
  if (hasMicros) {
    const micros = value["usd_micros"]
    if (!(typeof micros === "number" && Number.isSafeInteger(micros) && micros >= 0)) {
      return { ok: false, problem: `${where}.usd_micros must be a non-negative safe integer` }
    }
    reported = micros
  }
  if (hasUsd) {
    const micros = usdMicrosOf(value["usd"])
    if (micros === undefined) return { ok: false, problem: `${where}.usd must convert exactly to whole USD micros` }
    reported = micros
  }
  let computed: number | undefined
  const rawUnits = hasUnits ? value["units"] : undefined
  if (hasUnits) {
    if (!Array.isArray(rawUnits) || rawUnits.length === 0) return { ok: false, problem: `${where}.units must be a non-empty list of unit counts` }
    const table = priceTableOf(sourceCost)
    let total = 0
    let convertible = table !== undefined
    for (const [index, unit] of rawUnits.entries()) {
      const checked = strictUnitCount(unit, `${where}.units[${index}]`)
      if (!checked.ok) return checked
      if (!convertible || table === undefined) continue
      const price = table.get(checked.per)
      if (price === undefined) {
        convertible = false
        continue
      }
      const product = checked.count * price
      if (!Number.isSafeInteger(product) || !Number.isSafeInteger(total + product)) {
        convertible = false
        continue
      }
      total += product
    }
    if (convertible) computed = total
  }
  if (reported !== undefined && computed !== undefined && reported !== computed) {
    return { ok: false, problem: `${where}.usd disagrees with the declared unit prices for the reported unit counts` }
  }
  const micros = reported ?? computed
  if (micros === undefined) {
    if (!hasMicros && !hasUsd && !hasUnits) return { ok: false, problem: `${where} reports no measured usage` }
    return { ok: false, problem: `${where} cannot be converted to exact USD micros through the declared price units` }
  }
  return { ok: true, micros }
}
