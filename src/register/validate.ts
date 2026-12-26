/**
 * Input and output validation for the register (contract §6 and §12).
 *
 * A method's handler declares the JSON Schema of its input and answer; the register checks them against that schema
 * before the handler runs and after it answers. `plans` and `commits` add the contract's two shapes: a plan handler
 * answers `{ method, output?, … }` and the register mints the `planId`; a commit takes exactly `{ planId }` from its
 * planning method.
 *
 * The schemas stay plain JSON: a consumer reads them over RPC and a plugin's own docs generate from them. zod is used
 * inside only, through `z.fromJSONSchema`, so no public type names it.
 */
import * as z from "zod"
import type { Checked } from "../internal/checked.ts"
import type { JsonSchema } from "../manifest.ts"
import { exactSchemaEvaluatorSupported, jsonSchemaNumberEvaluation, jsonSchemaSupportProblems, problemsOf, type JsonSchemaNumberIssue } from "../internal/validator.ts"
import type { InputProblem } from "./errors.ts"

/**
 * The public plan answer (contract §6 and §8): the `planId` the register minted, the method that commits it, and the
 * preview fields a person sees before confirming: output, reaches, changes, cost and trust.
 */
export const PLAN_OUTPUT: JsonSchema = {
  type: "object",
  properties: {
    planId: { type: "string", minLength: 1 },
    method: { type: "string", minLength: 1 },
    output: {},
    reaches: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        properties: { id: { type: "string", minLength: 1, maxLength: 320 }, label: { type: "string", maxLength: 200 } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    changes: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
    cost: {},
    trust: { type: "string", enum: ["untrusted"] },
  },
  required: ["planId", "method"],
  additionalProperties: false,
}

/** What a commit accepts from its planning method: the plan id, and nothing else. The grant names the account. */
export const COMMIT_INPUT: JsonSchema = {
  type: "object",
  properties: { planId: { type: "string", minLength: 1 } },
  required: ["planId"],
  additionalProperties: false,
}

const reach = z.strictObject({ id: z.string().min(1).max(320), label: z.string().max(200).optional() })
/**
 * A plan handler's answer: the committing method, §8's preview fields when it carries them, and any private plan data
 * the commit reads from `call.plan`. It must not carry a `planId`: the register mints that.
 */
const planAnswer = z.looseObject({
  method: z.string().min(1),
  output: z.unknown().optional(),
  reaches: z.array(reach).max(20).optional(),
  changes: z.array(z.string().min(1).max(500)).max(20).optional(),
  cost: z.unknown().optional(),
  trust: z.literal("untrusted").optional(),
})
const commit = z.strictObject({ planId: z.string().min(1) })

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** A JSON Schema converted once, or the reason it is not one this package can check. */
function codecOf(schema: JsonSchema): { ok: true; codec: z.ZodType } | { ok: false; problem: string } {
  try {
    return { ok: true, codec: z.fromJSONSchema(schema as never) }
  } catch (error) {
    return { ok: false, problem: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * The problems with a handler's declared schema: it must be an object schema, so the register can add `account` and
 * address a call's fields, and it must be a JSON Schema this package can check.
 */
export function inputSchemaProblems(schema: unknown): string[] {
  if (!plain(schema)) return ["the input schema must be an object"]
  if (schema["type"] !== "object") return ['the input schema must have type: "object"']
  const support = jsonSchemaSupportProblems(schema)
  if (support.length > 0) return support.map((problem) => `the input schema is not a JSON Schema this package can check: ${problem}`)
  const codec = codecOf(schema as JsonSchema)
  return codec.ok ? [] : [`the input schema is not a JSON Schema this package can check: ${codec.problem}`]
}

/** The problems with a handler's declared answer schema. */
export function outputSchemaProblems(schema: unknown): string[] {
  if (!plain(schema)) return ["the output schema must be an object"]
  const support = jsonSchemaSupportProblems(schema)
  if (support.length > 0) return support.map((problem) => `the output schema is not a JSON Schema this package can check: ${problem}`)
  const codec = codecOf(schema as JsonSchema)
  return codec.ok ? [] : [`the output schema is not a JSON Schema this package can check: ${codec.problem}`]
}

const INVALID_VALUE_ISSUE: JsonSchemaNumberIssue = {
  code: "invalid_value",
  path: [],
  message: "does not satisfy the schema",
  problem: "the value: does not satisfy the schema",
}

function exactIssueList(issues: readonly JsonSchemaNumberIssue[]): readonly JsonSchemaNumberIssue[] {
  return issues.length > 0 ? issues : [INVALID_VALUE_ISSUE]
}

/** A JSON Schema validation failure from the exact evaluator with its redacted JSON pointer path and error code. */
function exactProblem(issues: readonly JsonSchemaNumberIssue[]): { readonly ok: false; readonly problems: string[]; readonly problem: InputProblem } {
  const list = exactIssueList(issues)
  const first = list[0]!
  const pointer = first.path.length === 0 ? "/" : `/${first.path.map((segment) => escapePathSegment(String(segment))).join("/")}`
  const redacted = Math.max(...list.map((issue) => issue.redactedKeys ?? 0))
  return {
    ok: false,
    problems: list.map((issue) => issue.problem),
    problem: {
      code: first.code,
      path: pointer,
      count: list.length,
      ...(redacted > 0 ? { unknownKeyCount: Math.min(UNKNOWN_KEYS_LIMIT, redacted) } : {}),
    },
  }
}

/** The value checked against one JSON Schema, or every problem named by its path. */
export function validate(schema: JsonSchema, value: unknown): Checked<unknown> {
  const exact = jsonSchemaNumberEvaluation(schema, value)
  if (exact.checked && (exact.issues.length > 0 || !exact.valid)) {
    return { ok: false, problems: exactIssueList(exact.issues).map((issue) => issue.problem) }
  }
  if (exact.checked && exactSchemaEvaluatorSupported(schema)) return { ok: true, value }
  const codec = codecOf(schema)
  if (!codec.ok) return { ok: false, problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`] }
  const result = codec.codec.safeParse(value)
  if (result.success) return { ok: true, value: result.data }
  return { ok: false, problems: problemsOf(result.error) }
}

const KNOWN_PROBLEM_CODES = new Set([
  "invalid_type",
  "too_big",
  "too_small",
  "invalid_format",
  "not_multiple_of",
  "unrecognized_keys",
  "invalid_union",
  "invalid_key",
  "invalid_element",
  "invalid_value",
  "custom",
])

const UNKNOWN_KEYS_LIMIT = 20

function escapePathSegment(segment: string): string {
  return segment.replaceAll("~", "~0").replaceAll("/", "~1")
}

function resolvePointer(root: JsonSchema, pointer: string): JsonSchema | undefined {
  if (!pointer.startsWith("#/")) return undefined
  let current: unknown = root
  for (const part of pointer.slice(2).split("/")) {
    if (!plain(current)) return undefined
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!Object.hasOwn(current, decoded)) return undefined
    current = current[decoded]
  }
  return plain(current) ? current : undefined
}

function expandSchemas(root: JsonSchema, schemas: readonly JsonSchema[], seen: Set<JsonSchema> = new Set()): JsonSchema[] {
  const out: JsonSchema[] = []
  for (const schema of schemas) {
    if (seen.has(schema)) continue
    seen.add(schema)
    if (typeof schema["$ref"] === "string") {
      const target = resolvePointer(root, schema["$ref"])
      if (target !== undefined) out.push(...expandSchemas(root, [target], seen))
    }
    let hasComposite = false
    for (const key of ["allOf", "anyOf", "oneOf"] as const) {
      const branches = schema[key]
      if (!Array.isArray(branches)) continue
      hasComposite = true
      const subSchemas = branches.filter(plain)
      out.push(...expandSchemas(root, subSchemas, seen))
    }
    if (!hasComposite || plain(schema["properties"]) || plain(schema["items"]) || Array.isArray(schema["prefixItems"])) {
      out.push(schema)
    }
  }
  return out
}

function stepDeclaredProperty(root: JsonSchema, current: readonly JsonSchema[], key: string): JsonSchema[] {
  const next: JsonSchema[] = []
  for (const schema of expandSchemas(root, current)) {
    const props = schema["properties"]
    if (plain(props) && Object.hasOwn(props, key)) {
      const child = props[key]
      if (plain(child)) next.push(child)
    }
  }
  return next
}

function stepArrayIndex(root: JsonSchema, current: readonly JsonSchema[], index: number): { readonly matched: boolean; readonly next: JsonSchema[] } {
  let matched = false
  const next: JsonSchema[] = []
  for (const schema of expandSchemas(root, current)) {
    const isArray =
      schema["type"] === "array" ||
      (Array.isArray(schema["type"]) && schema["type"].includes("array")) ||
      plain(schema["items"]) ||
      Array.isArray(schema["prefixItems"])
    if (!isArray) continue
    matched = true
    const prefix = schema["prefixItems"]
    if (Array.isArray(prefix) && index >= 0 && index < prefix.length && plain(prefix[index])) {
      next.push(prefix[index] as JsonSchema)
    } else if (plain(schema["items"])) {
      next.push(schema["items"] as JsonSchema)
    }
  }
  return { matched, next }
}

/** Plain issue shape extracted from zod without exposing zod types in `.d.ts`. */
export interface ValidationIssue {
  readonly code: string
  readonly path: readonly PropertyKey[]
  readonly keys?: readonly unknown[] | undefined
}

/**
 * Extract closed `problem_code`, schema-declared `problem_path`, `problem_count` and the count of undeclared keys from
 * Zod issues against a JSON Schema. Undeclared key names are never recorded as typed (#206): a key name is caller
 * text and could carry a secret, so only the count is kept.
 */
export function extractInputProblem(schema: JsonSchema, issues: readonly ValidationIssue[]): InputProblem {
  let unknownKeyCount = 0
  const addUnknown = (_raw: string): void => {
    if (unknownKeyCount < UNKNOWN_KEYS_LIMIT) unknownKeyCount += 1
  }

  let firstPath = "/"
  for (let i = 0; i < issues.length; i += 1) {
    const issue = issues[i]!
    const safeSegments: string[] = []
    let current: JsonSchema[] = [schema]
    let stopped = false

    for (const segment of issue.path) {
      if (typeof segment === "number") {
        const stepped = stepArrayIndex(schema, current, segment)
        if (!stepped.matched) {
          stopped = true
          break
        }
        safeSegments.push(String(segment))
        current = stepped.next
        continue
      }
      if (typeof segment === "string") {
        const next = stepDeclaredProperty(schema, current, segment)
        if (next.length === 0) {
          addUnknown(segment)
          stopped = true
          break
        }
        safeSegments.push(escapePathSegment(segment))
        current = next
        continue
      }
      stopped = true
      break
    }

    if (!stopped && issue.code === "unrecognized_keys" && "keys" in issue && Array.isArray(issue.keys)) {
      for (const key of issue.keys) {
        if (typeof key === "string") addUnknown(key)
      }
    }

    if (i === 0) {
      firstPath = safeSegments.length === 0 ? "/" : `/${safeSegments.join("/")}`
    }
  }

  const rawCode = issues[0]?.code ?? "invalid_value"
  const code = KNOWN_PROBLEM_CODES.has(rawCode) ? rawCode : "invalid_value"
  return {
    code,
    path: firstPath,
    count: Math.max(1, issues.length),
    ...(unknownKeyCount === 0 ? {} : { unknownKeyCount }),
  }
}

/** Validate `value` against `schema`, returning sanitized `InputProblem` details on failure. */
export function validateWithDetails(
  schema: JsonSchema,
  value: unknown,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly problems: string[]; readonly problem: InputProblem } {
  const exact = jsonSchemaNumberEvaluation(schema, value)
  if (exact.checked && (exact.issues.length > 0 || !exact.valid)) return exactProblem(exact.issues)
  if (exact.checked && exactSchemaEvaluatorSupported(schema)) return { ok: true, value }
  const codec = codecOf(schema)
  if (!codec.ok) {
    return {
      ok: false,
      problems: [`the schema is not a JSON Schema this package can check: ${codec.problem}`],
      problem: { code: "invalid_value", path: "/", count: 1 },
    }
  }
  const result = codec.codec.safeParse(value)
  if (result.success) return { ok: true, value: result.data }
  return {
    ok: false,
    problems: problemsOf(result.error),
    problem: extractInputProblem(schema, result.error.issues),
  }
}

/**
 * The plan handler's answer, checked: a committing method, the preview fields it carries, and no `planId`. Private
 * plan data is kept, because the commit handler receives the whole answer as `call.plan`.
 */
export function validatePlanAnswer(value: unknown): Checked<Record<string, unknown>> {
  if (plain(value) && Object.hasOwn(value, "planId")) {
    return { ok: false, problems: ["a plan handler must not answer a planId; the register mints it and adds it to the plan"] }
  }
  const result = planAnswer.safeParse(value)
  return result.success ? { ok: true, value: result.data as Record<string, unknown> } : { ok: false, problems: problemsOf(result.error) }
}

/** A commit's input, checked: exactly `{ planId }`. */
export function validateCommitInput(
  value: unknown,
): { readonly ok: true; readonly value: { planId: string } } | { readonly ok: false; readonly problems: string[]; readonly problem: InputProblem } {
  const result = commit.safeParse(value)
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, problems: problemsOf(result.error), problem: extractInputProblem(COMMIT_INPUT, result.error.issues) }
}

/**
 * The tool's input schema: the handler's own, with `account` added for a method declared `accounts: "optional"` and
 * `intent` added for an escape-hatch method declared `intent: true`.
 */
export function toolInputSchema(
  item: { readonly accounts?: "optional" | "none" | undefined; readonly commits?: string | undefined; readonly intent?: true | undefined },
  handlerInput: JsonSchema,
): JsonSchema {
  // A commit takes exactly { planId }; the grant names the account, so no account property is added.
  if (item.commits !== undefined) return COMMIT_INPUT
  const base = handlerInput
  const properties = plain(base["properties"]) ? { ...(base["properties"] as Record<string, unknown>) } : {}
  const required = Array.isArray(base["required"]) ? [...(base["required"] as unknown[])] : []
  const declaresAccount = Object.hasOwn(properties, "account") || required.includes("account")
  if (item.accounts === "optional") {
    if (declaresAccount) throw new Error("register: a method with accounts: optional gets account from the register; remove it from the handler's input schema")
    // No `pattern`: OpenCode 2.5.1 disables JSON Schema patterns unless a schema is trusted. `accounts` checks the
    // alias instead, and the description tells the model what one looks like.
    properties["account"] = { type: "string", description: "The account alias, such as work; omit it when the plugin has one account." }
  } else if (declaresAccount) {
    throw new Error('register: a method with accounts: none cannot take an account; remove account from the handler\'s input schema')
  }
  const declaresIntent = Object.hasOwn(properties, "intent") || required.includes("intent")
  if (item.intent === true) {
    if (declaresIntent) throw new Error("register: a method with intent: true gets intent from the register; remove it from the handler's input schema")
    properties["intent"] = { type: "string", minLength: 1, maxLength: 200, description: "Short statement of the goal for this escape-hatch call." }
  }
  return { ...base, type: "object", properties, ...(required.length === 0 ? {} : { required }) }
}
