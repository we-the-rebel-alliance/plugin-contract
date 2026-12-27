/**
 * How a module exposes a schema: zod is the source of truth inside the package, and it never leaves it.
 *
 * zod is bundled into `dist/`, so a consumer installs nothing. For the same reason no public type may name zod: a
 * `.d.ts` that imports "zod" would need zod installed. A module therefore exports a `Validator<T>`, whose type is plain
 * TypeScript, and the JSON Schema generated from the zod schema (`jsonSchema()`; `npm run build` writes every schema
 * in `SCHEMAS` to `dist/schemas/`). `npm run check:dist` fails when a published `.d.ts` reaches a package import.
 */
import * as z from "zod"
import { canonicalJson } from "../manifest/canonical.ts"
import type { Checked, Validator } from "./checked.ts"

export type { Checked, Validator } from "./checked.ts"

/** A path as a person reads it: `items[2].title`, or `the value` for the root. */
export function pathText(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "the value"
  return path
    .map((part, index) => (typeof part === "number" ? `[${part}]` : index === 0 ? String(part) : `.${String(part)}`))
    .join("")
}

/** zod's issues as one sentence each, path first. */
export function problemsOf(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${pathText(issue.path)}: ${issue.message}`)
}

const DECIMAL_NUMBER = /^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/

/**
 * A finite number's canonical IEEE-754 binary64 shortest roundtrip decimal (`String(value)`) as an integer and a power
 * of ten. JSON numeric tokens are parsed to binary64 before this check; callers that need exact integer micros use
 * `usd_micros` instead of comparing decimal JSON tokens.
 */
function decimalParts(value: number): { readonly digits: bigint; readonly exponent: number } | undefined {
  if (!Number.isFinite(value)) return undefined
  const match = DECIMAL_NUMBER.exec(String(Math.abs(value)))
  if (match === null) return undefined
  const fraction = match[2] ?? ""
  const exponent = match[3] === undefined ? 0 : Number(match[3])
  if (!Number.isSafeInteger(exponent)) return undefined
  return { digits: BigInt(`${match[1]}${fraction}`), exponent: exponent - fraction.length }
}

/**
 * Whether `value` is mathematically an integer multiple of `divisor` in the canonical binary64 decimal strings, not
 * within a floating tolerance. For `multipleOf: 0.000001`, binary64 ULP exceeds 1e-6 at 2^33, so consumers must use
 * this canonical double roundtrip rule (or the exact integer `usd_micros` alternative) for parity.
 */
export function isExactMultiple(value: number, divisor: number): boolean {
  if (!Number.isFinite(value) || !Number.isFinite(divisor) || divisor === 0) return false
  const numerator = decimalParts(value)
  const denominator = decimalParts(divisor)
  if (numerator === undefined || denominator === undefined || denominator.digits === 0n) return false
  const shift = numerator.exponent - denominator.exponent
  let top = numerator.digits
  let bottom = denominator.digits
  if (shift >= 0) top *= 10n ** BigInt(shift)
  else bottom *= 10n ** BigInt(-shift)
  return bottom !== 0n && top % bottom === 0n
}

/** One exact-schema failure at a safe value path. Caller-supplied additional/pattern keys are redacted (#206). */
export interface JsonSchemaNumberIssue {
  readonly code: string
  readonly path: readonly PropertyKey[]
  readonly divisor?: number
  readonly message: string
  readonly problem: string
  readonly redactedKeys?: number
}

interface EvalResult {
  readonly valid: boolean
  readonly issues: readonly JsonSchemaNumberIssue[]
}

/** Maximum schema evaluation steps per call so recursive branches cannot stall the process. */
export const VALIDATOR_STEP_LIMIT = 250_000

interface EvalContext {
  readonly root: unknown
  readonly refs: ReadonlySet<string>
  readonly steps: { count: number; readonly limit: number }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function jsonEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length && left.every((item, index) => jsonEqual(item, right[index]))
  }
  if (isRecord(left)) {
    if (!isRecord(right)) return false
    const keys = Object.keys(left)
    return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]))
  }
  return false
}

function matchesType(value: unknown, type: unknown): boolean {
  if (type === "null") return value === null
  if (type === "boolean") return typeof value === "boolean"
  if (type === "object") return isRecord(value)
  if (type === "array") return Array.isArray(value)
  if (type === "number") return typeof value === "number" && Number.isFinite(value)
  if (type === "integer") return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value)
  if (type === "string") return typeof value === "string"
  return false
}

function resolveRef(root: unknown, ref: string): unknown {
  if (ref === "#") return root
  if (!ref.startsWith("#/")) return undefined
  let current: unknown = root
  for (const segment of ref.slice(2).split("/")) {
    let part: string
    try {
      part = decodeURIComponent(segment)
    } catch {
      part = segment
    }
    part = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (Array.isArray(current)) {
      const index = Number(part)
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined
      current = current[index]
    } else if (isRecord(current) && Object.hasOwn(current, part)) {
      current = current[part]
    } else {
      return undefined
    }
  }
  return current
}

function hasMultipleOf(node: unknown, seen: Set<object> = new Set()): boolean {
  if (typeof node !== "object" || node === null) return false
  if (seen.has(node)) return false
  seen.add(node)
  if (Array.isArray(node)) return node.some((item) => hasMultipleOf(item, seen))
  const record = node as Record<string, unknown>
  if (typeof record["multipleOf"] === "number") return true
  return Object.values(record).some((value) => hasMultipleOf(value, seen))
}

const UNSUPPORTED_EVALUATOR_KEYWORDS = new Set([
  "unevaluatedProperties",
  "unevaluatedItems",
  "$dynamicRef",
  "$dynamicAnchor",
  "contentEncoding",
  "contentMediaType",
  "contentSchema",
])

const EVALUATOR_KEYWORDS = new Set([
  "$schema",
  "$id",
  "$comment",
  "$defs",
  "definitions",
  "$ref",
  "title",
  "description",
  "default",
  "examples",
  "readOnly",
  "writeOnly",
  "deprecated",
  "type",
  "enum",
  "const",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "contains",
  "minContains",
  "maxContains",
  "prefixItems",
  "items",
  "additionalItems",
  "properties",
  "required",
  "additionalProperties",
  "patternProperties",
  "propertyNames",
  "minProperties",
  "maxProperties",
  "dependentRequired",
  "dependentSchemas",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
])

const RECORD_SCHEMA_CONTAINERS = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"] as const
const ARRAY_SCHEMA_CONTAINERS = ["allOf", "anyOf", "oneOf", "prefixItems"] as const

function schemaChildren(node: Record<string, unknown>): unknown[] {
  const children: unknown[] = []
  for (const key of RECORD_SCHEMA_CONTAINERS) {
    const value = node[key]
    if (isRecord(value)) children.push(...Object.values(value))
  }
  for (const key of ARRAY_SCHEMA_CONTAINERS) {
    const value = node[key]
    if (Array.isArray(value)) children.push(...value)
  }
  const items = node["items"]
  if (Array.isArray(items)) children.push(...items)
  else if (Object.hasOwn(node, "items")) children.push(items)
  for (const key of ["additionalProperties", "additionalItems", "not", "if", "then", "else", "contains", "propertyNames"] as const) {
    if (Object.hasOwn(node, key)) children.push(node[key])
  }
  return children
}

/** Container keywords with a wrong JSON type are malformed schemas and must fail closed. */
function malformedContainerProblems(node: Record<string, unknown>): string[] {
  const problems: string[] = []
  for (const key of RECORD_SCHEMA_CONTAINERS) {
    if (Object.hasOwn(node, key) && !isRecord(node[key])) problems.push(`schema keyword ${key} must be an object`)
  }
  if (Object.hasOwn(node, "dependentRequired") && !isRecord(node["dependentRequired"])) problems.push("schema keyword dependentRequired must be an object")
  for (const key of ARRAY_SCHEMA_CONTAINERS) {
    if (Object.hasOwn(node, key) && !Array.isArray(node[key])) problems.push(`schema keyword ${key} must be an array`)
  }
  if (Object.hasOwn(node, "required") && !Array.isArray(node["required"])) problems.push("schema keyword required must be an array")
  if (Object.hasOwn(node, "enum") && !Array.isArray(node["enum"])) problems.push("schema keyword enum must be an array")
  return problems
}

/** Schema constructs the exact evaluator cannot faithfully apply; these fail closed with a non-empty issue. */
function schemaSupportIssues(schema: unknown): JsonSchemaNumberIssue[] {
  const issues: JsonSchemaNumberIssue[] = []
  const seen = new Set<object>()
  const add = (message: string): void => {
    issues.push({ code: "invalid_value", path: [], message, problem: `${pathText([])}: ${message}` })
  }
  const visit = (node: unknown): void => {
    if (typeof node === "boolean") return
    if (!isRecord(node)) {
      add("schema node must be an object or boolean")
      return
    }
    if (seen.has(node)) return
    seen.add(node)
    for (const key of Object.keys(node)) {
      if (UNSUPPORTED_EVALUATOR_KEYWORDS.has(key)) add(`schema uses unsupported keyword ${key}`)
    }
    if (Object.hasOwn(node, "$id") && (typeof node["$id"] !== "string" || !node["$id"].startsWith("#"))) {
      add("schema uses an unsupported non-fragment $id")
    }
    if (Object.hasOwn(node, "$ref")) {
      const ref = node["$ref"]
      if (typeof ref !== "string" || !ref.startsWith("#")) add("schema uses an unsupported non-fragment $ref")
      else if (resolveRef(schema, ref) === undefined) add("schema $ref cannot be resolved locally")
    }
    if (Object.hasOwn(node, "multipleOf")) {
      const multiple = node["multipleOf"]
      if (typeof multiple !== "number" || !Number.isFinite(multiple) || multiple <= 0) add("schema multipleOf must be a positive finite number")
    }
    if (Object.hasOwn(node, "pattern")) {
      const pattern = node["pattern"]
      if (typeof pattern !== "string") add("schema pattern must be a string")
      else {
        try {
          new RegExp(pattern)
        } catch {
          add("schema pattern is not a valid regular expression")
        }
      }
    }
    for (const problem of malformedContainerProblems(node)) add(problem)
    if (isRecord(node["patternProperties"])) {
      for (const pattern of Object.keys(node["patternProperties"])) {
        try {
          new RegExp(pattern)
        } catch {
          add("schema patternProperties pattern is not a valid regular expression")
        }
      }
    }
    for (const child of schemaChildren(node)) visit(child)
  }
  visit(schema)
  return issues
}

/** Schema-support failures as path-first sentences, exported for declaration checks. */
export function jsonSchemaSupportProblems(schema: unknown): string[] {
  return schemaSupportIssues(schema).map((issue) => issue.problem)
}

/**
 * Exact-decimal and branch-aware evaluation of a JSON Schema value. Every invalid outcome carries at least one issue
 * with a safe path, error code and message; `multipleOf` uses canonical binary64 decimal strings, not a tolerance.
 * Paths through caller-supplied `additionalProperties` or `patternProperties` keys are redacted to the parent path.
 */
function evaluateSchema(
  node: unknown,
  value: unknown,
  path: PropertyKey[],
  report: readonly PropertyKey[],
  redacted: ReadonlySet<number>,
  ctx: EvalContext,
): EvalResult {
  ctx.steps.count += 1 + Math.floor(path.length / 8)
  if (ctx.steps.count > ctx.steps.limit) {
    const message = `schema evaluation exceeded the step limit of ${ctx.steps.limit}`
    return {
      valid: false,
      issues: [{
        code: "invalid_value",
        path: [...report],
        message,
        problem: `${pathText(report)}: ${message}`,
        ...(redacted.size > 0 ? { redactedKeys: redacted.size } : {}),
      }],
    }
  }
  if (node === true) return { valid: true, issues: [] }
  let valid = true
  const issues: JsonSchemaNumberIssue[] = []
  const add = (code: string, message: string, issuePath: readonly PropertyKey[] = report, issueRedacted = redacted.size, divisor?: number): void => {
    valid = false
    issues.push({
      code,
      path: [...issuePath],
      ...(divisor === undefined ? {} : { divisor }),
      message,
      problem: `${pathText(issuePath)}: ${message}`,
      ...(issueRedacted > 0 ? { redactedKeys: issueRedacted } : {}),
    })
  }
  if (node === false) {
    add("invalid_value", "is not allowed")
    return { valid, issues }
  }
  if (!isRecord(node)) {
    add("invalid_value", "schema node must be an object or boolean")
    return { valid, issues }
  }
  const record = node
  const childReport = (key: PropertyKey): readonly PropertyKey[] => (redacted.size > 0 ? report : [...report, key])
  const merge = (result: EvalResult): void => {
    if (!result.valid) valid = false
    for (const issue of result.issues) issues.push(issue)
  }

  for (const key of Object.keys(record)) {
    if (UNSUPPORTED_EVALUATOR_KEYWORDS.has(key)) add("invalid_value", `schema uses unsupported keyword ${key}`)
  }
  for (const problem of malformedContainerProblems(record)) add("invalid_value", problem)
  if (Object.hasOwn(record, "$id") && (typeof record["$id"] !== "string" || !record["$id"].startsWith("#"))) {
    add("invalid_value", "schema uses an unsupported non-fragment $id")
  }

  if (Object.hasOwn(record, "$ref")) {
    const ref = record["$ref"]
    if (typeof ref !== "string" || !ref.startsWith("#")) {
      add("invalid_value", "schema uses an unsupported non-fragment $ref")
    } else {
      const target = resolveRef(ctx.root, ref)
      if (target === undefined) add("invalid_value", "schema $ref cannot be resolved locally")
      else {
        const key = `${ref}\u0000${JSON.stringify(path)}`
        if (!ctx.refs.has(key)) {
          const next: EvalContext = { root: ctx.root, refs: new Set([...ctx.refs, key]), steps: ctx.steps }
          merge(evaluateSchema(target, value, path, report, redacted, next))
        }
      }
    }
  }

  if (Object.hasOwn(record, "type")) {
    const raw = record["type"]
    const types = Array.isArray(raw) ? raw : [raw]
    if (!types.some((type) => matchesType(value, type))) add("invalid_type", `must be ${types.map(String).join(" or ")}`)
  }
  if (Array.isArray(record["enum"]) && !record["enum"].some((entry) => jsonEqual(entry, value))) add("invalid_value", "must be one of the allowed values")
  if (Object.hasOwn(record, "const") && !jsonEqual(record["const"], value)) add("invalid_value", "must equal the required value")

  if (Object.hasOwn(record, "multipleOf")) {
    const divisor = record["multipleOf"]
    if (typeof divisor !== "number" || !Number.isFinite(divisor) || divisor <= 0) {
      add("invalid_value", "schema multipleOf must be a positive finite number")
    } else if (typeof value === "number" && !isExactMultiple(value, divisor)) {
      add("not_multiple_of", `must be a multiple of ${divisor}`, report, redacted.size, divisor)
    }
  }

  if (typeof value === "number") {
    if (typeof record["minimum"] === "number" && !(value >= record["minimum"])) add("too_small", `must be at least ${record["minimum"]}`)
    if (typeof record["maximum"] === "number" && !(value <= record["maximum"])) add("too_big", `must be at most ${record["maximum"]}`)
    if (typeof record["exclusiveMinimum"] === "number" && !(value > record["exclusiveMinimum"])) add("too_small", `must be greater than ${record["exclusiveMinimum"]}`)
    if (typeof record["exclusiveMaximum"] === "number" && !(value < record["exclusiveMaximum"])) add("too_big", `must be less than ${record["exclusiveMaximum"]}`)
  }

  if (typeof value === "string") {
    const length = [...value].length
    if (typeof record["minLength"] === "number" && length < record["minLength"]) add("too_small", `must be at least ${record["minLength"]} characters`)
    if (typeof record["maxLength"] === "number" && length > record["maxLength"]) add("too_big", `must be at most ${record["maxLength"]} characters`)
    if (typeof record["pattern"] === "string") {
      try {
        if (!new RegExp(record["pattern"]).test(value)) add("invalid_value", "must match the required pattern")
      } catch {
        add("invalid_value", "schema pattern is not a valid regular expression")
      }
    }
  }

  if (Array.isArray(value)) {
    const prefix = record["prefixItems"]
    const prefixLength = Array.isArray(prefix) ? prefix.length : 0
    if (Array.isArray(prefix)) {
      for (let index = 0; index < Math.min(prefix.length, value.length); index++) {
        const child = prefix[index]
        if (child !== undefined) merge(evaluateSchema(child, value[index], [...path, index], childReport(index), redacted, ctx))
      }
    }
    if (Array.isArray(record["items"])) {
      const tuple = record["items"]
      for (let index = 0; index < Math.min(tuple.length, value.length); index++) {
        merge(evaluateSchema(tuple[index], value[index], [...path, index], childReport(index), redacted, ctx))
      }
      if (Object.hasOwn(record, "additionalItems") && value.length > tuple.length) {
        for (let index = tuple.length; index < value.length; index++) {
          merge(evaluateSchema(record["additionalItems"], value[index], [...path, index], childReport(index), redacted, ctx))
        }
      }
    } else if (Object.hasOwn(record, "items")) {
      for (let index = prefixLength; index < value.length; index++) {
        merge(evaluateSchema(record["items"], value[index], [...path, index], childReport(index), redacted, ctx))
      }
    }
    if (typeof record["minItems"] === "number" && value.length < record["minItems"]) add("too_small", `must have at least ${record["minItems"]} items`)
    const overMax = typeof record["maxItems"] === "number" && value.length > record["maxItems"]
    if (overMax) add("too_big", `must have at most ${record["maxItems"]} items`)
    if (record["uniqueItems"] === true && !overMax) {
      const seen = new Set<string>()
      for (const item of value) {
        let key: string
        try {
          key = canonicalJson(item)
        } catch {
          add("invalid_value", "items must be JSON values for uniqueItems")
          break
        }
        if (seen.has(key)) {
          add("invalid_value", "must not contain duplicate items")
          break
        }
        seen.add(key)
      }
    }
    if (Object.hasOwn(record, "contains")) {
      let matches = 0
      for (const item of value) if (evaluateSchema(record["contains"], item, path, report, redacted, ctx).valid) matches++
      const minimum = typeof record["minContains"] === "number" ? record["minContains"] : 1
      const maximum = typeof record["maxContains"] === "number" ? record["maxContains"] : undefined
      if (matches < minimum) add("invalid_value", "must contain an item matching the required schema")
      else if (maximum !== undefined && matches > maximum) add("invalid_value", "contains too many matching items")
    }
  }

  if (isRecord(value)) {
    const keys = Object.keys(value)
    if (Array.isArray(record["required"])) {
      for (const key of record["required"]) if (typeof key === "string" && !Object.hasOwn(value, key)) add("invalid_value", "is required", childReport(key))
    }
    const properties = isRecord(record["properties"]) ? record["properties"] : undefined
    if (properties !== undefined) {
      for (const [key, child] of Object.entries(properties)) {
        if (Object.hasOwn(value, key)) merge(evaluateSchema(child, value[key], [...path, key], childReport(key), redacted, ctx))
        if (ctx.steps.count > ctx.steps.limit) break
      }
    }
    const untrusted = new Set([...redacted, path.length])
    const patterns: { readonly regex: RegExp; readonly child: unknown }[] = []
    if (isRecord(record["patternProperties"])) {
      for (const [pattern, child] of Object.entries(record["patternProperties"])) {
        try {
          const regex = new RegExp(pattern)
          patterns.push({ regex, child })
          for (const key of keys) {
            if (regex.test(key)) merge(evaluateSchema(child, value[key], [...path, key], report, untrusted, ctx))
          }
        } catch {
          add("invalid_value", "schema patternProperties pattern is not a valid regular expression")
        }
      }
    }
    if (Object.hasOwn(record, "additionalProperties")) {
      const declared = new Set(properties === undefined ? [] : Object.keys(properties))
      for (const key of keys) {
        if (declared.has(key) || patterns.some(({ regex }) => regex.test(key))) continue
        merge(evaluateSchema(record["additionalProperties"], value[key], [...path, key], report, untrusted, ctx))
      }
    }
    if (Object.hasOwn(record, "propertyNames")) {
      for (const key of keys) if (!evaluateSchema(record["propertyNames"], key, path, report, redacted, ctx).valid) add("invalid_value", "property name is not allowed")
    }
    if (typeof record["minProperties"] === "number" && keys.length < record["minProperties"]) add("too_small", `must have at least ${record["minProperties"]} properties`)
    if (typeof record["maxProperties"] === "number" && keys.length > record["maxProperties"]) add("too_big", `must have at most ${record["maxProperties"]} properties`)
    if (isRecord(record["dependentRequired"])) {
      for (const [key, required] of Object.entries(record["dependentRequired"])) {
        if (Object.hasOwn(value, key) && Array.isArray(required)) {
          for (const dependency of required) {
            if (typeof dependency === "string" && !Object.hasOwn(value, dependency)) add("invalid_value", "is required by a dependent property", childReport(dependency))
          }
        }
      }
    }
    if (isRecord(record["dependentSchemas"])) {
      for (const [key, child] of Object.entries(record["dependentSchemas"])) {
        if (Object.hasOwn(value, key)) merge(evaluateSchema(child, value, path, report, redacted, ctx))
      }
    }
  }

  if (Array.isArray(record["allOf"])) {
    for (const branch of record["allOf"]) merge(evaluateSchema(branch, value, path, report, redacted, ctx))
  }
  if (Array.isArray(record["anyOf"])) {
    let matched = false
    const branchIssues: JsonSchemaNumberIssue[] = []
    for (const branch of record["anyOf"]) {
      const result = evaluateSchema(branch, value, path, report, redacted, ctx)
      if (result.valid) {
        matched = true
        break
      }
      for (const issue of result.issues) branchIssues.push(issue)
      if (ctx.steps.count > ctx.steps.limit) break
    }
    if (!matched) {
      valid = false
      if (branchIssues.length > 0) {
        for (const issue of branchIssues) issues.push(issue)
      } else {
        add("invalid_union", "must match at least one schema in anyOf")
      }
    }
  }
  if (Array.isArray(record["oneOf"])) {
    const results: EvalResult[] = []
    for (const branch of record["oneOf"]) {
      results.push(evaluateSchema(branch, value, path, report, redacted, ctx))
      if (ctx.steps.count > ctx.steps.limit) break
    }
    const matched = ctx.steps.count > ctx.steps.limit ? 0 : results.filter((result) => result.valid).length
    if (matched !== 1) {
      valid = false
      if (matched === 0) {
        let carried = 0
        for (const result of results) {
          for (const issue of result.issues) {
            issues.push(issue)
            carried++
          }
        }
        if (carried === 0) add("invalid_union", "must match exactly one schema in oneOf")
      } else {
        add("invalid_union", "must match exactly one schema in oneOf")
      }
    }
  }
  if (Object.hasOwn(record, "not")) {
    if (evaluateSchema(record["not"], value, path, report, redacted, ctx).valid) add("invalid_value", "must not match the forbidden schema")
  }
  if (Object.hasOwn(record, "if")) {
    const condition = evaluateSchema(record["if"], value, path, report, redacted, ctx)
    if (condition.valid) {
      if (Object.hasOwn(record, "then")) merge(evaluateSchema(record["then"], value, path, report, redacted, ctx))
    } else if (Object.hasOwn(record, "else")) {
      merge(evaluateSchema(record["else"], value, path, report, redacted, ctx))
    }
  }

  if (!valid && issues.length === 0) add("invalid_value", "does not satisfy the schema")
  return { valid, issues }
}

/** The exact evaluator's result when the schema needs exact checking; `checked` is false for plain schemas. */
export interface JsonSchemaNumberEvaluation {
  readonly checked: boolean
  readonly valid: boolean
  readonly issues: readonly JsonSchemaNumberIssue[]
}

/** Evaluate `schema` exactly, including support failures and branch-aware `multipleOf` paths. */
export function jsonSchemaNumberEvaluation(
  schema: unknown,
  value: unknown,
  options: { readonly stepLimit?: number; readonly steps?: { count: number } } = {},
): JsonSchemaNumberEvaluation {
  const support = schemaSupportIssues(schema)
  if (support.length > 0) return { checked: true, valid: false, issues: support }
  if (!hasMultipleOf(schema)) return { checked: false, valid: false, issues: [] }
  const limit = options.stepLimit ?? VALIDATOR_STEP_LIMIT
  const steps = options.steps ?? { count: 0 }
  const result = evaluateSchema(schema, value, [], [], new Set(), {
    root: schema,
    refs: new Set(),
    steps: Object.assign(steps, { limit }),
  })
  if (steps.count > limit) {
    const message = `schema evaluation exceeded the step limit of ${limit}`
    return {
      checked: true,
      valid: false,
      issues: [{ code: "invalid_value", path: [], message, problem: `the value: ${message}` }],
    }
  }
  const seen = new Set<string>()
  const issues: JsonSchemaNumberIssue[] = []
  for (const issue of result.issues) {
    const key = `${issue.code}\u0000${JSON.stringify(issue.path.map(String))}\u0000${issue.divisor ?? ""}\u0000${issue.message}\u0000${issue.redactedKeys ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    issues.push(issue)
  }
  if (!result.valid && issues.length === 0) {
    issues.push({ code: "invalid_value", path: [], message: "does not satisfy the schema", problem: `${pathText([])}: does not satisfy the schema` })
  }
  return { checked: true, valid: result.valid && issues.length === 0, issues }
}

/** Every exact-schema issue that applies to `value`, with branch-aware safe paths. */
export function jsonSchemaNumberIssues(schema: unknown, value: unknown): JsonSchemaNumberIssue[] {
  return [...jsonSchemaNumberEvaluation(schema, value).issues]
}

/** Every exact-schema failure in `value` that applies in `schema`, as path-first sentences. */
export function jsonSchemaNumberProblems(schema: unknown, value: unknown): string[] {
  return jsonSchemaNumberIssues(schema, value).map((issue) => issue.problem)
}

/** True when every schema-bearing keyword in `schema` is implemented by the exact evaluator. */
export function exactSchemaEvaluatorSupported(schema: unknown, seen: Set<object> = new Set()): boolean {
  if (typeof schema === "boolean") return true
  if (!isRecord(schema)) return false
  if (seen.has(schema)) return true
  seen.add(schema)
  for (const key of Object.keys(schema)) {
    if (!EVALUATOR_KEYWORDS.has(key)) return false
  }
  if (malformedContainerProblems(schema).length > 0) return false
  for (const child of schemaChildren(schema)) if (!exactSchemaEvaluatorSupported(child, seen)) return false
  return true
}

/**
 * A `Validator` over a JSON Schema the package writes as a document, not as zod. The events schemas are canonical
 * documents a consumer reads directly, so the bundle republishes them byte for byte; the check compiles them through
 * zod and applies the exact evaluator authoritatively whenever it covers the schema.
 */
export function jsonSchemaValidator<T = unknown>(name: string, schema: Record<string, unknown>): Validator<T> {
  let compiled: z.ZodType | undefined
  const codec = (): z.ZodType => {
    compiled ??= z.fromJSONSchema(schema as never)
    return compiled
  }
  const check = (value: unknown): Checked<T> => {
    const exact = jsonSchemaNumberEvaluation(schema, value)
    if (exact.checked && (exact.issues.length > 0 || !exact.valid)) {
      const issues = exact.issues.length > 0 ? exact.issues : [{ code: "invalid_value", path: [], message: "does not satisfy the schema", problem: `${pathText([])}: does not satisfy the schema` }]
      return { ok: false, problems: issues.map((issue) => issue.problem) }
    }
    if (exact.checked && exactSchemaEvaluatorSupported(schema)) return { ok: true, value: value as T }
    let parsed: z.ZodType
    try {
      parsed = codec()
    } catch (error) {
      return { ok: false, problems: [`the schema is not a JSON Schema this package can check: ${error instanceof Error ? error.message : String(error)}`] }
    }
    const result = parsed.safeParse(value)
    if (!result.success) return { ok: false, problems: problemsOf(result.error) }
    return { ok: true, value: result.data as T }
  }
  return {
    name,
    check,
    parse(value) {
      const checked = check(value)
      if (checked.ok) return checked.value
      throw new Error(`${name}: the value breaks the schema:\n- ${checked.problems.join("\n- ")}`)
    },
    jsonSchema() {
      return structuredClone(schema)
    },
  }
}

/** A `Validator` over a zod schema. Internal: modules export the validator, never the zod schema. */
export function validator<S extends z.ZodType>(name: string, schema: S): Validator<z.output<S>> {
  let generated: Record<string, unknown> | undefined
  const check = (value: unknown): Checked<z.output<S>> => {
    const result = schema.safeParse(value)
    return result.success ? { ok: true, value: result.data } : { ok: false, problems: problemsOf(result.error) }
  }
  return {
    name,
    check,
    parse(value) {
      const checked = check(value)
      if (checked.ok) return checked.value
      throw new Error(`${name}: the value breaks the schema:\n- ${checked.problems.join("\n- ")}`)
    },
    jsonSchema() {
      generated ??= z.toJSONSchema(schema, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>
      return structuredClone(generated)
    },
  }
}
