/**
 * `cost.line@2`, the 18-field cost line (decision 0053 §§9, 16).
 *
 * `service`, `meter`, `quantity`, `cost`, `currency` and `price_version` are required; the remaining twelve fields are
 * optional and nullable. `cost` is never negative; a refund or a credit is its own meter.
 */
import * as z from "zod"
import type { Validator } from "../internal/checked.ts"
import { validator } from "../internal/validator.ts"

/** One 18-field `cost.line@2` record. */
export interface CostLine {
  readonly payer?: string | null | undefined
  readonly org?: string | null | undefined
  readonly plan?: string | null | undefined
  readonly app?: string | null | undefined
  readonly service: string
  readonly meter: string
  readonly quantity: number
  readonly unit_price?: number | null | undefined
  readonly cost: number
  readonly currency: string
  readonly provider?: string | null | undefined
  readonly sub_provider?: string | null | undefined
  readonly model?: string | null | undefined
  readonly price_version: string
  readonly request_id?: string | null | undefined
  readonly host?: string | null | undefined
  readonly agent?: string | null | undefined
  readonly session?: string | null | undefined
}

/** Result of validating one `cost.line@2`. */
export type CostLineValidationResult =
  | { readonly ok: true; readonly line: CostLine }
  | { readonly ok: false; readonly field: string; readonly message: string }

/** All eighteen fields of `cost.line@2`, in schema order. */
export const COST_LINE_FIELDS: readonly (keyof CostLine)[] = [
  "payer",
  "org",
  "plan",
  "app",
  "service",
  "meter",
  "quantity",
  "unit_price",
  "cost",
  "currency",
  "provider",
  "sub_provider",
  "model",
  "price_version",
  "request_id",
  "host",
  "agent",
  "session",
]

const nonEmptyNullable = z.string().min(1).nullable().optional()

const costLineZod = z.strictObject({
  payer: nonEmptyNullable,
  org: nonEmptyNullable,
  plan: nonEmptyNullable,
  app: nonEmptyNullable,
  service: z.string().min(1),
  meter: z.string().min(1),
  quantity: z.number().finite(),
  unit_price: z.number().finite().nullable().optional(),
  cost: z.number().finite().min(0),
  currency: z.string().regex(/^[a-z]{3}$/, { error: "must be three lower-case letters such as usd" }),
  provider: nonEmptyNullable,
  sub_provider: nonEmptyNullable,
  model: nonEmptyNullable,
  price_version: z.string().min(1),
  request_id: nonEmptyNullable,
  host: nonEmptyNullable,
  agent: nonEmptyNullable,
  session: nonEmptyNullable,
})

/** Validator for `cost.line@2`, published as `dist/schemas/telemetry.cost-line.json`. */
export const COST_LINE_SCHEMA: Validator<CostLine> = validator("telemetry.cost-line", costLineZod)

/** Validate one `cost.line@2` record, returning the first failing field name on error. */
export function validateCostLine(value: unknown): CostLineValidationResult {
  const checked = COST_LINE_SCHEMA.check(value)
  if (checked.ok) return { ok: true, line: checked.value }
  const first = checked.problems[0] ?? "The cost line does not match the schema."
  const colon = first.indexOf(": ")
  let field = colon > 0 ? first.slice(0, colon).split(".")[0]!.split("[")[0]! : "(root)"
  const message = colon > 0 ? first.slice(colon + 2) : first
  if (field === "the value") {
    const reqMatch = /expected \S+, received undefined/.test(message) ? undefined : /Unrecognized key.*?"([^"]+)"/.exec(message)?.[1]
    field = reqMatch ?? "(root)"
  }
  return { ok: false, field, message }
}
