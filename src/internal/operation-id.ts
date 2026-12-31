/**
 * Shared rules for a direct write method's opt-in caller operation id field.
 *
 * The manifest names the field, and the method's input schema (on the manifest when carried and on the handler always)
 * must declare it as an optional bounded non-empty public string. The supported subset is deliberately conservative:
 * a direct `properties` declaration whose schema resolves through local refs to one plain string schema with explicit
 * `minLength` and `maxLength`. Combinators, matching `patternProperties`, applicable object `additionalProperties`,
 * `minProperties`, private marks and required keys are refused rather than evaluated speculatively.
 */
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
export const OPERATION_ID_FIELD_MAX = 64
export const OPERATION_ID_VALUE_MAX = 320

const plain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const UNSUPPORTED_PROPERTY_KEYS = new Set([
  "$ref",
  "$dynamicRef",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "dependentSchemas",
  "dependentRequired",
  "dependencies",
  "properties",
  "patternProperties",
  "additionalProperties",
  "unevaluatedProperties",
  "propertyNames",
  "items",
  "prefixItems",
  "contains",
])

/** Why the field name itself is unusable, or nothing. */
export function operationIdFieldNameProblem(value: unknown): string | undefined {
  if (typeof value !== "string" || !FIELD_NAME.test(value)) {
    return `must be a field name of letters, digits or underscores, at most ${OPERATION_ID_FIELD_MAX} characters`
  }
  if (value === "account" || value === "intent") return `must not name the register's ${value} selector`
  return undefined
}

function resolveRef(root: Record<string, unknown>, ref: string): Record<string, unknown> | undefined {
  if (!ref.startsWith("#/")) return undefined
  let current: unknown = root
  for (const part of ref.slice(2).split("/")) {
    const decoded = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!plain(current) || !Object.hasOwn(current, decoded)) return undefined
    current = current[decoded]
  }
  return plain(current) ? current : undefined
}

function schemaChildren(node: Record<string, unknown>): { readonly node: Record<string, unknown>; readonly combinator: boolean }[] {
  const out: { readonly node: Record<string, unknown>; readonly combinator: boolean }[] = []
  for (const key of ["allOf", "anyOf", "oneOf"] as const) {
    const branches = node[key]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) if (plain(branch)) out.push({ node: branch, combinator: true })
  }
  for (const key of ["if", "then", "else"] as const) {
    const branch = node[key]
    if (plain(branch)) out.push({ node: branch, combinator: true })
  }
  const dependent = node["dependentSchemas"]
  if (plain(dependent)) for (const branch of Object.values(dependent)) if (plain(branch)) out.push({ node: branch, combinator: true })
  return out
}

/** Root-applicable schema nodes, following local refs and root wrappers, with whether a combinator introduced them. */
function rootSchemas(root: Record<string, unknown>): { readonly node: Record<string, unknown>; readonly combinator: boolean }[] {
  const out: { readonly node: Record<string, unknown>; readonly combinator: boolean }[] = []
  const seen = new Set<string>()
  const visit = (current: Record<string, unknown>, combinator: boolean): void => {
    out.push({ node: current, combinator })
    if (typeof current["$ref"] === "string") {
      const target = resolveRef(root, current["$ref"])
      if (target !== undefined && !seen.has(current["$ref"])) {
        seen.add(current["$ref"])
        visit(target, combinator)
      }
    }
    for (const child of schemaChildren(current)) visit(child.node, true)
  }
  visit(root, false)
  return out
}

/** Whether any schema node reachable from this property subtree marks the value private. */
function schemaMarksPrivate(root: Record<string, unknown>, node: unknown, seenObjects = new Set<object>(), seenRefs = new Set<string>()): boolean {
  if (typeof node !== "object" || node === null) return false
  if (Array.isArray(node)) {
    if (seenObjects.has(node)) return false
    seenObjects.add(node)
    return node.some((item) => schemaMarksPrivate(root, item, seenObjects, seenRefs))
  }
  if (!plain(node)) return false
  if (node["writeOnly"] === true || node["private"] === true) return true
  if (seenObjects.has(node)) return false
  seenObjects.add(node)
  if (typeof node["$ref"] === "string") {
    const target = resolveRef(root, node["$ref"])
    if (target !== undefined && !seenRefs.has(node["$ref"])) {
      const next = new Set(seenRefs)
      next.add(node["$ref"])
      if (schemaMarksPrivate(root, target, seenObjects, next)) return true
    }
  }
  for (const held of Object.values(node)) {
    if (schemaMarksPrivate(root, held, seenObjects, seenRefs)) return true
  }
  return false
}

function requiredField(node: Record<string, unknown>, field: string): boolean {
  if (Array.isArray(node["required"]) && node["required"].includes(field)) return true
  const dependent = node["dependentRequired"]
  if (plain(dependent) && Object.values(dependent).some((held) => Array.isArray(held) && held.includes(field))) return true
  const legacy = node["dependencies"]
  if (plain(legacy) && Object.values(legacy).some((held) => Array.isArray(held) && held.includes(field))) return true
  return false
}

function matchingPatterns(node: Record<string, unknown>, field: string): { readonly schema: unknown; readonly invalid?: string }[] {
  const patterns = node["patternProperties"]
  if (!plain(patterns)) return []
  const matched: { readonly schema: unknown; readonly invalid?: string }[] = []
  for (const [pattern, schema] of Object.entries(patterns)) {
    try {
      if (new RegExp(pattern, "u").test(field)) matched.push({ schema })
    } catch {
      matched.push({ schema, invalid: pattern })
    }
  }
  return matched
}

function propertyResolver(root: Record<string, unknown>, property: Record<string, unknown>): { readonly nodes: Record<string, unknown>[]; readonly problem?: string } {
  const nodes: Record<string, unknown>[] = []
  const seenRefs = new Set<string>()
  let current: Record<string, unknown> | undefined = property
  while (current !== undefined) {
    nodes.push(current)
    if (typeof current["$ref"] === "string") {
      if (seenRefs.has(current["$ref"])) return { nodes, problem: "the operation id property schema has a recursive $ref" }
      seenRefs.add(current["$ref"])
      const target = resolveRef(root, current["$ref"])
      if (target === undefined) return { nodes, problem: "the operation id property schema references a schema that cannot be resolved" }
      current = target
      continue
    }
    current = undefined
  }
  return { nodes }
}

function propertyBounds(root: Record<string, unknown>, property: Record<string, unknown>, field: string): { readonly ok: true; readonly min: number; readonly max: number } | { readonly ok: false; readonly problem: string } {
  const resolved = propertyResolver(root, property)
  if (resolved.problem !== undefined) return { ok: false, problem: resolved.problem }
  let sawString = false
  let minLength = 0
  let maxLength = Number.POSITIVE_INFINITY
  for (const node of resolved.nodes) {
    for (const key of Object.keys(node)) {
      if (key === "$ref") continue
      if (UNSUPPORTED_PROPERTY_KEYS.has(key)) {
        return { ok: false, problem: `the input property "${field}" must be one plain bounded string schema without combinators or nested schemas` }
      }
    }
    if (node["writeOnly"] === true || node["private"] === true) return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` }
    const type = node["type"]
    if (type !== undefined) {
      if (type !== "string") return { ok: false, problem: `the input property "${field}" must have type "string"` }
      sawString = true
    }
    const min = node["minLength"]
    if (min !== undefined) {
      if (!(typeof min === "number" && Number.isInteger(min) && min >= 1)) return { ok: false, problem: `the input property "${field}" must declare minLength at least 1` }
      minLength = Math.max(minLength, min)
    }
    const max = node["maxLength"]
    if (max !== undefined) {
      if (!(typeof max === "number" && Number.isInteger(max) && max >= 1 && max <= OPERATION_ID_VALUE_MAX)) {
        return { ok: false, problem: `the input property "${field}" must declare maxLength from 1 to ${OPERATION_ID_VALUE_MAX}` }
      }
      maxLength = Math.min(maxLength, max)
    }
  }
  if (!sawString) return { ok: false, problem: `the input property "${field}" must have type "string"` }
  if (minLength < 1) return { ok: false, problem: `the input property "${field}" must declare minLength at least 1` }
  if (!Number.isFinite(maxLength)) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}` }
  if (maxLength < minLength) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${minLength} to ${OPERATION_ID_VALUE_MAX}` }
  return { ok: true, min: minLength, max: maxLength }
}

interface AnalyzedField {
  readonly min: number
  readonly max: number
}

function analyzeOperationIdField(schema: unknown, field: string): { readonly ok: true; readonly bounds: AnalyzedField } | { readonly ok: false; readonly problem: string } {
  if (!plain(schema)) return { ok: false, problem: "the input schema must be an object" }
  const roots = rootSchemas(schema)
  for (const { node } of roots) {
    if (node["writeOnly"] === true) return { ok: false, problem: "the input schema cannot be writeOnly while carrying a durable operation id" }
    if (node["private"] === true) return { ok: false, problem: "the input schema cannot be private while carrying a durable operation id" }
    if (requiredField(node, field)) return { ok: false, problem: `the input property "${field}" must be optional; remove it from required` }
    const minProperties = node["minProperties"]
    if (typeof minProperties === "number" && minProperties > 0) {
      return { ok: false, problem: `the input schema cannot use minProperties while carrying an optional "${field}"` }
    }
    const propertyNames = node["propertyNames"]
    if (propertyNames !== undefined && plain(propertyNames) && schemaMarksPrivate(schema, propertyNames)) {
      return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` }
    }
  }
  const propertyDeclarations: { readonly combinator: boolean; readonly pattern: boolean; readonly child: Record<string, unknown> }[] = []
  for (const { node, combinator } of roots) {
    const properties = node["properties"]
    const declared = plain(properties) && Object.hasOwn(properties, field) ? properties[field] : undefined
    if (declared !== undefined) {
      if (!plain(declared)) return { ok: false, problem: `the input property "${field}" must be a JSON Schema object` }
      if (schemaMarksPrivate(schema, declared)) return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` }
      propertyDeclarations.push({ combinator, pattern: false, child: declared })
    }
    const patterns = matchingPatterns(node, field)
    for (const matched of patterns) {
      if (matched.invalid !== undefined) return { ok: false, problem: `the input schema has an invalid patternProperties pattern` }
      if (schemaMarksPrivate(schema, matched.schema)) {
        return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` }
      }
    }
    if (patterns.length > 0) return { ok: false, problem: `the input property "${field}" cannot be declared or constrained by patternProperties` }
    const covered = declared !== undefined || patterns.length > 0
    const additional = node["additionalProperties"]
    if (!covered && plain(additional)) {
      if (schemaMarksPrivate(schema, additional)) {
        return { ok: false, problem: `the input property "${field}" cannot be private or writeOnly: a stable operation id is stored durably` }
      }
      return { ok: false, problem: `the input property "${field}" cannot be constrained by additionalProperties` }
    }
  }
  if (propertyDeclarations.length === 0) return { ok: false, problem: `the input schema must declare the property "${field}"` }
  if (propertyDeclarations.some((entry) => entry.combinator)) {
    return { ok: false, problem: `the input schema must declare "${field}" directly, not through a combinator` }
  }
  if (roots.some((entry) => entry.combinator)) {
    return { ok: false, problem: `the input schema must not use combinators while declaring "${field}"` }
  }
  let min = 1
  let max = OPERATION_ID_VALUE_MAX
  for (const declaration of propertyDeclarations) {
    const bounds = propertyBounds(schema, declaration.child, field)
    if (!bounds.ok) return bounds
    min = Math.max(min, bounds.min)
    max = Math.min(max, bounds.max)
  }
  if (max < min) return { ok: false, problem: `the input property "${field}" must declare maxLength from ${min} to ${OPERATION_ID_VALUE_MAX}` }
  return { ok: true, bounds: { min, max } }
}

/** Why `schema` does not declare `field` as an optional bounded non-empty public string, or nothing. */
export function operationIdFieldSchemaProblem(schema: unknown, field: string): string | undefined {
  const analyzed = analyzeOperationIdField(schema, field)
  return analyzed.ok ? undefined : analyzed.problem
}

/** The validated length bounds for an operation id field, for the invocation check. */
export function operationIdFieldBounds(schema: unknown, field: string): { readonly min: number; readonly max: number } {
  const analyzed = analyzeOperationIdField(schema, field)
  return analyzed.ok ? analyzed.bounds : { min: 1, max: OPERATION_ID_VALUE_MAX }
}
